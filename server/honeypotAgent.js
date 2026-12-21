import { config } from "./config.js";
import { DOCKER_HINT, SOCKET_SETUP_HINT, isDockerUnavailable, runCscli } from "./actions.js";

// Honeypot agent check: the CrowdSec agent next to the honeypot is a machine on the LAPI.
// `cscli machines list` shows when it last reported (heartbeat or pushed alerts).
// Only used when HONEYPOT_MACHINE is set (machine name or IP address).

function timeOf(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) && time > 0 && !String(value).startsWith("0001") ? time : null;
}

// Never passes passwords or tokens on: only name, address, validation and last contact.
export function normalizeMachines(payload) {
  return (Array.isArray(payload) ? payload : []).filter((item) => item && (item.machineId || item.machine_id || item.name)).map((item) => {
    const times = [timeOf(item.last_heartbeat), timeOf(item.last_push), timeOf(item.lastHeartbeat), timeOf(item.lastPush)].filter((time) => time !== null);
    return {
      name: String(item.machineId || item.machine_id || item.name),
      ip: String(item.ipAddress || item.ip_address || item.ip || ""),
      validated: item.isValidated !== false && item.is_validated !== false,
      lastContact: times.length ? Math.max(...times) : null
    };
  });
}

export function findHoneypotMachines(machines, wanted) {
  const names = wanted.map((item) => item.toLowerCase());
  return machines.filter((machine) => names.includes(machine.name.toLowerCase()) || (machine.ip && names.includes(machine.ip.toLowerCase())));
}

export function evaluateHoneypotAgent(machines, wanted, staleMinutes, now = Date.now()) {
  const found = findHoneypotMachines(machines, wanted);
  const label = wanted.join(", ");
  if (found.length === 0) {
    return { status: "warn", detail: `No machine "${label}" is registered on the LAPI, so the honeypot cannot report. Register the agent (cscli machines add or the agent's enrol/login) and check HONEYPOT_MACHINE (cscli machines list).` };
  }
  const newest = found.filter((machine) => machine.lastContact !== null).sort((left, right) => right.lastContact - left.lastContact)[0];
  const pending = found.filter((machine) => !machine.validated);
  if (!newest) {
    return { status: "warn", detail: `Machine ${found.map((machine) => machine.name).join(", ")} is registered but has never contacted the LAPI. Check that the agent runs on the honeypot and can reach LAPI port 8080.` };
  }
  const ageMinutes = Math.max(0, Math.round((now - newest.lastContact) / 60000));
  if (staleMinutes > 0 && ageMinutes > staleMinutes) {
    return { status: "warn", detail: `Honeypot agent "${newest.name}" last reported ${ageMinutes} min ago (limit ${staleMinutes} min). Check the agent on the honeypot (systemctl status crowdsec) and its firewall to the LAPI.` };
  }
  if (pending.length) {
    return { status: "warn", detail: `Honeypot agent "${pending[0].name}" reported ${ageMinutes} min ago but is not validated yet (cscli machines validate).` };
  }
  return { status: "ok", detail: `Honeypot agent "${newest.name}" reported ${ageMinutes} min ago.` };
}

export async function checkHoneypotAgent() {
  const wanted = config.honeypotMachine;
  if (!wanted || wanted.length === 0) return null; // no honeypot agent configured: no line in the report
  if (config.demoMode) return { status: "info", detail: "Demo mode." };
  if (!config.crowdsecContainer) return { status: "info", detail: `The agent status needs cscli. ${SOCKET_SETUP_HINT}` };
  let parsed;
  try {
    const { stdout } = await runCscli(["machines", "list", "-o", "json"]);
    parsed = JSON.parse(stdout || "[]");
  } catch (error) {
    if (isDockerUnavailable(error)) return { status: "info", detail: DOCKER_HINT };
    const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").slice(-1)[0];
    return { status: "warn", detail: `cscli failed: ${detail}` };
  }
  return evaluateHoneypotAgent(normalizeMachines(parsed), wanted, config.honeypotStaleMinutes);
}
