import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../server/config.js";
import { invalidateDecisionCache, readLapiDecisionOverview } from "../server/sources.js";

const decision = (id, ip) => ({ id, origin: "crowdsec", scenario: "crowdsecurity/ssh-bf", scope: "Ip", type: "ban", value: ip, duration: "4h", until: new Date(Date.now() + 3600_000).toISOString(), simulated: false });

async function withDecisions(answer, run) {
  const originalFetch = globalThis.fetch;
  const saved = { ...config };
  let calls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/v1/watchers/login")) return Response.json({ token: "t" });
    if (String(url).includes("/v1/decisions")) {
      calls += 1;
      return Response.json(await answer(calls));
    }
    return Response.json([]);
  };
  Object.assign(config, { lapiUrl: "http://lapi.invalid:8080", lapiApiKey: "x", lapiLogin: "m", lapiPassword: "p", demoMode: false, attacksCacheSeconds: 60, alertListFile: "" });
  invalidateDecisionCache();
  try {
    await run(() => calls);
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(config, saved);
    invalidateDecisionCache();
  }
}

test("the decision list at hand is used for repeated requests", async () => {
  await withDecisions(async () => [decision(1, "198.51.100.1")], async (calls) => {
    const first = await readLapiDecisionOverview({ limit: 50 });
    const second = await readLapiDecisionOverview({ limit: 50 });
    assert.equal(first.total, 1);
    assert.equal(second.total, 1);
    assert.equal(calls(), 1);
  });
});

test("a change made through the app clears the list, the next request waits for a fresh load", async () => {
  await withDecisions(async (call) => (call === 1 ? [decision(1, "198.51.100.1"), decision(2, "198.51.100.2")] : [decision(1, "198.51.100.1")]), async (calls) => {
    assert.equal((await readLapiDecisionOverview({ limit: 50 })).total, 2);
    invalidateDecisionCache();
    assert.equal((await readLapiDecisionOverview({ limit: 50 })).total, 1);
    assert.equal(calls(), 2);
  });
});

test("a load that was running during a change is not kept", async () => {
  await withDecisions(async (call) => {
    if (call === 1) await new Promise((resolve) => setTimeout(resolve, 40));
    return call === 1 ? [decision(1, "198.51.100.1"), decision(2, "198.51.100.2")] : [decision(1, "198.51.100.1")];
  }, async (calls) => {
    const slow = readLapiDecisionOverview({ limit: 50 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    invalidateDecisionCache();
    const result = await slow;
    assert.equal(result.total, 1);
    assert.equal(calls(), 2);
  });
});

test("an expired list is still served at once while a new one loads in the background", async () => {
  await withDecisions(async (call) => {
    if (call === 2) await new Promise((resolve) => setTimeout(resolve, 60));
    return call === 1 ? [decision(1, "198.51.100.1")] : [decision(1, "198.51.100.1"), decision(2, "198.51.100.2")];
  }, async (calls) => {
    assert.equal((await readLapiDecisionOverview({ limit: 50 })).total, 1);
    const realNow = Date.now;
    Date.now = () => realNow() + 120_000;
    try {
      const started = performance.now();
      const stale = await readLapiDecisionOverview({ limit: 50 });
      assert.equal(stale.total, 1);
      assert.equal(stale.refreshing, true);
      assert.ok(performance.now() - started < 40, "answered without waiting for the new load");
    } finally {
      Date.now = realNow;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(calls(), 2);
    const fresh = await readLapiDecisionOverview({ limit: 50 });
    assert.equal(fresh.total, 2);
    assert.equal(fresh.refreshing, false);
  });
});
