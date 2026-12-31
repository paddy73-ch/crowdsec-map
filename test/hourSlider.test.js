import test from "node:test";
import assert from "node:assert/strict";
import { ageLimitMs, MAX_SLIDER_HOURS, parseStoredAge } from "../src/lib/ageFilter.js";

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

test("the last time range is restored, 24 hours when nothing usable is stored", () => {
  assert.deepEqual(parseStoredAge(null), { age: "24h", hours: null });
  assert.deepEqual(parseStoredAge("not json"), { age: "24h", hours: null });
  assert.deepEqual(parseStoredAge('{"age":"all","hours":null}'), { age: "all", hours: null });
  assert.deepEqual(parseStoredAge('{"age":"hours","hours":6}'), { age: "hours", hours: 6 });
  assert.deepEqual(parseStoredAge('{"age":"hours","hours":99}'), { age: "24h", hours: null });
  assert.deepEqual(parseStoredAge('{"age":"yesterday"}'), { age: "24h", hours: null });
});
