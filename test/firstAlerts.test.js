import assert from "node:assert/strict";
import test from "node:test";
import { limitToOrigin } from "../server/firstAlerts.js";

const payload = {
  totals: { alerts: 4 },
  alerts: [
    { id: "a", origin: "crowdsec" },
    { id: "b", origin: "honeypot" },
    { id: "c", origin: "CrowdSec" },
    { id: "d", origin: "" }
  ]
};

test("limitToOrigin keeps only that origin and the full totals", () => {
  const result = limitToOrigin(payload, "crowdsec");
  assert.deepEqual(result.alerts.map((alert) => alert.id), ["a", "c"]);
  assert.equal(result.totals.alerts, 4);
  assert.equal(result.partial, true);
});

test("limitToOrigin without origin returns the payload unchanged", () => {
  assert.equal(limitToOrigin(payload, ""), payload);
});
