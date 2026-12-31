import test from "node:test";
import assert from "node:assert/strict";
import { ageLimitMs, MAX_SLIDER_HOURS } from "../src/lib/ageFilter.js";

test("fixed choices keep their limits, all has none", () => {
  assert.equal(ageLimitMs({ age: "15m" }), 900000);
  assert.equal(ageLimitMs({ age: "1h" }), 3600000);
  assert.equal(ageLimitMs({ age: "24h" }), 86400000);
  assert.equal(ageLimitMs({ age: "all" }), 0);
});

test("hour slider gives whole hours between 1 and 48", () => {
  assert.equal(MAX_SLIDER_HOURS, 48);
  assert.equal(ageLimitMs({ age: "hours", hours: 6 }), 6 * 3600000);
  assert.equal(ageLimitMs({ age: "hours", hours: 0 }), 3600000);
  assert.equal(ageLimitMs({ age: "hours", hours: 500 }), 48 * 3600000);
});
