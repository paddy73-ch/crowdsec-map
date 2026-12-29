import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { assertOwnDeviceEntry } from "./ownDevices.js";

// Settings that can be changed while the app runs (through MCP, tool set_config).
// Values are kept in data/settings.json and laid over the env values at startup.
// Only settings that are read from `config` at the moment of use are listed here,
// and none that hold a secret, grant access or delete data. Resetting a setting
// brings back the value of the env file.

const LIST_MAX_ITEMS = 30;
// Scenario lists get longer: one entry per silenced scenario is common.
const SCENARIO_LIST_MAX_ITEMS = 100;
const LIST_MAX_LENGTH = 80;

export const SETTING_DEFS = {
  banNotifyEnabled: { type: "boolean", group: "notifications", description: "Send a message for every new ban (needs a webhook or Gotify set in the env file)" },
  banNotifyOrigins: { type: "list", group: "notifications", description: "Only bans from these origins are announced (for example crowdsec, cscli, CAPI, lists)" },
  banNotifyScenarios: { type: "list", group: "notifications", maxItems: SCENARIO_LIST_MAX_ITEMS, description: "Only these scenarios are announced; empty means all (same syntax as BAN_NOTIFY_SCENARIOS)" },
  banNotifyExcludedScenarios: { type: "list", group: "notifications", maxItems: SCENARIO_LIST_MAX_ITEMS, description: "These scenarios are never announced; wins over the list above" },
  banNotifySuccess: { type: "boolean", group: "notifications", description: "Send an own message when a request behind an alert was answered with 2xx (not affected by the scenario lists)" },
  banNotifySuccessIgnoredScenarios: { type: "list", group: "notifications", maxItems: SCENARIO_LIST_MAX_ITEMS, description: "Scenarios whose 2xx answers are normal and never reported as possibly successful (* as wildcard)" },
  banNotifyOutage: { type: "boolean", group: "notifications", description: "Send a message when CrowdSec (LAPI) does not answer or a bouncer stops pulling, and another when it is over (same channels as the ban messages)" },
  banNotifyDigest: { type: "boolean", group: "notifications", description: "Send one summary of the last 24 hours per day (same channels as the ban messages)" },
  banNotifyDigestHour: { type: "number", group: "notifications", min: 0, max: 23, description: "Hour of the daily summary, local time of the container" },
  banNotifyWeekly: { type: "boolean", group: "notifications", description: "Send one report of the last 7 days per week, from the stored history (same channels as the ban messages)" },
  banNotifyWeeklyDay: { type: "number", group: "notifications", min: 1, max: 7, description: "Weekday of the weekly report, 1 = Monday to 7 = Sunday, at the hour of the daily summary" },
  bouncerStaleMinutes: { type: "number", group: "features", min: 1, max: 1440, description: "Minutes without contact before a bouncer counts as stale" },
  decisionsGroupable: { type: "boolean", group: "display", description: "Group decisions per IP in the Decisions view" },
  decisionsGroupableOrigins: { type: "list", group: "display", description: "Origins whose decisions are grouped; empty means all" },
  attacksCacheSeconds: { type: "number", group: "display", min: 0, max: 3600, description: "How long dashboard answers are cached, in seconds" },
  updateCheckEnabled: { type: "boolean", group: "features", description: "Look for new releases on GitHub (badge and Gotify message)" },
  asnLookupEnabled: { type: "boolean", group: "features", description: "Look up the provider (ASN) of addresses CrowdSec gave none, through DNS" },
  geoipUpdate: { type: "boolean", group: "features", description: "Download the DB-IP Lite GeoIP database once a month" },
  honeypotScenarios: { type: "list", group: "honeypot", description: "Alerts whose scenario contains one of these words get the origin honeypot" },
  honeypotStaleMinutes: { type: "number", group: "honeypot", min: 1, max: 1440, description: "Minutes without a report before the honeypot agent counts as stale" },
  // Only changed in the app: an AI must not decide which addresses count as the owner's own.
  ownDevices: { type: "list", appOnly: true, check: assertOwnDeviceEntry, description: "Own addresses (IP or network, then a name) that are marked and warned about before a ban" },
  // The public address of the app: links in messages, the sign-in address of the Claude connector and of single sign-on.
  // Only changed in the app (Settings > AI access), never by an AI.
  appUrl: { type: "url", appOnly: true, description: "Public address of this app (https://map.example.com), used in messages, the Claude connector and single sign-on" },
  // Home pin of the map ({ latitude, longitude }), set in Settings > Home location for all devices. Only in the app, never by an AI.
  home: { type: "location", appOnly: true, description: "Home position of the map (latitude, longitude), shown on every device" },
  // Lower values delete stored data, so these are changed in the app only (with a confirmation), never by an AI.
  historyRetentionDays: { type: "number", min: 1, max: 180, appOnly: true, shrinkDeletes: true, description: "Days of alert history to keep" },
  protectionRetentionDays: { type: "number", min: 1, max: 180, appOnly: true, shrinkDeletes: true, description: "Days of Protection statistics to keep" },
  honeypotRetentionDays: { type: "number", min: 1, max: 365, appOnly: true, shrinkDeletes: true, description: "Days of honeypot events to keep" }
};

// Groups of settings an AI may change. Each group has its own switch in Settings > AI access (set_config only touches enabled groups).
export const SETTING_GROUPS = {
  notifications: { label: "Notifications", description: "Ban messages, outage message, daily summary and their filters" },
  honeypot: { label: "Honeypot", description: "Which scenarios count as honeypot and when the honeypot agent counts as stale" },
  display: { label: "Display and cache", description: "Decision grouping and how long dashboard answers are cached" },
  features: { label: "Features", description: "Bouncer stale time, update check, ASN lookup and GeoIP download" }
};
export const SETTING_GROUP_IDS = Object.keys(SETTING_GROUPS);

export const SETTING_KEYS = Object.keys(SETTING_DEFS);
// The settings an AI may change through set_config.
export const MCP_SETTING_KEYS = SETTING_KEYS.filter((key) => !SETTING_DEFS[key].appOnly);

// Values from the env file, taken before any override is applied.
const envValues = Object.fromEntries(SETTING_KEYS.map((key) => [key, structuredClone(config[key])]));
let overrides = {};
// Env values at the last take-over, to notice when the env file was changed later.
let envSnapshot = null;
let syncedAt = "";
let changeLog = [];
let writeQueue = Promise.resolve();
const LOG_MAX = 30;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function fail(message) {
  return Object.assign(new Error(message), { status: 400 });
}

// Returns the cleaned value or throws. Lists accept an array or comma separated text.
export function validateSetting(key, value) {
  const def = SETTING_DEFS[key];
  if (!def) throw fail(`Unknown or protected setting: ${key}. Allowed: ${SETTING_KEYS.join(", ")}`);
  if (def.type === "boolean") {
    if (typeof value !== "boolean") throw fail(`${key} must be true or false`);
    return value;
  }
  if (def.type === "number") {
    const number = Number(value);
    if (typeof value === "boolean" || value === "" || value === null || !Number.isFinite(number) || number < def.min || number > def.max) {
      throw fail(`${key} must be a number from ${def.min} to ${def.max}`);
    }
    return number;
  }
  if (def.type === "location") {
    // { latitude, longitude } or the text "47.4426, 9.5329"
    const [latitude, longitude] = value && typeof value === "object" && !Array.isArray(value)
      ? [value.latitude, value.longitude]
      : typeof value === "string" ? value.split(/[;,\s]+/).filter(Boolean) : [];
    const lat = typeof latitude === "boolean" || latitude === "" || latitude === null ? NaN : Number(latitude);
    const lon = typeof longitude === "boolean" || longitude === "" || longitude === null ? NaN : Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw fail(`${key} must be a latitude (-90..90) and a longitude (-180..180)`);
    }
    return { latitude: lat, longitude: lon };
  }
  if (def.type === "url") {
    const text = String(value ?? "").trim();
    if (!text) return "";
    let url;
    try {
      url = new URL(text);
    } catch {
      throw fail(`${key} must be an address like https://map.example.com`);
    }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname.replace(/\/+$/, "")) {
      throw fail(`${key} must be only the address (http:// or https://, host and optional port), without path, login or query`);
    }
    return url.origin;
  }
  const items = (Array.isArray(value) ? value : String(value ?? "").split(/[\n,;]/)).map((item) => String(item).trim()).filter(Boolean);
  const maxItems = def.maxItems || LIST_MAX_ITEMS;
  if (items.length > maxItems || items.some((item) => item.length > LIST_MAX_LENGTH)) {
    throw fail(`${key}: at most ${maxItems} entries of ${LIST_MAX_LENGTH} characters`);
  }
  if (def.check) {
    for (const item of items) {
      try { def.check(item); } catch (error) { throw fail(`${key}: ${error.message}`); }
    }
  }
  return [...new Set(items)];
}

function apply() {
  for (const key of SETTING_KEYS) {
    config[key] = key in overrides ? structuredClone(overrides[key]) : structuredClone(envValues[key]);
  }
}

function save(file) {
  writeQueue = writeQueue.then(async () => {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    await writeFile(temp, JSON.stringify({ overrides, envSnapshot, syncedAt, changes: changeLog }, null, 2));
    await rename(temp, file);
  });
  return writeQueue;
}

// Called once at startup. A broken file or a value that no longer validates is ignored.
export async function loadRuntimeSettings(file = config.settingsFile) {
  overrides = {};
  envSnapshot = null;
  syncedAt = "";
  changeLog = [];
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    for (const [key, value] of Object.entries(parsed?.overrides || {})) {
      try { overrides[key] = validateSetting(key, value); } catch { /* ignore */ }
    }
    if (parsed?.envSnapshot && typeof parsed.envSnapshot === "object") envSnapshot = parsed.envSnapshot;
    syncedAt = String(parsed?.syncedAt || "");
    if (Array.isArray(parsed?.changes)) changeLog = parsed.changes.slice(-LOG_MAX);
  } catch { /* no file yet */ }
  apply();
  return listRuntimeSettings();
}

// Every changeable setting with its current value, the env value and whether it is overridden.
export function listRuntimeSettings() {
  return SETTING_KEYS.map((key) => ({
    key,
    description: SETTING_DEFS[key].description,
    group: SETTING_DEFS[key].group || "",
    value: structuredClone(config[key]),
    envValue: structuredClone(envValues[key]),
    // A value taken over from the env file and not changed since is not "overridden".
    overridden: key in overrides && !same(overrides[key], envValues[key])
  }));
}

// update: { key: value } sets an override, { key: null } goes back to the env value.
// Everything is checked first, so one wrong value changes nothing.
// options.mcp: the call comes from an AI (set_config), which may not touch appOnly settings.
// options.confirmDataLoss: needed to lower a setting that deletes stored data when it shrinks.
export async function updateRuntimeSettings(update, file = config.settingsFile, options = {}) {
  const entries = Object.entries(update || {});
  if (!entries.length) throw fail("No settings given");
  if (options.mcp) {
    const blocked = entries.map(([key]) => key).filter((key) => SETTING_DEFS[key]?.appOnly);
    if (blocked.length) throw fail(`Only changeable in the app (Settings): ${blocked.join(", ")}`);
  }
  const checked = entries.map(([key, value]) => [key, value === null ? null : validateSetting(key, value)]);
  const shrinking = checked.filter(([key, value]) => {
    if (!SETTING_DEFS[key]?.shrinkDeletes) return false;
    const next = value === null ? envValues[key] : value;
    return next < config[key];
  }).map(([key]) => key);
  if (shrinking.length && !options.confirmDataLoss) {
    throw Object.assign(fail(`Lowering ${shrinking.join(", ")} deletes older data. Confirm to go on.`), { status: 409, confirm: shrinking });
  }
  for (const [key, value] of checked) {
    if (value === null) delete overrides[key];
    else overrides[key] = value;
  }
  apply();
  await save(file);
  return listRuntimeSettings();
}

export async function resetRuntimeSettings(key, file = config.settingsFile) {
  if (key !== undefined && !SETTING_DEFS[key]) throw fail(`Unknown setting: ${key}`);
  if (key === undefined) overrides = {};
  else delete overrides[key];
  apply();
  await save(file);
  return listRuntimeSettings();
}

// For the backup: only what was changed in the app, never the env values.
export function exportRuntimeOverrides() {
  return structuredClone(overrides);
}

// Restores the changed settings of a backup; values that do not validate are skipped.
export async function importRuntimeOverrides(value, file = config.settingsFile) {
  const update = {};
  let skipped = 0;
  for (const [key, item] of Object.entries(value && typeof value === "object" ? value : {})) {
    try { update[key] = validateSetting(key, item); } catch { skipped += 1; }
  }
  // A restore is an explicit choice, so lower retention values from the file are accepted.
  if (Object.keys(update).length) await updateRuntimeSettings(update, file, { confirmDataLoss: true });
  return { restored: Object.keys(update).length, skipped };
}

function logChange(kind, key, from, to, at) {
  changeLog.push({ at, kind, key, from: structuredClone(from), to: structuredClone(to) });
  changeLog = changeLog.slice(-LOG_MAX);
}

// The env file and the app: the first start of this version takes every changeable value
// over from the env file (data/settings.json then holds all of them). Afterwards the app
// is the source, except when a value in the env file itself was changed since the last
// take-over: that new value wins and is taken over again. Runs at startup and in Diagnostics.
export async function syncEnvSettings(file = config.settingsFile, now = new Date()) {
  const at = now.toISOString();
  const first = !envSnapshot;
  const adopted = [];
  const snapshot = { ...(envSnapshot || {}) };
  for (const key of SETTING_KEYS) {
    let envValue;
    try { envValue = validateSetting(key, envValues[key]); } catch { continue; }
    if (!first && key in snapshot && same(snapshot[key], envValue)) continue;
    const before = key in overrides ? overrides[key] : envValues[key];
    if (first && key in overrides) {
      // Already changed in the app before this version: keep it, remember the env value.
      snapshot[key] = envValue;
      continue;
    }
    overrides[key] = envValue;
    snapshot[key] = envValue;
    if (!first) {
      adopted.push(key);
      if (!same(before, envValue)) logChange("env", key, before, envValue, at);
    }
  }
  envSnapshot = snapshot;
  if (first) {
    syncedAt = at;
    logChange("takeover", "*", null, SETTING_KEYS.length, at);
  }
  if (first || adopted.length) {
    apply();
    await save(file);
  }
  return { first, adopted, syncedAt };
}

// Replaces list values without a confirmation and logs why (used by the automatic list fix).
export async function correctRuntimeSettings(corrections, file = config.settingsFile, now = new Date()) {
  const at = now.toISOString();
  for (const { key, value, from } of corrections) {
    overrides[key] = validateSetting(key, value);
    logChange("corrected", key, from, overrides[key], at);
  }
  if (corrections.length) {
    apply();
    await save(file);
  }
}

export function readSyncState() {
  return { syncedAt, changes: structuredClone(changeLog) };
}

// Tests only: forget all overrides without touching a file.
export function clearRuntimeSettings() {
  overrides = {};
  envSnapshot = null;
  syncedAt = "";
  changeLog = [];
  apply();
}
