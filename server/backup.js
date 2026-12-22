import { assertActionsAvailable, readAllowlists, runCscli, validateAllowlistValue } from "./actions.js";
import { config } from "./config.js";
import { exportMcpState, importMcpState } from "./mcpStore.js";
import { exportRuntimeOverrides, importRuntimeOverrides } from "./runtimeSettings.js";
import { appVersion } from "./version.js";

// Backup and restore (Settings > Backup): one JSON file with the browser settings,
// the MCP switches and token hashes, and the allowlist entries with their notes.
// Tokens are exported as SHA-256 hashes only, so the file never contains a usable
// secret, but it still lets existing clients keep working after a restore.

export const BACKUP_FORMAT = "crowdsec-map-backup";
export const BACKUP_VERSION = 1;
const MAX_LISTS = 50;
const MAX_ITEMS = 2000;
const MAX_LOCAL_KEYS = 100;
const LOCAL_PREFIX = "crowdsec-map-";

function backupError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

export async function buildBackup() {
  let allowlists = [];
  let allowlistsNote = "";
  const read = await readAllowlists().catch((error) => ({ available: false, lists: [], warning: error.message }));
  if (read.available) allowlists = read.lists.filter((list) => !list.error);
  else allowlistsNote = read.warning || "Allowlists not available";
  return {
    format: BACKUP_FORMAT,
    backupVersion: BACKUP_VERSION,
    appVersion,
    createdAt: new Date().toISOString(),
    mcp: await exportMcpState(),
    // Settings changed in the app (Settings > Notifications or MCP set_config), not the env file.
    appSettings: exportRuntimeOverrides(),
    allowlists,
    allowlistsNote
  };
}

// Checks a parsed backup file and returns only the parts this app understands.
export function parseBackup(raw) {
  if (!raw || typeof raw !== "object" || raw.format !== BACKUP_FORMAT) throw backupError("This is not a CrowdSec Map backup file");
  if (!Number.isInteger(raw.backupVersion) || raw.backupVersion > BACKUP_VERSION) throw backupError("This backup was made by a newer version of CrowdSec Map");
  const lists = Array.isArray(raw.allowlists) ? raw.allowlists : [];
  if (lists.length > MAX_LISTS) throw backupError(`At most ${MAX_LISTS} allowlists`);
  const allowlists = [];
  let items = 0;
  for (const list of lists) {
    const name = String(list?.name || "").trim();
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) continue;
    const entries = [];
    for (const item of Array.isArray(list.items) ? list.items : []) {
      let value;
      try { value = validateAllowlistValue(item?.value); } catch { continue; }
      if (++items > MAX_ITEMS) throw backupError(`At most ${MAX_ITEMS} allowlist entries`);
      entries.push({ value, description: cleanText(item?.description, 200), expiration: String(item?.expiration || "") });
    }
    allowlists.push({ name, description: cleanText(list.description, 200), items: entries });
  }
  const appSettings = raw.appSettings && typeof raw.appSettings === "object" && !Array.isArray(raw.appSettings) ? raw.appSettings : null;
  return { mcp: raw.mcp && typeof raw.mcp === "object" ? raw.mcp : null, appSettings, allowlists };
}

function cleanText(value, max) {
  return String(value || "").replace(/[\r\n\0]/g, " ").trim().slice(0, max);
}

// Seconds until an ISO expiration; null = no expiry, 0 = already expired.
export function secondsUntil(expiration, now = Date.now()) {
  const time = Date.parse(expiration || "");
  if (!Number.isFinite(time) || time < Date.UTC(2000, 0, 1)) return null;
  return Math.max(0, Math.floor((time - now) / 1000));
}

// Which entries still have to be added: not on the list yet and not expired.
export function planAllowlistImport(wanted, existing, now = Date.now()) {
  const have = new Map(existing.map((list) => [list.name, new Set(list.items.map((item) => item.value))]));
  const plan = [];
  let skipped = 0;
  for (const list of wanted) {
    const present = have.get(list.name);
    const missing = [];
    for (const item of list.items) {
      const seconds = secondsUntil(item.expiration, now);
      if (seconds === 0 || present?.has(item.value)) { skipped += 1; continue; }
      missing.push({ ...item, seconds });
    }
    plan.push({ name: list.name, description: list.description, exists: Boolean(present), items: missing });
  }
  return { plan, skipped };
}

async function importAllowlists(wanted) {
  if (!wanted.length) return { added: 0, skipped: 0, failed: 0 };
  assertActionsAvailable();
  if (!config.crowdsecContainer) throw backupError("Restoring allowlists needs the Docker socket and CROWDSEC_CONTAINER. Restore without them or set them up first.", 501);
  const existing = (await readAllowlists()).lists || [];
  const { plan, skipped } = planAllowlistImport(wanted, existing);
  let added = 0;
  let failed = 0;
  for (const list of plan) {
    if (!list.exists && list.items.length) {
      try { await runCscli(["allowlists", "create", list.name, "-d", list.description || "Restored from CrowdSec Map backup"]); } catch { /* may exist already */ }
    }
    for (const item of list.items) {
      const args = ["allowlists", "add", list.name, item.value, "-d", item.description || "Restored from CrowdSec Map backup"];
      if (item.seconds) args.push("--expiration", `${item.seconds}s`);
      try { await runCscli(args); added += 1; } catch { failed += 1; }
    }
  }
  return { added, skipped, failed };
}

export async function restoreServerBackup(raw, { allowlists = true } = {}) {
  const parsed = parseBackup(raw);
  const result = { mcp: null, appSettings: null, allowlists: null };
  if (parsed.mcp) result.mcp = await importMcpState(parsed.mcp);
  if (parsed.appSettings) result.appSettings = await importRuntimeOverrides(parsed.appSettings);
  if (allowlists) result.allowlists = await importAllowlists(parsed.allowlists);
  return result;
}

// Browser settings are stored in localStorage; only our own keys are accepted.
export function cleanLocalSettings(value) {
  const out = {};
  if (!value || typeof value !== "object") return out;
  for (const [key, text] of Object.entries(value).slice(0, MAX_LOCAL_KEYS)) {
    if (key.startsWith(LOCAL_PREFIX) && typeof text === "string" && text.length <= 4000) out[key] = text;
  }
  return out;
}
