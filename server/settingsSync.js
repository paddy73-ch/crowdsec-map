import { config } from "./config.js";
import { unmatchedScenarioEntries } from "./banNotify.js";
import { readHistoryScenarios } from "./history.js";
import { correctRuntimeSettings, readSyncState, syncEnvSettings } from "./runtimeSettings.js";

// Keeps the app settings in order without anyone having to: takes changed env values over
// and turns partial scenario names into wildcards (honeypot -> *honeypot*) when a stored
// scenario contains them. Runs at startup, after every save and in Diagnostics.

export const SCENARIO_LIST_KEYS = ["banNotifyScenarios", "banNotifyExcludedScenarios", "banNotifySuccessIgnoredScenarios"];

export function planScenarioCorrections(seenScenarios) {
  const corrections = [];
  for (const key of SCENARIO_LIST_KEYS) {
    const list = config[key] || [];
    const fixes = new Map(unmatchedScenarioEntries(list, seenScenarios).filter((item) => item.suggestion).map((item) => [item.entry, item.suggestion]));
    if (!fixes.size) continue;
    const value = [...new Set(list.map((entry) => fixes.get(entry) || entry))];
    corrections.push({ key, from: list, value, fixed: [...fixes.entries()].map(([entry, suggestion]) => ({ entry, suggestion })) });
  }
  return corrections;
}

export async function correctScenarioLists(deps = {}) {
  let seen;
  try {
    seen = await (deps.readHistoryScenarios || readHistoryScenarios)();
  } catch {
    return [];
  }
  const corrections = planScenarioCorrections(seen);
  await correctRuntimeSettings(corrections);
  return corrections;
}

export async function runSettingsSync(deps = {}) {
  const env = await syncEnvSettings();
  const corrected = await correctScenarioLists(deps);
  return { ...env, corrected, ...readSyncState() };
}

function shortValue(value) {
  const text = Array.isArray(value) ? value.join(", ") || "(empty)" : String(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

// Diagnostics: runs the sync now and reports what it and earlier runs changed.
export async function checkSettingsSync(deps = {}) {
  if (config.demoMode) return { status: "info", detail: "Demo mode: settings are not kept." };
  let result;
  try {
    result = await runSettingsSync(deps);
  } catch (error) {
    return { status: "warn", detail: `Could not check the settings: ${error.message}. Is the data folder writable?` };
  }
  const parts = [`Taken over from the env file on ${result.syncedAt ? result.syncedAt.slice(0, 10) : "?"}; the app is the source since then, a value changed in the env file is taken over again.`];
  if (result.adopted.length) parts.push(`Now taken over from the env file: ${result.adopted.join(", ")}.`);
  if (result.corrected.length) parts.push(`Now corrected: ${result.corrected.flatMap((item) => item.fixed.map((fix) => `${fix.entry} → ${fix.suggestion}`)).join(", ")}.`);
  const recent = result.changes.filter((change) => change.kind !== "takeover").slice(-5);
  if (recent.length) parts.push(`Last changes: ${recent.map((change) => `${change.at.slice(0, 16).replace("T", " ")} ${change.kind === "env" ? "env file" : "corrected"} ${change.key} → ${shortValue(change.to)}`).join("; ")}.`);
  return { status: "ok", detail: parts.join(" ") };
}
