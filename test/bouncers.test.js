import assert from "node:assert/strict";
import { test } from "node:test";
import { findOwnLeftovers, normalizeBouncers } from "../server/bouncers.js";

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

test("findOwnEntry finds our entry by key hash or by a fresh pull, otherwise none", async () => {
  const { createHash } = await import("node:crypto");
  const { findOwnEntry } = await import("../server/bouncers.js");
  const hash = (key) => createHash("sha256").update(key).digest("hex");
  const byHash = [{ name: "crowdsec-map@1.1.1.1", api_key: hash("old") }, { name: "crowdsec-map@2.2.2.2", api_key: hash("mine") }];
  assert.equal(findOwnEntry(byHash, "mine", now).name, "crowdsec-map@2.2.2.2");
  const byPull = [
    { name: "crowdsec-map@1.1.1.1", last_pull: "2026-12-10T00:00:00Z" },
    { name: "crowdsec-map@2.2.2.2", last_pull: "2026-12-17T11:59:40Z" },
    { name: "firewall", last_pull: "2026-12-17T11:59:55Z" }
  ];
  assert.equal(findOwnEntry(byPull, "mine", now).name, "crowdsec-map@2.2.2.2");
  assert.equal(findOwnEntry(byPull.slice(0, 1), "mine", now), null);
  assert.equal(findOwnEntry(byPull, "", now), null);
});

test("findOwnLeftovers deletes only old crowdsec-map@<ip> entries and never our own", () => {
  const list = [
    { name: "crowdsec-map@172.20.0.5", last_pull: "2026-12-17T11:59:40Z" },
    { name: "crowdsec-map@172.20.0.2", last_pull: "2026-12-10T00:00:00Z" },
    { name: "crowdsec-map@172.20.0.3", last_pull: null },
    { name: "crowdsec-map@172.20.0.4", last_pull: "2026-12-17T11:59:00Z" },
    { name: "crowdsec-map", last_pull: "2026-12-10T00:00:00Z" },
    { name: "crowdsec-map-other@1.2.3.4", last_pull: null },
    { name: "firewall", last_pull: "2026-12-10T00:00:00Z" },
    { name: "crowdsec-map@1.1.1.1;rm", last_pull: null }
  ];
  assert.deepEqual(findOwnLeftovers(list, list[0], now).sort(), ["crowdsec-map@172.20.0.2", "crowdsec-map@172.20.0.3"]);
  assert.deepEqual(findOwnLeftovers(list, null, now), []);
});

test("startBouncerCleanup runs at startup and again later", async () => {
  const { startBouncerCleanup } = await import("../server/bouncers.js");
  let runs = 0;
  const stop = startBouncerCleanup(async () => { runs += 1; return { removed: [], reason: "disabled" }; }, { log() {}, warn() {} });
  await new Promise((resolve) => setTimeout(resolve, 50));
  stop();
  assert.equal(runs, 1);
});

test("normalizeBouncers marks older own entries as old and keeps the newest pulling one", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const list = normalizeBouncers([
    { name: "crowdsec-map@172.20.0.2", last_pull: "2026-12-22T09:00:00Z" },
    { name: "crowdsec-map@172.20.0.5", last_pull: "2026-12-22T11:59:00Z" },
    { name: "fw", last_pull: "2026-12-22T09:00:00Z" }
  ], 10, now);
  assert.deepEqual(list.map((item) => [item.name, item.old]), [["crowdsec-map@172.20.0.2", true], ["crowdsec-map@172.20.0.5", false], ["fw", false]]);
});
