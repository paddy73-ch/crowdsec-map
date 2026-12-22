import express from "express";
import { isAuthEnabled } from "./auth.js";
import { config } from "./config.js";
import { scenarioMatches, unmatchedScenarioEntries } from "./banNotify.js";
import { readHistorySummary } from "./history.js";
import { listRuntimeSettings, updateRuntimeSettings } from "./runtimeSettings.js";

// Settings > Notifications: the ban message settings that can change while the app runs
// (the same ones MCP set_config may change), with the scenarios of the last days.
// Saving needs the action header and a configured login (the login middleware then asks for it):
// without a login anybody who reaches the app could silence the messages.

export const NOTIFY_KEYS = [
  "banNotifyEnabled",
  "banNotifyOrigins",
  "banNotifyScenarios",
  "banNotifyExcludedScenarios",
  "banNotifySuccess",
  "banNotifySuccessIgnoredScenarios",
  "banNotifyDigest",
  "banNotifyDigestHour"
];
const SCENARIO_DAYS = 30;

export const notifySettingsRouter = express.Router();
const json = express.json({ limit: "20kb" });

function matchingEntry(entries, scenario) {
  return (entries || []).find((entry) => scenarioMatches(entry, scenario)) || null;
}

export async function readNotifySettings(deps = {}) {
  const settings = listRuntimeSettings().filter((item) => NOTIFY_KEYS.includes(item.key));
  let scenarios = [];
  let scenariosWarning = "";
  try {
    const history = await (deps.readHistorySummary || readHistorySummary)({ days: SCENARIO_DAYS, groupBy: "scenario" });
    scenarios = history.items.map((item) => ({
      scenario: item.label,
      events: item.events,
      ips: item.ipCount,
      lastSeen: item.lastSeen,
      excludedBy: matchingEntry(config.banNotifyExcludedScenarios, item.label),
      onlyListedBy: config.banNotifyScenarios.length ? matchingEntry(config.banNotifyScenarios, item.label) : null,
      successIgnoredBy: matchingEntry(config.banNotifySuccessIgnoredScenarios, item.label)
    })).sort((a, b) => b.events - a.events);
  } catch (error) {
    scenariosWarning = error.message;
  }
  const seen = scenarios.map((item) => item.scenario);
  const unmatched = seen.length ? unmatchedScenarioEntries([...config.banNotifyScenarios, ...config.banNotifyExcludedScenarios, ...config.banNotifySuccessIgnoredScenarios], seen) : [];
  return {
    channelConfigured: Boolean(config.banNotifyWebhookUrl || (config.banNotifyGotifyUrl && config.banNotifyGotifyToken)),
    demoMode: config.demoMode,
    loginMissing: !isAuthEnabled(),
    scenarioDays: SCENARIO_DAYS,
    settings,
    scenarios,
    scenariosWarning,
    unmatched
  };
}

notifySettingsRouter.get("/api/settings/notify", async (_request, response) => {
  try {
    response.json(await readNotifySettings());
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

// Body: { settings: { key: value } }; a value of null goes back to the env file.
notifySettingsRouter.post("/api/settings/notify", json, async (request, response) => {
  try {
    if (request.get("x-crowdsec-map-action") !== "1") throw Object.assign(new Error("Missing action header"), { status: 403 });
    if (!isAuthEnabled()) throw Object.assign(new Error("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first. Changing notification settings needs a login."), { status: 400 });
    if (config.demoMode) throw Object.assign(new Error("Demo mode: settings cannot be changed"), { status: 400 });
    const update = request.body?.settings;
    if (!update || typeof update !== "object" || Array.isArray(update)) throw Object.assign(new Error("settings must be an object"), { status: 400 });
    const foreign = Object.keys(update).filter((key) => !NOTIFY_KEYS.includes(key));
    if (foreign.length) throw Object.assign(new Error(`Not a notification setting: ${foreign.join(", ")}`), { status: 400 });
    await updateRuntimeSettings(update);
    response.json({ ok: true, ...(await readNotifySettings()) });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});
