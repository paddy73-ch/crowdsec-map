import assert from "node:assert/strict";
import test from "node:test";
import { limitToRecent, recentHoursFromQuery } from "../server/recentAlerts.js";

const now = Date.parse("2026-12-30T12:00:00Z");
const payload = {
  totals: { alerts: 3 },
  alerts: [
    { id: "a", createdAt: "2026-12-30T11:00:00Z" },
    { id: "b", createdAt: "2026-12-28T11:00:00Z" },
    { id: "c", createdAt: "" }
  ]
};

test("recentHoursFromQuery accepts positive numbers only", () => {
  assert.equal(recentHoursFromQuery("24"), 24);
  assert.equal(recentHoursFromQuery(undefined), 0);
  assert.equal(recentHoursFromQuery("-1"), 0);
  assert.equal(recentHoursFromQuery("abc"), 0);
});

test("limitToRecent keeps recent alerts and the full totals", () => {
  const result = limitToRecent(payload, 24, now);
  assert.deepEqual(result.alerts.map((alert) => alert.id), ["a", "c"]);
  assert.equal(result.totals.alerts, 3);
  assert.equal(result.partial, true);
});

test("limitToRecent without hours returns the payload unchanged", () => {
  assert.equal(limitToRecent(payload, 0, now), payload);
});
