import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";

// runtimeSettings keeps the env values of module load, so each test sets config first and loads a fresh copy.
async function fresh(env, name) {
  const dir = mkdtempSync(path.join(tmpdir(), "sync-"));
  const saved = { ...config };
  Object.assign(config, { settingsFile: path.join(dir, "settings.json"), demoMode: false }, env);
  const settings = await import(`../server/runtimeSettings.js?${name}`);
  return { settings, file: config.settingsFile, restore: () => Object.assign(config, saved) };
}

test("the first start takes every value over, an env change later wins again", async () => {
  const { settings, file, restore } = await fresh({ banNotifyExcludedScenarios: ["http-probing"], historyRetentionDays: 90, updateCheckEnabled: true }, "takeover");
  try {
    await settings.loadRuntimeSettings(file);
    const first = await settings.syncEnvSettings(file, new Date("2026-12-22T04:00:00Z"));
    assert.equal(first.first, true);
    const stored = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(stored.overrides.banNotifyExcludedScenarios, ["http-probing"]);
    assert.equal(stored.overrides.historyRetentionDays, 90);
    assert.equal(stored.syncedAt, "2026-12-22T04:00:00.000Z");
    // Taken over values count as not overridden, so the UI shows no reset buttons.
    assert.ok(settings.listRuntimeSettings().every((item) => !item.overridden));

    // Changed in the app afterwards: stays as long as the env file is unchanged.
    await settings.updateRuntimeSettings({ banNotifyExcludedScenarios: ["http-probing", "*honeypot*"] }, file);
    const second = await settings.syncEnvSettings(file);
    assert.deepEqual(second.adopted, []);
    assert.deepEqual(config.banNotifyExcludedScenarios, ["http-probing", "*honeypot*"]);
  } finally {
    restore();
  }
});

test("a value changed in the env file is taken over at the next start, even over an app change", async () => {
  const first = await fresh({ banNotifyExcludedScenarios: ["http-probing"], banNotifyDigestHour: 7 }, "envchange-a");
  try {
    await first.settings.loadRuntimeSettings(first.file);
    await first.settings.syncEnvSettings(first.file);
    await first.settings.updateRuntimeSettings({ banNotifyExcludedScenarios: ["changed-in-app"] }, first.file);
  } finally {
    first.restore();
  }
  // Restart with a new env value for one setting.
  const saved = { ...config };
  Object.assign(config, { settingsFile: first.file, banNotifyExcludedScenarios: ["http-probing", "CVE-*"], banNotifyDigestHour: 7 });
  try {
    const settings = await import("../server/runtimeSettings.js?envchange-b");
    await settings.loadRuntimeSettings(first.file);
    const result = await settings.syncEnvSettings(first.file);
    assert.equal(result.first, false);
    assert.deepEqual(result.adopted, ["banNotifyExcludedScenarios"]);
    assert.deepEqual(config.banNotifyExcludedScenarios, ["http-probing", "CVE-*"]);
    const change = settings.readSyncState().changes.at(-1);
    assert.equal(change.kind, "env");
    assert.deepEqual(change.from, ["changed-in-app"]);
  } finally {
    Object.assign(config, saved);
  }
});

test("settings changed before this version are kept at the first take-over", async () => {
  const { settings, file, restore } = await fresh({ bouncerStaleMinutes: 10 }, "keep-old");
  try {
    await settings.loadRuntimeSettings(file);
    await settings.updateRuntimeSettings({ bouncerStaleMinutes: 25 }, file);
    await settings.syncEnvSettings(file);
    assert.equal(config.bouncerStaleMinutes, 25);
    assert.equal(JSON.parse(readFileSync(file, "utf8")).envSnapshot.bouncerStaleMinutes, 10);
  } finally {
    restore();
  }
});

test("partial scenario names become wildcards, other entries stay", async () => {
  const { planScenarioCorrections } = await import("../server/settingsSync.js");
  const saved = { ...config };
  try {
    Object.assign(config, { banNotifyExcludedScenarios: ["honeypot", "cowrie", "http-crawl", "port-scan", "http-probing", "*honeypot*"], banNotifyScenarios: [], banNotifySuccessIgnoredScenarios: ["crawl"] });
    const seen = ["paddy73/honeypot-ssh", "PumbaLP/cowrie-precision", "http-crawl-non_statics", "http-probing"];
    const plan = planScenarioCorrections(seen);
    assert.deepEqual(plan.map((item) => item.key), ["banNotifyExcludedScenarios", "banNotifySuccessIgnoredScenarios"]);
    assert.deepEqual(plan[0].value, ["*honeypot*", "*cowrie*", "*http-crawl*", "port-scan", "http-probing"]);
    assert.deepEqual(plan[1].value, ["*crawl*"]);
    assert.deepEqual(planScenarioCorrections([]), []);
  } finally {
    Object.assign(config, saved);
  }
});

test("Diagnostics runs the sync and names what it corrected", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sync-diag-"));
  const saved = { ...config };
  Object.assign(config, { settingsFile: path.join(dir, "settings.json"), demoMode: false, banNotifyExcludedScenarios: ["honeypot"], banNotifyScenarios: [], banNotifySuccessIgnoredScenarios: [] });
  try {
    const { loadRuntimeSettings, clearRuntimeSettings, syncEnvSettings, updateRuntimeSettings } = await import("../server/runtimeSettings.js");
    clearRuntimeSettings();
    await loadRuntimeSettings(config.settingsFile);
    await syncEnvSettings(config.settingsFile);
    await updateRuntimeSettings({ banNotifyExcludedScenarios: ["honeypot"] }, config.settingsFile);
    const { checkSettingsSync } = await import("../server/settingsSync.js");
    const outcome = await checkSettingsSync({ readHistoryScenarios: async () => ["paddy73/honeypot-ssh"] });
    assert.equal(outcome.status, "ok");
    assert.match(outcome.detail, /Taken over from the env file on \d{4}-\d{2}-\d{2}/);
    assert.match(outcome.detail, /Now corrected: honeypot → \*honeypot\*/);
    assert.deepEqual(config.banNotifyExcludedScenarios, ["*honeypot*"]);
    const again = await checkSettingsSync({ readHistoryScenarios: async () => ["paddy73/honeypot-ssh"] });
    assert.doesNotMatch(again.detail, /Now corrected/);
    assert.match(again.detail, /Last changes: .* corrected banNotifyExcludedScenarios → \*honeypot\*/);
  } finally {
    Object.assign(config, saved);
  }
});
