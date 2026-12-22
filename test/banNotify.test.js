import assert from "node:assert/strict";
import { test } from "node:test";
import {
  banNotificationsEnabled,
  banNotificationsConfigured,
  originIsAllowed,
  notifyNewBans
} from "../server/banNotify.js";
import { config } from "../server/config.js";

const fetchCalls = [];

function installFetchMock(handler) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), init });
    return handler(url, init);
  };
  return () => {
    globalThis.fetch = original;
    fetchCalls.length = 0;
  };
}

function okResponse() {
  return { ok: true, status: 200 };
}

test("banNotificationsEnabled is false when disabled", () => {
  const saved = config.banNotifyEnabled;
  config.banNotifyEnabled = false;
  try {
    assert.equal(banNotificationsEnabled(), false);
  } finally {
    config.banNotifyEnabled = saved;
  }
});

test("banNotificationsEnabled is false in demo mode", () => {
  const savedEnabled = config.banNotifyEnabled;
  const savedDemo = config.demoMode;
  config.banNotifyEnabled = true;
  config.demoMode = true;
  try {
    assert.equal(banNotificationsEnabled(), false);
  } finally {
    config.banNotifyEnabled = savedEnabled;
    config.demoMode = savedDemo;
  }
});

test("originIsAllowed defaults to crowdsec only", () => {
  assert.equal(originIsAllowed({ origin: "crowdsec" }), true);
  assert.equal(originIsAllowed({ origin: "CrowdSec" }), true);
  assert.equal(originIsAllowed({ origin: "  crowdsec  " }), true);
  assert.equal(originIsAllowed({ origin: "capi" }), false);
  assert.equal(originIsAllowed({ origin: "lists" }), false);
  assert.equal(originIsAllowed({ origin: "" }), false);
  assert.equal(originIsAllowed({}), false);
});

test("originIsAllowed follows BAN_NOTIFY_ORIGINS", () => {
  const saved = config.banNotifyOrigins;
  config.banNotifyOrigins = ["crowdsec", "home-assistant"];
  try {
    assert.equal(originIsAllowed({ origin: "home-assistant" }), true);
    assert.equal(originIsAllowed({ origin: "crowdsec" }), true);
    assert.equal(originIsAllowed({ origin: "capi" }), false);
    assert.equal(originIsAllowed({ origin: "lists" }), false);
  } finally {
    config.banNotifyOrigins = saved;
  }
});

test("banNotificationsConfigured requires enabled and a configured channel", () => {
  const savedEnabled = config.banNotifyEnabled;
  const savedWebhook = config.banNotifyWebhookUrl;
  const savedGotifyUrl = config.banNotifyGotifyUrl;
  const savedGotifyToken = config.banNotifyGotifyToken;
  config.banNotifyEnabled = true;
  config.banNotifyWebhookUrl = "";
  config.banNotifyGotifyUrl = "";
  config.banNotifyGotifyToken = "";
  try {
    assert.equal(banNotificationsConfigured(), false);
  } finally {
    config.banNotifyEnabled = savedEnabled;
    config.banNotifyWebhookUrl = savedWebhook;
    config.banNotifyGotifyUrl = savedGotifyUrl;
    config.banNotifyGotifyToken = savedGotifyToken;
  }
});

test("notifyNewBans does nothing when disabled", async () => {
  const restore = installFetchMock(() => {
    throw new Error("fetch must not be called");
  });
  const saved = config.banNotifyEnabled;
  config.banNotifyEnabled = false;
  try {
    await notifyNewBans([{ ip: "1.2.3.4", scenario: "ssh-bf", origin: "crowdsec" }], "lapi-alerts");
    assert.equal(fetchCalls.length, 0);
  } finally {
    config.banNotifyEnabled = saved;
    restore();
  }
});

test("notifyNewBans does nothing in demo mode", async () => {
  const restore = installFetchMock(() => {
    throw new Error("fetch must not be called");
  });
  const savedDemo = config.demoMode;
  config.demoMode = true;
  try {
    await notifyNewBans([{ ip: "1.2.3.4", scenario: "ssh-bf", origin: "crowdsec" }], "lapi-alerts");
    assert.equal(fetchCalls.length, 0);
  } finally {
    config.demoMode = savedDemo;
    restore();
  }
});

test("notifyNewBans does nothing for sample source", async () => {
  const restore = installFetchMock(() => {
    throw new Error("fetch must not be called");
  });
  const saved = config.banNotifyEnabled;
  config.banNotifyEnabled = true;
  try {
    await notifyNewBans([{ ip: "1.2.3.4", scenario: "ssh-bf", origin: "crowdsec" }], "sample");
    assert.equal(fetchCalls.length, 0);
  } finally {
    config.banNotifyEnabled = saved;
    restore();
  }
});

test("notifyNewBans excludes CAPI origin and sends webhook + gotify for crowdsec", async () => {
  const restore = installFetchMock(async () => okResponse());
  const savedEnabled = config.banNotifyEnabled;
  const savedWebhook = config.banNotifyWebhookUrl;
  const savedGotifyUrl = config.banNotifyGotifyUrl;
  const savedGotifyToken = config.banNotifyGotifyToken;
  config.banNotifyEnabled = true;
  config.banNotifyWebhookUrl = "http://webhook.example/hook";
  config.banNotifyGotifyUrl = "http://gotify.example";
  config.banNotifyGotifyToken = "token123";
  config.appUrl = "http://app.example";
  try {
    const bans = [
      { ip: "1.2.3.4", scenario: "ssh-bf", origin: "crowdsec", country: "DE", duration: "1h", createdAt: "2026-01-01T00:00:00Z" },
      { ip: "5.6.7.8", scenario: "http-bf", origin: "capi", country: "US", duration: "2h", createdAt: "2026-01-01T00:00:00Z" }
    ];
    await notifyNewBans(bans, "lapi-alerts");

    assert.equal(fetchCalls.length, 2, "webhook + gotify, CAPI excluded");
    const webhookCall = fetchCalls[0];
    assert.equal(webhookCall.url, "http://webhook.example/hook");
    assert.equal(webhookCall.init.method, "POST");
    const payload = JSON.parse(webhookCall.init.body);
    assert.equal(payload.event, "ban");
    assert.equal(payload.ip, "1.2.3.4");
    assert.equal(payload.scenario, "ssh-bf");
    assert.equal(payload.origin, "crowdsec");
    assert.equal(payload.country, "DE");
    assert.equal(payload.duration, "1h");
    assert.equal(payload.notifiedAt, payload.notifiedAt); // present
    assert.ok(payload.url);

    const gotifyCall = fetchCalls[1];
    assert.equal(gotifyCall.url, "http://gotify.example/message");
    assert.equal(gotifyCall.init.method, "POST");
    assert.equal(gotifyCall.init.headers["X-Gotify-Key"], "token123");
    const gotifyBody = JSON.parse(gotifyCall.init.body);
    assert.equal(gotifyBody.title, "New CrowdSec ban: 1.2.3.4");
    assert.ok(gotifyBody.message.includes("1.2.3.4"));
    assert.ok(gotifyBody.message.includes("ssh-bf"));
    assert.equal(gotifyBody.priority, 5);
  } finally {
    config.banNotifyEnabled = savedEnabled;
    config.banNotifyWebhookUrl = savedWebhook;
    config.banNotifyGotifyUrl = savedGotifyUrl;
    config.banNotifyGotifyToken = savedGotifyToken;
    config.appUrl = "";
    restore();
  }
});

test("notifyNewBans respects scenario filter", async () => {
  const restore = installFetchMock(async () => okResponse());
  const savedEnabled = config.banNotifyEnabled;
  const savedWebhook = config.banNotifyWebhookUrl;
  const savedScenarios = config.banNotifyScenarios;
  config.banNotifyEnabled = true;
  config.banNotifyWebhookUrl = "http://webhook.example/hook";
  config.banNotifyScenarios = ["ssh-bf", "crowdsecurity/http-bf"];
  try {
    const bans = [
      { ip: "1.2.3.4", scenario: "ssh-bf", origin: "crowdsec", country: "DE", duration: "1h", createdAt: "2026-01-01T00:00:00Z" },
      { ip: "5.6.7.8", scenario: "http-bf", origin: "crowdsec", country: "US", duration: "2h", createdAt: "2026-01-01T00:00:00Z" },
      { ip: "9.9.9.9", scenario: "other-scenario", origin: "crowdsec", country: "FR", duration: "30m", createdAt: "2026-01-01T00:00:00Z" }
    ];
    await notifyNewBans(bans, "lapi-alerts");
    assert.equal(fetchCalls.length, 2, "one webhook per matching ban");
    const payload = JSON.parse(fetchCalls[0].init.body);
    assert.equal(payload.ip, "1.2.3.4");
  } finally {
    config.banNotifyEnabled = savedEnabled;
    config.banNotifyWebhookUrl = savedWebhook;
    config.banNotifyScenarios = savedScenarios;
    restore();
  }
});

test("notifyNewBans with empty scenario filter sends all crowdsec bans", async () => {
  const restore = installFetchMock(async () => okResponse());
  const savedEnabled = config.banNotifyEnabled;
  const savedWebhook = config.banNotifyWebhookUrl;
  const savedScenarios = config.banNotifyScenarios;
  config.banNotifyEnabled = true;
  config.banNotifyWebhookUrl = "http://webhook.example/hook";
  config.banNotifyScenarios = [];
  try {
    const bans = [
      { ip: "1.2.3.4", scenario: "ssh-bf", origin: "crowdsec", country: "DE", duration: "1h", createdAt: "2026-01-01T00:00:00Z" },
      { ip: "5.6.7.8", scenario: "http-bf", origin: "crowdsec", country: "US", duration: "2h", createdAt: "2026-01-01T00:00:00Z" }
    ];
    await notifyNewBans(bans, "lapi-alerts");
    assert.equal(fetchCalls.length, 2, "one webhook per ban");
    const payload = JSON.parse(fetchCalls[0].init.body);
    assert.equal(payload.ip, "1.2.3.4");
  } finally {
    config.banNotifyEnabled = savedEnabled;
    config.banNotifyWebhookUrl = savedWebhook;
    config.banNotifyScenarios = savedScenarios;
    restore();
  }
});

test("notifyNewBans follows BAN_NOTIFY_ORIGINS (home-assistant allowed)", async () => {
  const restore = installFetchMock(async () => okResponse());
  const savedEnabled = config.banNotifyEnabled;
  const savedWebhook = config.banNotifyWebhookUrl;
  const savedOrigins = config.banNotifyOrigins;
  config.banNotifyEnabled = true;
  config.banNotifyWebhookUrl = "http://webhook.example/hook";
  config.banNotifyOrigins = ["crowdsec", "home-assistant"];
  try {
    const bans = [
      { ip: "1.2.3.4", scenario: "ssh-bf", origin: "crowdsec" },
      { ip: "5.6.7.8", scenario: "http-bf", origin: "home-assistant" },
      { ip: "9.9.9.9", scenario: "ssh-bf", origin: "capi" }
    ];
    await notifyNewBans(bans, "lapi-alerts");
    assert.equal(fetchCalls.length, 2, "webhook + gotify for crowdsec and home-assistant, capi excluded");
    const ips = fetchCalls.filter((call) => call.url === "http://webhook.example/hook").map((call) => JSON.parse(call.init.body).ip);
    assert.deepEqual(ips.sort(), ["1.2.3.4", "5.6.7.8"]);
  } finally {
    config.banNotifyEnabled = savedEnabled;
    config.banNotifyWebhookUrl = savedWebhook;
    config.banNotifyOrigins = savedOrigins;
    restore();
  }
});

test("notifyNewBans sends one notification per IP and origin with all scenarios", async () => {
  const restore = installFetchMock(async () => okResponse());
  const saved = { e: config.banNotifyEnabled, w: config.banNotifyWebhookUrl, g: config.banNotifyGotifyUrl, t: config.banNotifyGotifyToken, s: config.banNotifyScenarios };
  config.banNotifyEnabled = true;
  config.banNotifyWebhookUrl = "http://webhook.example/hook";
  config.banNotifyGotifyUrl = "http://gotify.example";
  config.banNotifyGotifyToken = "token123";
  config.banNotifyScenarios = [];
  try {
    const bans = [{
      ip: "80.94.95.40", scenario: "http-probing", origin: "crowdsec", country: "RO",
      decisions: [
        { scenario: "http-probing", origin: "crowdsec" },
        { scenario: "http-crawl-non-statics", origin: "crowdsec" },
        { scenario: "http-sensitive-files", origin: "crowdsec" },
        { scenario: "http-probing", origin: "crowdsec" },
        { scenario: "http-bad-user-agent", origin: "capi" }
      ]
    }];
    await notifyNewBans(bans, "lapi-alerts");
    assert.equal(fetchCalls.length, 2, "one webhook + one gotify, capi excluded");
    const payload = JSON.parse(fetchCalls[0].init.body);
    assert.deepEqual(payload.scenarios, ["http-probing", "http-crawl-non-statics", "http-sensitive-files"]);
    assert.equal(payload.scenarioCount, 3);
    const gotify = JSON.parse(fetchCalls[1].init.body);
    assert.ok(gotify.message.includes("Scenarios (3): http-probing, http-crawl-non-statics, http-sensitive-files"));
  } finally {
    config.banNotifyEnabled = saved.e;
    config.banNotifyWebhookUrl = saved.w;
    config.banNotifyGotifyUrl = saved.g;
    config.banNotifyGotifyToken = saved.t;
    config.banNotifyScenarios = saved.s;
    restore();
  }
});

test("notifyNewBans skips BAN_NOTIFY_EXCLUDED_SCENARIOS and reports all others", async () => {
  const restore = installFetchMock(async () => okResponse());
  const saved = { e: config.banNotifyEnabled, w: config.banNotifyWebhookUrl, s: config.banNotifyScenarios, x: config.banNotifyExcludedScenarios };
  config.banNotifyEnabled = true;
  config.banNotifyWebhookUrl = "http://webhook.example/hook";
  config.banNotifyScenarios = [];
  config.banNotifyExcludedScenarios = ["crowdsecurity/http-probing", "HTTP-crawl-non-statics"];
  try {
    const bans = [{
      ip: "80.94.95.40", scenario: "http-probing", origin: "crowdsec",
      decisions: [
        { scenario: "http-probing", origin: "crowdsec" },
        { scenario: "http-crawl-non-statics", origin: "crowdsec" },
        { scenario: "http-sensitive-files", origin: "crowdsec" }
      ]
    }, { ip: "1.2.3.4", scenario: "http-probing", origin: "crowdsec" }];
    await notifyNewBans(bans, "lapi-alerts");
    assert.equal(fetchCalls.length, 1);
    assert.deepEqual(JSON.parse(fetchCalls[0].init.body).scenarios, ["http-sensitive-files"]);
  } finally {
    config.banNotifyEnabled = saved.e;
    config.banNotifyWebhookUrl = saved.w;
    config.banNotifyScenarios = saved.s;
    config.banNotifyExcludedScenarios = saved.x;
    restore();
  }
});

test("scenario lists accept * as wildcard and ignore prefix and case", async () => {
  const { scenarioMatches, unmatchedScenarioEntries } = await import("../server/banNotify.js");
  assert.equal(scenarioMatches("*honeypot*", "paddy73/honeypot-ssh"), true);
  assert.equal(scenarioMatches("paddy73/*", "paddy73/honeypot-telnet"), true);
  assert.equal(scenarioMatches("paddy73/*", "PumbaLP/cowrie-precision"), false);
  assert.equal(scenarioMatches("http-crawl*", "crowdsecurity/http-crawl-non_statics"), true);
  assert.equal(scenarioMatches("CrowdSecurity/HTTP-Probing", "http-probing"), true);
  assert.equal(scenarioMatches("honeypot", "paddy73/honeypot-ssh"), false);
  assert.equal(scenarioMatches("http.probing", "http-probing"), false);
  assert.equal(scenarioMatches("CVE-*", "crowdsecurity/CVE-2022-41082"), true);
  assert.deepEqual(unmatchedScenarioEntries(["cowrie", "port-scan", "*cowrie*", ""], ["PumbaLP/cowrie-precision"]), [
    { entry: "cowrie", suggestion: "*cowrie*" },
    { entry: "port-scan", suggestion: "" }
  ]);
});

test("notifyNewBans skips excluded scenarios given as wildcard", async () => {
  const saved = { ...config };
  Object.assign(config, { banNotifyEnabled: true, demoMode: false, banNotifyWebhookUrl: "http://hook.example/x", banNotifyGotifyUrl: "", banNotifyGotifyToken: "", banNotifyOrigins: ["crowdsec"], banNotifyScenarios: [], banNotifyExcludedScenarios: ["*honeypot*"] });
  const restore = installFetchMock(async () => okResponse());
  try {
    await notifyNewBans([
      { ip: "1.1.1.1", origin: "crowdsec", scenario: "paddy73/honeypot-ssh" },
      { ip: "2.2.2.2", origin: "crowdsec", scenario: "crowdsecurity/http-path-traversal-probing" }
    ], "lapi-alerts");
    assert.deepEqual(fetchCalls.map((call) => JSON.parse(call.init.body).ip), ["2.2.2.2"]);
  } finally {
    restore();
    Object.assign(config, saved);
  }
});
