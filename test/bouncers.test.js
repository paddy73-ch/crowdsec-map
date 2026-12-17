import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeBouncers } from "../server/bouncers.js";

const now = Date.parse("2026-12-17T12:00:00Z");

test("normalizeBouncers flags stale, never-pulled and revoked bouncers", () => {
  const result = normalizeBouncers([
    { name: "fw", type: "crowdsec-firewall-bouncer", version: "v0.0.31", ip_address: "10.0.0.1", last_pull: "2026-12-17T11:59:50Z", api_key: "secret" },
    { name: "nginx", last_pull: "2026-12-17T11:00:00Z" },
    { name: "new", last_pull: null },
    { name: "zero", last_pull: "0001-01-01T00:00:00Z" },
    { name: "old", revoked: true, last_pull: "2026-12-17T11:59:00Z" }
  ], 10, now);
  const byName = Object.fromEntries(result.map((item) => [item.name, item]));
  assert.equal(byName.fw.status, "ok");
  assert.equal(byName.fw.ageSeconds, 10);
  assert.equal(byName.nginx.status, "stale");
  assert.equal(byName.new.status, "never");
  assert.equal(byName.zero.status, "never");
  assert.equal(byName.old.status, "revoked");
  assert.ok(!JSON.stringify(result).includes("secret"));
});

test("normalizeBouncers never reports stale when the warning is off", () => {
  const [item] = normalizeBouncers([{ name: "x", last_pull: "2020-01-01T00:00:00Z" }], 0, now);
  assert.equal(item.status, "ok");
});

test("normalizeBouncers tolerates garbage", () => {
  assert.deepEqual(normalizeBouncers(null, 10), []);
  assert.deepEqual(normalizeBouncers([null, {}], 10), []);
});

test("normalizeBouncers does not flag crowdsec-map's own entries as stale", () => {
  const result = normalizeBouncers([
    { name: "crowdsec-map", last_pull: "2026-12-10T11:00:00Z" },
    { name: "crowdsec-map@172.20.0.2", last_pull: null },
    { name: "crowdsec-map-other", last_pull: "2026-12-10T11:00:00Z" },
    { name: "crowdsec-map@172.20.0.9", revoked: true, last_pull: null }
  ], 10, now);
  const byName = Object.fromEntries(result.map((item) => [item.name, item]));
  assert.equal(byName["crowdsec-map"].status, "idle");
  assert.equal(byName["crowdsec-map@172.20.0.2"].status, "idle");
  assert.equal(byName["crowdsec-map-other"].status, "stale");
  assert.equal(byName["crowdsec-map@172.20.0.9"].status, "revoked");
});
