import { createReadStream, existsSync } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { isIP } from "node:net";
import path from "node:path";
import readline from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";
import { alertKind } from "./normalize.js";

const MAX_HISTORY_DAYS = 180;
let databasePromise = null;
let lastPrunedAt = 0;

// New alerts wait in memory and are written to the database in one go: when something reads the history (the
// views open), once per FLUSH_INTERVAL by the server, and at shutdown. Nothing is lost by a crash: the recorder's mark
// is only written together with the alerts, so after a restart it asks CrowdSec again for the time since the last write.
const pendingEntries = new Map();
// Alerts already handed over (written or waiting), so the dashboard's list of thousands is not looked at again every minute.
const handedOverIds = new Set();
const MAX_HANDED_OVER = 200_000;
let pendingMarkMs = 0;
let flushing = null;

export async function recordHistory(alerts) {
  const now = new Date();
  for (const alert of alerts || []) {
    const entry = normalizeHistoryEntry(alert, now);
    if (!entry || handedOverIds.has(entry.id)) continue;
    try {
      entryValues(entry);
    } catch {
      continue;
    }
    handedOverIds.add(entry.id);
    pendingEntries.set(entry.id, entry);
  }
  if (handedOverIds.size > MAX_HANDED_OVER) {
    handedOverIds.clear();
    for (const id of pendingEntries.keys()) handedOverIds.add(id);
  }
}

// Writes what waits in memory (and the recorder's mark) to the database. Called before every read of the history.
export function flushHistory() {
  if (flushing) return flushing;
  if (pendingEntries.size === 0 && pendingMarkMs === 0) return Promise.resolve(0);
  const run = (async () => {
    const database = await openHistoryDatabase();
    const entries = [...pendingEntries.values()];
    const markMs = pendingMarkMs;
    const insert = database.prepare(`
      INSERT OR IGNORE INTO alerts
        (id, seen_at, seen_at_ms, ip, cidr24, as_name, as_number, country, scenario, event_count, origin, decision_type)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    database.exec("BEGIN");
    try {
      for (const entry of entries) insert.run(...entryValues(entry));
      if (markMs) database.prepare("INSERT OR REPLACE INTO metadata (key, value) VALUES ('recorder_ok_ms', ?)").run(String(Math.floor(markMs)));
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
    for (const entry of entries) if (pendingEntries.get(entry.id) === entry) pendingEntries.delete(entry.id);
    if (pendingMarkMs === markMs) pendingMarkMs = 0;

    if (Date.now() - lastPrunedAt > 24 * 60 * 60 * 1000) {
      const cutoff = Date.now() - config.historyRetentionDays * 24 * 60 * 60 * 1000;
      database.prepare("DELETE FROM alerts WHERE seen_at_ms < ?").run(cutoff);
      lastPrunedAt = Date.now();
    }
    return entries.length;
  })().finally(() => { flushing = null; });
  flushing = run;
  return run;
}

// Time up to which the background recorder has seen every alert (metadata of the history database).
export async function readRecorderMark() {
  const row = (await openHistoryDatabase()).prepare("SELECT value FROM metadata WHERE key = 'recorder_ok_ms'").get();
  const value = Number(row?.value);
  return Math.max(pendingMarkMs, Number.isFinite(value) && value > 0 ? value : 0);
}

// Only noted in memory here: it is written by the next flush, together with the alerts it stands for.
export async function writeRecorderMark(ms) {
  pendingMarkMs = Math.max(pendingMarkMs, Math.floor(ms));
}

export async function readHistorySummary(options = {}) {
  const days = clampNumber(options.days, 7, 1, MAX_HISTORY_DAYS);
  const groupBy = normalizeGroupBy(options.groupBy);
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const groups = new Map();
  const database = await getHistoryDatabase();
  const totalEvents = Number(database.prepare("SELECT COUNT(*) AS count FROM alerts").get().count);
  let matchedEvents = 0;

  await forEachHistoryEntry((entry) => {
    const seenAt = new Date(entry.seenAt).getTime();
    if (!Number.isFinite(seenAt)) {
      return;
    }

    matchedEvents += 1;
    const key = getHistoryKey(entry, groupBy);
    const count = Number(entry.count || 1);
    const day = entry.seenAt.slice(0, 10);
    const group = groups.get(key) || createHistoryGroup(key);
    if (groupBy === "asn") {
      const name = stripAsPrefix(entry.asName);
      if (name) group.names.set(name, (group.names.get(name) || 0) + count);
    }

    group.alerts += count;
    group.events += 1;
    group.daysSeen.add(day);
    group.ips.add(entry.ip || "unknown");
    group.scenarioCounts.set(entry.scenario || "unknown", (group.scenarioCounts.get(entry.scenario || "unknown") || 0) + count);
    group.countryCounts.set(entry.country || "??", (group.countryCounts.get(entry.country || "??") || 0) + count);

    if (!group.firstSeen || seenAt < new Date(group.firstSeen).getTime()) {
      group.firstSeen = entry.seenAt;
    }
    if (!group.lastSeen || seenAt > new Date(group.lastSeen).getTime()) {
      group.lastSeen = entry.seenAt;
    }

    groups.set(key, group);
  }, { since });

  const items = [...groups.values()]
    .map((group) => ({
      label: groupBy === "asn" ? asLabel(group.label, group.names) : group.label,
      alerts: group.alerts,
      events: group.events,
      daysSeen: group.daysSeen.size,
      ipCount: group.ips.size,
      firstSeen: group.firstSeen,
      lastSeen: group.lastSeen,
      topScenario: topCount(group.scenarioCounts),
      topCountry: topCount(group.countryCounts)
    }))
    .sort((a, b) => {
      if (b.daysSeen !== a.daysSeen) {
        return b.daysSeen - a.daysSeen;
      }
      if (b.alerts !== a.alerts) {
        return b.alerts - a.alerts;
      }
      return new Date(b.lastSeen) - new Date(a.lastSeen);
    })
    .slice(0, 80);

  return {
    generatedAt: new Date().toISOString(),
    days,
    groupBy,
    totalEvents,
    matchedEvents,
    items
  };
}

// Totals and top lists from the stored history for the last N days. Manual bans
// and tests are counted on their own and left out of the top lists.
export async function readHistoryStats(options = {}) {
  const days = clampNumber(options.days, 7, 1, MAX_HISTORY_DAYS);
  const now = Date.now();
  const since = now - days * 24 * 60 * 60 * 1000;
  const detected = [];
  const counts = { detected: 0, manual: 0, test: 0 };
  const ips = new Set();
  let first = Infinity;
  let last = 0;
  await forEachHistoryEntry((entry) => {
    const kind = alertKind(entry);
    counts[kind] += 1;
    const at = new Date(entry.seenAt).getTime();
    first = Math.min(first, at);
    last = Math.max(last, at);
    if (kind === "detected") {
      detected.push(entry);
      ips.add(entry.ip);
    }
  }, { since });
  const database = await getHistoryDatabase();
  const recorded = database.prepare("SELECT MIN(seen_at_ms) AS first FROM alerts").get().first;
  return {
    counts,
    detectedIps: ips.size,
    detected,
    from: new Date(since).toISOString(),
    to: new Date(now).toISOString(),
    firstAlertAt: Number.isFinite(first) ? new Date(first).toISOString() : null,
    lastAlertAt: last ? new Date(last).toISOString() : null,
    recordedSince: recorded ? new Date(Number(recorded)).toISOString() : null,
    retentionDays: config.historyRetentionDays
  };
}

export async function readHistoryTrends(options = {}) {
  const days = clampNumber(options.days, 30, 1, MAX_HISTORY_DAYS);
  const bucket = options.bucket === "week" ? "week" : "day";
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const since = now - days * dayMs;
  const database = await getHistoryDatabase();

  const bucketExpr = bucket === "week"
    ? "date(substr(seen_at, 1, 10), 'weekday 0', '-6 days')"
    : "substr(seen_at, 1, 10)";
  const rows = database.prepare(`
    SELECT ${bucketExpr} AS bucket,
           SUM(event_count) AS alerts,
           COUNT(*) AS events,
           COUNT(DISTINCT ip) AS ips
    FROM alerts
    WHERE seen_at_ms >= ?
    GROUP BY bucket
    ORDER BY bucket
  `).all(since);
  const byBucket = new Map(rows.map((row) => [row.bucket, row]));

  // Fill empty buckets so quiet days show up as gaps instead of disappearing.
  const buckets = [];
  const cursor = new Date(since);
  cursor.setUTCHours(0, 0, 0, 0);
  if (bucket === "week") {
    cursor.setUTCDate(cursor.getUTCDate() - ((cursor.getUTCDay() + 6) % 7));
  }
  const step = bucket === "week" ? 7 : 1;
  while (cursor.getTime() <= now) {
    const key = cursor.toISOString().slice(0, 10);
    const row = byBucket.get(key);
    buckets.push({
      start: key,
      alerts: Number(row?.alerts || 0),
      events: Number(row?.events || 0),
      ips: Number(row?.ips || 0)
    });
    cursor.setUTCDate(cursor.getUTCDate() + step);
  }

  const totals = (from, to) => database.prepare(
    "SELECT COALESCE(SUM(event_count), 0) AS alerts, COUNT(DISTINCT ip) AS ips FROM alerts WHERE seen_at_ms >= ? AND seen_at_ms < ?"
  ).get(from, to);
  const current = totals(since, now + 1);
  const previous = totals(since - days * dayMs, since);

  const dataStart = database.prepare("SELECT MIN(seen_at_ms) AS first FROM alerts").get().first;
  const recordedSince = Number.isFinite(Number(dataStart)) && dataStart !== null ? Number(dataStart) : null;
  // Anything seen on the very first recorded day would look "new" only because
  // recording started then, so the baseline needs at least one full day.
  const newSince = recordedSince === null ? since : Math.max(since, recordedSince + dayMs);
  const comparable = recordedSince !== null && recordedSince < since;

  const firstSeenQuery = (column, excluded) => database.prepare(`
    SELECT ${column} AS label, MIN(seen_at_ms) AS first, SUM(event_count) AS alerts, COUNT(DISTINCT ip) AS ips
    FROM alerts
    WHERE ${column} NOT IN (${excluded.map(() => "?").join(",")})
    GROUP BY ${column}
    HAVING MIN(seen_at_ms) >= ?
    ORDER BY first DESC
    LIMIT 30
  `).all(...excluded, newSince).map((row) => ({
    label: row.label,
    firstSeen: new Date(Number(row.first)).toISOString(),
    alerts: Number(row.alerts),
    ips: Number(row.ips)
  }));

  return {
    generatedAt: new Date(now).toISOString(),
    days,
    bucket,
    retentionDays: config.historyRetentionDays,
    recordedSince: recordedSince === null ? null : new Date(recordedSince).toISOString(),
    comparable,
    totals: {
      alerts: Number(current.alerts),
      ips: Number(current.ips),
      previousAlerts: Number(previous.alerts),
      previousIps: Number(previous.ips)
    },
    buckets,
    newCountries: firstSeenQuery("country", ["", "??"]),
    newAsns: firstSeenAsns(database, newSince)
  };
}

export async function readIpHistory(ip, options = {}) {
  if (!isIpAddress(ip)) {
    throw new Error("Invalid IP address");
  }

  const days = clampNumber(options.days, 7, 1, MAX_HISTORY_DAYS);
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const scenarioCounts = new Map();
  const countryCounts = new Map();
  const asNameCounts = new Map();
  const events = [];
  const seenDays = new Set();
  let alerts = 0;
  let firstSeen = "";
  let lastSeen = "";

  await forEachHistoryEntry((entry) => {
    const seenAt = new Date(entry.seenAt).getTime();
    if (!Number.isFinite(seenAt)) {
      return;
    }

    const count = Number(entry.count || 1);
    alerts += count;
    seenDays.add(entry.seenAt.slice(0, 10));
    scenarioCounts.set(entry.scenario || "unknown", (scenarioCounts.get(entry.scenario || "unknown") || 0) + count);
    countryCounts.set(entry.country || "??", (countryCounts.get(entry.country || "??") || 0) + count);
    asNameCounts.set(entry.asName || "unknown", (asNameCounts.get(entry.asName || "unknown") || 0) + count);

    if (!firstSeen || seenAt < new Date(firstSeen).getTime()) {
      firstSeen = entry.seenAt;
    }
    if (!lastSeen || seenAt > new Date(lastSeen).getTime()) {
      lastSeen = entry.seenAt;
    }

    events.push({
      seenAt: entry.seenAt,
      scenario: entry.scenario || "unknown",
      country: entry.country || "??",
      asName: entry.asName || "unknown",
      count
    });
  }, { since, ip });

  events.sort((a, b) => new Date(b.seenAt) - new Date(a.seenAt));

  return {
    ip,
    days,
    generatedAt: new Date().toISOString(),
    alerts,
    events: events.length,
    daysSeen: seenDays.size,
    firstSeen,
    lastSeen,
    topScenario: topCount(scenarioCounts),
    topCountry: topCount(countryCounts),
    topAsName: topCount(asNameCounts),
    scenarios: toCountItems(scenarioCounts),
    countries: toCountItems(countryCounts),
    asNames: toCountItems(asNameCounts),
    recentEvents: events.slice(0, 40)
  };
}

export async function readGroupIps(options = {}) {
  const days = clampNumber(options.days, 7, 1, MAX_HISTORY_DAYS);
  const groupBy = normalizeGroupBy(options.groupBy);
  const label = String(options.label || "").trim();

  if (!label) {
    throw new Error("Group label is missing");
  }

  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const ips = new Map();
  let matchedEvents = 0;

  await forEachHistoryEntry((entry) => {
    const seenAt = new Date(entry.seenAt).getTime();
    if (!Number.isFinite(seenAt)) {
      return;
    }

    matchedEvents += 1;
    const count = Number(entry.count || 1);
    const ip = entry.ip || "unknown";
    const item = ips.get(ip) || createIpGroup(ip);

    item.alerts += count;
    item.events += 1;
    item.daysSeen.add(entry.seenAt.slice(0, 10));
    item.scenarioCounts.set(entry.scenario || "unknown", (item.scenarioCounts.get(entry.scenario || "unknown") || 0) + count);
    item.countryCounts.set(entry.country || "??", (item.countryCounts.get(entry.country || "??") || 0) + count);
    item.asNameCounts.set(entry.asName || "unknown", (item.asNameCounts.get(entry.asName || "unknown") || 0) + count);

    if (!item.lastSeen || seenAt > new Date(item.lastSeen).getTime()) {
      item.lastSeen = entry.seenAt;
    }

    ips.set(ip, item);
  }, { since, groupBy, label });

  const items = [...ips.values()]
    .map((item) => ({
      ip: item.ip,
      alerts: item.alerts,
      events: item.events,
      daysSeen: item.daysSeen.size,
      lastSeen: item.lastSeen,
      topScenario: topCount(item.scenarioCounts),
      topCountry: topCount(item.countryCounts),
      topAsName: topCount(item.asNameCounts)
    }))
    .sort((a, b) => {
      if (b.alerts !== a.alerts) {
        return b.alerts - a.alerts;
      }
      return new Date(b.lastSeen) - new Date(a.lastSeen);
    })
    .slice(0, 80);

  return {
    generatedAt: new Date().toISOString(),
    days,
    groupBy,
    label,
    matchedEvents,
    items
  };
}

const WAVE_GAP_MS = 6 * 60 * 60 * 1000;
const WAVE_ROW_LIMIT = 200000;

// Attack waves: many different IPs of one provider (AS number) with the same scenario, close in time.
// Computed only from the local history database (no CrowdSec request); a pause of more than
// 6 hours starts a new wave. A wave needs at least `minIps` different addresses.
async function computeAttackWaves(options = {}) {
  const days = clampNumber(options.days, 7, 1, MAX_HISTORY_DAYS);
  const minIps = clampNumber(options.minIps, 5, 3, 100);
  const now = Number(options.now) || Date.now();
  const since = now - days * 24 * 60 * 60 * 1000;
  const database = await getHistoryDatabase();
  const rows = database.prepare(`
    SELECT seen_at_ms, ip, as_name, as_number, country, scenario, event_count
    FROM alerts
    WHERE seen_at_ms >= ? AND as_number != ''
    ORDER BY as_number, scenario, seen_at_ms
    LIMIT ?
  `).all(since, WAVE_ROW_LIMIT);

  const waves = [];
  let current = null;
  const finish = () => {
    if (current && current.ips.size >= minIps) waves.push(current);
    current = null;
  };
  for (const row of rows) {
    const key = `${row.as_number}\u0000${row.scenario}`;
    const time = Number(row.seen_at_ms);
    if (!current || current.key !== key || time - current.lastMs > WAVE_GAP_MS) {
      finish();
      current = { key, asNumber: row.as_number, scenario: row.scenario, firstMs: time, lastMs: time, alerts: 0, ips: new Map(), names: new Map(), countries: new Map() };
    }
    const count = Number(row.event_count || 1);
    current.lastMs = Math.max(current.lastMs, time);
    current.alerts += count;
    current.ips.set(row.ip, (current.ips.get(row.ip) || 0) + count);
    const name = stripAsPrefix(row.as_name);
    if (name) current.names.set(name, (current.names.get(name) || 0) + count);
    current.countries.set(row.country || "??", (current.countries.get(row.country || "??") || 0) + count);
  }
  finish();
  return { waves, days, minIps, now };
}

export async function readAttackWaves(options = {}) {
  const { waves, days, minIps, now } = await computeAttackWaves(options);
  const items = waves
    .map((wave) => ({
      asNumber: wave.asNumber,
      provider: asLabel(`AS${wave.asNumber}`, wave.names),
      scenario: wave.scenario,
      ips: wave.ips.size,
      alerts: wave.alerts,
      firstSeen: new Date(wave.firstMs).toISOString(),
      lastSeen: new Date(wave.lastMs).toISOString(),
      active: now - wave.lastMs <= WAVE_GAP_MS,
      topCountry: topCount(wave.countries),
      examples: [...wave.ips.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([ip]) => ip)
    }))
    .sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen) || b.ips - a.ips)
    .slice(0, 50);

  return { generatedAt: new Date(now).toISOString(), days, minIps, items };
}

// The addresses of one wave, found again on the server by provider, scenario and first sighting
// (the wave list shows these three). The browser never sends the addresses itself.
export async function readWaveIps({ asNumber, scenario, firstSeen } = {}, options = {}) {
  const first = new Date(firstSeen).getTime();
  if (!asNumber || !scenario || Number.isNaN(first)) throw new Error("asNumber, scenario and firstSeen are required");
  const { waves } = await computeAttackWaves({ days: MAX_HISTORY_DAYS, minIps: 3, ...options });
  const wave = waves.find((item) => String(item.asNumber) === String(asNumber) && item.scenario === scenario && item.firstMs === first);
  if (!wave) return null;
  return {
    asNumber: wave.asNumber,
    provider: asLabel(`AS${wave.asNumber}`, wave.names),
    scenario: wave.scenario,
    ips: [...wave.ips.keys()]
  };
}

function normalizeHistoryEntry(alert, now) {
  const ip = String(alert.ip || "").trim();
  const seenAt = new Date(alert.createdAt || now).toISOString();
  const id = String(alert.id || `${ip}-${seenAt}-${alert.scenario || "unknown"}`);

  if (!ip || Number.isNaN(new Date(seenAt).getTime())) {
    return null;
  }

  return {
    id,
    seenAt,
    ip,
    cidr24: toCidr24(ip),
    asName: alert.asName || "",
    asNumber: asNumberOf(alert.asName, alert.asNumber),
    country: alert.country || "??",
    scenario: alert.scenario || "unknown",
    count: Number(alert.count || 1),
    origin: String(alert.origin || ""),
    decisionType: String(alert.decisionType || "")
  };
}

// The database for reading: what waits in memory is written first, so a view is always up to date.
async function getHistoryDatabase() {
  await flushHistory();
  return openHistoryDatabase();
}

async function openHistoryDatabase() {
  if (!databasePromise) databasePromise = initializeHistoryDatabase();
  return databasePromise;
}

async function initializeHistoryDatabase() {
  await mkdir(path.dirname(config.historyDatabaseFile), { recursive: true });
  const database = new DatabaseSync(config.historyDatabaseFile);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      seen_at TEXT NOT NULL,
      seen_at_ms INTEGER NOT NULL,
      ip TEXT NOT NULL,
      cidr24 TEXT NOT NULL,
      as_name TEXT NOT NULL DEFAULT '',
      as_number TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT '??',
      scenario TEXT NOT NULL DEFAULT 'unknown',
      event_count INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS alerts_seen_at_idx ON alerts(seen_at_ms DESC);
    CREATE INDEX IF NOT EXISTS alerts_ip_seen_at_idx ON alerts(ip, seen_at_ms DESC);
    CREATE INDEX IF NOT EXISTS alerts_cidr24_seen_at_idx ON alerts(cidr24, seen_at_ms DESC);
    CREATE INDEX IF NOT EXISTS alerts_country_seen_at_idx ON alerts(country, seen_at_ms DESC);
    CREATE INDEX IF NOT EXISTS alerts_scenario_seen_at_idx ON alerts(scenario, seen_at_ms DESC);
    CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  if (!database.prepare("PRAGMA table_info(alerts)").all().some((column) => column.name === "as_number")) {
    database.exec("ALTER TABLE alerts ADD COLUMN as_number TEXT NOT NULL DEFAULT ''");
  }
  if (!database.prepare("PRAGMA table_info(alerts)").all().some((column) => column.name === "origin")) {
    database.exec("ALTER TABLE alerts ADD COLUMN origin TEXT NOT NULL DEFAULT ''");
  }
  // Empty for rows recorded before this column existed.
  if (!database.prepare("PRAGMA table_info(alerts)").all().some((column) => column.name === "decision_type")) {
    database.exec("ALTER TABLE alerts ADD COLUMN decision_type TEXT NOT NULL DEFAULT ''");
  }
  await migrateJsonlHistory(database);
  const cutoff = Date.now() - config.historyRetentionDays * 24 * 60 * 60 * 1000;
  database.prepare("DELETE FROM alerts WHERE seen_at_ms < ?").run(cutoff);
  lastPrunedAt = Date.now();
  return database;
}

async function migrateJsonlHistory(database) {
  const migration = database.prepare("SELECT value FROM metadata WHERE key = 'jsonl_migrated'").get();
  if (migration) return;

  let imported = 0;
  let damaged = 0;
  const insert = database.prepare(`
    INSERT OR IGNORE INTO alerts
      (id, seen_at, seen_at_ms, ip, cidr24, as_name, as_number, country, scenario, event_count, origin, decision_type)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  database.exec("BEGIN");
  try {
    if (existsSync(config.historyFile)) {
      const stream = createReadStream(config.historyFile, { encoding: "utf8" });
      const reader = readline.createInterface({ input: stream, crlfDelay: Infinity });
      for await (const line of reader) {
        if (!line.trim()) continue;
        try {
          const entry = JSON.parse(line);
          const result = insert.run(...entryValues(entry));
          imported += Number(result.changes || 0);
        } catch {
          damaged += 1;
        }
      }
    }
    database.prepare("INSERT INTO metadata (key, value) VALUES ('jsonl_migrated', ?)").run(new Date().toISOString());
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }

  if (existsSync(config.historyFile)) {
    const backup = `${config.historyFile}.migrated-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    await rename(config.historyFile, backup);
    console.log(`History migration completed: ${imported} alerts imported, ${damaged} damaged lines skipped, backup: ${backup}`);
  }
}

async function forEachHistoryEntry(callback, options = {}) {
  const database = await getHistoryDatabase();
  const clauses = [];
  const values = [];
  if (Number.isFinite(options.since)) {
    clauses.push("seen_at_ms >= ?");
    values.push(options.since);
  }
  if (options.ip) {
    clauses.push("ip = ?");
    values.push(options.ip);
  }
  if (options.groupBy && options.label) {
    const asMatch = options.groupBy === "asn" ? /^AS(\d+)\b/i.exec(options.label) : null;
    if (asMatch) {
      // Older rows have no as_number value, only the name "AS<number> ...".
      clauses.push("(as_number = ? OR as_name = ? OR as_name LIKE ?)");
      values.push(asMatch[1], `AS${asMatch[1]}`, `AS${asMatch[1]} %`);
    } else {
      const column = { ip: "ip", cidr24: "cidr24", asn: "as_name", country: "country", scenario: "scenario" }[options.groupBy];
      clauses.push(`${column} = ?`);
      values.push(options.label);
    }
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = database.prepare(`SELECT * FROM alerts ${where} ORDER BY seen_at_ms DESC`).all(...values);
  rows.forEach((row) => callback({
    id: row.id,
    seenAt: row.seen_at,
    ip: row.ip,
    cidr24: row.cidr24,
    asName: row.as_name,
    asNumber: asNumberOf(row.as_name, row.as_number),
    country: row.country,
    scenario: row.scenario,
    count: Number(row.event_count),
    origin: row.origin || ""
  }));
}

function entryValues(entry) {
  if (!entry?.id || !entry?.ip || Number.isNaN(new Date(entry.seenAt).getTime())) {
    throw new Error("Invalid history entry");
  }
  const seenAt = new Date(entry.seenAt).toISOString();
  return [
    String(entry.id),
    seenAt,
    new Date(seenAt).getTime(),
    String(entry.ip),
    entry.cidr24 || toCidr24(String(entry.ip)),
    entry.asName || "",
    asNumberOf(entry.asName, entry.asNumber),
    entry.country || "??",
    entry.scenario || "unknown",
    Number(entry.count || 1),
    String(entry.origin || ""),
    String(entry.decisionType || "")
  ];
}

function createHistoryGroup(label) {
  return {
    label,
    alerts: 0,
    events: 0,
    daysSeen: new Set(),
    ips: new Set(),
    scenarioCounts: new Map(),
    countryCounts: new Map(),
    names: new Map(),
    firstSeen: "",
    lastSeen: ""
  };
}

function createIpGroup(ip) {
  return {
    ip,
    alerts: 0,
    events: 0,
    daysSeen: new Set(),
    scenarioCounts: new Map(),
    countryCounts: new Map(),
    asNameCounts: new Map(),
    lastSeen: ""
  };
}

function getHistoryKey(entry, groupBy) {
  if (groupBy === "ip") {
    return entry.ip || "unknown";
  }
  if (groupBy === "cidr24") {
    return entry.cidr24 || "unknown";
  }
  if (groupBy === "asn") {
    return asKey(entry.asName, entry.asNumber);
  }
  if (groupBy === "country") {
    return entry.country || "??";
  }
  return entry.scenario || "unknown";
}

function normalizeGroupBy(value) {
  return ["ip", "cidr24", "asn", "country", "scenario"].includes(value) ? value : "cidr24";
}

function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(number)));
}

// Network the address belongs to: /24 for IPv4, /64 for IPv6 (the column is still called cidr24).
// Addresses that are not an IP are returned unchanged.
export function toCidr24(value) {
  let ip = String(value || "").trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  const version = isIP(ip);
  if (version === 4) {
    const parts = ip.split(".");
    return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
  }
  if (version === 6 && !ip.includes(".")) {
    const [head, tail = ""] = ip.split("::");
    const left = head ? head.split(":") : [];
    const right = tail ? tail.split(":") : [];
    const groups = ip.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
    const first = groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16));
    return `${first.join(":")}::/64`;
  }
  return String(value);
}

function topCount(counts) {
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "unknown";
}

function toCountItems(counts) {
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 12);
}

// Every scenario name stored in the history (as long as it is kept, HISTORY_RETENTION_DAYS).
// Country CrowdSec reported for each IP (most frequent over all stored alerts), so other views can agree with it.
export async function readIpCountries(ips) {
  const result = new Map();
  const list = [...new Set(ips)].filter(Boolean);
  if (!list.length) return result;
  const database = await getHistoryDatabase();
  for (let start = 0; start < list.length; start += 500) {
    const chunk = list.slice(start, start + 500);
    const rows = database.prepare(`
      SELECT ip, country, SUM(event_count) AS total FROM alerts
      WHERE ip IN (${chunk.map(() => "?").join(",")}) AND country NOT IN ('', '??')
      GROUP BY ip, country ORDER BY total ASC
    `).all(...chunk);
    for (const row of rows) result.set(row.ip, row.country); // ascending: the most frequent wins
  }
  return result;
}

export async function readHistoryScenarios() {
  const database = await getHistoryDatabase();
  return database.prepare("SELECT DISTINCT scenario FROM alerts").all().map((row) => row.scenario);
}

// IPv4 or IPv6 (also accepts the ::ffff:1.2.3.4 form).
export function isIpAddress(value) {
  return isIP(String(value || "")) !== 0;
}

// One provider is known under several names (GOOGLE-CLOUD-PLATFORM, Google LLC),
// so providers are grouped by AS number whenever it is known.
function asNumberOf(asName, asNumber) {
  const direct = String(asNumber ?? "").replace(/^AS/i, "").trim();
  if (/^\d+$/.test(direct)) return direct;
  const match = /^AS(\d+)\b/i.exec(String(asName || "").trim());
  return match ? match[1] : "";
}

function asKey(asName, asNumber) {
  const number = asNumberOf(asName, asNumber);
  return number ? `AS${number}` : asName || "unknown";
}

function stripAsPrefix(asName) {
  return String(asName || "").trim().replace(/^AS\d+\s*/i, "");
}

function asLabel(key, names) {
  if (!/^AS\d+$/.test(key)) return key;
  const best = [...names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return best ? `${key} ${best}` : key;
}

function firstSeenAsns(database, newSince) {
  const rows = database.prepare(`
    SELECT as_name, as_number, ip, MIN(seen_at_ms) AS first, SUM(event_count) AS alerts
    FROM alerts
    WHERE as_name NOT IN ('', 'unknown') OR as_number <> ''
    GROUP BY as_name, as_number, ip
  `).all();
  const groups = new Map();
  for (const row of rows) {
    const key = asKey(row.as_name, row.as_number);
    const group = groups.get(key) || { key, first: Infinity, alerts: 0, ips: new Set(), names: new Map() };
    group.first = Math.min(group.first, Number(row.first));
    group.alerts += Number(row.alerts);
    group.ips.add(row.ip);
    const name = stripAsPrefix(row.as_name);
    if (name) group.names.set(name, (group.names.get(name) || 0) + Number(row.alerts));
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter((group) => group.first >= newSince)
    .sort((a, b) => b.first - a.first)
    .slice(0, 30)
    .map((group) => ({
      label: asLabel(group.key, group.names),
      firstSeen: new Date(group.first).toISOString(),
      alerts: group.alerts,
      ips: group.ips.size
    }));
}

// Numbers for the weekly report, straight from the stored history (no call to CrowdSec).
// Bans are counted from the rows that know their decision type; rows recorded before
// the column existed are not counted, so `bansComplete` says whether every row knew it.
export async function readWeeklyHistory(options = {}) {
  const days = clampNumber(options.days, 7, 1, MAX_HISTORY_DAYS);
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const since = now - days * dayMs;
  const database = await getHistoryDatabase();
  const detected = "origin NOT IN ('cscli', 'cscli-import') AND scenario NOT LIKE '%test%'";
  const totals = (from, to) => database.prepare(`
    SELECT COALESCE(SUM(event_count), 0) AS alerts, COUNT(DISTINCT ip) AS ips,
           COUNT(DISTINCT CASE WHEN decision_type = 'ban' THEN ip END) AS banned,
           SUM(CASE WHEN decision_type = '' THEN 1 ELSE 0 END) AS unknown
    FROM alerts WHERE seen_at_ms >= ? AND seen_at_ms < ? AND ${detected}
  `).get(from, to);
  const current = totals(since, now + 1);
  const previous = totals(since - days * dayMs, since);
  const top = (column, label, limit = 5) => database.prepare(`
    SELECT ${column} AS label, SUM(event_count) AS alerts, COUNT(DISTINCT ip) AS ips
    FROM alerts WHERE seen_at_ms >= ? AND seen_at_ms < ? AND ${detected} AND ${column} NOT IN ('', '??')
    GROUP BY ${column} ORDER BY alerts DESC, label LIMIT ${limit}
  `).all(since, now + 1).map((row) => ({ [label]: row.label, alerts: Number(row.alerts), ips: Number(row.ips) }));
  const providerRows = database.prepare(`
    SELECT as_name, as_number, ip, SUM(event_count) AS alerts
    FROM alerts WHERE seen_at_ms >= ? AND seen_at_ms < ? AND ${detected} AND (as_name NOT IN ('', 'unknown') OR as_number <> '')
    GROUP BY as_name, as_number, ip
  `).all(since, now + 1);
  const providers = new Map();
  for (const row of providerRows) {
    const key = asKey(row.as_name, row.as_number);
    const group = providers.get(key) || { key, alerts: 0, ips: new Set(), names: new Map() };
    group.alerts += Number(row.alerts);
    group.ips.add(row.ip);
    const name = stripAsPrefix(row.as_name);
    if (name) group.names.set(name, (group.names.get(name) || 0) + Number(row.alerts));
    providers.set(key, group);
  }
  const topProviders = [...providers.values()]
    .sort((a, b) => b.alerts - a.alerts || a.key.localeCompare(b.key))
    .slice(0, 5)
    .map((group) => ({ provider: asLabel(group.key, group.names), alerts: group.alerts, ips: group.ips.size }));

  const dataStart = database.prepare("SELECT MIN(seen_at_ms) AS first FROM alerts").get().first;
  const recordedSince = dataStart === null || dataStart === undefined ? null : Number(dataStart);
  // Providers first seen in the window; the first recorded day is no baseline, as in the trends view.
  const comparable = recordedSince !== null && recordedSince + dayMs <= since;
  const newSince = recordedSince === null ? since : Math.max(since, recordedSince + dayMs);
  const newProviders = firstSeenAsns(database, newSince).filter((item) => new Date(item.firstSeen).getTime() <= now);
  return {
    from: new Date(since).toISOString(),
    to: new Date(now).toISOString(),
    days,
    alerts: Number(current.alerts),
    ips: Number(current.ips),
    bannedIps: Number(current.banned),
    bansComplete: Number(current.unknown) === 0,
    previousAlerts: Number(previous.alerts),
    previousIps: Number(previous.ips),
    comparable,
    scenarios: top("scenario", "scenario"),
    countries: top("country", "country"),
    providers: topProviders,
    newProviders: comparable ? newProviders : []
  };
}
