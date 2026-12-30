import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { cleanLocalSettings, parseBackup, planAllowlistImport, secondsUntil } from "../server/backup.js";
import { config } from "../server/config.js";
import { createToken, exportMcpState, importMcpState, listTokens, resetMcpState, revokeToken, setMcpEnabled, verifyToken } from "../server/mcpStore.js";

async function freshStore() {
  const dir = await mkdtemp(path.join(tmpdir(), "backup-"));
  config.mcpFile = path.join(dir, "mcp.json");
  config.mcpAuditFile = path.join(dir, "audit.jsonl");
  resetMcpState();
}

test("export holds token hashes, never the token, and a restore after a restart keeps the token working", async () => {
  await freshStore();
  await setMcpEnabled(true);
  const created = await createToken("Claude", "actions");
  const exported = await exportMcpState();
  assert.equal(JSON.stringify(exported).includes(created.token), false);
  assert.equal(exported.tokens[0].hash.length, 64);

  // Re-reading the file from disk after a restart, then restoring this same
  // installation's own backup, is a safe no-op: the token is already there,
  // and the signatures in `exported` verify against this same mcp.json's own
  // signingSecret, so nothing is rejected as foreign either.
  resetMcpState();
  const result = await importMcpState(exported);
  assert.deepEqual(result, { enabled: true, tokensAdded: 0, tokensSkipped: 1 });
  assert.equal((await verifyToken(created.token))?.level, "actions");
  assert.equal((await listTokens()).length, 1);
  assert.equal((await readFile(config.mcpFile, "utf8")).includes(created.token), false);
});

test("import rejects a token entry forged for a different installation", async () => {
  await freshStore();
  await setMcpEnabled(true);
  const created = await createToken("Claude", "actions");
  const exported = await exportMcpState();

  // A different installation (its own mcp.json, its own signingSecret) can
  // never make its export re-admit a token hash it did not itself sign, even
  // when it copies another installation's hash and signature verbatim.
  await freshStore();
  const result = await importMcpState(exported);
  assert.equal(result.tokensAdded, 0);
  assert.equal(result.tokensSkipped, 1);
  assert.equal(await verifyToken(created.token), null);
});

test("a revoked token is rejected immediately when replayed from an old signed backup", async () => {
  await freshStore();
  const created = await createToken("Claude", "actions");
  const exported = await exportMcpState();
  await revokeToken(created.id);

  const result = await importMcpState(exported);
  assert.equal(result.tokensAdded, 0);
  assert.equal(result.tokensSkipped, 1);
  assert.equal(await verifyToken(created.token), null);
});

test("a revoked token loaded from the old {hash, revokedAt} record shape still stays rejected", async () => {
  await freshStore();
  const created = await createToken("Claude", "actions");
  const exported = await exportMcpState();
  await revokeToken(created.id);

  // Simulate an mcp.json written while revokedHashes still held {hash, revokedAt}
  // objects instead of plain hash strings.
  const onDisk = JSON.parse(await readFile(config.mcpFile, "utf8"));
  onDisk.revokedHashes = [{ hash: exported.tokens[0].hash, revokedAt: Date.now() }];
  await writeFile(config.mcpFile, JSON.stringify(onDisk));
  resetMcpState();

  const result = await importMcpState(exported);
  assert.equal(result.tokensAdded, 0);
  assert.equal(result.tokensSkipped, 1);
  assert.equal(await verifyToken(created.token), null);
});

test("a revoked token stays rejected even after many other tokens are revoked later", async () => {
  await freshStore();
  const created = await createToken("Claude", "actions");
  const exported = await exportMcpState();
  await revokeToken(created.id);

  // Plenty more revocations happen later; the first one must not be forgotten.
  for (let i = 0; i < 205; i += 1) {
    const other = await createToken(`other-${i}`);
    await revokeToken(other.id);
  }

  const result = await importMcpState(exported);
  assert.equal(result.tokensAdded, 0);
  assert.equal(result.tokensSkipped, 1);
  assert.equal(await verifyToken(created.token), null);
});

test("import skips duplicates and invalid tokens", async () => {
  await freshStore();
  const created = await createToken("a");
  const state = await exportMcpState();
  state.tokens.push({ id: "x", name: "bad", level: "root", hash: "f".repeat(64) }, { id: "y", name: "bad", level: "read", hash: "nothex" });
  const result = await importMcpState(state);
  assert.equal(result.tokensAdded, 0);
  assert.equal(result.tokensSkipped, 3);
  assert.equal((await verifyToken(created.token))?.name, "a");
});

test("write switches only stay on while MCP is on", async () => {
  await freshStore();
  await importMcpState({ enabled: false, write: { enabled: true, tools: { ban_ip: true } } });
  assert.equal((await exportMcpState()).write.enabled, false);
});

test("a backup's own signed settings are restored exactly, an unsigned one changes nothing", async () => {
  await freshStore();
  await setMcpEnabled(true);
  const exported = await exportMcpState();

  // No settingsSig at all (pre-signature backup, or a tampered one): the
  // existing enabled/write/read stay exactly as they are.
  await importMcpState({ enabled: false, write: { enabled: true, tools: { ban_ip: true } }, tokens: [] });
  assert.equal((await exportMcpState()).enabled, true);
  assert.equal((await exportMcpState()).write.enabled, false);

  // The installation's own export, including its settingsSig, restores
  // enabled/write/read exactly as they were when exported.
  await setMcpEnabled(false);
  await importMcpState(exported);
  assert.equal((await exportMcpState()).enabled, true);
});

test("parseBackup rejects foreign files and drops bad allowlist entries", () => {
  assert.throws(() => parseBackup({}), /not a CrowdSec Map backup/);
  assert.throws(() => parseBackup({ format: "crowdsec-map-backup", backupVersion: 99 }), /newer version/);
  const parsed = parseBackup({
    format: "crowdsec-map-backup",
    backupVersion: 1,
    allowlists: [
      { name: "ok", description: "a\nb", items: [{ value: "1.2.3.4", description: "home" }, { value: "nope" }] },
      { name: "bad name!", items: [] }
    ]
  });
  assert.equal(parsed.allowlists.length, 1);
  assert.equal(parsed.allowlists[0].description, "a b");
  assert.deepEqual(parsed.allowlists[0].items.map((item) => item.value), ["1.2.3.4"]);
});

test("allowlist plan skips present and expired entries and converts expiry to seconds", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  const wanted = [{ name: "l", description: "", items: [
    { value: "1.1.1.1", description: "", expiration: "0001-01-01T00:00:00Z" },
    { value: "2.2.2.2", description: "", expiration: "" },
    { value: "3.3.3.3", description: "", expiration: "2025-12-31T00:00:00Z" },
    { value: "4.4.4.4", description: "", expiration: "2026-01-01T01:00:00Z" }
  ] }];
  const { plan, skipped } = planAllowlistImport(wanted, [{ name: "l", items: [{ value: "2.2.2.2" }] }], now);
  assert.deepEqual(plan[0].items.map((item) => [item.value, item.seconds]), [["1.1.1.1", null], ["4.4.4.4", 3600]]);
  assert.equal(skipped, 2);
  assert.equal(secondsUntil("", now), null);
});

test("only own localStorage keys are accepted", () => {
  assert.deepEqual(cleanLocalSettings({ "crowdsec-map-theme": "light", other: "x", "crowdsec-map-n": 5 }), { "crowdsec-map-theme": "light" });
});
