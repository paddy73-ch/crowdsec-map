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

test("blocklist and community decisions are not active bans, and an own ban behind them is kept", async () => {
  const { normalizeActiveBans } = await import("../server/sources.js");
  const bans = normalizeActiveBans([
    { id: 1, origin: "lists", type: "ban", scope: "Ip", value: "203.0.113.5", duration: "20h", scenario: "firehol_botscout_7d" },
    { id: 2, origin: "CAPI", type: "ban", scope: "Ip", value: "203.0.113.6", duration: "20h", scenario: "http:scan" },
    { id: 3, origin: "crowdsec", type: "ban", scope: "Ip", value: "203.0.113.5", duration: "3h", scenario: "crowdsecurity/ssh-bf" },
    { id: 4, origin: "home-assistant", type: "ban", scope: "Ip", value: "203.0.113.7", duration: "1h", scenario: "ha-login" }
  ], { ownOnly: true });
  assert.deepEqual(bans.map((b) => [b.ip, b.origin]), [["203.0.113.5", "crowdsec"], ["203.0.113.7", "home-assistant"]]);
});

test("a ban without a time takes the time of the newest alert of its IP", async () => {
  const { fillBanTimesFromAlerts } = await import("../server/sources.js");
  const bans = fillBanTimesFromAlerts(
    [{ ip: "1.1.1.1", createdAt: "" }, { ip: "2.2.2.2", createdAt: "2026-01-01T00:00:00Z" }, { ip: "3.3.3.3", createdAt: "" }],
    [{ ip: "1.1.1.1", createdAt: "2026-12-24T10:00:00Z" }, { ip: "1.1.1.1", createdAt: "2026-12-24T11:00:00Z" }, { ip: "2.2.2.2", createdAt: "2026-12-24T12:00:00Z" }]
  );
  assert.equal(bans[0].createdAt, "2026-12-24T11:00:00Z");
  assert.equal(bans[1].createdAt, "2026-01-01T00:00:00Z");
  assert.equal(bans[2].createdAt, "");
});
