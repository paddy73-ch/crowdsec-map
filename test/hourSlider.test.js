import test from "node:test";
import assert from "node:assert/strict";
import { alertSpanHours, ageLimitMs } from "../src/lib/ageFilter.js";

const HOUR = 3600000;
const base = { query: "", country: "all", scenario: "all", origin: "all" };
const count = (attacks, filters) => { const limit = ageLimitMs({ ...filters }); return attacks.filter((item) => !limit || Date.now() - new Date(item.createdAt).getTime() <= limit).length; };
const at = (hoursAgo) => ({ ip: "192.0.2.1", createdAt: new Date(Date.now() - hoursAgo * HOUR).toISOString() });

test("hour slider narrows 24 hours and all alerts, null leaves the choice as is", () => {
  const attacks = [at(1), at(5), at(23), at(30), at(100)];
  assert.equal(count(attacks, { ...base, age: "24h", hours: null }), 3);
  assert.equal(count(attacks, { ...base, age: "24h", hours: 6 }), 2);
  assert.equal(count(attacks, { ...base, age: "all", hours: null }), 5);
  assert.equal(count(attacks, { ...base, age: "all", hours: 48 }), 4);
  assert.equal(count([at(0.5), at(3)], { ...base, age: "1h", hours: 6 }), 1);
});

test("alertSpanHours reaches back to the oldest alert, at least one hour", () => {
  assert.equal(alertSpanHours([]), 1);
  assert.equal(alertSpanHours([at(0.2), at(167.5)]), 168);
});
