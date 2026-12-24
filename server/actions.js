import { execFile } from "node:child_process";
import { isIP } from "node:net";
import { promisify } from "node:util";
import { config } from "./config.js";
import { fetchWithWatcherToken } from "./lapiAuth.js";
import { markDeletedByApp } from "./banTracker.js";
import { invalidateDecisionCache } from "./sources.js";

const execFileAsync = promisify(execFile);
export const ALLOWLIST_NAME = "cs_map_allow";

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
      markDeletedByApp(ip);
      return { ip, method: "cscli", message: `${stdout}${stderr}`.trim() };
    } catch (error) {
      // Docker not reachable (no socket mounted): fall back to the LAPI.
      if (!isDockerUnavailable(error)) throw cscliError(error);
    }
  }

  const url = new URL(`${config.lapiUrl}/v1/decisions`);
  url.searchParams.set("ip", ip);
  const response = await fetchWithWatcherToken(url, { method: "DELETE" });
  if (!response.ok) throw actionError(`LAPI delete failed with HTTP ${response.status}`, 502);
  invalidateDecisionCache();
  markDeletedByApp(ip);
  return { ip, method: "lapi", message: "" };
}

// Bans an IP with a limited duration (cscli decisions add). Needs the CrowdSec container.
export const BAN_DURATIONS = ["15m", "1h", "4h", "24h", "7d"];

export async function banIp(value, duration, reason) {
  const ip = validateIp(value);
  const length = String(duration || "").trim();
  if (!BAN_DURATIONS.includes(length)) throw actionError(`Duration must be one of ${BAN_DURATIONS.join(", ")}`);
  if (!config.crowdsecContainer) throw actionError(`Banning is not enabled. ${SOCKET_SETUP_HINT}`, 501);
  const note = String(reason || "").replace(/[\r\n]/g, " ").trim().slice(0, 120) || "Added from CrowdSec Map";
  try {
    const { stdout, stderr } = await runCscli(["decisions", "add", "--ip", ip, "--duration", length, "--type", "ban", "--reason", note]);
    invalidateDecisionCache();
    return { ip, duration: length, message: `${stdout}${stderr}`.trim() };
  } catch (error) {
    throw cscliError(error);
  }
}

// Adds the IP to the "cs_map_allow" allowlist (CrowdSec 1.6.8+) and also
// removes its current decisions, because an allowlist only affects new ones.
export const ALLOWLIST_DURATIONS = { "15m": "15m", "1h": "1h", "24h": "24h" };

// Maps the UI choice to a cscli --expiration value. Empty or "permanent" means no expiry.
export function parseAllowlistDuration(value) {
  const text = String(value ?? "").trim();
  if (!text || text === "permanent") return null;
  if (!Object.hasOwn(ALLOWLIST_DURATIONS, text)) throw actionError("Duration must be permanent, 15m, 1h or 24h");
  return ALLOWLIST_DURATIONS[text];
}

// Creates the list when needed and adds the value (IP or CIDR range). An existing entry is replaced,
// so the chosen duration applies (also back to permanent).
export async function addToAllowlist(value, expiration) {
  try {
    await runCscli(["allowlists", "create", ALLOWLIST_NAME, "-d", "IPs allowed from CrowdSec Map"]);
  } catch (error) {
    if (!/already exist/i.test(`${error.stderr || ""}${error.stdout || ""}${error.message}`)) throw cscliError(error);
  }
  const addArgs = ["allowlists", "add", ALLOWLIST_NAME, value, "-d", "Added from CrowdSec Map", ...(expiration ? ["--expiration", expiration] : [])];
  try {
    await runCscli(addArgs);
  } catch (error) {
    const text = `${error.stderr || ""}${error.stdout || ""}${error.message}`;
    if (!/already|exist/i.test(text)) throw cscliError(error);
    try {
      await runCscli(["allowlists", "remove", ALLOWLIST_NAME, value]);
      await runCscli(addArgs);
    } catch (retryError) {
      throw cscliError(retryError);
    }
  }
}

export async function allowlistIp(value, duration) {
  const ip = validateIp(value);
  const expiration = parseAllowlistDuration(duration);
  if (!config.crowdsecContainer) {
    throw actionError(`Allowlisting is not enabled. ${SOCKET_SETUP_HINT}`, 501);
  }
  await addToAllowlist(ip, expiration);
  const removed = await deleteDecisionsForIp(ip);
  return { ip, allowlist: ALLOWLIST_NAME, expiration: expiration || "", decisionsMessage: removed.message };
}

// Removes one entry (IP or CIDR range) from an allowlist. It only edits the
// allowlist; decisions are not recreated, new ones apply again on the next hit.
export async function removeFromAllowlist(listName, value) {
  const name = String(listName || "").trim();
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) throw actionError("A valid allowlist name is required");
  const entry = validateAllowlistValue(value);
  if (!config.crowdsecContainer) {
    throw actionError(`Removing from allowlists is not enabled. ${SOCKET_SETUP_HINT}`, 501);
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

export async function runCscli(args) {
  return execFileAsync("docker", ["exec", config.crowdsecContainer, "cscli", ...args], { timeout: 15000, maxBuffer: 1024 * 1024 });
}

// Read-only commands such as stat inside the CrowdSec container (the app never writes there).
export async function runInCrowdsec(args) {
  return execFileAsync("docker", ["exec", config.crowdsecContainer, ...args], { timeout: 15000, maxBuffer: 1024 * 1024 });
}

// Like runInCrowdsec, but hands `input` to the command on stdin (for secrets, which must not appear in arguments).
export function runInCrowdsecWithInput(args, input) {
  const run = execFileAsync("docker", ["exec", "-i", config.crowdsecContainer, ...args], { timeout: 20000, maxBuffer: 1024 * 1024 });
  run.child.stdin.end(input);
  return run;
}

export const SOCKET_SETUP_HINT = "This feature needs the Docker socket. Compose: uncomment CROWDSEC_CONTAINER and the /var/run/docker.sock volume, then run docker compose up -d. Unraid: set 'CrowdSec Container' and 'Docker Socket' in the container settings. Or run the setup script with its Docker socket option. Warning: the socket gives the app root-equivalent access to the host.";
export const DOCKER_HINT = "Docker is not reachable. Mount /var/run/docker.sock into the CrowdSec Map container (the container user is added to the socket's group automatically; with a group-0 socket use group_add or RUN_AS_ROOT=true), or remove CROWDSEC_CONTAINER to use the LAPI only.";

export function isDockerUnavailable(error) {
  const text = `${error?.code || ""} ${error?.stderr || ""} ${error?.stdout || ""} ${error?.message || ""}`;
  return error?.code === "ENOENT" || /docker\.sock|Cannot connect to the Docker daemon|docker daemon|permission denied while trying to connect/i.test(text);
}

export function cscliError(error) {
  if (isDockerUnavailable(error)) return actionError(DOCKER_HINT, 501);
  const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").slice(-1)[0];
  return actionError(`cscli failed: ${detail}`, 502);
}

// Reads every allowlist with its entries: `cscli allowlists list`, then
// `cscli allowlists inspect <name>` for each list.
export async function readAllowlists() {
  if (config.demoMode) return { generatedAt: new Date().toISOString(), lists: [], available: false, warning: "Not available in demo mode" };
  if (!config.crowdsecContainer) {
    return { generatedAt: new Date().toISOString(), lists: [], available: false, warning: `Allowlists are not enabled. ${SOCKET_SETUP_HINT}` };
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
