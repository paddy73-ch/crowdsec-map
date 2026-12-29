import { createHash } from "node:crypto";
import { mkdir, open, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";
import { lookupGeo } from "./geoDb.js";
import { readIpCountries } from "./history.js";

// Honeypot sessions: reads the Cowrie JSON log (mounted read-only) into a small
// SQLite database, so passwords and commands survive the log rotation.
// Everything in the log was typed by an attacker: it is stored and shown as text only.

const MAX_TEXT = 300;
const MAX_LINE_BYTES = 64 * 1024;
const MAX_READ_BYTES = 32 * 1024 * 1024;
const MIN_INGEST_GAP_MS = 20 * 1000;
const KINDS = {
  "cowrie.session.connect": "connect",
  "cowrie.login.failed": "login",
  "cowrie.login.success": "login",
  "cowrie.command.input": "command",
  "cowrie.command.failed": "command",
  "cowrie.client.version": "client",
  "cowrie.session.file_download": "download",
  "cowrie.session.closed": "closed"
};

let databasePromise = null;
let lastIngestStartedAt = 0;
let ingestPromise = null;
let lastPrunedAt = 0;
const status = { lastIngestAt: null, lastError: "", lastEventAt: null };

export function honeypotLogsEnabled(dir = config.honeypotLogDir) {
  // Demo mode shows invented sessions (see demoData.js) and reads no log files.
  return Boolean(dir) || (config.demoMode && dir === config.honeypotLogDir);
}

// Demo mode: inserts the invented events. Same keys give the same rows, so a restart adds nothing.
export async function seedHoneypotEvents(rows) {
  const database = await getDatabase();
  const insert = database.prepare(`
    INSERT OR IGNORE INTO events (key, ts_ms, session, ip, country, kind, success, username, password, text, protocol, duration)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  database.exec("BEGIN");
  try {
    for (const row of rows) insert.run(row.key, row.tsMs, row.session, row.ip, row.country, row.kind, row.success, row.username, row.password, row.text, row.protocol, row.duration);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function clip(value) {
  // Attacker input is untrusted: keep tab, drop other control characters.
  return [...String(value ?? "")].filter((char) => {
    const code = char.charCodeAt(0);
    return code === 9 || (code > 31 && code !== 127);
  }).join("").slice(0, MAX_TEXT);
}

// Turns one Cowrie JSON line into an event row, or null for lines that are not needed.
export function parseCowrieLine(line) {
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    return null;
  }
  const kind = KINDS[entry?.eventid];
  if (!kind || !entry.session) return null;
  const tsMs = Date.parse(entry.timestamp);
  if (!Number.isFinite(tsMs)) return null;
  const row = {
    key: createHash("sha1").update(line).digest("hex"),
    tsMs,
    session: clip(entry.session),
    ip: clip(entry.src_ip),
    kind,
    success: entry.eventid === "cowrie.login.success" ? 1 : 0,
    username: "",
    password: "",
    text: "",
    protocol: clip(entry.protocol),
    duration: 0
  };
  if (kind === "login") {
    row.username = clip(entry.username);
    row.password = clip(entry.password);
  } else if (kind === "command") {
    row.text = clip(entry.input ?? entry.message);
  } else if (kind === "client") {
    row.text = clip(entry.version);
  } else if (kind === "download") {
    row.text = clip(entry.url);
  } else if (kind === "closed") {
    row.duration = Number(entry.duration) || 0;
  }
  return row;
}

export function parseCowrieLines(text) {
  return String(text || "").split("\n").map((line) => line.trim()).filter(Boolean).map(parseCowrieLine).filter(Boolean);
}

async function getDatabase() {
  if (!databasePromise) databasePromise = initializeDatabase();
  return databasePromise;
}

async function initializeDatabase() {
  await mkdir(path.dirname(config.honeypotDatabaseFile), { recursive: true });
  const database = new DatabaseSync(config.honeypotDatabaseFile);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS events (
      key TEXT PRIMARY KEY,
      ts_ms INTEGER NOT NULL,
      session TEXT NOT NULL,
      ip TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT '??',
      kind TEXT NOT NULL,
      success INTEGER NOT NULL DEFAULT 0,
      username TEXT NOT NULL DEFAULT '',
      password TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      protocol TEXT NOT NULL DEFAULT '',
      duration REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS events_ts_idx ON events(ts_ms DESC);
    CREATE INDEX IF NOT EXISTS events_session_idx ON events(session, ts_ms);
    CREATE INDEX IF NOT EXISTS events_kind_ts_idx ON events(kind, ts_ms DESC);
    CREATE TABLE IF NOT EXISTS offsets (file TEXT PRIMARY KEY, offset INTEGER NOT NULL);
  `);
  return database;
}

export function closeHoneypotDatabase() {
  if (!databasePromise) return;
  databasePromise.then((database) => database.close()).catch(() => {});
  databasePromise = null;
}

// cowrie.json plus rotated copies: numbered (cowrie.json.1) or dated (cowrie.json.2026-12-21). Compressed files are skipped.
export function isCowrieLogName(name) {
  return /^cowrie\.json(\.(?!gz$)[A-Za-z0-9_-]+)?$/.test(name);
}

async function listLogFiles(dir) {
  const names = await readdir(dir);
  return names.filter((name) => isCowrieLogName(name)).sort();
}

// Reads the new bytes of one file. A shorter file than before means it was rotated or truncated: start again.
async function readNewLines(file, offset) {
  const info = await stat(file);
  const start = info.size < offset ? 0 : offset;
  if (info.size === start) return { text: "", nextOffset: start };
  const length = Math.min(info.size - start, MAX_READ_BYTES);
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, start);
    let text = buffer.toString("utf8");
    // Only whole lines: a half-written last line is read next time.
    const lastNewline = text.lastIndexOf("\n");
    if (lastNewline < 0) return { text: "", nextOffset: length >= MAX_LINE_BYTES ? start + length : start };
    text = text.slice(0, lastNewline + 1);
    return { text, nextOffset: start + Buffer.byteLength(text) };
  } finally {
    await handle.close();
  }
}

export async function ingestHoneypotLogs({ dir = config.honeypotLogDir } = {}) {
  if (!dir || !honeypotLogsEnabled(dir)) return { inserted: 0 };
  const database = await getDatabase();
  let inserted = 0;
  try {
    const files = await listLogFiles(dir);
    const insert = database.prepare(`
      INSERT OR IGNORE INTO events (key, ts_ms, session, ip, country, kind, success, username, password, text, protocol, duration)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const name of files) {
      const file = path.join(dir, name);
      const saved = database.prepare("SELECT offset FROM offsets WHERE file = ?").get(name);
      let result;
      try {
        result = await readNewLines(file, Number(saved?.offset || 0));
      } catch (error) {
        if (error.code === "ENOENT") continue;
        throw error;
      }
      const rows = parseCowrieLines(result.text);
      database.exec("BEGIN");
      try {
        for (const row of rows) {
          const country = lookupGeo(row.ip)?.country || "??";
          const info = insert.run(row.key, row.tsMs, row.session, row.ip, country, row.kind, row.success, row.username, row.password, row.text, row.protocol, row.duration);
          inserted += Number(info.changes || 0);
        }
        database.prepare("INSERT INTO offsets (file, offset) VALUES (?, ?) ON CONFLICT(file) DO UPDATE SET offset = excluded.offset").run(name, result.nextOffset);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    }
    if (Date.now() - lastPrunedAt > 24 * 60 * 60 * 1000) {
      database.prepare("DELETE FROM events WHERE ts_ms < ?").run(Date.now() - config.honeypotRetentionDays * 24 * 60 * 60 * 1000);
      lastPrunedAt = Date.now();
    }
    status.lastIngestAt = new Date().toISOString();
    status.lastError = "";
  } catch (error) {
    status.lastError = error.code === "ENOENT" ? `Log folder ${dir} not found` : error.message;
    throw error;
  }
  return { inserted };
}

// Ingest at most every few seconds, concurrent callers share one run.
export async function ingestHoneypotLogsThrottled() {
  if (!config.honeypotLogDir || !honeypotLogsEnabled()) return;
  if (ingestPromise) return ingestPromise;
  if (Date.now() - lastIngestStartedAt < MIN_INGEST_GAP_MS) return;
  lastIngestStartedAt = Date.now();
  ingestPromise = ingestHoneypotLogs().catch((error) => {
    console.error(`Could not read honeypot logs: ${error.message}`);
  }).finally(() => { ingestPromise = null; });
  return ingestPromise;
}

export function startHoneypotLogReader() {
  if (!config.honeypotLogDir || !honeypotLogsEnabled()) return;
  ingestHoneypotLogsThrottled();
  setInterval(() => ingestHoneypotLogsThrottled(), 60 * 1000).unref();
}

function top(database, column, since, limit, extra = "") {
  return database.prepare(`
    SELECT ${column} AS value, COUNT(*) AS count, COUNT(DISTINCT ip) AS ips
    FROM events WHERE ts_ms >= ? AND ${extra || "1 = 1"} AND ${column} <> ''
    GROUP BY ${column} ORDER BY count DESC, value ASC LIMIT ?
  `).all(since, limit).map((row) => ({ value: row.value, count: Number(row.count), ips: Number(row.ips) }));
}

export async function readHoneypotSessions(options = {}) {
  if (!honeypotLogsEnabled()) return { enabled: false };
  await ingestHoneypotLogsThrottled();
  const days = Math.min(Math.max(Math.round(Number(options.days)) || 7, 1), 365);
  // full = the export: every session of the period, with all logins and commands.
  const full = options.full === true;
  const limit = full ? Number.MAX_SAFE_INTEGER : Math.min(Math.max(Math.round(Number(options.limit)) || 50, 1), 200);
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const database = await getDatabase();

  const totals = database.prepare(`
    SELECT COUNT(DISTINCT session) AS sessions, COUNT(DISTINCT ip) AS ips,
      SUM(kind = 'login') AS logins, SUM(kind = 'login' AND success = 1) AS successes,
      SUM(kind = 'command') AS commands, MAX(ts_ms) AS lastEvent
    FROM events WHERE ts_ms >= ?
  `).get(since);

  const sessions = database.prepare(`
    SELECT session, MIN(ip) AS ip, MIN(country) AS country, MIN(ts_ms) AS startedMs, MAX(ts_ms) AS endedMs,
      MAX(protocol) AS protocol, SUM(kind = 'login') AS logins, SUM(kind = 'login' AND success = 1) AS successes,
      SUM(kind = 'command') AS commands, MAX(duration) AS duration,
      MAX(CASE WHEN kind = 'client' THEN text ELSE '' END) AS client
    FROM events WHERE ts_ms >= ?
    GROUP BY session ORDER BY startedMs DESC LIMIT ?
  `).all(since, limit);

  const commandsBySession = new Map();
  const credentialsBySession = new Map();
  if (sessions.length) {
    // The page view reads its few sessions by id. The export reads the whole period in one go (an id list would hit SQLite's variable limit).
    const byIds = !full;
    const marks = sessions.map(() => "?").join(",");
    const where = byIds ? `session IN (${marks})` : "ts_ms >= ?";
    const args = byIds ? sessions.map((item) => item.session) : [since];
    const commandCap = full ? Infinity : 25;
    const credentialCap = full ? Infinity : 10;
    for (const row of database.prepare(`SELECT session, text FROM events WHERE kind = 'command' AND ${where} ORDER BY ts_ms ASC`).all(...args)) {
      const list = commandsBySession.get(row.session) || [];
      if (list.length < commandCap) list.push(row.text);
      commandsBySession.set(row.session, list);
    }
    for (const row of database.prepare(`SELECT session, username, password, success FROM events WHERE kind = 'login' AND ${where} ORDER BY ts_ms ASC`).all(...args)) {
      const list = credentialsBySession.get(row.session) || [];
      if (list.length < credentialCap) list.push({ username: row.username, password: row.password, success: Boolean(row.success) });
      credentialsBySession.set(row.session, list);
    }
  }

  // The country CrowdSec reported for the IP wins over the local GeoIP guess, so this table agrees with the other views.
  let alertCountries = new Map();
  try { alertCountries = await readIpCountries(sessions.map((item) => item.ip)); } catch { /* history unavailable: keep the local lookup */ }

  return {
    enabled: true,
    days,
    retentionDays: config.honeypotRetentionDays,
    generatedAt: new Date().toISOString(),
    lastIngestAt: status.lastIngestAt,
    error: status.lastError,
    totals: {
      sessions: Number(totals.sessions || 0),
      ips: Number(totals.ips || 0),
      logins: Number(totals.logins || 0),
      successes: Number(totals.successes || 0),
      commands: Number(totals.commands || 0),
      lastEventAt: totals.lastEvent ? new Date(Number(totals.lastEvent)).toISOString() : null
    },
    topPasswords: top(database, "password", since, 15, "kind = 'login'"),
    topUsernames: top(database, "username", since, 15, "kind = 'login'"),
    topCommands: top(database, "text", since, 15, "kind = 'command'"),
    topClients: top(database, "text", since, 8, "kind = 'client'"),
    topDownloads: top(database, "text", since, 8, "kind = 'download'"),
    sessions: sessions.map((item) => ({
      id: item.session,
      ip: item.ip,
      country: alertCountries.get(item.ip) || item.country,
      protocol: item.protocol,
      startedAt: new Date(Number(item.startedMs)).toISOString(),
      endedAt: new Date(Number(item.endedMs)).toISOString(),
      duration: Number(item.duration || 0),
      logins: Number(item.logins || 0),
      loggedIn: Number(item.successes || 0) > 0,
      commandCount: Number(item.commands || 0),
      client: item.client || "",
      credentials: credentialsBySession.get(item.session) || [],
      commands: commandsBySession.get(item.session) || []
    }))
  };
}
