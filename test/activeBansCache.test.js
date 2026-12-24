import test from "node:test";
import assert from "node:assert/strict";
import { readActiveBans, invalidateDecisionCache, resetActiveBansCacheForTesting } from "../server/sources.js";

test("active bans are read once for callers that arrive together and within the cache time", async () => {
  resetActiveBansCacheForTesting();
  let calls = 0;
  const fetcher = async () => { calls += 1; return [{ ip: "1.2.3.4" }]; };

  const [first, second] = await Promise.all([readActiveBans(fetcher), readActiveBans(fetcher)]);
  assert.equal(calls, 1);
  assert.deepEqual(first, second);

  await readActiveBans(fetcher);
  assert.equal(calls, 1);
  resetActiveBansCacheForTesting();
});

test("changing decisions clears the cached active bans, and a failure is not cached", async () => {
  resetActiveBansCacheForTesting();
  let calls = 0;
  const fetcher = async () => { calls += 1; return []; };
  await readActiveBans(fetcher);
  invalidateDecisionCache();
  await readActiveBans(fetcher);
  assert.equal(calls, 2);

  resetActiveBansCacheForTesting();
  await assert.rejects(readActiveBans(async () => { throw new Error("down"); }), /down/);
  assert.equal(await readActiveBans(async () => ["ok"]).then((v) => v[0]), "ok");
  resetActiveBansCacheForTesting();
});

test("bouncer API decisions become one ban per IP", async () => {
  const { normalizeActiveBans } = await import("../server/sources.js");
  const bans = normalizeActiveBans([
    { id: 1, origin: "crowdsec", type: "ban", scope: "Ip", value: "203.0.113.5", duration: "3h59m", scenario: "crowdsecurity/ssh-bf", simulated: false },
    { id: 2, origin: "cscli", type: "ban", scope: "Ip", value: "203.0.113.5", duration: "1h", scenario: "manual", simulated: false },
    { id: 3, origin: "crowdsec", type: "ban", scope: "Ip", value: "203.0.113.9", duration: "2h", scenario: "http-probing", simulated: true }
  ]);
  assert.equal(bans.length, 1);
  assert.equal(bans[0].ip, "203.0.113.5");
  assert.equal(bans[0].scenario, "ssh-bf");
  assert.equal(bans[0].decisions.length, 2);
});
