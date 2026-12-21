import assert from "node:assert/strict";
import test from "node:test";
import { cacheKey, createReadCache } from "../server/readCache.js";

test("caches a value until the TTL expires", async () => {
  let time = 0;
  const cache = createReadCache({ now: () => time });
  let calls = 0;
  const produce = async () => ++calls;
  assert.equal(await cache.cachedGet("a", 10, produce), 1);
  assert.equal(await cache.cachedGet("a", 10, produce), 1);
  time = 10001;
  assert.equal(await cache.cachedGet("a", 10, produce), 2);
});

test("shares one pending producer call", async () => {
  const cache = createReadCache();
  let calls = 0;
  const produce = async () => { calls += 1; return "x"; };
  await Promise.all([cache.cachedGet("a", 10, produce), cache.cachedGet("a", 10, produce)]);
  assert.equal(calls, 1);
});

test("stays within the entry limit and drops the oldest", async () => {
  const cache = createReadCache({ maxEntries: 3 });
  for (let i = 0; i < 10; i += 1) await cache.cachedGet(`k${i}`, 60, async () => i);
  assert.equal(cache.size(), 3);
  let calls = 0;
  await cache.cachedGet("k0", 60, async () => ++calls);
  assert.equal(calls, 1);
});

test("clear drops cached values and a running producer's result", async () => {
  const cache = createReadCache();
  let release;
  const slow = cache.cachedGet("a", 60, () => new Promise((resolve) => { release = () => resolve("old"); }));
  await Promise.resolve();
  cache.clear();
  release();
  await slow;
  assert.equal(cache.size(), 0);
  assert.equal(await cache.cachedGet("a", 60, async () => "new"), "new");
});

test("errors are not cached", async () => {
  const cache = createReadCache();
  await assert.rejects(cache.cachedGet("a", 60, async () => { throw new Error("boom"); }), /boom/);
  assert.equal(await cache.cachedGet("a", 60, async () => "ok"), "ok");
});

test("cacheKey ignores unknown parameters", () => {
  const a = cacheKey({ path: "/api/decisions", query: { search: "1.2.3.4", junk: "x1" } }, ["search", "limit"]);
  const b = cacheKey({ path: "/api/decisions", query: { search: "1.2.3.4", junk: "x2" } }, ["search", "limit"]);
  assert.equal(a, b);
  assert.notEqual(a, cacheKey({ path: "/api/decisions", query: { search: "5.6.7.8" } }, ["search", "limit"]));
});
