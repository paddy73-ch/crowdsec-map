import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { authMiddleware } from "../server/auth.js";
import { config } from "../server/config.js";
import { TOOLS, handleMessage, readAlerts } from "../server/mcp.js";
import { createToken, isMcpEnabled, listTokens, readAudit, recordAudit, resetMcpState, revokeToken, setMcpEnabled, verifyToken } from "../server/mcpStore.js";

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
