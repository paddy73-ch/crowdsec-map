import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import express from "express";
import { config } from "../server/config.js";
import { NOTIFY_KEYS, notifySettingsRouter, readNotifySettings } from "../server/notifySettings.js";
import { SETTING_KEYS, clearRuntimeSettings, exportRuntimeOverrides, importRuntimeOverrides, validateSetting } from "../server/runtimeSettings.js";
import { buildBackup, parseBackup } from "../server/backup.js";

const dir = mkdtempSync(path.join(tmpdir(), "notify-"));
config.settingsFile = path.join(dir, "settings.json");
config.historyDatabaseFile = path.join(dir, "history.sqlite");
config.historyFile = path.join(dir, "history.jsonl");

const history = async () => ({ items: [
  { label: "http-probing", events: 3897, ipCount: 775, lastSeen: "2026-12-22T00:00:00Z" },
  { label: "paddy73/honeypot-ssh", events: 29, ipCount: 5, lastSeen: "2026-12-22T00:06:00Z" },
  { label: "home-assistant-login-bruteforce", events: 9, ipCount: 4, lastSeen: "2026-12-21T20:22:00Z" }
] });

test("every notification setting can be changed at runtime", () => {
  assert.ok(NOTIFY_KEYS.every((key) => SETTING_KEYS.includes(key)));
});

test("scenario lists hold up to 100 entries and drop duplicates", () => {
  assert.equal(validateSetting("banNotifyExcludedScenarios", Array.from({ length: 100 }, (_, i) => `s${i}`)).length, 100);
  assert.throws(() => validateSetting("banNotifyExcludedScenarios", Array.from({ length: 101 }, (_, i) => `s${i}`)), /at most 100/);
  assert.throws(() => validateSetting("banNotifyOrigins", Array(31).fill("a").map((v, i) => v + i)), /at most 30/);
  assert.deepEqual(validateSetting("banNotifyExcludedScenarios", "a,b,a"), ["a", "b"]);
});

test("the scenario list says which entry silences each scenario", async () => {
  const saved = { ...config };
  try {
    config.banNotifyExcludedScenarios = ["*honeypot*", "http-probing"];
    config.banNotifyScenarios = [];
    config.banNotifySuccessIgnoredScenarios = ["http-crawl-non_statics"];
    const result = await readNotifySettings({ readHistorySummary: history });
    assert.deepEqual(result.scenarios.map((item) => [item.scenario, item.excludedBy]), [["http-probing", "http-probing"], ["paddy73/honeypot-ssh", "*honeypot*"], ["home-assistant-login-bruteforce", null]]);
    assert.deepEqual(result.unmatched, [{ entry: "http-crawl-non_statics", suggestion: "" }]);
    assert.deepEqual(result.settings.map((item) => item.key).sort(), [...NOTIFY_KEYS].sort());
  } finally {
    Object.assign(config, saved);
  }
});

async function call(app, method, body, headers = {}) {
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/settings/notify`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json() };
  } finally {
    server.close();
  }
}

test("saving needs the action header and a login, and accepts only notification settings", async () => {
  const saved = { ...config };
  const app = express().use(notifySettingsRouter);
  try {
    clearRuntimeSettings();
    config.authToken = "";
    config.authUser = "";
    config.authPassword = "";
    const header = { "X-CrowdSec-Map-Action": "1" };
    assert.equal((await call(app, "POST", { settings: { banNotifyDigest: true } })).status, 403);
    assert.match((await call(app, "POST", { settings: { banNotifyDigest: true } }, header)).body.error, /needs a login/);
    config.authToken = "secret-token-for-tests";
    assert.match((await call(app, "POST", { settings: { attacksCacheSeconds: 5 } }, header)).body.error, /Not a notification setting/);
    const saved1 = await call(app, "POST", { settings: { banNotifyExcludedScenarios: ["http-probing", "*honeypot*"], banNotifyDigestHour: 6 } }, header);
    assert.equal(saved1.status, 200);
    assert.deepEqual(config.banNotifyExcludedScenarios, ["http-probing", "*honeypot*"]);
    assert.equal(config.banNotifyDigestHour, 6);
    assert.equal((await call(app, "POST", { settings: { banNotifyDigestHour: 30 } }, header)).status, 400);
    assert.equal(config.banNotifyDigestHour, 6);
  } finally {
    clearRuntimeSettings();
    Object.assign(config, saved);
  }
});

test("the backup carries the settings changed in the app and restores them", async () => {
  const saved = { ...config };
  try {
    clearRuntimeSettings();
    await importRuntimeOverrides({ banNotifyExcludedScenarios: ["*honeypot*"], banNotifyDigest: true, authToken: "never", banNotifyDigestHour: 99 });
    assert.deepEqual(exportRuntimeOverrides(), { banNotifyExcludedScenarios: ["*honeypot*"], banNotifyDigest: true });
    const backup = await buildBackup();
    assert.deepEqual(backup.appSettings, { banNotifyExcludedScenarios: ["*honeypot*"], banNotifyDigest: true });
    assert.deepEqual(parseBackup({ ...backup, allowlists: [] }).appSettings, backup.appSettings);
    assert.equal(parseBackup({ format: backup.format, backupVersion: 1 }).appSettings, null);
  } finally {
    clearRuntimeSettings();
    Object.assign(config, saved);
  }
});
