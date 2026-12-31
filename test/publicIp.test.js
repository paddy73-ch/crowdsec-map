import assert from "node:assert/strict";
import test from "node:test";
import { config } from "../server/config.js";
import { peekPublicTargetIp, readPublicTargetIp } from "../server/publicIp.js";

test("the dashboard lookup answers at once while the address is fetched in the background", async () => {
  config.publicTargetIp = "";
  config.publicTargetIpAuto = true;
  let calls = 0;
  globalThis.fetch = () => {
    calls += 1;
    return new Promise((resolve) => setTimeout(() => resolve({ ok: true, text: async () => "203.0.113.9\n" }), 80));
  };

  const started = Date.now();
  const first = peekPublicTargetIp();
  assert.ok(Date.now() - started < 40, "peek must not wait for the lookup");
  assert.equal(first.ip, "");
  assert.equal(first.source, "pending");

  // A second dashboard build while the lookup runs does not start another one.
  peekPublicTargetIp();
  assert.equal(calls, 1);

  const strict = await readPublicTargetIp();
  assert.equal(strict.ip, "203.0.113.9");
  assert.equal(peekPublicTargetIp().ip, "203.0.113.9");
  assert.equal(calls, 1);
});

test("a fixed address is returned as it is", () => {
  config.publicTargetIp = "198.51.100.7";
  assert.deepEqual(peekPublicTargetIp(), { ip: "198.51.100.7", source: "env", warning: "" });
});
