import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../server/config.js";
import { resetLapiAlertsCacheForTesting, readCrowdSecData } from "../server/sources.js";

function alert(id, ip) {
  return { id, created_at: "2026-12-24T10:00:00Z", scenario: "crowdsecurity/ssh-bf", source: { ip, cn: "CH" }, decisions: [], events_count: 1 };
}

test("after the first full load only new alerts are asked for and merged by id", async () => {
  resetLapiAlertsCacheForTesting();
  const originalFetch = globalThis.fetch;
  const saved = { ...config };
  const urls = [];
  const answers = [[alert(2, "198.51.100.2"), alert(1, "198.51.100.1")], [alert(3, "198.51.100.3"), alert(2, "198.51.100.2")]];
  globalThis.fetch = async (url) => {
    if (String(url).includes("/v1/watchers/login")) return Response.json({ token: "t" });
    urls.push(new URL(url));
    return Response.json(answers.shift());
  };
  Object.assign(config, { lapiLogin: "m", lapiPassword: "p", attacksCacheSeconds: 0, lapiUrl: "http://lapi.invalid:8080", lapiApiKey: "x", lapiLimit: 0 });
  try {
    const first = await readCrowdSecData("lapi-alerts");
    assert.deepEqual(first.alerts.map((a) => a.id), ["2", "1"]);
    assert.equal(urls[0].searchParams.get("since"), null);

    const second = await readCrowdSecData("lapi-alerts");
    assert.match(urls[1].searchParams.get("since"), /^\d+s$/);
    assert.equal(urls[1].searchParams.get("limit"), "0");
    assert.deepEqual(second.alerts.map((a) => a.id), ["3", "2", "1"]);
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(config, saved);
    resetLapiAlertsCacheForTesting();
  }
});

test("a full reload replaces the list after the resync time", async () => {
  resetLapiAlertsCacheForTesting();
  const originalFetch = globalThis.fetch;
  const saved = { ...config };
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  const urls = [];
  const answers = [[alert(1, "198.51.100.1")], [alert(2, "198.51.100.2")]];
  globalThis.fetch = async (url) => {
    if (String(url).includes("/v1/watchers/login")) return Response.json({ token: "t" });
    urls.push(new URL(url));
    return Response.json(answers.shift());
  };
  Object.assign(config, { lapiLogin: "m", lapiPassword: "p", attacksCacheSeconds: 0, lapiUrl: "http://lapi.invalid:8080", lapiApiKey: "x", lapiLimit: 0 });
  try {
    await readCrowdSecData("lapi-alerts");
    clock += 7 * 60 * 60 * 1000;
    const again = await readCrowdSecData("lapi-alerts");
    assert.equal(urls[1].searchParams.get("since"), null);
    assert.deepEqual(again.alerts.map((a) => a.id), ["2"]);
  } finally {
    Date.now = realNow;
    globalThis.fetch = originalFetch;
    Object.assign(config, saved);
    resetLapiAlertsCacheForTesting();
  }
});
