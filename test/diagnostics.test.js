import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECKS, displayHost, runDiagnostics, safeMessage, summarize } from "../server/diagnostics.js";
import { config } from "../server/config.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The ban notification check reads the scenario names of the history: keep that out of data/.
const historyDir = mkdtempSync(path.join(tmpdir(), "diag-history-"));
config.historyDatabaseFile = path.join(historyDir, "history.sqlite");
config.historyFile = path.join(historyDir, "history.jsonl");

const fetchCalls = [];

function installFetchMock(handler) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => handler(url);
  return () => {
    globalThis.fetch = original;
    fetchCalls.length = 0;
  };
}

test("runDiagnostics collects results and turns a throwing check into a failure", async () => {
  const result = await runDiagnostics([
    { id: "a", label: "A", run: async () => ({ status: "ok", detail: "fine" }) },
    { id: "b", label: "B", run: async () => { throw new Error("boom"); } },
    { id: "c", label: "C", run: async () => ({ status: "warn", detail: "careful" }) }
  ]);
  assert.deepEqual(result.checks.map((check) => [check.id, check.status]), [["a", "ok"], ["b", "fail"], ["c", "warn"]]);
  assert.equal(result.checks[1].detail, "boom");
  assert.deepEqual(result.summary, { ok: 1, warn: 1, fail: 1, info: 0 });
});

test("summarize counts every status", () => {
  assert.deepEqual(summarize([{ status: "info" }, { status: "info" }, { status: "ok" }]), { ok: 1, warn: 0, fail: 0, info: 2 });
});

test("displayHost drops credentials and path", () => {
  assert.equal(displayHost("http://user:secret@10.0.0.5:8080/v1/x"), "10.0.0.5:8080");
  assert.equal(displayHost("not a url"), "invalid URL");
});

test("safeMessage strips credentials from URLs and adds the error code", () => {
  assert.equal(safeMessage(new Error("failed http://u:pw@host/x")), "failed http://host/x");
  const error = new Error("fetch failed");
  error.cause = { code: "ECONNREFUSED" };
  assert.equal(safeMessage(error), "fetch failed (ECONNREFUSED)");
});

test("banNotify diagnostic reflects enabled, channel and origins", async () => {
  const check = CHECKS.find((item) => item.id === "banNotify");
  assert.ok(check, "banNotify check registered");
  const savedEnabled = config.banNotifyEnabled;
  const savedWebhook = config.banNotifyWebhookUrl;
  const savedGotifyUrl = config.banNotifyGotifyUrl;
  const savedGotifyToken = config.banNotifyGotifyToken;
  const savedOrigins = config.banNotifyOrigins;
  const savedScenarios = config.banNotifyScenarios;
  const savedDemo = config.demoMode;
  config.banNotifyEnabled = false;
  config.banNotifyWebhookUrl = "";
  config.banNotifyGotifyUrl = "";
  config.banNotifyGotifyToken = "";
  try {
    let outcome = await check.run();
    assert.equal(outcome.status, "info");
    assert.match(outcome.detail, /Disabled/);

    config.banNotifyEnabled = true;
    outcome = await check.run();
    assert.equal(outcome.status, "warn");
    assert.match(outcome.detail, /no channel/);

    config.banNotifyWebhookUrl = "http://webhook.example/hook";
    config.banNotifyOrigins = ["crowdsec", "home-assistant"];
    config.banNotifyScenarios = ["ssh-bf"];
    const restoreFetch = installFetchMock(async () => ({ ok: true, status: 404 }));
    try {
      outcome = await check.run();
      assert.equal(outcome.status, "ok");
      assert.match(outcome.detail, /origins \[crowdsec, home-assistant\]/);
      assert.match(outcome.detail, /scenarios \[ssh-bf\]/);
      assert.match(outcome.detail, /webhook: reachable \(HTTP 404\)/);
    } finally {
      restoreFetch();
    }

    config.demoMode = true;
    outcome = await check.run();
    assert.equal(outcome.status, "info");
    assert.match(outcome.detail, /Demo mode/);
  } finally {
    config.banNotifyEnabled = savedEnabled;
    config.banNotifyWebhookUrl = savedWebhook;
    config.banNotifyGotifyUrl = savedGotifyUrl;
    config.banNotifyGotifyToken = savedGotifyToken;
    config.banNotifyOrigins = savedOrigins;
    config.banNotifyScenarios = savedScenarios;
    config.demoMode = savedDemo;
  }
});

test("banNotify diagnostic warns when a configured channel is not reachable", async () => {
  const check = CHECKS.find((item) => item.id === "banNotify");
  assert.ok(check, "banNotify check registered");
  const savedEnabled = config.banNotifyEnabled;
  const savedWebhook = config.banNotifyWebhookUrl;
  const savedGotifyUrl = config.banNotifyGotifyUrl;
  const savedGotifyToken = config.banNotifyGotifyToken;
  const savedOrigins = config.banNotifyOrigins;
  const savedScenarios = config.banNotifyScenarios;
  config.banNotifyEnabled = true;
  config.banNotifyWebhookUrl = "http://webhook.example/hook";
  config.banNotifyGotifyUrl = "";
  config.banNotifyGotifyToken = "";
  config.banNotifyOrigins = [];
  config.banNotifyScenarios = [];
  try {
    const restoreFetch = installFetchMock(async () => {
      throw new Error("fetch failed");
    });
    try {
      const outcome = await check.run();
      assert.equal(outcome.status, "warn");
      assert.match(outcome.detail, /not reachable: webhook/);
    } finally {
      restoreFetch();
    }
  } finally {
    config.banNotifyEnabled = savedEnabled;
    config.banNotifyWebhookUrl = savedWebhook;
    config.banNotifyGotifyUrl = savedGotifyUrl;
    config.banNotifyGotifyToken = savedGotifyToken;
    config.banNotifyOrigins = savedOrigins;
    config.banNotifyScenarios = savedScenarios;
  }
});

test("mcp diagnostic reports off, missing login, missing token and write problems", async () => {
  const { checkMcp } = await import("../server/diagnostics.js");
  const savedActions = config.actionsEnabled;
  const savedContainer = config.crowdsecContainer;
  const savedDemo = config.demoMode;
  config.demoMode = false;
  const tools = (names) => Object.fromEntries(["ban_ip", "delete_decisions", "allowlist_ip", "allowlist_permanent", "allowlist_remove"].map((name) => [name, names.includes(name)]));
  const base = { isMcpEnabled: async () => true, isAuthEnabled: () => true, listTokens: async () => [{ level: "read" }], getWriteSettings: async () => ({ enabled: false, tools: tools([]) }) };
  try {
    let outcome = await checkMcp({ ...base, isMcpEnabled: async () => false });
    assert.equal(outcome.status, "info");
    assert.match(outcome.detail, /Off/);

    outcome = await checkMcp({ ...base, isAuthEnabled: () => false });
    assert.equal(outcome.status, "warn");
    assert.match(outcome.detail, /no login/);

    outcome = await checkMcp({ ...base, listTokens: async () => [] });
    assert.equal(outcome.status, "warn");
    assert.match(outcome.detail, /no token yet/);

    outcome = await checkMcp(base);
    assert.equal(outcome.status, "ok");
    assert.match(outcome.detail, /1 token \(1 read only, 0 read \+ actions\); actions off/);

    assert.match(outcome.detail, /Set up via: \.json config \/ token \(1\)\.$/);

    outcome = await checkMcp({ ...base, listTokens: async () => [{ level: "read" }, { level: "read" }, { level: "read", oauth: true }] }, { mcpClient: { oauth: true } });
    assert.match(outcome.detail, /Set up via: \.json config \/ token \(2\), connector \/ OAuth \(1\)\. This request came via: connector \/ OAuth\.$/);

    outcome = await checkMcp({ ...base, listTokens: async () => [{ level: "read", oauth: true }] }, { mcpClient: { level: "read" } });
    assert.match(outcome.detail, /Set up via: connector \/ OAuth \(1\)\. This request came via: \.json config \/ token\.$/);

    config.actionsEnabled = false;
    config.crowdsecContainer = "";
    outcome = await checkMcp({ ...base, listTokens: async () => [{ level: "actions" }], getWriteSettings: async () => ({ enabled: true, tools: tools(["ban_ip"]) }) });
    assert.equal(outcome.status, "warn");
    assert.match(outcome.detail, /ACTIONS_ENABLED=true is not set/);
    assert.match(outcome.detail, /CROWDSEC_CONTAINER/);

    config.actionsEnabled = true;
    config.crowdsecContainer = "crowdsec";
    outcome = await checkMcp({ ...base, listTokens: async () => [{ level: "actions" }], getWriteSettings: async () => ({ enabled: true, tools: tools(["ban_ip", "delete_decisions"]) }) });
    assert.equal(outcome.status, "ok");
    assert.match(outcome.detail, /actions on: ban_ip, delete_decisions/);
  } finally {
    config.actionsEnabled = savedActions;
    config.crowdsecContainer = savedContainer;
    config.demoMode = savedDemo;
  }
});

test("banNotify diagnostic points out list entries that match no stored scenario", async () => {
  const { checkBanNotify } = await import("../server/diagnostics.js");
  const saved = { ...config };
  config.demoMode = false;
  config.banNotifyEnabled = true;
  config.banNotifyWebhookUrl = "http://webhook.example/hook";
  config.banNotifyGotifyUrl = "";
  config.banNotifyScenarios = [];
  config.banNotifyExcludedScenarios = ["honeypot", "paddy73/*", "http-probing", "port-scan"];
  config.banNotifySuccessIgnoredScenarios = [];
  const restoreFetch = installFetchMock(async () => ({ ok: true, status: 404 }));
  try {
    const seen = async () => ["paddy73/honeypot-ssh", "http-probing", "PumbaLP/cowrie-precision"];
    let outcome = await checkBanNotify({ readHistoryScenarios: seen });
    assert.equal(outcome.status, "warn");
    assert.match(outcome.detail, /honeypot \(did you mean \*honeypot\*\?\)/);
    assert.match(outcome.detail, /Not seen in the stored history yet: port-scan\./);
    assert.doesNotMatch(outcome.detail, /paddy73\/\* \(/);
    config.banNotifyExcludedScenarios = ["*honeypot*", "http-probing"];
    outcome = await checkBanNotify({ readHistoryScenarios: seen });
    assert.equal(outcome.status, "ok");
    assert.doesNotMatch(outcome.detail, /did you mean|Not seen/);
    outcome = await checkBanNotify({ readHistoryScenarios: async () => { throw new Error("no db"); } });
    assert.equal(outcome.status, "ok");
  } finally {
    restoreFetch();
    Object.assign(config, saved);
  }
});

test("normalizeAcquisition reads cscli metrics and flags quiet or unparsed sources", async () => {
  const { normalizeAcquisition } = await import("../server/acquisition.js");
  const rows = normalizeAcquisition({
    acquisition: {
      "file:/var/log/a.log": { reads: 10, parsed: 9, unparsed: 1, pour: 4 },
      "docker:web": { reads: 5, parsed: 0, unparsed: 5 },
      "file:/var/log/idle.log": { reads: 0 },
      "file:/var/log/wl.log": { reads: 3, parsed: 0, unparsed: 0, whitelisted: 3 }
    }
  });
  assert.deepEqual(rows.map((row) => [row.source, row.flag]), [["file:/var/log/a.log", ""], ["docker:web", "nothing-parsed"], ["file:/var/log/wl.log", ""], ["file:/var/log/idle.log", "nothing-read"]]);
  assert.equal(rows[0].type, "file");
  assert.equal(rows[0].name, "/var/log/a.log");
  assert.equal(rows[0].poured, 4);
  assert.deepEqual(normalizeAcquisition(null), []);
  assert.deepEqual(normalizeAcquisition({ acquisition: {} }), []);
});

test("normalizeBouncerMetrics reads cscli metrics per bouncer and origin", async () => {
  const { normalizeBouncerMetrics, describeBouncerMetrics } = await import("../server/bouncerMetrics.js");
  const rows = normalizeBouncerMetrics({
    bouncers: {
      web: {
        "": { processed: { request: 1000 } },
        CAPI: { dropped: { request: 30 }, active_decisions: { ip: 500 } },
        crowdsec: { dropped: { request: 70 }, active_decisions: { ip: 4 } },
        "lists:firehol": { active_decisions: { ip: 20 } }
      },
      fw: {
        "": { processed: { packet: 50, byte: 5000 } },
        crowdsec: { dropped: { packet: 9, byte: 900 }, active_decisions: { ip: 4 } }
      },
      quiet: {}
    }
  });
  assert.deepEqual(rows.map((row) => row.name), ["web", "fw", "quiet"]);
  assert.equal(rows[0].blocked, 100);
  assert.equal(rows[0].processed, 1000);
  assert.equal(rows[0].active, 524);
  assert.deepEqual(rows[0].origins.map((row) => row.origin), ["crowdsec", "CAPI", "lists:firehol"]);
  assert.equal(rows[1].unit, "packet");
  assert.equal(rows[1].blocked, 9);
  assert.equal(rows[2].processed, null);
  assert.deepEqual(normalizeBouncerMetrics(null), []);
  assert.deepEqual(normalizeBouncerMetrics({ bouncers: {} }), []);
  assert.equal(describeBouncerMetrics({ available: true, bouncers: [] }).status, "info");
  assert.match(describeBouncerMetrics({ available: true, bouncers: rows.slice(0, 1) }).detail, /Most blocks came from "crowdsec"/);
  assert.doesNotMatch(describeBouncerMetrics({ available: true, bouncers: rows }).detail, /Most blocks/);
  assert.equal(describeBouncerMetrics({ available: false, warning: "no docker", bouncers: [] }).detail, "no docker");
});

test("normalizeHub reads cscli hub list and sorts out local, edited and outdated items", async () => {
  const { normalizeHub, summarizeHub, itemState, describeHub, indexAgeDays } = await import("../server/hubStatus.js");
  assert.equal(itemState("enabled"), "up-to-date");
  assert.equal(itemState("enabled,update-available"), "outdated");
  assert.equal(itemState("enabled,tainted"), "modified");
  assert.equal(itemState("enabled,local"), "local");
  assert.equal(itemState("enabled,local,tainted"), "modified");
  assert.equal(itemState("disabled"), "");
  const items = normalizeHub({
    parsers: [{ name: "crowdsecurity/nginx-logs", local_version: "1.3", status: "enabled" }, { name: "paddy/pocket-id-logs", local_version: "?", status: "enabled,local" }],
    scenarios: [{ name: "crowdsecurity/ssh-bf", local_version: "0.3", status: "enabled,update-available" }, { name: "crowdsecurity/http-probing", local_version: "0.6", status: "enabled,tainted" }],
    collections: [{ name: "crowdsecurity/linux", local_version: "0.2", status: "enabled" }, { name: "crowdsecurity/off", status: "disabled" }],
    "future-type": [{ name: "x/y", status: "enabled" }]
  });
  assert.equal(items.length, 6);
  const summary = summarizeHub(items);
  assert.deepEqual([summary.upToDate, summary.outdated, summary.modified, summary.local], [3, 1, 1, 1]);
  assert.deepEqual(summary.attention.map((item) => item.state), ["modified", "outdated", "local"]);
  assert.deepEqual(normalizeHub(null), []);
  assert.deepEqual(normalizeHub([]), []);
  assert.equal(indexAgeDays(null), null);
  assert.equal(indexAgeDays(1000, 1000 * 1000 + 3 * 86400 * 1000), 3);

  const info = { available: true, items };
  assert.equal(describeHub({ ...info, indexAgeDays: 1 }).status, "warn");
  const current = { available: true, items: items.filter((item) => item.state === "up-to-date"), indexAgeDays: 1 };
  assert.equal(describeHub(current).status, "ok");
  // An old or unknown index must never read as "up to date".
  assert.equal(describeHub({ ...current, indexAgeDays: 30 }).status, "info");
  assert.equal(describeHub({ ...current, indexAgeDays: null }).status, "info");
  assert.equal(describeHub({ available: true, items: [], indexAgeDays: 1 }).status, "warn");
  assert.equal(describeHub({ available: false, warning: "no docker", items: [] }).status, "info");
});

test("parseSimulationStatus reads the cscli text and describeSimulation never claims a pending change is active", async () => {
  const { parseSimulationStatus, describeSimulation, validateScenarioName, readRestartPending } = await import("../server/simulation.js");
  assert.deepEqual(parseSimulationStatus("global simulation: disabled\n"), { known: true, global: false, scenarios: [] });
  assert.deepEqual(parseSimulationStatus("global simulation: disabled\n\nScenarios in simulation mode:\n  - crowdsecurity/ssh-bf\n  - paddy73/x\n"), { known: true, global: false, scenarios: ["crowdsecurity/ssh-bf", "paddy73/x"] });
  assert.deepEqual(parseSimulationStatus("global simulation: enabled\n\nScenarios not in simulation mode:\n  - crowdsecurity/ssh-bf\n"), { known: true, global: true, scenarios: ["crowdsecurity/ssh-bf"] });
  assert.equal(parseSimulationStatus("unexpected output").known, false);
  assert.equal(validateScenarioName("crowdsecurity/ssh-bf"), "crowdsecurity/ssh-bf");
  for (const bad of ["", "a b", "../etc", "x;rm", "-g", "a".repeat(101)]) assert.throws(() => validateScenarioName(bad), /scenario name/);

  const base = { available: true, global: false, installed: [], canChange: true };
  assert.equal(describeSimulation({ ...base, scenarios: [], restartPending: false }).status, "ok");
  assert.equal(describeSimulation({ ...base, scenarios: [], restartPending: true }).status, "warn");
  const pending = describeSimulation({ ...base, scenarios: ["a/b"], restartPending: true });
  assert.equal(pending.status, "warn");
  assert.match(pending.detail, /NOT active yet/);
  const loaded = describeSimulation({ ...base, scenarios: ["a/b"], restartPending: false });
  assert.match(loaded.detail, /loaded the current file/);
  assert.doesNotMatch(loaded.detail, /NOT active/);
  assert.match(describeSimulation({ ...base, scenarios: ["a/b"], restartPending: null }).detail, /could not be checked/);
  assert.match(describeSimulation({ ...base, global: true, scenarios: [], restartPending: false }).detail, /Global simulation is ON/);
  assert.equal(describeSimulation({ available: false, warning: "no docker" }).detail, "no docker");

  assert.equal(await readRestartPending({ startedAt: async () => 1000, fileChangedAt: async () => 2000 }), true);
  assert.equal(await readRestartPending({ startedAt: async () => 3000, fileChangedAt: async () => 2000 }), false);
  assert.equal(await readRestartPending({ startedAt: async () => 3000, fileChangedAt: async () => null }), null);
  assert.equal(await readRestartPending({ startedAt: async () => { throw new Error("x"); }, fileChangedAt: async () => 1 }), null);
});
