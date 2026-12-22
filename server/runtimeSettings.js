import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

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
  banNotifyEnabled: { type: "boolean", description: "Send a message for every new ban (needs a webhook or Gotify set in the env file)" },
  banNotifyOrigins: { type: "list", description: "Only bans from these origins are announced (for example crowdsec, cscli, CAPI, lists)" },
  banNotifyScenarios: { type: "list", maxItems: SCENARIO_LIST_MAX_ITEMS, description: "Only these scenarios are announced; empty means all (same syntax as BAN_NOTIFY_SCENARIOS)" },
  banNotifyExcludedScenarios: { type: "list", maxItems: SCENARIO_LIST_MAX_ITEMS, description: "These scenarios are never announced; wins over the list above" },
  banNotifySuccess: { type: "boolean", description: "Send an own message when a request behind an alert was answered with 2xx (not affected by the scenario lists)" },
  banNotifySuccessIgnoredScenarios: { type: "list", maxItems: SCENARIO_LIST_MAX_ITEMS, description: "Scenarios whose 2xx answers are normal and never reported as possibly successful (* as wildcard)" },
  banNotifyDigest: { type: "boolean", description: "Send one summary of the last 24 hours per day (same channels as the ban messages)" },
  banNotifyDigestHour: { type: "number", min: 0, max: 23, description: "Hour of the daily summary, local time of the container" },
  bouncerStaleMinutes: { type: "number", min: 1, max: 1440, description: "Minutes without contact before a bouncer counts as stale" },
  decisionsGroupable: { type: "boolean", description: "Group decisions per IP in the Decisions view" },
  decisionsGroupableOrigins: { type: "list", description: "Origins whose decisions are grouped; empty means all" },
  attacksCacheSeconds: { type: "number", min: 0, max: 3600, description: "How long dashboard answers are cached, in seconds" }
};

export const SETTING_KEYS = Object.keys(SETTING_DEFS);

// Values from the env file, taken before any override is applied.
const envValues = Object.fromEntries(SETTING_KEYS.map((key) => [key, structuredClone(config[key])]));
let overrides = {};
let writeQueue = Promise.resolve();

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
  const items = (Array.isArray(value) ? value : String(value ?? "").split(/[\n,;]/)).map((item) => String(item).trim()).filter(Boolean);
  const maxItems = def.maxItems || LIST_MAX_ITEMS;
  if (items.length > maxItems || items.some((item) => item.length > LIST_MAX_LENGTH)) {
    throw fail(`${key}: at most ${maxItems} entries of ${LIST_MAX_LENGTH} characters`);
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
    await writeFile(temp, JSON.stringify({ overrides }, null, 2));
    await rename(temp, file);
  });
  return writeQueue;
}

// Called once at startup. A broken file or a value that no longer validates is ignored.
export async function loadRuntimeSettings(file = config.settingsFile) {
  overrides = {};
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    for (const [key, value] of Object.entries(parsed?.overrides || {})) {
      try { overrides[key] = validateSetting(key, value); } catch { /* ignore */ }
    }
  } catch { /* no file yet */ }
  apply();
  return listRuntimeSettings();
}

// Every changeable setting with its current value, the env value and whether it is overridden.
export function listRuntimeSettings() {
  return SETTING_KEYS.map((key) => ({
    key,
    description: SETTING_DEFS[key].description,
    value: structuredClone(config[key]),
    envValue: structuredClone(envValues[key]),
    overridden: key in overrides
  }));
}

// update: { key: value } sets an override, { key: null } goes back to the env value.
// Everything is checked first, so one wrong value changes nothing.
export async function updateRuntimeSettings(update, file = config.settingsFile) {
  const entries = Object.entries(update || {});
  if (!entries.length) throw fail("No settings given");
  const checked = entries.map(([key, value]) => [key, value === null ? null : validateSetting(key, value)]);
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
  if (Object.keys(update).length) await updateRuntimeSettings(update, file);
  return { restored: Object.keys(update).length, skipped };
}

// Tests only: forget all overrides without touching a file.
export function clearRuntimeSettings() {
  overrides = {};
  apply();
}
