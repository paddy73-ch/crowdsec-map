import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { authMiddleware } from "../server/auth.js";
import { config } from "../server/config.js";
import { handleMessage } from "../server/mcp.js";
import { createToken, getWriteSettings, resetMcpState, setMcpEnabled, setWriteSettings } from "../server/mcpStore.js";
import { resetWriteLimits, writeBlockReason } from "../server/mcpWrite.js";
import { MCP_SETTING_KEYS, SETTING_DEFS, SETTING_GROUP_IDS, SETTING_KEYS, clearRuntimeSettings, listRuntimeSettings, loadRuntimeSettings, resetRuntimeSettings, updateRuntimeSettings, validateSetting } from "../server/runtimeSettings.js";

async function tempFile() {
  const dir = await mkdtemp(path.join(tmpdir(), "settings-"));
  config.mcpFile = path.join(dir, "mcp.json");
  config.mcpAuditFile = path.join(dir, "audit.jsonl");
  resetMcpState();
  clearRuntimeSettings();
  return path.join(dir, "settings.json");
}

test("only harmless settings can be changed, secrets and access settings never", () => {
  // Retention times delete data when lowered: changeable in the app with a confirmation, never through MCP.
  for (const key of ["historyRetentionDays", "protectionRetentionDays", "honeypotRetentionDays"]) assert.ok(!MCP_SETTING_KEYS.includes(key), key);
  for (const forbidden of ["authPassword", "authToken", "gotifyToken", "banNotifyWebhookUrl", "banNotifyGotifyToken", "actionsEnabled", "mcpFile", "lapiPassword"]) {
    assert.ok(!SETTING_KEYS.includes(forbidden), forbidden);
    assert.throws(() => validateSetting(forbidden, "x"), /Unknown or protected/);
  }
});

test("values are checked: type, range and list size", () => {
  assert.equal(validateSetting("banNotifyEnabled", true), true);
  assert.throws(() => validateSetting("banNotifyEnabled", "yes"), /true or false/);
  assert.equal(validateSetting("bouncerStaleMinutes", "15"), 15);
  assert.throws(() => validateSetting("bouncerStaleMinutes", 0), /from 1 to 1440/);
  assert.throws(() => validateSetting("attacksCacheSeconds", -1), /from 0 to 3600/);
  assert.throws(() => validateSetting("attacksCacheSeconds", true), /number/);
  assert.deepEqual(validateSetting("banNotifyOrigins", " crowdsec, CAPI ;; "), ["crowdsec", "CAPI"]);
  assert.throws(() => validateSetting("banNotifyOrigins", Array(31).fill("a")), /at most/);
});

test("an override changes config, is saved, shows the env value and can be reset", async () => {
  const file = await tempFile();
  const before = config.bouncerStaleMinutes;
  const list = await updateRuntimeSettings({ bouncerStaleMinutes: 42, banNotifyOrigins: ["crowdsec", "CAPI"] }, file);
  assert.equal(config.bouncerStaleMinutes, 42);
  assert.deepEqual(config.banNotifyOrigins, ["crowdsec", "CAPI"]);
  const item = list.find((entry) => entry.key === "bouncerStaleMinutes");
  assert.equal(item.overridden, true);
  assert.equal(item.envValue, before);
  assert.deepEqual(Object.keys(JSON.parse(await readFile(file, "utf8")).overrides).sort(), ["banNotifyOrigins", "bouncerStaleMinutes"]);
  await resetRuntimeSettings("bouncerStaleMinutes", file);
  assert.equal(config.bouncerStaleMinutes, before);
  assert.equal(listRuntimeSettings().find((entry) => entry.key === "banNotifyOrigins").overridden, true);
  await updateRuntimeSettings({ banNotifyOrigins: null }, file);
  assert.ok(listRuntimeSettings().every((entry) => !entry.overridden));
});

test("one wrong value changes nothing", async () => {
  const file = await tempFile();
  const before = config.bouncerStaleMinutes;
  await assert.rejects(() => updateRuntimeSettings({ bouncerStaleMinutes: 5, authPassword: "x" }, file), /protected/);
  assert.equal(config.bouncerStaleMinutes, before);
});

test("overrides are loaded at startup, broken entries are ignored", async () => {
  const file = await tempFile();
  await updateRuntimeSettings({ attacksCacheSeconds: 7 }, file);
  clearRuntimeSettings();
  assert.notEqual(config.attacksCacheSeconds, 7);
  await loadRuntimeSettings(file);
  assert.equal(config.attacksCacheSeconds, 7);
  await resetRuntimeSettings(undefined, file);
});

test("set_config has its own switch, needs no ACTIONS_ENABLED and is hidden when off", async () => {
  const file = await tempFile();
  config.settingsFile = file;
  const saved = { actions: config.actionsEnabled, demo: config.demoMode };
  try {
    config.actionsEnabled = false;
    config.demoMode = false;
    resetWriteLimits();
    await setMcpEnabled(true);
    const { token: secret } = await createToken("Claude", "actions").then((created) => (typeof created === "string" ? { token: created } : created));
    const token = { id: "t1", name: "Claude", level: "actions" };
    assert.match(await writeBlockReason("set_config", token), /switched off/);
    await setWriteSettings({ enabled: true, tools: { set_config: true }, settingGroups: { features: true } });
    assert.equal(await writeBlockReason("set_config", token), null);
    assert.match(await writeBlockReason("ban_ip", token), /ACTIONS_ENABLED/);
    const reply = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "set_config", arguments: { settings: { bouncerStaleMinutes: 33 } } } }, token);
    assert.equal(reply.result.isError, undefined);
    assert.equal(config.bouncerStaleMinutes, 33);
    const bad = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "set_config", arguments: { settings: { authPassword: "x" } } } }, token);
    assert.equal(bad.result.isError, true);
    assert.ok(secret);
  } finally {
    config.actionsEnabled = saved.actions;
    config.demoMode = saved.demo;
    clearRuntimeSettings();
  }
});

test("switching on the settings function needs the app login, also with AUTH_SCOPE=actions", () => {
  const settings = { authToken: "", authUser: "patrick", authPassword: "pw", authScope: "actions" };
  const run = (method, path) => {
    let passed = false;
    let status = 0;
    const response = { set: () => response, status: (code) => { status = code; return response; }, json: () => {} };
    authMiddleware(settings)({ path, method, get: () => "" }, response, () => { passed = true; });
    return { passed, status };
  };
  assert.deepEqual(run("POST", "/api/mcp/write"), { passed: false, status: 401 });
  assert.deepEqual(run("POST", "/api/mcp/settings/reset"), { passed: false, status: 401 });
});

test("every setting an AI may change belongs to a group, and the groups are off by default", async () => {
  await tempFile();
  assert.ok(MCP_SETTING_KEYS.every((key) => SETTING_GROUP_IDS.includes(SETTING_DEFS[key].group)));
  assert.ok(SETTING_GROUP_IDS.includes("honeypot"));
  const write = await getWriteSettings();
  assert.deepEqual(Object.keys(write.settingGroups).sort(), [...SETTING_GROUP_IDS].sort());
  assert.ok(Object.values(write.settingGroups).every((on) => on === false));
});

test("set_config refuses settings of a group that is switched off and changes nothing", async () => {
  const file = await tempFile();
  config.settingsFile = file;
  const saved = { actions: config.actionsEnabled, demo: config.demoMode };
  try {
    config.demoMode = false;
    resetWriteLimits();
    await setMcpEnabled(true);
    await setWriteSettings({ enabled: true, tools: { set_config: true }, settingGroups: { notifications: true } });
    const token = { id: "t1", name: "Claude", level: "actions" };
    const call = (settings) => handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "set_config", arguments: { settings } } }, token);
    const before = config.honeypotStaleMinutes;
    const blocked = await call({ banNotifyDigestHour: 11, honeypotStaleMinutes: before + 1 });
    assert.equal(blocked.result.isError, true);
    assert.match(blocked.result.content[0].text, /honeypotStaleMinutes[\s\S]*Honeypot/);
    assert.notEqual(config.banNotifyDigestHour, 11);
    assert.equal(config.honeypotStaleMinutes, before);
    const allowed = await call({ banNotifyDigestHour: 11 });
    assert.equal(allowed.result.isError, undefined);
    assert.equal(config.banNotifyDigestHour, 11);
    // a reset is a change too
    await setWriteSettings({ settingGroups: { notifications: false } });
    assert.equal((await call({ banNotifyDigestHour: null })).result.isError, true);
    assert.equal(config.banNotifyDigestHour, 11);
  } finally {
    config.actionsEnabled = saved.actions;
    config.demoMode = saved.demo;
    clearRuntimeSettings();
  }
});

test("an old settings file with 'Change settings' on keeps exactly what it allowed, an off one stays off", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "mcp-legacy-"));
  const file = path.join(dir, "mcp.json");
  config.mcpFile = file;
  const { writeFile } = await import("node:fs/promises");
  await writeFile(file, JSON.stringify({ enabled: true, tokens: [], write: { enabled: true, tools: { set_config: true, ban_ip: false } } }));
  resetMcpState();
  let write = await getWriteSettings();
  assert.ok(Object.values(write.settingGroups).every((on) => on === true));
  assert.equal(write.tools.ban_ip, false);
  await writeFile(file, JSON.stringify({ enabled: true, tokens: [], write: { enabled: true, tools: { set_config: false } } }));
  resetMcpState();
  write = await getWriteSettings();
  assert.ok(Object.values(write.settingGroups).every((on) => on === false));
  await writeFile(file, JSON.stringify({ enabled: true, tokens: [], write: { enabled: true, tools: { set_config: true }, settingGroups: { honeypot: false, notifications: true } } }));
  resetMcpState();
  write = await getWriteSettings();
  assert.equal(write.settingGroups.notifications, true);
  assert.equal(write.settingGroups.honeypot, false);
  assert.equal(write.settingGroups.features, false);
  await assert.rejects(() => setWriteSettings({ settingGroups: { passwords: true } }), /Unknown settings group/);
});

test("every read function has its own switch, on by default, and a switched-off one is hidden and refused", async () => {
  await tempFile();
  const { TOOLS } = await import("../server/mcp.js");
  const { READ_TOOLS, getReadSettings, setReadSettings, exportMcpState } = await import("../server/mcpStore.js");
  assert.deepEqual(TOOLS.map((tool) => tool.name), READ_TOOLS);
  assert.ok(Object.values((await getReadSettings()).tools).every((on) => on === true));
  await assert.rejects(() => setReadSettings({ tools: { format_disk: false } }), /Unknown tool/);
  const token = { id: "t1", name: "Claude", level: "read" };
  const list = async () => (await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, token)).result.tools.map((tool) => tool.name);
  assert.ok((await list()).includes("get_stats"));
  await setReadSettings({ tools: { get_stats: false } });
  assert.ok(!(await list()).includes("get_stats"));
  assert.ok((await list()).includes("get_alerts"));
  const refused = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "get_stats", arguments: {} } }, token);
  assert.equal(refused.result.isError, true);
  assert.match(refused.result.content[0].text, /get_stats is switched off in Settings > AI access/);
  assert.equal((await exportMcpState()).read.tools.get_stats, false);
  await setReadSettings({ tools: { get_stats: true } });
  assert.ok((await list()).includes("get_stats"));
});

test("an old settings file without read switches keeps every read function on", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "mcp-readlegacy-"));
  const file = path.join(dir, "mcp.json");
  config.mcpFile = file;
  const { writeFile } = await import("node:fs/promises");
  await writeFile(file, JSON.stringify({ enabled: true, tokens: [], write: { enabled: false } }));
  resetMcpState();
  const { getReadSettings } = await import("../server/mcpStore.js");
  assert.ok(Object.values((await getReadSettings()).tools).every((on) => on === true));
});

test("home position: exact coordinates, only in the app, env value stays the fallback", async () => {
  assert.deepEqual(validateSetting("home", { latitude: 47.123456, longitude: 9.654321 }), { latitude: 47.123456, longitude: 9.654321 });
  assert.deepEqual(validateSetting("home", "47.5, -9.25"), { latitude: 47.5, longitude: -9.25 });
  for (const bad of [null, "", "47", { latitude: 91, longitude: 0 }, { latitude: 0, longitude: 181 }, { latitude: true, longitude: 1 }, { latitude: "", longitude: 1 }, "a,b"]) {
    assert.throws(() => validateSetting("home", bad), /latitude/, JSON.stringify(bad));
  }
  assert.ok(!MCP_SETTING_KEYS.includes("home"), "an AI may not move the home pin");
  const file = await tempFile();
  const before = config.home;
  await updateRuntimeSettings({ home: { latitude: 46.9481, longitude: 7.4474 } }, file);
  assert.deepEqual(config.home, { latitude: 46.9481, longitude: 7.4474 });
  await assert.rejects(updateRuntimeSettings({ home: "1,2" }, file, { mcp: true }), /Only changeable in the app/);
  await updateRuntimeSettings({ home: null }, file);
  assert.deepEqual(config.home, before);
});
