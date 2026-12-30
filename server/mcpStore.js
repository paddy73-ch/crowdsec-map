import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { appendFile, chmod, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { SETTING_GROUP_IDS } from "./runtimeSettings.js";

// Settings, access tokens and audit log of the MCP server (server/mcp.js).
// Everything is off until someone switches it on in Settings > AI access (MCP).
// Tokens are shown once when they are created; only a SHA-256 hash is stored.

export const MAX_TOKENS = 10;
const AUDIT_MAX_BYTES = 1024 * 1024;
const AUDIT_KEEP_LINES = 500;
// How long a revoked token can still be brought back by restoring a backup
// that predates the revoke - long enough to undo an accidental revoke right
// after it happens, short enough that a backup from well before that (lost,
// leaked, or replayed much later by someone who still has its signature)
// cannot resurrect a token that was meant to stay revoked.
const REVOCATION_GRACE_MS = 5 * 60 * 1000;
// How many revoked hashes to remember past the grace window; oldest drop first.
const MAX_REVOKED_HASHES = 200;
// "read": query tools only. "actions": may also use the write tools that are switched on.
const LEVELS = ["read", "actions"];
// Every write tool has its own switch; all are off until someone turns them on.
export const WRITE_TOOLS = ["ban_ip", "delete_decisions", "allowlist_ip", "allowlist_permanent", "allowlist_remove", "ban_wave", "set_config"];

// The read tools. Each has its own switch; all are on by default (reading was always on), switching one off hides and refuses it.
export const READ_TOOLS = ["get_decisions", "get_alerts", "get_stats", "get_ip_info", "get_history", "get_bouncers", "get_allowlists", "run_diagnostics", "get_config", "get_shortcut", "get_waves"];

function normalizeRead(value) {
  return { tools: Object.fromEntries(READ_TOOLS.map((name) => [name, value?.tools?.[name] !== false])) };
}

// Shortcuts: prompts that a person defines (Settings > AI access). They are plain text for the AI and give no extra rights.
export const MAX_SHORTCUTS = 20;
const SHORTCUT_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export function normalizeShortcuts(value, { strict = false } = {}) {
  const out = [];
  for (const item of Array.isArray(value) ? value : []) {
    const name = String(item?.name || "").trim().toLowerCase();
    const text = String(item?.text || "").trim();
    const title = String(item?.title || "").trim().slice(0, 80);
    const valid = SHORTCUT_NAME.test(name) && text && text.length <= 4000 && !out.some((entry) => entry.name === name);
    if (!valid) {
      if (strict) throw Object.assign(new Error(`Invalid shortcut "${name}": use 1-40 letters, digits, - or _, a unique name and a text of up to 4000 characters.`), { status: 400 });
      continue;
    }
    out.push({ name, title, text });
  }
  if (strict && out.length > MAX_SHORTCUTS) throw Object.assign(new Error(`At most ${MAX_SHORTCUTS} shortcuts.`), { status: 400 });
  return out.slice(0, MAX_SHORTCUTS);
}

// Ready to use from the start, until shortcuts are saved for the first time. Plain text: they give the AI no extra rights.
export const DEFAULT_SHORTCUTS = [
  { name: "weekly-report", title: "Weekly report", text: "Write a weekly report for the last 7 days: number of attacks, bans, the countries, providers and scenarios that stand out and which providers are new this week. Use get_stats and get_history with days=7 and compare with the 7 days before. Keep it short." },
  { name: "ban-wave", title: "Ban the current attack wave", text: "Call get_waves and pick the active wave with the most addresses. Tell me provider, scenario and number of addresses, then preview with ban_wave (dryRun true) for 24h and show me how many would be banned and which addresses are protected. Only after I answer yes, call ban_wave again with dryRun false. Never ban without my yes." },
  { name: "check-ip", title: "Check an IP", text: "I will give you an IP address. Look it up with get_ip_info, say why it is banned or not, how dangerous it looks and what you would do. Change nothing." }
];

function defaultWrite() {
  return { enabled: false, tools: Object.fromEntries(WRITE_TOOLS.map((name) => [name, false])), settingGroups: Object.fromEntries(SETTING_GROUP_IDS.map((id) => [id, false])) };
}

function normalizeWrite(value) {
  const base = defaultWrite();
  base.enabled = value?.enabled === true;
  for (const name of WRITE_TOOLS) base.tools[name] = value?.tools?.[name] === true;
  // Before the groups existed, "Change settings" allowed every setting: keep exactly that for an old file, never more.
  const legacy = value && value.settingGroups === undefined && value.tools?.set_config === true;
  for (const id of SETTING_GROUP_IDS) base.settingGroups[id] = legacy || value?.settingGroups?.[id] === true;
  return base;
}

// OAuth (server/mcpOAuth.js): registered clients and the grants a person approved.
// Grants keep only hashes of their refresh token; access tokens live in memory.
function normalizeOAuth(value) {
  return {
    clients: Array.isArray(value?.clients) ? value.clients.filter((item) => item && item.id && Array.isArray(item.redirectUris)) : [],
    grants: Array.isArray(value?.grants) ? value.grants.filter((item) => item && item.id && item.refreshHash) : []
  };
}

let state = null;
const accessTokens = new Map();
let writeQueue = Promise.resolve();

export function resetMcpState() {
  state = null;
  accessTokens.clear();
}

function hashToken(token) {
  return createHash("sha256").update(String(token)).digest();
}

// Authenticity of a backup: a token entry or the enabled/write/read switches
// are only accepted from an imported file if they carry an HMAC made with
// *this* installation's own signingSecret, which is generated once, kept only
// in the local mcp state file and never included in an export. This stops a
// crafted or tampered backup from injecting a chosen token hash or flipping
// the switches on: only a file this installation itself produced verifies.
function newSigningSecret() {
  return randomBytes(32).toString("base64url");
}

function hmacHex(secret, message) {
  return createHmac("sha256", secret).update(message).digest("hex");
}

function verifySignature(secret, message, givenHex) {
  if (typeof givenHex !== "string" || !/^[0-9a-f]+$/i.test(givenHex)) return false;
  const expected = Buffer.from(hmacHex(secret, message), "hex");
  const given = Buffer.from(givenHex, "hex");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function tokenSigPayload(id, hash, level) {
  return `${id}:${hash}:${level}`;
}

function tokenSignature(secret, item) {
  return hmacHex(secret, tokenSigPayload(item.id, item.hash, item.level));
}

// A canonical, fixed-order representation of the enabled/write/read switches,
// independent of key order in the (possibly attacker-supplied) input, so the
// same settings always sign and verify the same way.
function settingsSigPayload(enabled, write, read) {
  const w = normalizeWrite(write);
  const r = normalizeRead(read);
  return JSON.stringify({
    enabled: Boolean(enabled),
    write: { enabled: w.enabled, tools: WRITE_TOOLS.map((name) => w.tools[name]), settingGroups: SETTING_GROUP_IDS.map((id) => w.settingGroups[id]) },
    read: { tools: READ_TOOLS.map((name) => r.tools[name]) }
  });
}

function settingsSignature(secret, enabled, write, read) {
  return hmacHex(secret, settingsSigPayload(enabled, write, read));
}

async function load(file = config.mcpFile) {
  if (state) return state;
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    state = {
      enabled: parsed.enabled === true,
      tokens: Array.isArray(parsed.tokens) ? parsed.tokens.filter((item) => item && item.id && item.hash) : [],
      write: normalizeWrite(parsed.write),
      read: normalizeRead(parsed.read),
      oauth: normalizeOAuth(parsed.oauth),
      shortcuts: parsed.shortcuts === undefined ? normalizeShortcuts(DEFAULT_SHORTCUTS) : normalizeShortcuts(parsed.shortcuts),
      // Generated once and kept forever once something is first saved; never exported.
      signingSecret: typeof parsed.signingSecret === "string" && parsed.signingSecret ? parsed.signingSecret : newSigningSecret(),
      // Hashes of revoked tokens, kept past the grace window so a backup that
      // predates the revoke cannot bring them back; never exported.
      revokedHashes: Array.isArray(parsed.revokedHashes) ? parsed.revokedHashes.filter((item) => item && /^[0-9a-f]{64}$/.test(item.hash) && Number.isFinite(item.revokedAt)) : []
    };
  } catch {
    state = { enabled: false, tokens: [], write: defaultWrite(), read: normalizeRead(), oauth: normalizeOAuth(), shortcuts: normalizeShortcuts(DEFAULT_SHORTCUTS), signingSecret: newSigningSecret(), revokedHashes: [] };
  }
  return state;
}

function save(file = config.mcpFile) {
  writeQueue = writeQueue.then(async () => {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    await writeFile(temp, JSON.stringify(state, null, 2), { mode: 0o600 });
    await rename(temp, file);
    await chmod(file, 0o600).catch(() => {});
  });
  return writeQueue;
}

function publicToken(item) {
  return { id: item.id, name: item.name, level: item.level, createdAt: item.createdAt, lastUsedAt: item.lastUsedAt || "" };
}

export async function isMcpEnabled() {
  return (await load()).enabled;
}

export async function setMcpEnabled(enabled) {
  const current = await load();
  current.enabled = Boolean(enabled);
  // Switching MCP off also switches the write master off, so it never comes back on by itself.
  if (!current.enabled) current.write.enabled = false;
  await save();
  return current.enabled;
}

export async function getShortcuts() {
  return (await load()).shortcuts.map((item) => ({ ...item }));
}

export async function setShortcuts(list) {
  const current = await load();
  current.shortcuts = normalizeShortcuts(list, { strict: true });
  await save();
  return current.shortcuts.map((item) => ({ ...item }));
}

export async function getWriteSettings() {
  const { write } = await load();
  return { enabled: write.enabled, tools: { ...write.tools }, settingGroups: { ...write.settingGroups } };
}

export async function getReadSettings() {
  const { read } = await load();
  return { tools: { ...read.tools } };
}

// Partial update of the read switches. Unknown tool names are rejected.
export async function setReadSettings(update) {
  const current = await load();
  for (const [name, value] of Object.entries(update?.tools || {})) {
    if (!READ_TOOLS.includes(name)) throw Object.assign(new Error(`Unknown tool: ${name}`), { status: 400 });
    current.read.tools[name] = value !== false;
  }
  await save();
  return { tools: { ...current.read.tools } };
}

// Partial update: only the given keys change. Unknown tool names are rejected.
export async function setWriteSettings(update) {
  const current = await load();
  if (update?.enabled !== undefined) current.write.enabled = update.enabled === true;
  for (const [name, value] of Object.entries(update?.tools || {})) {
    if (!WRITE_TOOLS.includes(name)) throw Object.assign(new Error(`Unknown tool: ${name}`), { status: 400 });
    current.write.tools[name] = value === true;
  }
  for (const [id, value] of Object.entries(update?.settingGroups || {})) {
    if (!SETTING_GROUP_IDS.includes(id)) throw Object.assign(new Error(`Unknown settings group: ${id}`), { status: 400 });
    current.write.settingGroups[id] = value === true;
  }
  await save();
  return { enabled: current.write.enabled, tools: { ...current.write.tools }, settingGroups: { ...current.write.settingGroups } };
}

// Backup: all settings and the token hashes (never a usable token), each
// signed with this installation's own signingSecret (also never exported) so
// that importMcpState() can tell a backup this installation produced itself
// apart from one that was crafted or tampered with elsewhere.
export async function exportMcpState() {
  const current = await load();
  const write = { enabled: current.write.enabled, tools: { ...current.write.tools }, settingGroups: { ...current.write.settingGroups } };
  const read = { tools: { ...current.read.tools } };
  return {
    enabled: current.enabled,
    write,
    read,
    settingsSig: settingsSignature(current.signingSecret, current.enabled, write, read),
    shortcuts: current.shortcuts.map((item) => ({ ...item })),
    tokens: current.tokens.map((item) => ({
      id: item.id,
      name: item.name,
      level: item.level,
      hash: item.hash,
      createdAt: item.createdAt,
      sig: tokenSignature(current.signingSecret, item)
    }))
  };
}

// Restore: tokens are merged by id (existing ones stay, up to MAX_TOKENS) and
// only accepted when their signature matches; the enabled/write/read switches
// are only replaced when the whole block's signature matches too. Either
// signature check fails for anything this installation did not itself sign
// (a crafted/tampered backup, or one without the signature at all, e.g. a
// pre-upgrade export) - in that case the switches are left exactly as they
// already are rather than being reset, so restoring tokens never silently
// disables or re-enables MCP by itself.
export async function importMcpState(data, now = Date.now()) {
  const current = await load();
  if (verifySignature(current.signingSecret, settingsSigPayload(data?.enabled, data?.write, data?.read), data?.settingsSig)) {
    current.enabled = data?.enabled === true;
    current.write = normalizeWrite(data?.write);
    current.read = normalizeRead(data?.read);
  }
  if (data?.shortcuts !== undefined) current.shortcuts = normalizeShortcuts(data.shortcuts);
  if (!current.enabled) current.write.enabled = false;
  let added = 0;
  let skipped = 0;
  for (const item of Array.isArray(data?.tokens) ? data.tokens : []) {
    const revokedEntry = current.revokedHashes.find((entry) => entry.hash === item?.hash);
    const staleRevoke = revokedEntry && now - revokedEntry.revokedAt > REVOCATION_GRACE_MS;
    const valid = !staleRevoke && item && typeof item.id === "string" && item.id.length <= 64 && /^[0-9a-f]{64}$/.test(String(item.hash || "")) && LEVELS.includes(item.level) &&
      verifySignature(current.signingSecret, tokenSigPayload(item.id, item.hash, item.level), item.sig);
    if (!valid || current.tokens.some((token) => token.id === item.id || token.hash === item.hash) || current.tokens.length >= MAX_TOKENS) { skipped += 1; continue; }
    const created = Date.parse(item.createdAt);
    current.tokens.push({ id: item.id, name: String(item.name || "AI client").slice(0, 60), level: item.level, hash: item.hash, createdAt: Number.isFinite(created) ? new Date(created).toISOString() : new Date().toISOString(), lastUsedAt: "" });
    added += 1;
  }
  await save();
  return { enabled: current.enabled, tokensAdded: added, tokensSkipped: skipped };
}

export async function listTokens() {
  const current = await load();
  return [...current.tokens.map(publicToken), ...current.oauth.grants.map((grant) => ({ ...publicToken(grant), oauth: true }))];
}

// Shared with server/mcpOAuth.js.
export async function getOAuthState() {
  return (await load()).oauth;
}

export function saveMcpState() {
  return save();
}

// OAuth access tokens: short-lived, kept in memory only (a restart makes clients use their refresh token).
export function rememberAccessToken(token, grantId, expiresAt) {
  accessTokens.set(hashToken(token).toString("hex"), { grantId, expiresAt });
  const now = Date.now();
  for (const [key, value] of accessTokens) if (value.expiresAt < now) accessTokens.delete(key);
}

export function forgetGrantAccessTokens(grantId) {
  for (const [key, value] of accessTokens) if (value.grantId === grantId) accessTokens.delete(key);
}

// Returns the new token once; it cannot be read again.
export async function createToken(name, level = "read") {
  const current = await load();
  if (!LEVELS.includes(level)) throw Object.assign(new Error("Unknown access level"), { status: 400 });
  if (current.tokens.length >= MAX_TOKENS) throw Object.assign(new Error(`At most ${MAX_TOKENS} tokens. Revoke one first.`), { status: 400 });
  const label = String(name || "").trim().slice(0, 60) || "AI client";
  const token = `csm_${randomBytes(32).toString("base64url")}`;
  const item = { id: randomUUID(), name: label, level, hash: hashToken(token).toString("hex"), createdAt: new Date().toISOString(), lastUsedAt: "" };
  current.tokens.push(item);
  await save();
  return { token, ...publicToken(item) };
}

export async function revokeToken(id, now = Date.now()) {
  const current = await load();
  const before = current.tokens.length;
  const revoked = current.tokens.find((item) => item.id === id);
  current.tokens = current.tokens.filter((item) => item.id !== id);
  const grants = current.oauth.grants.length;
  current.oauth.grants = current.oauth.grants.filter((item) => item.id !== id);
  forgetGrantAccessTokens(id);
  if (current.tokens.length === before && current.oauth.grants.length === grants) throw Object.assign(new Error("Token not found"), { status: 404 });
  if (revoked) {
    current.revokedHashes = [...current.revokedHashes.filter((item) => item.hash !== revoked.hash), { hash: revoked.hash, revokedAt: now }].slice(-MAX_REVOKED_HASHES);
  }
  await save();
}

// Returns the public token entry for a valid bearer token, else null.
export async function verifyToken(token) {
  if (!token) return null;
  const current = await load();
  const given = hashToken(token);
  if (String(token).startsWith("csmo_")) {
    const entry = accessTokens.get(given.toString("hex"));
    const grant = entry && entry.expiresAt > Date.now() ? current.oauth.grants.find((item) => item.id === entry.grantId) : null;
    if (!grant) return null;
    const now = Date.now();
    if (!grant.lastUsedAt || now - new Date(grant.lastUsedAt).getTime() > 60_000) {
      grant.lastUsedAt = new Date(now).toISOString();
      save().catch(() => {});
    }
    return { ...publicToken(grant), oauth: true };
  }
  let found = null;
  // Compare against every token so the time does not reveal which one is close.
  for (const item of current.tokens) {
    const expected = Buffer.from(item.hash, "hex");
    if (expected.length === given.length && timingSafeEqual(expected, given)) found = item;
  }
  if (!found) return null;
  const now = Date.now();
  // Persist the "last used" time at most once a minute.
  if (!found.lastUsedAt || now - new Date(found.lastUsedAt).getTime() > 60_000) {
    found.lastUsedAt = new Date(now).toISOString();
    save().catch(() => {});
  }
  return publicToken(found);
}

// Audit log: one JSON line per tool call, so you can see what an AI did.
export async function recordAudit(entry, file = config.mcpAuditFile) {
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await appendFile(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`, { mode: 0o600 });
    const info = await stat(file);
    if (info.size > AUDIT_MAX_BYTES) {
      const lines = (await readFile(file, "utf8")).trim().split("\n").slice(-AUDIT_KEEP_LINES);
      await writeFile(file, `${lines.join("\n")}\n`, { mode: 0o600 });
    }
  } catch (error) {
    console.error(`Could not write MCP audit log: ${error.message}`);
  }
}

export async function readAudit(limit = 100, file = config.mcpAuditFile) {
  try {
    const lines = (await readFile(file, "utf8")).trim().split("\n").filter(Boolean).slice(-limit);
    return lines.map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean).reverse();
  } catch {
    return [];
  }
}
