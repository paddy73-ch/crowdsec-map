import assert from "node:assert/strict";
import { test } from "node:test";
import { foreignPruneMessage, isProblemBouncer, normalizeBouncers, parseAppsecMetrics, planPrune, refreshOwnBouncerVersion } from "../server/bouncers.js";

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

test("normalizeBouncers treats a never-pulled AppSec key as neutral, but not one that stopped pulling", () => {
  const items = [
    { name: "zoraxy-appsec", last_pull: null },
    { name: "Zoraxy-AppSec-2", last_pull: "0001-01-01T00:00:00Z" },
    { name: "openresty-appsec", last_pull: "2026-12-17T11:00:00Z" },
    { name: "plain", last_pull: null }
  ];
  const byName = Object.fromEntries(normalizeBouncers(items, 10, now, ["appsec"]).map((item) => [item.name, item]));
  assert.equal(byName["zoraxy-appsec"].status, "appsec");
  assert.equal(byName["Zoraxy-AppSec-2"].status, "appsec");
  assert.equal(byName["openresty-appsec"].status, "stale");
  assert.equal(byName.plain.status, "never");
  assert.equal(isProblemBouncer(byName["zoraxy-appsec"]), false);
  assert.equal(isProblemBouncer(byName.plain), true);
  const off = normalizeBouncers(items, 10, now, []);
  assert.equal(off.find((item) => item.name === "zoraxy-appsec").status, "never");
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

test("planPrune lists exactly what cscli bouncers prune -d 2m would remove and marks own leftovers", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const ago = (seconds) => new Date(now - seconds * 1000).toISOString();
  const ours = { name: "crowdsec-map@172.20.0.5", last_pull: ago(10) };
  const old = { name: "crowdsec-map@172.20.0.2", last_pull: ago(9000) };
  const fw = { name: "fw", last_pull: ago(5) };
  const plan = planPrune([old, ours, fw], ours, now);
  assert.deepEqual(plan.entries.map((entry) => [entry.name, entry.own]), [["crowdsec-map@172.20.0.2", true]]);
  assert.equal(plan.hasOwn, true);
  const slow = planPrune([old, ours, fw, { name: "ha", last_pull: ago(300) }], ours, now);
  assert.deepEqual(slow.entries.map((entry) => [entry.name, entry.own]), [["crowdsec-map@172.20.0.2", true], ["ha", false]]);
  assert.equal(planPrune([ours, fw], ours, now).hasOwn, false);
  assert.equal(planPrune([old], null, now).hasOwn, false);
});


test("refreshOwnBouncerVersion retries until the LAPI answers", async () => {
  let calls = 0;
  const touch = async () => { calls += 1; if (calls < 3) throw new Error("ECONNREFUSED"); return { status: 200 }; };
  const waits = [];
  const done = await refreshOwnBouncerVersion([0, 5, 10, 20], touch, async (ms) => { waits.push(ms); }, async () => "key");
  assert.equal(done, true);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [5, 10]);
});

test("refreshOwnBouncerVersion gives up without a key or LAPI", async () => {
  assert.equal(await refreshOwnBouncerVersion([0, 1], async () => ({ status: 200 }), async () => {}, async () => ""), false);
  assert.equal(await refreshOwnBouncerVersion([0, 1], async () => ({ status: 503 }), async () => {}, async () => "key"), false);
});

test("parseAppsecMetrics: green with requests, orange without, tolerant of other shapes", () => {
  // The key cscli uses (metric store name "appsec-engine"), engine name as the next level.
  const real = parseAppsecMetrics({ "appsec-engine": { "0.0.0.0:7422/": { processed: 7, blocked: 1, challenge_requested: 0 } } });
  assert.equal(real.state, "ok");
  assert.equal(real.processed, 7);
  assert.equal(real.blocked, 1);
  const ok = parseAppsecMetrics({ appsec_engine: { "10.0.0.1:7422/": { processed: 40, blocked: 3 }, other: { processed: 2, blocked: 0 } } });
  assert.equal(ok.state, "ok");
  assert.equal(ok.processed, 42);
  assert.equal(ok.blocked, 3);
  assert.equal(parseAppsecMetrics({ appsec_engine: { x: { processed: 0, blocked: 0 } } }).state, "warn");
  assert.equal(parseAppsecMetrics({}).state, "warn");
  assert.equal(parseAppsecMetrics(null).state, "warn");
});

test("normalizeBouncers keeps the own entry that pulled last and flags older crowdsec-map@<ip> entries as leftovers", () => {
  const result = normalizeBouncers([
    { name: "crowdsec-map@172.20.0.5", last_pull: "2026-12-17T11:40:00Z" },
    { name: "crowdsec-map@172.20.0.4", last_pull: "2026-12-17T11:59:50Z" },
    { name: "fw", last_pull: "2026-12-17T11:59:50Z" }
  ], 10, now);
  const byName = Object.fromEntries(result.map((item) => [item.name, item]));
  assert.equal(byName["crowdsec-map@172.20.0.4"].leftover, undefined);
  assert.equal(byName["crowdsec-map@172.20.0.4"].status, "idle");
  assert.equal(byName["crowdsec-map@172.20.0.5"].leftover, true);
  assert.equal(byName.fw.leftover, undefined);
  const [single] = normalizeBouncers([{ name: "crowdsec-map", last_pull: "2026-12-17T11:59:50Z" }], 10, now);
  assert.equal(single.leftover, undefined);
test("planPrune lists a never-pulled AppSec key as foreign, so the cleanup refuses to run", () => {
  const old = { name: "crowdsec-map@172.20.0.5", last_pull: "2026-12-17T11:40:00Z" };
  const ours = { name: "crowdsec-map@172.20.0.4", last_pull: "2026-12-17T11:59:50Z" };
  const appsec = { name: "zoraxy-appsec", last_pull: null, created_at: "2026-12-01T00:00:00Z" };
  const plan = planPrune([old, ours, appsec], ours, now);
  assert.deepEqual(plan.entries.filter((entry) => !entry.own).map((entry) => entry.name), ["zoraxy-appsec"]);
  assert.match(foreignPruneMessage(["zoraxy-appsec"]), /would also delete zoraxy-appsec/);
});
