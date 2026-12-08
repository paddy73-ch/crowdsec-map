import { execFile } from "node:child_process";
import { isIP } from "node:net";
import { promisify } from "node:util";
import { config } from "./config.js";
import { getLapiCredentials } from "./lapiCredentials.js";
import { invalidateDecisionCache } from "./sources.js";

const execFileAsync = promisify(execFile);
const ALLOWLIST_NAME = "crowdsec-map";

export function actionError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function assertActionsAvailable() {
  if (config.demoMode) throw actionError("Actions are disabled in demo mode", 403);
  if (!config.actionsEnabled) throw actionError("Actions are disabled. Set ACTIONS_ENABLED=true to allow changing CrowdSec decisions.", 403);
}

export function validateIp(value) {
  const ip = String(value || "").trim();
  if (!isIP(ip)) throw actionError("A valid IPv4 or IPv6 address is required");
  return ip;
}

// Removes every decision for this IP. Uses cscli when a CrowdSec container is
// configured, otherwise the LAPI with the watcher login.
export async function deleteDecisionsForIp(value) {
  const ip = validateIp(value);
  if (config.crowdsecContainer) {
    const { stdout, stderr } = await runCscli(["decisions", "delete", "--ip", ip]);
    invalidateDecisionCache();
    return { ip, method: "cscli", message: `${stdout}${stderr}`.trim() };
  }

  const token = await watcherToken();
  const url = new URL(`${config.lapiUrl}/v1/decisions`);
  url.searchParams.set("ip", ip);
  const response = await fetch(url, { method: "DELETE", headers: { "User-Agent": "crowdsec-map", Authorization: `Bearer ${token}` } });
  if (!response.ok) throw actionError(`LAPI delete failed with HTTP ${response.status}`, 502);
  invalidateDecisionCache();
  return { ip, method: "lapi", message: "" };
}

// Adds the IP to the "crowdsec-map" allowlist (CrowdSec 1.6.8+) and also
// removes its current decisions, because an allowlist only affects new ones.
export async function allowlistIp(value) {
  const ip = validateIp(value);
  if (!config.crowdsecContainer) {
    throw actionError("Allowlisting needs CROWDSEC_CONTAINER and Docker socket access (cscli)", 501);
  }

  try {
    await runCscli(["allowlists", "create", ALLOWLIST_NAME, "-d", "Managed by CrowdSec Map"]);
  } catch (error) {
    if (!/already exist/i.test(`${error.stderr || ""}${error.stdout || ""}${error.message}`)) throw cscliError(error);
  }
  try {
    await runCscli(["allowlists", "add", ALLOWLIST_NAME, ip, "-d", "Added from CrowdSec Map"]);
  } catch (error) {
    if (!/already|exist/i.test(`${error.stderr || ""}${error.stdout || ""}${error.message}`)) throw cscliError(error);
  }
  const removed = await deleteDecisionsForIp(ip);
  return { ip, allowlist: ALLOWLIST_NAME, decisionsMessage: removed.message };
}

async function runCscli(args) {
  return execFileAsync("docker", ["exec", config.crowdsecContainer, "cscli", ...args], { timeout: 15000, maxBuffer: 1024 * 1024 });
}

function cscliError(error) {
  const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").slice(-1)[0];
  return actionError(`cscli failed: ${detail}`, 502);
}

async function watcherToken() {
  const credentials = await getLapiCredentials();
  if (!credentials.login || !credentials.password) throw actionError("LAPI watcher credentials are missing", 501);
  const response = await fetch(`${config.lapiUrl}/v1/watchers/login`, {
    method: "POST",
    headers: { "User-Agent": "crowdsec-map", "Content-Type": "application/json" },
    body: JSON.stringify({ machine_id: credentials.login, password: credentials.password })
  });
  if (!response.ok) throw actionError(`Watcher login failed with HTTP ${response.status}`, 502);
  const data = await response.json();
  const token = data.token || data.jwt;
  if (!token) throw actionError("Watcher login did not return a token", 502);
  return token;
}
