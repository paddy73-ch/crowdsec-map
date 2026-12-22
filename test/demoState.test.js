import assert from "node:assert/strict";
import { test } from "node:test";
import { demoAllowlists, excludedDemoIps, readDemoState, sanitizeDemoState, simulateDemoAction } from "../server/demoState.js";

const request = (header) => ({ get: (name) => (name === "x-demo-state" ? header : undefined) });

test("readDemoState ignores missing, oversized and broken headers", () => {
  const empty = { unbanned: [], allow: [], removed: [] };
  assert.deepEqual(readDemoState(request(undefined)), empty);
  assert.deepEqual(readDemoState(request("{not json")), empty);
  assert.deepEqual(readDemoState(request(`{"unbanned":["${"1".repeat(5000)}"]}`)), empty);
});

test("sanitizeDemoState keeps only valid IPs and allowlist values", () => {
  const state = sanitizeDemoState({
    unbanned: ["203.0.113.5", "not-an-ip", "1.2.3.4; rm -rf /"],
    removed: ["198.51.100.0/24", "bad"],
    allow: [{ value: "203.0.113.9", expiration: "2099-01-01T00:00:00Z" }, { value: "x" }]
  });
  assert.deepEqual(state.unbanned, ["203.0.113.5"]);
  assert.deepEqual(state.removed, ["198.51.100.0/24"]);
  assert.equal(state.allow.length, 1);
  assert.deepEqual([...excludedDemoIps(state)].sort(), ["203.0.113.5", "203.0.113.9"]);
});

test("demoAllowlists merges the example entries with this visitor's changes", () => {
  const now = Date.parse("2026-12-22T10:00:00Z");
  const base = demoAllowlists(sanitizeDemoState({}), now);
  assert.equal(base.lists[0].items.length, 3);
  const changed = demoAllowlists(sanitizeDemoState({
    removed: ["192.0.2.10"],
    allow: [{ value: "203.0.113.50", expiration: "2026-12-22T11:00:00Z" }, { value: "203.0.113.51", expiration: "2026-12-22T09:00:00Z" }]
  }), now);
  const values = changed.lists[0].items.map((item) => item.value);
  assert.deepEqual(values.sort(), ["198.51.100.0/24", "203.0.113.25", "203.0.113.50"]);
  assert.equal(changed.total, 3);
});

test("simulateDemoAction validates input and executes nothing", () => {
  assert.equal(simulateDemoAction("delete-decision", { ip: "203.0.113.5" }).ip, "203.0.113.5");
  assert.equal(simulateDemoAction("allowlist", { ip: "203.0.113.5", duration: "1h" }).expiration, "1h");
  assert.equal(simulateDemoAction("allowlist-remove", { value: "198.51.100.0/24" }).value, "198.51.100.0/24");
  assert.throws(() => simulateDemoAction("delete-decision", { ip: "--help" }), (error) => error.status === 400);
  assert.throws(() => simulateDemoAction("allowlist", { ip: "203.0.113.5", duration: "9y" }), (error) => error.status === 400);
});

test("simulateDemoAction validates a simulated ban", async () => {
  const { simulateDemoAction } = await import("../server/demoState.js");
  assert.deepEqual(simulateDemoAction("ban", { ip: "203.0.113.7", duration: "1h" }), { ip: "203.0.113.7", duration: "1h", message: "" });
  assert.throws(() => simulateDemoAction("ban", { ip: "203.0.113.7", duration: "forever" }), (error) => error.status === 400);
  assert.throws(() => simulateDemoAction("ban", { ip: "nope", duration: "1h" }), (error) => error.status === 400);
});
