import { execFile } from "node:child_process";
import { isIP } from "node:net";
import { promisify } from "node:util";
import { config } from "./config.js";
import { getLapiCredentials } from "./lapiCredentials.js";
import { invalidateDecisionCache } from "./sources.js";

const execFileAsync = promisify(execFile);
const ALLOWLIST_NAME = "cs_map_allow";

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
    try {
      const { stdout, stderr } = await runCscli(["decisions", "delete", "--ip", ip]);
      invalidateDecisionCache();
      return { ip, method: "cscli", message: `${stdout}${stderr}`.trim() };
    } catch (error) {
      // Docker not reachable (no socket mounted): fall back to the LAPI.
      if (!isDockerUnavailable(error)) throw cscliError(error);
    }
  }

  const token = await watcherToken();
  const url = new URL(`${config.lapiUrl}/v1/decisions`);
  url.searchParams.set("ip", ip);
  const response = await fetch(url, { method: "DELETE", headers: { "User-Agent": "crowdsec-map", Authorization: `Bearer ${token}` } });
  if (!response.ok) throw actionError(`LAPI delete failed with HTTP ${response.status}`, 502);
  invalidateDecisionCache();
  return { ip, method: "lapi", message: "" };
}

// Adds the IP to the "cs_map_allow" allowlist (CrowdSec 1.6.8+) and also
// removes its current decisions, because an allowlist only affects new ones.
export async function allowlistIp(value) {
  const ip = validateIp(value);
  if (!config.crowdsecContainer) {
    throw actionError("Allowlisting needs CROWDSEC_CONTAINER and Docker socket access (cscli)", 501);
  }

  try {
    await runCscli(["allowlists", "create", ALLOWLIST_NAME, "-d", "IPs allowed from CrowdSec Map"]);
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

// Removes one entry (IP or CIDR range) from an allowlist. It only edits the
// allowlist; decisions are not recreated, new ones apply again on the next hit.
export async function removeFromAllowlist(listName, value) {
  const name = String(listName || "").trim();
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) throw actionError("A valid allowlist name is required");
  const entry = validateAllowlistValue(value);
  if (!config.crowdsecContainer) {
    throw actionError("Removing from allowlists needs CROWDSEC_CONTAINER and Docker socket access (cscli)", 501);
  }
  try {
    const { stdout, stderr } = await runCscli(["allowlists", "remove", name, entry]);
    return { allowlist: name, value: entry, message: `${stdout}${stderr}`.trim() };
  } catch (error) {
    throw cscliError(error);
  }
}

export function validateAllowlistValue(value) {
  const text = String(value || "").trim();
  const [address, prefix, ...rest] = text.split("/");
  const version = isIP(address);
  const max = version === 4 ? 32 : 128;
  const prefixOk = prefix === undefined || (/^\d{1,3}$/.test(prefix) && Number(prefix) <= max);
  if (!version || rest.length || !prefixOk) throw actionError("A valid IP address or CIDR range is required");
  return text;
}

async function runCscli(args) {
  return execFileAsync("docker", ["exec", config.crowdsecContainer, "cscli", ...args], { timeout: 15000, maxBuffer: 1024 * 1024 });
}

const DOCKER_HINT = "Docker is not reachable. Mount /var/run/docker.sock (read-only) into the CrowdSec Map container, or remove CROWDSEC_CONTAINER to use the LAPI only.";

export function isDockerUnavailable(error) {
  const text = `${error?.code || ""} ${error?.stderr || ""} ${error?.stdout || ""} ${error?.message || ""}`;
  return error?.code === "ENOENT" || /docker\.sock|Cannot connect to the Docker daemon|docker daemon|permission denied while trying to connect/i.test(text);
}

function cscliError(error) {
  if (isDockerUnavailable(error)) return actionError(DOCKER_HINT, 501);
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

// Reads every allowlist with its entries: `cscli allowlists list`, then
// `cscli allowlists inspect <name>` for each list.
export async function readAllowlists() {
  if (config.demoMode) return { generatedAt: new Date().toISOString(), lists: [], available: false, warning: "Not available in demo mode" };
  if (!config.crowdsecContainer) {
    return { generatedAt: new Date().toISOString(), lists: [], available: false, warning: "Allowlists need CROWDSEC_CONTAINER and Docker socket access (cscli)" };
  }

  let names;
  try {
    const { stdout } = await runCscli(["allowlists", "list", "-o", "json"]);
    const parsed = JSON.parse(stdout || "[]");
    names = (Array.isArray(parsed) ? parsed : []).map((item) => String(item?.name || "")).filter(Boolean);
  } catch (error) {
    if (isDockerUnavailable(error)) return { generatedAt: new Date().toISOString(), lists: [], available: false, warning: DOCKER_HINT };
    throw cscliError(error);
  }

  const lists = [];
  for (const name of names) {
    try {
      const { stdout } = await runCscli(["allowlists", "inspect", name, "-o", "json"]);
      lists.push(normalizeAllowlist(name, JSON.parse(stdout || "{}")));
    } catch (error) {
      lists.push({ name, description: "", items: [], error: cscliError(error).message });
    }
  }
  lists.sort((left, right) => left.name.localeCompare(right.name));
  return { generatedAt: new Date().toISOString(), lists, available: true, total: lists.reduce((sum, list) => sum + list.items.length, 0) };
}

export function normalizeAllowlist(name, payload) {
  const rawItems = Array.isArray(payload?.items) ? payload.items : [];
  return {
    name: String(payload?.name || name),
    description: String(payload?.description || ""),
    items: rawItems.map((item) => ({
      value: String(item?.value || item?.ip || ""),
      description: String(item?.description || ""),
      createdAt: String(item?.created_at || item?.createdAt || ""),
      expiration: String(item?.expiration || item?.expires_at || "")
    })).filter((item) => item.value)
  };
}
