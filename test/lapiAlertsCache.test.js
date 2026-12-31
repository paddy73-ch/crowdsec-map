import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../server/config.js";
import { readRecentLapiAlerts, resetLapiAlertsCacheForTesting, readCrowdSecData } from "../server/sources.js";

test("full LAPI alert list is requested once for concurrent and repeated reads", async () => {
  resetLapiAlertsCacheForTesting();
  const originalFetch = globalThis.fetch;
  const saved = { ...config };
  let calls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/v1/watchers/login")) return Response.json({ token: "t" });
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return Response.json([]);
  };
  config.lapiLogin = "m";
  config.lapiPassword = "p";
  config.attacksCacheSeconds = 60;
  config.lapiUrl = "http://lapi.invalid:8080";
  config.lapiApiKey = "x";
  config.alertListFile = "";
  try {
    await Promise.all([readCrowdSecData("lapi-alerts"), readCrowdSecData("lapi-alerts")]);
    await readCrowdSecData("lapi-alerts");
    assert.equal(calls, 1);
    assert.equal(typeof readRecentLapiAlerts, "function");
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(config, saved);
    resetLapiAlertsCacheForTesting();
  }
});
