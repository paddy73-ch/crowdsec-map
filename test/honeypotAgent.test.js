import assert from "node:assert/strict";
import { test } from "node:test";
import { checkHoneypotAgent, evaluateHoneypotAgent, normalizeMachines } from "../server/honeypotAgent.js";
import { runDiagnostics } from "../server/diagnostics.js";
import { config } from "../server/config.js";

const now = Date.parse("2026-12-22T10:00:00Z");
const machines = normalizeMachines([
  { machineId: "honeypot", ipAddress: "192.168.192.120", isValidated: true, last_heartbeat: "2026-12-22T09:55:00Z", last_push: "2026-12-22T08:00:00Z", password: "secret" },
  { machineId: "old", ipAddress: "10.0.0.9", isValidated: true, last_heartbeat: "2026-12-22T07:00:00Z" },
  { machineId: "new", ipAddress: "10.0.0.8", isValidated: false, last_heartbeat: "2026-12-22T09:59:00Z" },
  { machineId: "never", ipAddress: "10.0.0.7", isValidated: true, last_heartbeat: "0001-01-01T00:00:00Z" }
]);

test("normalizeMachines keeps only name, ip, validation and last contact", () => {
  assert.deepEqual(Object.keys(machines[0]).sort(), ["ip", "lastContact", "name", "validated"]);
  assert.equal(machines[0].lastContact, Date.parse("2026-12-22T09:55:00Z"));
});

test("recent agent is ok, matched by name or IP", () => {
  assert.equal(evaluateHoneypotAgent(machines, ["honeypot"], 30, now).status, "ok");
  assert.equal(evaluateHoneypotAgent(machines, ["192.168.192.120"], 30, now).status, "ok");
});

test("stale, unknown, never contacted and unvalidated agents warn", () => {
  assert.match(evaluateHoneypotAgent(machines, ["old"], 30, now).detail, /180 min ago/);
  assert.match(evaluateHoneypotAgent(machines, ["missing"], 30, now).detail, /No machine/);
  assert.match(evaluateHoneypotAgent(machines, ["never"], 30, now).detail, /never contacted/);
  assert.match(evaluateHoneypotAgent(machines, ["new"], 30, now).detail, /not validated/);
});

test("check is skipped without HONEYPOT_MACHINE and left out of the report", async () => {
  const saved = config.honeypotMachine;
  config.honeypotMachine = [];
  try {
    assert.equal(await checkHoneypotAgent(), null);
    const result = await runDiagnostics([{ id: "honeypot", label: "H", run: checkHoneypotAgent }, { id: "a", label: "A", run: async () => ({ status: "ok", detail: "x" }) }]);
    assert.deepEqual(result.checks.map((check) => check.id), ["a"]);
  } finally {
    config.honeypotMachine = saved;
  }
});
