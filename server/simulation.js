import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { config } from "./config.js";
import { demoSimulation } from "./demoData.js";
import { DOCKER_HINT, SOCKET_SETUP_HINT, actionError, assertActionsAvailable, cscliError, isDockerUnavailable, runCscli } from "./actions.js";

const execFileAsync = promisify(execFile);

// Scenarios in simulation mode: CrowdSec still detects the attack and raises the alert,
// but the decision is marked "simulated" and bouncers do not block. Useful to try a new scenario.
//
// Checked against CrowdSec v1.8.2 (cmd/crowdsec-cli/clisimulation, pkg/csconfig/simulation.go):
// - `cscli simulation status` prints text only (no JSON): "global simulation: enabled|disabled",
//   then "Scenarios in simulation mode:" (global off) or "Scenarios not in simulation mode:"
//   (global on), one "  - <name>" per line.
// - `cscli simulation enable <scenario>` puts a scenario in simulation, `disable <scenario>` back to
//   normal (with global simulation off). Both write simulation.yaml.
// - The running CrowdSec reads that file only when it starts or reloads. cscli itself says
//   "Run 'sudo systemctl reload crowdsec' ..." (native) or "restart the container" (Docker).
//   The map therefore never claims the change is active: it compares the file's change time with
//   the container start and says "restart needed" when the file is newer.
// - The map does not restart CrowdSec. Global simulation is only shown, never switched here.

const SCENARIO_NAME = /^[A-Za-z0-9][A-Za-z0-9_.\-/]{0,99}$/;
const DEFAULT_FILE = "/etc/crowdsec/simulation.yaml";

// Text of `cscli simulation status` to { global, scenarios }.
// scenarios = the listed names; with global simulation on they are the ones NOT simulated.
export function parseSimulationStatus(text) {
  const lines = String(text || "").split("\n").map((line) => line.trimEnd());
  const global = lines.some((line) => /^global simulation:\s*enabled/i.test(line.trim()));
  const known = lines.some((line) => /^global simulation:\s*(enabled|disabled)/i.test(line.trim()));
  const scenarios = [];
  let listing = false;
  for (const line of lines) {
    if (/^scenarios (not )?in simulation mode:/i.test(line.trim())) { listing = true; continue; }
    if (!listing) continue;
    const match = line.match(/^\s*-\s+(\S+)\s*$/);
    if (match) scenarios.push(match[1]);
    else if (line.trim()) listing = false;
  }
  return { known, global, scenarios: [...new Set(scenarios)].sort() };
}

export function validateScenarioName(value) {
  const name = String(value || "").trim();
  if (!SCENARIO_NAME.test(name) || name.includes("..")) throw actionError("A scenario name like crowdsecurity/ssh-bf is required");
  return name;
}

async function dockerInspectStart() {
  const { stdout } = await execFileAsync("docker", ["inspect", "-f", "{{.State.StartedAt}}", config.crowdsecContainer], { timeout: 6000 });
  const time = Date.parse(stdout.trim());
  return Number.isFinite(time) ? time : null;
}

async function simulationFileChangedAt() {
  let file = DEFAULT_FILE;
  try {
    const { stdout } = await runCscli(["config", "show", "--key", "Config.ConfigPaths.SimulationFilePath", "-o", "raw"]);
    const value = stdout.trim().split("\n").pop();
    if (value.startsWith("/")) file = value;
  } catch {
    // keep the default path
  }
  const { stdout } = await execFileAsync("docker", ["exec", config.crowdsecContainer, "stat", "-c", "%Y", file], { timeout: 6000 });
  const seconds = Number(stdout.trim());
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
}

// True when simulation.yaml changed after CrowdSec started: the running CrowdSec has not loaded it.
// null when it cannot be told (no file yet, no access).
export async function readRestartPending(deps = {}) {
  try {
    const [started, changed] = await Promise.all([(deps.startedAt || dockerInspectStart)(), (deps.fileChangedAt || simulationFileChangedAt)()]);
    if (started === null || changed === null) return null;
    return changed > started;
  } catch {
    return null;
  }
}

async function installedScenarios() {
  try {
    const { stdout } = await runCscli(["hub", "list", "-o", "json"]);
    const parsed = JSON.parse(stdout.slice(stdout.indexOf("{")));
    return (Array.isArray(parsed.scenarios) ? parsed.scenarios : []).map((item) => String(item.name || "")).filter(Boolean).sort();
  } catch {
    return [];
  }
}

export async function readSimulation() {
  const base = { available: false, global: false, scenarios: [], installed: [], restartPending: null, canChange: false };
  if (config.demoMode) return { ...base, available: true, demoMode: true, ...demoSimulation() };
  if (!config.crowdsecContainer) return { ...base, warning: `Scenario simulation is not read. ${SOCKET_SETUP_HINT}` };
  try {
    const { stdout } = await runCscli(["simulation", "status"]);
    const status = parseSimulationStatus(stdout);
    if (!status.known) return { ...base, warning: "cscli simulation status gave an answer this app does not understand." };
    const [restartPending, installed] = await Promise.all([readRestartPending(), installedScenarios()]);
    return { ...base, available: true, ...status, installed, restartPending, canChange: config.actionsEnabled };
  } catch (error) {
    if (isDockerUnavailable(error)) return { ...base, warning: DOCKER_HINT };
    const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").slice(-1)[0];
    return { ...base, warning: `cscli failed: ${detail}` };
  }
}

const RESTART_COMMAND = () => `docker restart ${config.crowdsecContainer || "crowdsec"}`;

export function describeSimulation(info) {
  if (!info.available) return { status: "info", detail: info.warning || "Not available." };
  const restart = ` The setting is saved in simulation.yaml; CrowdSec only reads it when it starts or reloads${info.restartPending === false ? " (it has loaded the current file)" : ""}.`;
  if (info.global) {
    const except = info.scenarios.length ? ` Not simulated: ${info.scenarios.join(", ")}.` : "";
    return { status: "warn", detail: `Global simulation is ON: scenarios only raise alerts and nothing is blocked.${except} Turn it off with: docker exec ${config.crowdsecContainer || "crowdsec"} cscli simulation disable --global, then restart CrowdSec.`, simulation: info };
  }
  if (info.scenarios.length === 0) {
    return { status: info.restartPending ? "warn" : "ok", detail: `No scenario is in simulation mode: every scenario blocks.${info.restartPending ? " simulation.yaml changed after CrowdSec started, so a change is waiting for a restart." : ""}`, simulation: info };
  }
  const list = info.scenarios.slice(0, 4).join(", ") + (info.scenarios.length > 4 ? ` and ${info.scenarios.length - 4} more` : "");
  const pending = info.restartPending ? ` simulation.yaml changed after CrowdSec started, so the change is NOT active yet: restart CrowdSec (${RESTART_COMMAND()}).` : info.restartPending === null ? " Whether the running CrowdSec has loaded it could not be checked: if you changed it recently, restart CrowdSec." : "";
  return { status: "warn", detail: `${info.scenarios.length} scenario${info.scenarios.length === 1 ? "" : "s"} in simulation mode, they raise alerts but do not block: ${list}.${pending}${info.restartPending === false ? restart : ""}`, simulation: info };
}

export async function checkSimulation() {
  return describeSimulation(await readSimulation());
}

// Puts one scenario in simulation (true) or back to normal (false). Admin only, see auth.js.
// Only touches simulation.yaml through cscli; CrowdSec is not restarted.
export async function setScenarioSimulation(scenarioName, simulate) {
  assertActionsAvailable();
  const name = validateScenarioName(scenarioName);
  if (!config.crowdsecContainer) throw actionError(`Changing the simulation needs CROWDSEC_CONTAINER. ${SOCKET_SETUP_HINT}`, 501);
  const before = await readSimulation();
  if (!before.available) throw actionError(before.warning || "Simulation status is not readable", 502);
  if (before.global) throw actionError("Global simulation is on. Turn it off first (cscli simulation disable --global); this app does not change it.", 409);
  if (simulate && !before.installed.includes(name)) throw actionError(`${name} is not an installed scenario.`, 400);
  if (before.scenarios.includes(name) === Boolean(simulate)) {
    return { scenario: name, simulate: Boolean(simulate), changed: false, restartPending: before.restartPending, restartCommand: RESTART_COMMAND() };
  }
  try {
    await runCscli(["simulation", simulate ? "enable" : "disable", name]);
  } catch (error) {
    throw cscliError(error);
  }
  // cscli answers success even for names it ignores, so read the state again.
  const after = await readSimulation();
  if (after.scenarios.includes(name) !== Boolean(simulate)) throw actionError(`CrowdSec did not accept the change for ${name}.`, 502);
  return { scenario: name, simulate: Boolean(simulate), changed: true, restartPending: after.restartPending, restartCommand: RESTART_COMMAND() };
}
