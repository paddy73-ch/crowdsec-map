import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../server/config.js";
import { heartbeatIntervalMs, heartbeatState, heartbeatTarget, sendHeartbeat } from "../server/heartbeat.js";

function withConfig(values, fn) {
  const saved = { ...config };
  Object.assign(config, values);
  return Promise.resolve(fn()).finally(() => Object.assign(config, saved));
}

test("no URL or demo mode: nothing is sent", async () => {
  let calls = 0;
  const fetcher = async () => { calls += 1; return { ok: true }; };
  await withConfig({ heartbeatUrl: "", demoMode: false }, async () => assert.equal(await sendHeartbeat(fetcher), null));
  await withConfig({ heartbeatUrl: "https://hc.example/ping/x", demoMode: true }, async () => assert.equal(await sendHeartbeat(fetcher), null));
  assert.equal(calls, 0);
});

test("a successful ping is recorded", async () => {
  await withConfig({ heartbeatUrl: "https://hc.example/ping/secret", demoMode: false }, async () => {
    let seen;
    const result = await sendHeartbeat(async (url) => { seen = url; return { ok: true }; });
    assert.deepEqual(result, { ok: true });
    assert.equal(seen, "https://hc.example/ping/secret");
    assert.ok(heartbeatState.lastOk);
  });
});

test("failures never contain the URL", async () => {
  await withConfig({ heartbeatUrl: "https://hc.example/ping/secret", demoMode: false }, async () => {
    const refused = await sendHeartbeat(async () => { throw new Error("connect ECONNREFUSED https://hc.example/ping/secret"); });
    assert.deepEqual(refused, { ok: false, reason: "not reachable" });
    const http = await sendHeartbeat(async () => ({ ok: false, status: 502 }));
    assert.equal(http.reason, "HTTP 502");
    assert.ok(!JSON.stringify(heartbeatState).includes("secret"));
  });
});

test("target shows only the host, interval has a floor", () => {
  assert.equal(heartbeatTarget("https://hc-ping.com/abc-secret?x=1"), "hc-ping.com");
  assert.equal(heartbeatTarget("nonsense"), "invalid URL");
  assert.equal(heartbeatIntervalMs(60), 60000);
  assert.equal(heartbeatIntervalMs(1), 10000);
  assert.equal(heartbeatIntervalMs("abc"), 60000);
});
