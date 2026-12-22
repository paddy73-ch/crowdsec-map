import test from "node:test";
import assert from "node:assert/strict";
import { applyHoneypotMode, withoutHoneypotAlerts } from "../src/lib/honeypotMode.js";

const alerts = [
  { id: 1, ip: "1.1.1.1", origin: "crowdsec", country: "DE", scenario: "ssh-bf", decisionType: "ban" },
  { id: 2, ip: "2.2.2.2", origin: "honeypot", country: "CN", scenario: "cowrie", decisionType: "ban" }
];

test("honeypot level show keeps everything", () => {
  const { listAttacks, mapAttacks } = applyHoneypotMode(alerts, "show");
  assert.equal(listAttacks.length, 2);
  assert.equal(mapAttacks.length, 2);
});

test("honeypot level list hides the list but keeps the map", () => {
  const { listAttacks, mapAttacks } = applyHoneypotMode(alerts, "list");
  assert.deepEqual(listAttacks.map((a) => a.id), [1]);
  assert.equal(mapAttacks.length, 2);
});

test("honeypot level nomap keeps the list but hides the map dots", () => {
  const { listAttacks, mapAttacks } = applyHoneypotMode(alerts, "nomap");
  assert.equal(listAttacks.length, 2);
  assert.deepEqual(mapAttacks.map((a) => a.id), [1]);
});

test("honeypot level all hides list and map", () => {
  const { listAttacks, mapAttacks } = applyHoneypotMode(alerts, "all");
  assert.deepEqual(listAttacks.map((a) => a.id), [1]);
  assert.deepEqual(mapAttacks.map((a) => a.id), [1]);
});

test("withoutHoneypotAlerts recomputes totals", () => {
  const data = withoutHoneypotAlerts({ alerts, activeBans: [{ ip: "2.2.2.2", origin: "honeypot" }], totals: {} });
  assert.equal(data.totals.alerts, 1);
  assert.equal(data.totals.countries, 1);
  assert.equal(data.totals.activeBans, 0);
});
