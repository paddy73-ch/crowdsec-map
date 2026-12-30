import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { authMiddleware } from "../server/auth.js";
import { config } from "../server/config.js";
import { recordHistory } from "../server/history.js";
import { TOOLS, handleMessage, readAlerts } from "../server/mcp.js";
import { WRITE_TOOLS, DEFAULT_SHORTCUTS, createToken, getShortcuts, getWriteSettings, setShortcuts, isMcpEnabled, listTokens, readAudit, recordAudit, resetMcpState, revokeToken, setMcpEnabled, setWriteSettings, verifyToken } from "../server/mcpStore.js";
import { WRITE_TOOL_DEFS, assertBanAllowed, resetWriteLimits, writeBlockReason } from "../server/mcpWrite.js";
import { wrapUntrusted } from "../server/mcpUntrusted.js";

async function freshStore() {
  const dir = await mkdtemp(path.join(tmpdir(), "mcp-"));
  config.mcpFile = path.join(dir, "mcp.json");
  config.mcpAuditFile = path.join(dir, "audit.jsonl");
  resetMcpState();
  return dir;
}

test("MCP is off by default and tokens verify only until revoked", async () => {
  await freshStore();
  assert.equal(await isMcpEnabled(), false);
  const created = await createToken("Claude Desktop");
  assert.match(created.token, /^csm_/);
  assert.equal((await verifyToken(created.token))?.name, "Claude Desktop");
  assert.equal(await verifyToken("csm_wrong"), null);
  assert.equal(await verifyToken(""), null);
  assert.equal(Object.hasOwn((await listTokens())[0], "hash"), false);
  await revokeToken(created.id);
  assert.equal(await verifyToken(created.token), null);
});

test("only a hash of the token is stored", async () => {
  await freshStore();
  const created = await createToken("x");
  assert.equal((await readFile(config.mcpFile, "utf8")).includes(created.token), false);
});

test("enabled flag and token limit persist", async () => {
  await freshStore();
  await setMcpEnabled(true);
  resetMcpState();
  assert.equal(await isMcpEnabled(), true);
  for (let i = 0; i < 10; i += 1) await createToken(`t${i}`);
  await assert.rejects(() => createToken("one too many"), /At most/);
});

test("protocol: initialize, tools/list, ping, unknown method, notifications", async () => {
  await freshStore();
  const init = await handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }, null);
  assert.equal(init.result.protocolVersion, "2025-03-26");
  assert.equal(init.result.serverInfo.name, "crowdsec-map");
  const list = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, null);
  assert.equal(list.result.tools.length, TOOLS.length);
  assert.ok(list.result.tools.every((tool) => tool.annotations.readOnlyHint));
  assert.deepEqual((await handleMessage({ jsonrpc: "2.0", id: 3, method: "ping" }, null)).result, {});
  assert.equal((await handleMessage({ jsonrpc: "2.0", id: 4, method: "nope" }, null)).error.code, -32601);
  assert.equal(await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, null), null);
  assert.equal((await handleMessage({ id: 5 }, null)).error.code, -32600);
});

test("no tool name suggests a write action", () => {
  assert.ok(TOOLS.every((tool) => /^(get|run)_/.test(tool.name)));
});

test("tools/call returns text, reports errors as tool errors and writes the audit log", async () => {
  await freshStore();
  const tools = [
    { name: "ok_tool", description: "", inputSchema: {}, run: async (args) => ({ echo: args.value }) },
    { name: "bad_tool", description: "", inputSchema: {}, run: async () => { throw new Error("boom"); } }
  ];
  const token = { id: "t1", name: "Claude" };
  const ok = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "ok_tool", arguments: { value: "x" } } }, token, tools);
  assert.deepEqual(JSON.parse(ok.result.content[0].text), { echo: "x" });
  const bad = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "bad_tool" } }, token, tools);
  assert.equal(bad.result.isError, true);
  const unknown = await handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "missing" } }, token, tools);
  assert.equal(unknown.error.code, -32602);
  const audit = await readAudit(10);
  assert.equal(audit.length, 2);
  assert.equal(audit[0].tool, "bad_tool");
  assert.equal(audit[0].ok, false);
  assert.equal(audit[1].token, "Claude");
});

test("audit log keeps the newest entries first", async () => {
  await freshStore();
  await recordAudit({ tool: "a" });
  await recordAudit({ tool: "b" });
  assert.deepEqual((await readAudit(10)).map((entry) => entry.tool), ["b", "a"]);
});

test("get_alerts filters by ip, scenario, country and age", async () => {
  const now = Date.now();
  const alerts = [
    { id: "1", ip: "1.2.3.4", scenario: "http-probing", country: "CH", asName: "AS1 Foo", createdAt: new Date(now - 3_600_000).toISOString(), origin: "crowdsec" },
    { id: "2", ip: "5.6.7.8", scenario: "ssh-bf", country: "DE", asName: "AS2 Bar", createdAt: new Date(now - 48 * 3_600_000).toISOString(), origin: "CAPI" }
  ];
  const loader = async () => ({ source: "test", alerts });
  assert.equal((await readAlerts({ ip: "1.2.3.4" }, loader)).matched, 1);
  assert.equal((await readAlerts({ scenario: "SSH" }, loader)).alerts[0].id, "2");
  assert.equal((await readAlerts({ country: "ch" }, loader)).matched, 1);
  assert.equal((await readAlerts({ hours: 24 }, loader)).matched, 1);
  assert.equal((await readAlerts({ limit: 1 }, loader)).returned, 1);
  await assert.rejects(() => readAlerts({ ip: "nope" }, loader), /Invalid IP/);
});

test("the login middleware lets /mcp through because it checks its own token", () => {
  const settings = { authToken: "secret", authUser: "", authPassword: "", authScope: "all" };
  let passed = false;
  authMiddleware(settings)({ path: "/mcp", method: "POST", get: () => "" }, {}, () => { passed = true; });
  assert.equal(passed, true);
});

// --- Step 2: write tools ---------------------------------------------------

async function writeSetup({ actions = true, master = true, tools = [], level = "actions" } = {}) {
  await freshStore();
  resetWriteLimits();
  config.actionsEnabled = actions;
  config.demoMode = false;
  await setMcpEnabled(true);
  await setWriteSettings({ enabled: master, tools: Object.fromEntries(tools.map((name) => [name, true])) });
  return { id: "t1", name: "Claude", level };
}

test("every write function is off by default and has its own switch", async () => {
  await freshStore();
  const write = await getWriteSettings();
  assert.equal(write.enabled, false);
  assert.deepEqual(Object.keys(write.tools), WRITE_TOOLS);
  assert.ok(Object.values(write.tools).every((value) => value === false));
  assert.deepEqual(WRITE_TOOL_DEFS.map((tool) => tool.name), WRITE_TOOLS);
  await assert.rejects(() => setWriteSettings({ tools: { format_disk: true } }), /Unknown tool/);
});

test("the server instructions say what the token can really do", async () => {
  const saved = config.actionsEnabled;
  try {
    const ask = (token) => handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, token);
    let token = await writeSetup({ tools: ["ban_ip"], level: "read" });
    assert.match((await ask(token)).result.instructions, /^Read-only access.*cannot change anything/);
    token = await writeSetup({ actions: false, tools: ["ban_ip"] });
    assert.match((await ask(token)).result.instructions, /^Read-only/);
    token = await writeSetup({ tools: ["ban_ip"] });
    const text = (await ask(token)).result.instructions;
    assert.match(text, /can also change things: ban_ip\./);
    assert.doesNotMatch(text, /Read-only|allowlist_ip/);
  } finally {
    config.actionsEnabled = saved;
  }
});

test("a write tool needs ACTIONS_ENABLED, the master, its own switch and an actions token", async () => {
  const saved = config.actionsEnabled;
  try {
    let token = await writeSetup({ actions: false, tools: ["ban_ip"] });
    assert.match(await writeBlockReason("ban_ip", token), /ACTIONS_ENABLED/);
    token = await writeSetup({ master: false, tools: ["ban_ip"] });
    assert.match(await writeBlockReason("ban_ip", token), /switched off/);
    token = await writeSetup({ tools: ["delete_decisions"] });
    assert.match(await writeBlockReason("ban_ip", token), /ban_ip is switched off/);
    token = await writeSetup({ tools: ["ban_ip"], level: "read" });
    assert.match(await writeBlockReason("ban_ip", token), /read only/);
    token = await writeSetup({ tools: ["ban_ip"] });
    assert.equal(await writeBlockReason("ban_ip", token), null);
    assert.match(await writeBlockReason("allowlist_ip", token), /switched off/);
  } finally {
    config.actionsEnabled = saved;
  }
});

test("switching MCP off also switches the write master off", async () => {
  const saved = config.actionsEnabled;
  try {
    await writeSetup({ tools: ["ban_ip"] });
    await setMcpEnabled(false);
    const write = await getWriteSettings();
    assert.equal(write.enabled, false);
    assert.equal(write.tools.ban_ip, true);
  } finally {
    config.actionsEnabled = saved;
  }
});

test("tools/list shows only the write tools that are allowed for the token", async () => {
  const saved = config.actionsEnabled;
  try {
    const token = await writeSetup({ tools: ["ban_ip", "allowlist_ip"] });
    const names = (await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, token)).result.tools.map((tool) => tool.name);
    assert.ok(names.includes("ban_ip") && names.includes("allowlist_ip"));
    assert.ok(!names.includes("delete_decisions") && !names.includes("allowlist_permanent"));
    const readOnly = (await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { ...token, level: "read" })).result.tools.map((tool) => tool.name);
    assert.ok(!readOnly.includes("ban_ip"));
  } finally {
    config.actionsEnabled = saved;
  }
});

test("calling a switched-off write tool fails and is audited", async () => {
  const saved = config.actionsEnabled;
  try {
    const token = await writeSetup({ tools: [] });
    const reply = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "delete_decisions", arguments: { ip: "8.8.8.8" } } }, token);
    assert.equal(reply.result.isError, true);
    assert.match(reply.result.content[0].text, /switched off/);
    const [entry] = await readAudit(1);
    assert.equal(entry.write, true);
    assert.equal(entry.ok, false);
  } finally {
    config.actionsEnabled = saved;
  }
});

test("ban protection refuses internal, own, caller and allowlisted addresses", async () => {
  const deps = {
    readPublicTargetIp: async () => ({ ip: "203.0.113.5" }),
    readAllowlists: async () => ({ lists: [{ items: [{ value: "198.51.100.0/24" }, { value: "192.0.2.9" }, { value: "2001:db8::/32" }] }] })
  };
  await assert.rejects(() => assertBanAllowed("192.168.1.10", {}, deps), /internal/);
  await assert.rejects(() => assertBanAllowed("127.0.0.1", {}, deps), /internal/);
  await assert.rejects(() => assertBanAllowed("8.8.8.8", { ip: "::ffff:8.8.8.8" }, deps), /came from/);
  await assert.rejects(() => assertBanAllowed("203.0.113.5", {}, deps), /own public/);
  await assert.rejects(() => assertBanAllowed("198.51.100.77", {}, deps), /allowlist/);
  await assert.rejects(() => assertBanAllowed("192.0.2.9", {}, deps), /allowlist/);
  await assert.rejects(() => assertBanAllowed("2001:db8::5", {}, deps), /allowlist/);
  await assert.doesNotReject(() => assertBanAllowed("45.9.9.9", { ip: "1.1.1.1" }, deps));
});

test("write tokens can be created with the actions level only", async () => {
  await freshStore();
  assert.equal((await createToken("rw", "actions")).level, "actions");
  await assert.rejects(() => createToken("x", "admin"), /Unknown access level/);
});

test("shortcuts: saved, validated, offered as prompts and readable with get_shortcut", async () => {
  await freshStore();
  // Ready to use from the start: the defaults, until something is saved.
  assert.deepEqual((await handleMessage({ jsonrpc: "2.0", id: 1, method: "prompts/list" }, null)).result.prompts.map((item) => item.name), DEFAULT_SHORTCUTS.map((item) => item.name));
  await setShortcuts([{ name: "Weekly-Report", title: "Weekly report", text: "Summarise the week." }]);
  assert.equal((await getShortcuts())[0].name, "weekly-report");
  const init = await handleMessage({ jsonrpc: "2.0", id: 2, method: "initialize", params: {} }, null);
  assert.ok(init.result.capabilities.prompts);
  const prompts = (await handleMessage({ jsonrpc: "2.0", id: 3, method: "prompts/list" }, null)).result.prompts;
  assert.equal(prompts[0].name, "weekly-report");
  const got = (await handleMessage({ jsonrpc: "2.0", id: 4, method: "prompts/get", params: { name: "weekly-report" } }, null)).result;
  assert.equal(got.messages[0].content.text, "Summarise the week.");
  assert.equal((await handleMessage({ jsonrpc: "2.0", id: 5, method: "prompts/get", params: { name: "nope" } }, null)).error.code, -32602);
  const call = (name) => handleMessage({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "get_shortcut", arguments: name ? { name } : {} } }, null);
  assert.match((await call()).result.content[0].text, /weekly-report/);
  assert.match((await call("weekly-report")).result.content[0].text, /Summarise the week/);
  assert.equal((await call("nope")).result.isError, true);
  await assert.rejects(() => setShortcuts([{ name: "bad name", text: "x" }]), /Invalid shortcut/);
  await assert.rejects(() => setShortcuts([{ name: "a", text: "x" }, { name: "a", text: "y" }]), /Invalid shortcut/);
});

test("ban_wave is off by default, previews unless dryRun is false, and get_waves is a read tool", async () => {
  const saved = config.actionsEnabled;
  try {
    const off = await writeSetup({ tools: [] });
    assert.match(await writeBlockReason("ban_wave", off), /switched off/);
    const on = await writeSetup({ tools: ["ban_wave"] });
    assert.equal(await writeBlockReason("ban_wave", on), null);
    assert.equal(await writeBlockReason("ban_wave", { ...on, level: "read" }) !== null, true);
    const def = WRITE_TOOL_DEFS.find((tool) => tool.name === "ban_wave");
    assert.ok(def.inputSchema.required.includes("duration"));
    assert.ok(TOOLS.some((tool) => tool.name === "get_waves"));
  } finally {
    config.actionsEnabled = saved;
  }
});

test("get_waves -> ban_wave round trip: a wrapped scenario copied back verbatim still finds the wave", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "mcp-wave-"));
  config.historyDatabaseFile = path.join(dir, "history.sqlite");
  config.historyFile = path.join(dir, "history.jsonl");
  const DAY = 24 * 60 * 60 * 1000;
  const at = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
  const alerts = Array.from({ length: 5 }, (_, index) => ({
    id: `wave-${index}`,
    ip: `203.0.113.${10 + index}`,
    createdAt: at(2 - index * 0.01),
    asName: "Example Net",
    asNumber: "64500",
    scenario: "http-probing",
    country: "US"
  }));
  await recordHistory(alerts);

  const waves = await TOOLS.find((tool) => tool.name === "get_waves").run({});
  const wave = waves.items.find((item) => item.asNumber === "64500");
  assert.ok(wave, "the wave must show up in get_waves");
  // get_waves hands the scenario out wrapped as untrusted external data (see server/mcpUntrusted.js);
  // this is exactly the value a model that echoes the field back into ban_wave would send.
  assert.equal(wave.scenario, wrapUntrusted("http-probing"));

  const saved = { actionsEnabled: config.actionsEnabled, demoMode: config.demoMode, publicTargetIp: config.publicTargetIp, crowdsecContainer: config.crowdsecContainer };
  try {
    config.actionsEnabled = true;
    config.demoMode = false;
    config.publicTargetIp = "203.0.113.250"; // static value: skips the real network lookup
    config.crowdsecContainer = "";
    const result = await WRITE_TOOL_DEFS.find((tool) => tool.name === "ban_wave")
      .run({ asNumber: wave.asNumber, scenario: wave.scenario, firstSeen: wave.firstSeen, duration: "24h", dryRun: true }, { ip: "203.0.113.250" });
    // Before the fix this threw "This wave is no longer in the history. Refresh the list.",
    // because the wrapped scenario text no longer matched the raw text stored in the history db.
    assert.equal(result.dryRun, true);
    assert.equal(result.total, 5);
    assert.equal(result.wouldBan, 5);
    assert.equal(result.scenario, wrapUntrusted("http-probing"));
  } finally {
    Object.assign(config, saved);
  }
});

test("shortcuts: saving an empty list removes the defaults for good", async () => {
  await freshStore();
  await setShortcuts([]);
  resetMcpState();
  assert.deepEqual(await getShortcuts(), []);
});
