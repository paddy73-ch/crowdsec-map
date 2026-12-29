import net from "node:net";
import { isInternalIp } from "./internalIp.js";
import { maskSecrets } from "./logMask.js";
import { createReadStream } from "node:fs";
import { access, mkdir, readdir, stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import readline from "node:readline";
import { promisify } from "node:util";
import { config } from "./config.js";
import { isIpAddress } from "./history.js";
import { readActiveBansForIp } from "./sources.js";
import { detectClaimedCrawler, ensureCrawlerLists, extractUserAgent, isGenuineCrawlerIp } from "./fakeCrawlers.js";

const MAX_INVESTIGATION_DAYS = 180;
const MAX_LINE_LENGTH = 700;
const MAX_SAMPLE_LINES = 200;
const MAX_DETAIL_LIMIT = 500;
const MAX_PROTECTION_DAYS = 7;
const PROTECTION_CACHE_MS = 30_000;
const DOCKER_LOG_READ_BYTES = 8 * 1024 * 1024;
const ACQUISITION_CACHE_MS = 60_000;
const execFileAsync = promisify(execFile);
let acquisitionCache = { expiresAt: 0, sources: [] };
let protectionCache = new Map();
let protectionDatabasePromise = null;

// Traffic statistics deliberately reuse the investigation log sources. This keeps
// the feature self-contained: no exporter, Prometheus, or Grafana is required.
export async function readProtectionSummary(options = {}) {
  const days = clampNumber(options.days, 1, 1, MAX_PROTECTION_DAYS);
  const hideInternal = options.hideInternal === true || options.hideInternal === "1" || options.hideInternal === "true";
  const cacheKey = `${days}:${hideInternal ? "external" : "all"}`;
  const cached = protectionCache.get(cacheKey);
  if (cached?.expiresAt > Date.now()) return cached.value;
  if (cached?.pending) return cached.pending;

  const pending = buildProtectionSummary(days, hideInternal)
    .then((value) => {
      protectionCache.set(cacheKey, { value, expiresAt: Date.now() + PROTECTION_CACHE_MS });
      return value;
    })
    .catch((error) => {
      protectionCache.delete(cacheKey);
      throw error;
    });
  protectionCache.set(cacheKey, { pending });
  return pending;
}

async function buildProtectionSummary(days, hideInternal = false) {
  const since = Date.now() - days * 86400_000;
  const files = selectProtectionLogSources(await expandLogFiles(config.protectionLogPaths), since);
  const database = await getProtectionDatabase();
  await ensureCrawlerLists();
  for (const file of files) await aggregateProtectionSource(database, file);
  const internalFilter = hideInternal ? "AND internal = 0" : "";
  const retentionSince = Date.now() - Math.max(days, config.protectionRetentionDays) * 86400_000;
  database.prepare("DELETE FROM protection_hourly WHERE hour_ms < ?").run(retentionSince);
  database.prepare("DELETE FROM protection_ip_hourly WHERE hour_ms < ?").run(retentionSince);
  database.prepare("DELETE FROM protection_crawler_hourly WHERE hour_ms < ?").run(retentionSince);
  const hostItems = database.prepare(`SELECT hostname, SUM(processed_requests) AS processedRequests, SUM(http_blocked_requests) AS httpBlockedRequests FROM protection_hourly WHERE hour_ms >= ? ${internalFilter} GROUP BY hostname ORDER BY httpBlockedRequests DESC, processedRequests DESC, hostname ASC LIMIT 20`).all(since)
    .map((item) => ({ ...item, blockRate: percentage(item.httpBlockedRequests, item.processedRequests) }));
  const timeline = database.prepare(`SELECT hour_ms AS hourMs, SUM(processed_requests) AS processedRequests, SUM(http_blocked_requests) AS httpBlockedRequests FROM protection_hourly WHERE hour_ms >= ? ${internalFilter} GROUP BY hour_ms ORDER BY hour_ms`).all(since)
    .map((item) => ({ timestamp: new Date(item.hourMs).toISOString(), processedRequests: item.processedRequests, httpBlockedRequests: item.httpBlockedRequests }));
  const totals = database.prepare(`SELECT COALESCE(SUM(processed_requests), 0) AS processedRequests, COALESCE(SUM(http_blocked_requests), 0) AS httpBlockedRequests, COUNT(DISTINCT CASE WHEN hostname != 'unknown host' THEN hostname END) AS activeHostnames FROM protection_hourly WHERE hour_ms >= ? ${internalFilter}`).get(since);

  return {
    days,
    hideInternal,
    generatedAt: new Date().toISOString(),
    availableFiles: config.demoMode ? 1 : files.length,
    parsedRequests: totals.processedRequests,
    timedOut: false,
    warning: files.length === 0 && !config.demoMode ? "No readable proxy access logs found. Mount Zoraxy or Nginx Proxy Manager logs and configure PROTECTION_LOG_PATHS." : "",
    totals: {
      ...totals,
      blockRate: percentage(totals.httpBlockedRequests, totals.processedRequests)
    },
    hosts: hostItems.slice(0, 20),
    timeline
  };
}

// Per host name: when its last request was logged and how many requests the
// aggregate holds. Feeds the "proxy host without log lines" diagnostics check.
export async function readHostActivity() {
  await readProtectionSummary({ days: 1 });
  const database = await getProtectionDatabase();
  const retentionSince = Date.now() - config.protectionRetentionDays * 86400_000;
  return database.prepare("SELECT hostname, MAX(hour_ms) AS lastMs, SUM(processed_requests) AS requests FROM protection_hourly WHERE hostname != 'unknown host' AND hour_ms >= ? GROUP BY hostname").all(retentionSince);
}

export async function readProtectionIps(options = {}) {
  const days = clampNumber(options.days, 1, 1, MAX_PROTECTION_DAYS);
  const hostname = String(options.hostname || "").trim().toLowerCase();
  const blockedOnly = options.kind === "blocked";
  const hideInternal = options.hideInternal === true || options.hideInternal === "1" || options.hideInternal === "true";
  const database = await getProtectionDatabase();
  const since = Date.now() - days * 86400_000;
  const rows = database.prepare(`SELECT ip, SUM(requests) AS requests, SUM(blocked_requests) AS blockedRequests, MAX(hour_ms) AS lastSeenMs FROM protection_ip_hourly WHERE hostname = ? AND hour_ms >= ? GROUP BY ip ${blockedOnly ? "HAVING SUM(blocked_requests) > 0" : ""} ORDER BY ${blockedOnly ? "blockedRequests" : "requests"} DESC, ip ASC ${hideInternal ? "" : "LIMIT 500"}`).all(hostname, since)
    .filter((row) => !hideInternal || !isInternalIp(row.ip));
  const fakeByIp = new Map();
  for (const row of readFakeCrawlerRows(database, since, hostname)) if (!fakeByIp.has(row.ip)) fakeByIp.set(row.ip, row);
  const items = rows.slice(0, 500).map((row) => ({ ip: row.ip, requests: row.requests, blockedRequests: row.blockedRequests, lastSeen: new Date(row.lastSeenMs).toISOString(), ...(fakeByIp.has(row.ip) ? { fakeCrawler: fakeByIp.get(row.ip).crawler, fakeCrawlerRequests: fakeByIp.get(row.ip).requests } : {}) }));
  const total = hideInternal ? { uniqueIps: rows.length } : database.prepare(`SELECT COUNT(DISTINCT ip) AS uniqueIps FROM protection_ip_hourly WHERE hostname = ? AND hour_ms >= ? ${blockedOnly ? "AND blocked_requests > 0" : ""}`).get(hostname, since);
  return { hostname, days, kind: blockedOnly ? "blocked" : "all", uniqueIps: total.uniqueIps, items };
}

// Demo mode: inserts invented hourly request counts (see demoData.js). Same hours give the same rows.
export async function seedProtectionHours(hostRows, ipRows, crawlerRows = []) {
  const database = await getProtectionDatabase();
  database.exec("BEGIN");
  try {
    const host = database.prepare("INSERT OR REPLACE INTO protection_hourly (source, hour_ms, hostname, internal, processed_requests, http_blocked_requests) VALUES ('demo', ?, ?, 0, ?, ?)");
    for (const row of hostRows) host.run(row.hourMs, row.hostname, row.processed, row.blocked);
    const ip = database.prepare("INSERT OR REPLACE INTO protection_ip_hourly (source, hour_ms, hostname, ip, requests, blocked_requests) VALUES ('demo', ?, ?, ?, ?, ?)");
    for (const row of ipRows) ip.run(row.hourMs, row.hostname, row.ip, row.requests, row.blocked);
    const crawler = database.prepare("INSERT OR REPLACE INTO protection_crawler_hourly (source, hour_ms, hostname, ip, crawler, requests) VALUES ('demo', ?, ?, ?, ?, ?)");
    for (const row of crawlerRows) crawler.run(row.hourMs, row.hostname, row.ip, row.crawler, row.requests);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

async function getProtectionDatabase() {
  if (!protectionDatabasePromise) protectionDatabasePromise = initializeProtectionDatabase();
  return protectionDatabasePromise;
}

async function initializeProtectionDatabase() {
  await mkdir(path.dirname(config.protectionDatabaseFile), { recursive: true });
  const database = new DatabaseSync(config.protectionDatabaseFile);
  database.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS protection_state (source TEXT PRIMARY KEY, offset INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS protection_hourly (source TEXT NOT NULL, hour_ms INTEGER NOT NULL, hostname TEXT NOT NULL, internal INTEGER NOT NULL DEFAULT 0, processed_requests INTEGER NOT NULL DEFAULT 0, http_blocked_requests INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (source, hour_ms, hostname, internal));
    CREATE INDEX IF NOT EXISTS protection_hourly_time_idx ON protection_hourly(hour_ms DESC);
    CREATE TABLE IF NOT EXISTS protection_ip_hourly (source TEXT NOT NULL, hour_ms INTEGER NOT NULL, hostname TEXT NOT NULL, ip TEXT NOT NULL, requests INTEGER NOT NULL DEFAULT 0, blocked_requests INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (source, hour_ms, hostname, ip));
    CREATE INDEX IF NOT EXISTS protection_ip_hourly_host_idx ON protection_ip_hourly(hostname, hour_ms DESC);
    CREATE TABLE IF NOT EXISTS protection_crawler_hourly (source TEXT NOT NULL, hour_ms INTEGER NOT NULL, hostname TEXT NOT NULL, ip TEXT NOT NULL, crawler TEXT NOT NULL, requests INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (source, hour_ms, hostname, ip, crawler));
    CREATE INDEX IF NOT EXISTS protection_crawler_hourly_host_idx ON protection_crawler_hourly(hostname, hour_ms DESC);
    CREATE TABLE IF NOT EXISTS protection_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  const version = database.prepare("SELECT value FROM protection_metadata WHERE key = 'classification_version'").get();
  if (version?.value !== "4") {
    // v4 adds the internal-client flag to the primary key; v3 databases created
    // before the internal filter share the same version string, so rebuild once.
    database.exec("DROP TABLE protection_hourly; DELETE FROM protection_state; DELETE FROM protection_ip_hourly; DELETE FROM protection_crawler_hourly; CREATE TABLE protection_hourly (source TEXT NOT NULL, hour_ms INTEGER NOT NULL, hostname TEXT NOT NULL, internal INTEGER NOT NULL DEFAULT 0, processed_requests INTEGER NOT NULL DEFAULT 0, http_blocked_requests INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (source, hour_ms, hostname, internal)); CREATE INDEX IF NOT EXISTS protection_hourly_time_idx ON protection_hourly(hour_ms DESC);");
    database.prepare("INSERT INTO protection_metadata (key, value) VALUES ('classification_version', '4') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
  }
  return database;
}

async function aggregateProtectionSource(database, source) {
  const fileStat = await stat(source.file);
  const state = database.prepare("SELECT offset FROM protection_state WHERE source = ?").get(source.id);
  const start = state && fileStat.size >= state.offset ? state.offset : 0;
  const upsert = database.prepare(`INSERT INTO protection_hourly (source, hour_ms, hostname, internal, processed_requests, http_blocked_requests) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT(source, hour_ms, hostname, internal) DO UPDATE SET processed_requests = processed_requests + 1, http_blocked_requests = http_blocked_requests + excluded.http_blocked_requests`);
  const upsertIp = database.prepare(`INSERT INTO protection_ip_hourly (source, hour_ms, hostname, ip, requests, blocked_requests) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT(source, hour_ms, hostname, ip) DO UPDATE SET requests = requests + 1, blocked_requests = blocked_requests + excluded.blocked_requests`);
  const upsertCrawler = database.prepare(`INSERT INTO protection_crawler_hourly (source, hour_ms, hostname, ip, crawler, requests) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT(source, hour_ms, hostname, ip, crawler) DO UPDATE SET requests = requests + 1`);
  if (start >= fileStat.size) return 0;
  // Read only up to the size seen above and only consume complete lines, so the
  // stored offset always sits on a line boundary: no line is skipped or counted twice.
  const stream = createReadStream(source.file, { start, end: fileStat.size - 1 });
  let parsed = 0;
  let consumed = 0;
  let pending = Buffer.alloc(0);
  database.exec("BEGIN");
  try {
    for await (const chunk of stream) {
      const data = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      let lineStart = 0;
      let newline;
      while ((newline = data.indexOf(10, lineStart)) !== -1) {
        const line = data.toString("utf8", lineStart, newline);
        const entry = parseAccessLogLine(line);
        lineStart = newline + 1;
        if (!entry?.timestamp) continue;
        const hourMs = Math.floor(entry.timestamp / 3600000) * 3600000;
        const hostname = entry.hostname || "unknown host";
        upsert.run(source.id, hourMs, hostname, isInternalIp(entry.ip) ? 1 : 0, entry.blocked ? 1 : 0);
        if (entry.ip) upsertIp.run(source.id, hourMs, hostname, entry.ip, entry.blocked ? 1 : 0);
        const fake = entry.ip && config.fakeCrawlerCheck ? findFakeCrawler(line, entry.ip) : null;
        if (fake) upsertCrawler.run(source.id, hourMs, hostname, entry.ip, fake);
        parsed += 1;
      }
      consumed += lineStart;
      pending = data.subarray(lineStart);
    }
    database.prepare("INSERT INTO protection_state (source, offset) VALUES (?, ?) ON CONFLICT(source) DO UPDATE SET offset = excluded.offset").run(source.id, start + consumed);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  } finally { stream.destroy(); }
  return parsed;
}

// The crawler name when the line's user agent claims a known crawler and the IP is outside its published ranges.
// No verdict (null) when the list is not loaded, so nothing is flagged on a guess.
function findFakeCrawler(line, ip) {
  if (!/bot|google|bing|gpt|perplexity/i.test(line)) return null;
  const crawler = detectClaimedCrawler(extractUserAgent(line));
  return crawler && isGenuineCrawlerIp(crawler, ip) === false ? crawler.name : null;
}

// Per IP the crawler names it pretended to be, for one host or (hostname empty) across all hosts.
function readFakeCrawlerRows(database, since, hostname = "") {
  return database.prepare(`SELECT ip, crawler, SUM(requests) AS requests FROM protection_crawler_hourly WHERE hour_ms >= ? ${hostname ? "AND hostname = ?" : ""} GROUP BY ip, crawler ORDER BY requests DESC`).all(...(hostname ? [since, hostname] : [since]));
}

function selectProtectionLogSources(files, since) {
  const relevantMonths = new Set();
  for (let timestamp = since; timestamp <= Date.now(); timestamp += 86400_000) {
    const date = new Date(timestamp);
    relevantMonths.add(date.getUTCFullYear() * 100 + date.getUTCMonth() + 1);
  }
  return files.filter((file) => {
    const month = parseZoraxyLogMonth(file.name);
    return !month || relevantMonths.has(month.sortKey);
  });
}

export async function readInvestigationLogSources() {
  const sources = await resolveLogSources();
  return {
    configuredPaths: config.investigationLogPaths,
    autoDetectEnabled: config.investigationAutoDetect,
    crowdsecContainer: config.crowdsecContainer,
    sources: sources.map((source) => ({
      name: source.name,
      path: source.file,
      location: source.kind === "docker" ? "CrowdSec container" : "CrowdSec Map container"
    }))
  };
}

export async function readIpInvestigation(ip, options = {}) {
  if (!isIpAddress(ip)) {
    throw new Error("Invalid IP address");
  }

  const days = clampNumber(options.days, 7, 1, MAX_INVESTIGATION_DAYS);
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const deadline = Date.now() + Math.max(1000, config.investigationTimeoutMs);
  const maxLines = clampNumber(options.maxLines, config.investigationMaxLines, 1, MAX_SAMPLE_LINES);
  const configuredPaths = config.investigationLogPaths;
  const files = await resolveLogSources();
  const sources = [];
  const activeBanSummary = await readActiveBanSummary(ip);
  let totalHits = 0;
  let totalForbidden = 0;
  let timedOut = false;

  for (const file of files) {
    if (Date.now() > deadline) {
      timedOut = true;
      break;
    }

    const source = await scanLogFile(file, ip, { since, deadline, maxLines });
    sources.push(source);
    totalHits += source.hits;
    totalForbidden += source.forbidden;
    timedOut = timedOut || source.timedOut;
  }

  return {
    ip,
    days,
    generatedAt: new Date().toISOString(),
    configuredPaths,
    availableFiles: files.length,
    scannedFiles: sources.length,
    totalHits,
    totalForbidden,
    activeBans: activeBanSummary,
    fakeCrawlers: await readFakeCrawlersForIp(ip),
    maxLines,
    maxSampleLines: MAX_SAMPLE_LINES,
    timedOut,
    sources: sources.sort(compareInvestigationSources),
    warning: buildWarning(configuredPaths, files, timedOut)
  };
}

async function readFakeCrawlersForIp(ip) {
  try {
    const database = await getProtectionDatabase();
    const since = Date.now() - config.protectionRetentionDays * 86400_000;
    return database.prepare("SELECT crawler, SUM(requests) AS requests FROM protection_crawler_hourly WHERE ip = ? AND hour_ms >= ? GROUP BY crawler ORDER BY requests DESC").all(ip, since);
  } catch { return []; }
}

async function readActiveBanSummary(ip) {
  try {
    const bans = (await readActiveBansForIp(ip))
      .sort((a, b) => toTimestamp(a.createdAt) - toTimestamp(b.createdAt));

    return {
      count: bans.length,
      since: bans.find((ban) => ban.createdAt)?.createdAt || "",
      remaining: pickShortestDuration(bans),
      items: bans.map((ban) => ({
        id: ban.id,
        scenario: ban.scenario,
        origin: ban.origin,
        scope: ban.scope,
        value: ban.ip,
        createdAt: ban.createdAt,
        duration: ban.duration,
        until: ban.until
      }))
    };
  } catch (error) {
    return {
      count: 0,
      since: "",
      remaining: "",
      items: [],
      warning: error.message
    };
  }
}

function pickShortestDuration(bans) {
  const durations = bans
    .map((ban) => ({ raw: ban.duration, seconds: parseDurationSeconds(ban.duration) }))
    .filter((duration) => duration.raw);

  const parsed = durations.filter((duration) => Number.isFinite(duration.seconds));
  if (parsed.length > 0) {
    return parsed.sort((a, b) => a.seconds - b.seconds)[0].raw;
  }
  return durations[0]?.raw || "";
}

export async function readInvestigationLogLines(ip, options = {}) {
  if (!isIpAddress(ip)) {
    throw new Error("Invalid IP address");
  }

  const requestedPath = String(options.path || "");
  const days = clampNumber(options.days, 7, 1, MAX_INVESTIGATION_DAYS);
  const offset = clampNumber(options.offset, 0, 0, 1000000);
  const limit = clampNumber(options.limit, 200, 1, MAX_DETAIL_LIMIT);
  const filter = normalizeStatusFilter(options.filter);
  const sort = options.sort === "oldest" ? "oldest" : "newest";
  const search = String(options.search || "").trim().toLowerCase();
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const deadline = Date.now() + Math.max(1000, config.investigationTimeoutMs);
  const files = await resolveLogSources();
  const file = files.find((candidate) => candidate.id === requestedPath);

  if (!file) {
    throw new Error("Investigation log source is not configured or readable.");
  }

  const matcher = buildIpMatcher(ip);
  const entries = [];
  let totalHits = 0;
  let totalForbidden = 0;
  let filteredHits = 0;
  let timedOut = false;

  try {
    for await (const line of readLogSource(file, deadline)) {
      if (Date.now() > deadline) {
        timedOut = true;
        break;
      }

      if (!matcher.test(line) || !isInsideWindow(line, since)) {
        continue;
      }

      const forbidden = isForbiddenLine(line);
      totalHits += 1;
      if (forbidden) {
        totalForbidden += 1;
      }

      if (filter === "forbidden" && !forbidden) {
        continue;
      }
      if (filter === "non-forbidden" && forbidden) {
        continue;
      }
      // Search in what is shown, so a search cannot be used to guess a masked secret.
      const shown = maskSecrets(line);
      if (search && !shown.toLowerCase().includes(search)) {
        continue;
      }

      filteredHits += 1;
      entries.push({
        line: truncateLine(shown),
        forbidden,
        timestamp: extractTimestamp(line)
      });
    }
  } catch (error) {
    throw new Error(`Log source could not be read: ${error.message}`);
  }

  entries.sort((a, b) => sort === "oldest" ? a.timestamp - b.timestamp : b.timestamp - a.timestamp);

  return {
    ip,
    days,
    source: {
      name: file.name,
      path: file.id
    },
    generatedAt: new Date().toISOString(),
    offset,
    limit,
    nextOffset: offset + limit < filteredHits ? offset + limit : null,
    totalHits,
    totalForbidden,
    filteredHits,
    filter,
    sort,
    search,
    maxLimit: MAX_DETAIL_LIMIT,
    timedOut,
    lines: entries.slice(offset, offset + limit)
  };
}

async function scanLogFile(file, ip, options) {
  const matcher = buildIpMatcher(ip);
  const source = {
    name: file.name,
    path: file.id,
    hits: 0,
    forbidden: 0,
    sampledLines: [],
    unreadable: false,
    timedOut: false
  };

  try {
    for await (const line of readLogSource(file, options.deadline)) {
      if (Date.now() > options.deadline) {
        source.timedOut = true;
        break;
      }

      if (!matcher.test(line) || !isInsideWindow(line, options.since)) {
        continue;
      }

      source.hits += 1;
      if (isForbiddenLine(line)) {
        source.forbidden += 1;
      }

      if (options.maxLines > 0) {
        source.sampledLines.push(truncateLine(line));
        if (source.sampledLines.length > options.maxLines) {
          source.sampledLines.shift();
        }
      }
    }
  } catch (error) {
    source.unreadable = true;
    source.error = error.message;
  }

  return source;
}

// The same file can be reached under two names (for example when two mounts of one
// folder are configured). Without dedupe: false it is listed once, so requests are not counted twice.
export async function expandLogFiles(patterns, { dedupe = true } = {}) {
  const files = [];

  for (const pattern of patterns) {
    if (pattern.includes("*")) {
      files.push(...(await expandSimpleGlob(pattern)).map(localLogSource));
      continue;
    }

    if (await isReadableFile(pattern)) {
      files.push(localLogSource(pattern));
    }
  }

  const sorted = [...new Map(files.map((file) => [file.id, file])).values()].sort((a, b) => a.id.localeCompare(b.id));
  return dedupe ? dropSameFiles(sorted) : sorted;
}

async function dropSameFiles(files) {
  const seen = new Set();
  const kept = [];
  for (const file of files) {
    try {
      const { dev, ino } = await stat(file.file);
      const key = ino ? `${dev}:${ino}` : "";
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
    } catch { /* unreadable now: keep it, the reader reports it */ }
    kept.push(file);
  }
  return kept;
}

async function resolveLogSources() {
  const localSources = await expandLogFiles(config.investigationLogPaths);
  const detectedSources = await discoverAcquisitionLogSources();
  return [...new Map([...localSources, ...detectedSources].map((source) => [source.id, source])).values()];
}

function localLogSource(file) {
  return { id: file, name: path.basename(file), kind: "local", file };
}

async function discoverAcquisitionLogSources() {
  if (!config.investigationAutoDetect || !config.crowdsecContainer) {
    return [];
  }
  if (acquisitionCache.expiresAt > Date.now()) {
    return acquisitionCache.sources;
  }

  try {
    const script = `for file in /etc/crowdsec/acquis.yaml /etc/crowdsec/acquis.d/*.yaml /etc/crowdsec/acquis.d/*.yml; do
      [ -f "$file" ] || continue
      awk '
        function emit(value) {
          sub(/^[[:space:]]+/, "", value); sub(/[[:space:]]+$/, "", value)
          gsub(/^["\\047]|["\\047]$/, "", value)
          if (substr(value, 1, 1) == "/") print value
        }
        /^[[:space:]]*filename:[[:space:]]*/ {
          sub(/^[^:]*:[[:space:]]*/, ""); sub(/[[:space:]]+#.*/, ""); emit($0); list = 0; next
        }
        /^[[:space:]]*filenames:[[:space:]]*\\[/ {
          sub(/^[^:]*:[[:space:]]*\\[/, ""); sub(/\\][[:space:]]*(#.*)?$/, "")
          count = split($0, values, ","); for (index = 1; index <= count; index++) emit(values[index]); list = 0; next
        }
        /^[[:space:]]*filenames:[[:space:]]*$/ { list = 1; next }
        list && /^[[:space:]]*-[[:space:]]*/ {
          sub(/^[[:space:]]*-[[:space:]]*/, ""); sub(/[[:space:]]+#.*/, ""); emit($0); next
        }
        list && /^[^[:space:]]/ { list = 0 }
      ' "$file"
    done`;
    const { stdout } = await execFileAsync("docker", ["exec", config.crowdsecContainer, "sh", "-c", script], {
      timeout: 5000,
      maxBuffer: 256 * 1024
    });
    const paths = stdout.split(/\r?\n/).map((value) => value.trim()).filter(isSafeAcquisitionPath);
    const sources = [];
    for (const acquisitionPath of [...new Set(paths)]) {
      sources.push(...await expandDockerLogSources(acquisitionPath));
    }
    acquisitionCache = { expiresAt: Date.now() + ACQUISITION_CACHE_MS, sources };
    return sources;
  } catch {
    acquisitionCache = { expiresAt: Date.now() + ACQUISITION_CACHE_MS, sources: [] };
    return [];
  }
}

async function expandDockerLogSources(acquisitionPath) {
  const script = 'for file in $1; do [ -f "$file" ] && [ -r "$file" ] && printf "%s\\n" "$file"; done';
  try {
    const { stdout } = await execFileAsync("docker", ["exec", config.crowdsecContainer, "sh", "-c", script, "sh", acquisitionPath], {
      timeout: 5000,
      maxBuffer: 256 * 1024
    });
    return stdout.split(/\r?\n/).map((value) => value.trim()).filter(isSafeAcquisitionPath).map((file) => ({
      id: `docker:${config.crowdsecContainer}:${file}`,
      name: path.basename(file),
      kind: "docker",
      file
    }));
  } catch {
    return [];
  }
}

function isSafeAcquisitionPath(value) {
  return value.startsWith("/") && !value.includes("\0") && !value.includes("\n");
}

async function* readLogSource(source, deadline) {
  if (source.kind === "local") {
    const stream = createReadStream(source.file, { encoding: "utf8" });
    const reader = readline.createInterface({ input: stream, crlfDelay: Infinity });
    try {
      for await (const line of reader) {
        yield line;
      }
    } finally {
      stream.destroy();
    }
    return;
  }

  const timeout = Math.max(1000, deadline - Date.now());
  const { stdout } = await execFileAsync("docker", ["exec", config.crowdsecContainer, "sh", "-c", 'tail -c "$2" "$1"', "sh", source.file, String(DOCKER_LOG_READ_BYTES)], {
    timeout,
    maxBuffer: DOCKER_LOG_READ_BYTES + 1024 * 1024
  });
  for (const line of stdout.split(/\r?\n/)) {
    yield line;
  }
}

function compareInvestigationSources(a, b) {
  const aZoraxy = parseZoraxyLogMonth(a.name);
  const bZoraxy = parseZoraxyLogMonth(b.name);

  if (aZoraxy && bZoraxy) {
    return bZoraxy.sortKey - aZoraxy.sortKey || a.name.localeCompare(b.name);
  }
  if (aZoraxy) {
    return -1;
  }
  if (bZoraxy) {
    return 1;
  }
  return b.hits - a.hits || a.name.localeCompare(b.name);
}

function parseZoraxyLogMonth(name) {
  const match = String(name || "").match(/^zr_(\d{4})-(\d{1,2})\.log$/i);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }

  return {
    year,
    month,
    sortKey: year * 100 + month
  };
}

async function expandSimpleGlob(pattern) {
  const directory = path.dirname(pattern);
  const basename = path.basename(pattern);
  const regex = globBasenameToRegex(basename);

  try {
    const entries = await readdir(directory);
    const files = [];
    for (const entry of entries) {
      if (!regex.test(entry)) {
        continue;
      }
      const candidate = path.join(directory, entry);
      if (await isReadableFile(candidate)) {
        files.push(candidate);
      }
    }
    return files;
  } catch {
    return [];
  }
}

async function isReadableFile(file) {
  try {
    const fileStat = await stat(file);
    if (!fileStat.isFile()) {
      return false;
    }
    await access(file);
    return true;
  } catch {
    return false;
  }
}

function buildIpMatcher(ip) {
  return new RegExp(`(^|[^0-9.])${escapeRegex(ip)}([^0-9.]|$)`);
}

function isInsideWindow(line, since) {
  const timestamp = extractTimestamp(line);
  return !timestamp || timestamp >= since;
}

function extractTimestamp(line) {
  const nginx = parseNginxTime(line);
  if (nginx) return nginx;
  const match = line.match(/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/);
  if (!match) {
    return 0;
  }
  const normalized = match[0].replace(" ", "T");
  const timestamp = new Date(normalized).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

// nginx $time_local, e.g. "[08/Dec/2026:14:50:01 +0100]"
function parseNginxTime(line) {
  const match = line.match(/\[(\d{2})\/([A-Z][a-z]{2})\/(\d{4}):(\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})\]/);
  if (!match) return 0;
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(match[2]) + 1;
  const timestamp = Date.parse(`${match[3]}-${String(month).padStart(2, "0")}-${match[1]}T${match[4]}${match[5]}:${match[6]}`);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

// Nginx Proxy Manager "proxy" and "standard" access-log formats:
// [time] cache upstream status - METHOD scheme host "uri" [Client ip] ...
function parseNginxProxyManagerLine(text) {
  const match = text.match(/^\[[^\]]+\] [^"[]*?\b(\d{3}) - \S+ \S+ (\S+) "[^"]*" \[Client ([^\]]+)\]/);
  if (!match) return null;
  const status = Number(match[1]);
  return { hostname: normalizeHostname(match[2]), ip: normalizeClientIp(match[3]), timestamp: parseNginxTime(text), blocked: status === 403 || status === 429 || status === 444 };
}

// NPMplus "alog" format (nginx.conf of ZoeyVid/NPMplus):
// [time] host[:port] client_ip request_time "request" status bytes_sent "referer" "user-agent" ...
function parseNpmplusLine(text) {
  const match = text.match(/^\[[^\]]+\] (\S+) (\S+) \d+(?:\.\d+)? "[^"]*" (\d{3}) \d+ "/);
  if (!match) return null;
  const ip = normalizeClientIp(match[2]);
  if (!ip) return null;
  const status = Number(match[3]);
  return { hostname: normalizeHostname(match[1]), ip, timestamp: parseNginxTime(text), blocked: status === 403 || status === 429 || status === 444 };
}

export function parseAccessLogLine(line) {
  const text = String(line || "").trim();
  if (!text) return null;
  const npmEntry = parseNginxProxyManagerLine(text);
  if (npmEntry) return npmEntry;
  const npmplusEntry = parseNpmplusLine(text);
  if (npmplusEntry) return npmplusEntry;
  let record = null;
  if (text.startsWith("{")) {
    try { record = JSON.parse(text); } catch { /* fall back to text parsing */ }
  }

  const proxyEntry = record ? parseJsonProxyRecord(record) : null;
  if (proxyEntry) return proxyEntry;

  const status = Number(record?.status ?? record?.statusCode ?? record?.status_code ?? extractStatusCode(text));
  if (!Number.isInteger(status) || status < 100 || status > 599) return null;
  const hostname = normalizeHostname(record?.hostname ?? record?.host ?? record?.request_host ?? record?.vhost ?? extractHostname(text));
  const timestampValue = record?.timestamp ?? record?.time ?? record?.ts ?? record?.date;
  const timestamp = timestampValue ? toLogTimestamp(timestampValue) : extractTimestamp(text);
  const ip = extractClientIp(record, text);
  return { hostname, ip, timestamp: Number.isFinite(timestamp) ? timestamp : 0, blocked: status === 403 || status === 429 || status === 444 };
}

// Unix seconds (Caddy's default "ts", possibly fractional) or milliseconds, or any date string.
function toLogTimestamp(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value < 1e11 ? Math.round(value * 1000) : Math.round(value);
  if (typeof value === "string" && /^\d+(\.\d+)?$/.test(value.trim())) return toLogTimestamp(Number(value));
  return new Date(value).getTime();
}

// JSON access logs of Traefik (format "json") and Caddy (format json, the default for files).
//   Traefik: ClientHost, RequestHost, DownstreamStatus, StartUTC
//   Caddy:   request.{client_ip,remote_ip,host}, status, ts
function parseJsonProxyRecord(record) {
  const caddy = record.request && typeof record.request === "object" ? record.request : null;
  const isTraefik = record.DownstreamStatus !== undefined || (record.ClientHost !== undefined && record.RequestHost !== undefined);
  if (!isTraefik && !(caddy && record.status !== undefined)) return null;
  const status = Number(isTraefik ? (record.DownstreamStatus ?? record.OriginStatus) : record.status);
  if (!Number.isInteger(status) || status < 100 || status > 599) return null;
  let ip;
  let hostname;
  let timestampValue;
  if (isTraefik) {
    ip = normalizeClientIp(record.ClientHost) || normalizeClientIp(record.ClientAddr);
    hostname = normalizeHostname(record.RequestHost);
    timestampValue = record.StartUTC ?? record.StartLocal ?? record.time;
  } else {
    // client_ip honours trusted_proxies (Caddy 2.7+); remote_ip is the direct peer.
    ip = normalizeClientIp(caddy.client_ip) || normalizeClientIp(caddy.remote_ip) || normalizeClientIp(caddy.remote_addr);
    hostname = normalizeHostname(caddy.host);
    timestampValue = record.ts ?? record.time;
  }
  const timestamp = timestampValue ? toLogTimestamp(timestampValue) : 0;
  return { hostname, ip, timestamp: Number.isFinite(timestamp) ? timestamp : 0, blocked: status === 403 || status === 429 || status === 444 };
}

const IP_PATTERN = "(?:\\d{1,3}(?:\\.\\d{1,3}){3}|[0-9a-fA-F:]*:[0-9a-fA-F:.]+)";

function normalizeClientIp(value) {
  let text = String(value || "").trim().replace(/^\[|\]$/g, "");
  if (text.includes(",")) text = text.split(",")[0].trim();
  const bracketed = text.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketed) text = bracketed[1];
  else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(text)) text = text.replace(/:\d+$/, "");
  text = text.replace(/^::ffff:/i, "");
  return net.isIP(text) ? text.toLowerCase() : "";
}

function extractClientIp(record, text) {
  if (record) {
    for (const key of ["client_ip", "clientIp", "clientIP", "remote_ip", "remote_addr", "remoteAddr", "client", "ip", "src_ip"]) {
      const ip = normalizeClientIp(record[key]);
      if (ip) return ip;
    }
  }
  // Zoraxy-style text lines: "[client: 1.2.3.4]" / "client=1.2.3.4" / "remote_addr=...".
  const labelled = text.match(new RegExp(`\\b(?:client(?:[_-]?ip)?|remote(?:[_-]?(?:addr|ip))?|src(?:[_-]?ip)?)\\s*[=:]\\s*"?\\[?(${IP_PATTERN})`, "i"));
  if (labelled) return normalizeClientIp(labelled[1]);
  // Combined log format starts with the client address.
  const leading = text.match(new RegExp(`^(${IP_PATTERN})\\s`));
  return leading ? normalizeClientIp(leading[1]) : "";
}

function extractStatusCode(line) {
  const combined = line.match(/"\s+(\d{3})\s+(?:\d+|-)(?:\s|$)/);
  const labelled = line.match(/\b(?:status|status_code|statusCode)\s*[=:]\s*"?(\d{3})\b/i);
  const zoraxy = line.match(/\s(\d{3})\s*$/);
  return combined?.[1] || labelled?.[1] || zoraxy?.[1] || "";
}

function extractHostname(line) {
  const labelled = line.match(/\b(?:hostname|host|vhost|request_host|origin)\s*[=:]\s*"?([^\s",}\]]+)/i);
  if (labelled) return labelled[1];
  const quotedHost = line.match(/\bHost:\s*([^\s",]+)/i);
  return quotedHost?.[1] || "";
}

function normalizeHostname(value) {
  return String(value || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[:/].*$/, "") || "";
}

function percentage(numerator, denominator) {
  return denominator > 0 ? Math.round((numerator / denominator) * 10_000) / 100 : 0;
}

function isForbiddenLine(line) {
  return /\s403(\s|$)|" 403\s/.test(line);
}

export function parseDurationSeconds(value) {
  const text = String(value || "");
  if (!text) {
    return NaN;
  }

  let seconds = 0;
  const regex = /(\d+)\s*(h|m|s|d)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const amount = Number(match[1]);
    if (match[2] === "d") {
      seconds += amount * 86400;
    } else if (match[2] === "h") {
      seconds += amount * 3600;
    } else if (match[2] === "m") {
      seconds += amount * 60;
    } else {
      seconds += amount;
    }
  }
  return seconds || NaN;
}

function toTimestamp(value) {
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : Number.MAX_SAFE_INTEGER;
}

function normalizeStatusFilter(value) {
  return ["all", "forbidden", "non-forbidden"].includes(value) ? value : "all";
}

function globBasenameToRegex(value) {
  return new RegExp(`^${value.split("*").map(escapeRegex).join(".*")}$`);
}

function truncateLine(rawLine) {
  const line = maskSecrets(rawLine);
  return line.length > MAX_LINE_LENGTH ? `${line.slice(0, MAX_LINE_LENGTH)}...` : line;
}

function buildWarning(configuredPaths, files, timedOut) {
  const warnings = [];
  if (configuredPaths.length === 0) {
    warnings.push("No investigation log paths configured.");
  } else if (files.length === 0) {
    warnings.push(config.investigationAutoDetect && config.crowdsecContainer
      ? "No readable acquisition logs found in the CrowdSec container. Check CROWDSEC_CONTAINER and Docker Socket, or mount extra host logs and set INVESTIGATION_LOG_PATHS."
      : "No readable investigation log files found. Mount host logs read-only and set INVESTIGATION_LOG_PATHS.");
  }
  if (timedOut) {
    warnings.push("Investigation stopped early because the scan timeout was reached.");
  }
  return warnings.join(" ");
}

function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    const fallbackNumber = Number(fallback);
    return Number.isFinite(fallbackNumber) ? Math.max(min, Math.min(max, Math.round(fallbackNumber))) : min;
  }
  return Math.max(min, Math.min(max, Math.round(number)));
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
