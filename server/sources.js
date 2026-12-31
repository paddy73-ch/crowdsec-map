import { execFile } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import vm from "node:vm";
import { lookupGeo } from "./geoDb.js";
import { config } from "./config.js";
import { fetchWithWatcherToken, lapiHeaders } from "./lapiAuth.js";
import { getLapiApiKey } from "./lapiCredentials.js";
import { resolveOrigin } from "./honeypot.js";
import { buildTotals, normalizeCrowdSecPayload } from "./normalize.js";
import { sampleAlerts } from "./sampleData.js";
import { appVersion } from "./version.js";

// Lists/CAPI decisions often carry no country; fall back to the local GeoIP database like the rest of the app.
export function decisionCountry(given, ip) {
  if (given) return given;
  try {
    return (ip && lookupGeo(ip)?.country) || "";
  } catch {
    return "";
  }
}

const execFileAsync = promisify(execFile);
let decisionCache = null;
// Memoized decision overview, keyed by the options that buildDecisionOverview uses.
// The decision list only changes when decisionCache is replaced, so the overview
// can be reused for unchanged options instead of rebuilding it on every request.
let decisionOverviewCache = null;
const decisionOverviewSignature = (options) => JSON.stringify([
  config.decisionsGroupable,
  config.decisionsGroupableOrigins,
  String(options.search || "").trim(),
  String(options.origin || "").trim().toLowerCase(),
  Object.hasOwn(DECISION_FIELDS, options.sort) ? options.sort : "",
  options.direction === "desc" ? "desc" : "asc",
  options.offset || 0,
  options.limit === undefined ? null : options.limit
]);
const DECISION_FIELDS = {
  value: (item) => item.ip || item.value,
  ip: (item) => item.ip || item.value,
  scope: (item) => item.scope,
  country: (item) => item.country,
  scenario: (item) => item.scenario,
  origin: (item) => item.origin,
  duration: (item) => item.duration || item.until,
  until: (item) => item.until || item.duration
};

export async function readCrowdSecData(requestedSource = config.dataSource) {
  const source = requestedSource === "auto" ? config.dataSource : requestedSource;
  const candidates = source === "auto" ? ["lapi-alerts", "cscli", "sample"] : [source];
  const errors = [];

  for (const candidate of candidates) {
    try {
      if (candidate === "lapi-alerts") {
        return await readLapiAlerts();
      }
      if (candidate === "cscli") {
        return await readCscliAlerts();
      }
      if (candidate === "sample") {
        return normalizeCrowdSecPayload(sampleAlerts, "sample");
      }
      if (candidate === "demo-snapshot") {
        return await readDemoSnapshot();
      }
    } catch (error) {
      errors.push(`${candidate}: ${error.message}`);
    }
  }

  // A source that was chosen explicitly must never be replaced by sample data:
  // that would show fake attacks as if they were live. Return an empty result
  // with the error so the UI can show it prominently instead.
  if (source !== "auto") {
    const failed = normalizeCrowdSecPayload([], source);
    failed.sourceError = errors.join(" | ") || "No data source returned data";
    return failed;
  }

  const fallback = normalizeCrowdSecPayload(sampleAlerts, "sample");
  fallback.warning = errors.join(" | ") || "No data source returned data";
  fallback.sampleFallback = true;
  return fallback;
}

async function readDemoSnapshot() {
  const snapshot = await readDemoSnapshotFile();
  const normalized = normalizeCrowdSecPayload(snapshot, "demo-snapshot");
  normalized.generatedAt = snapshot.generatedAt || normalized.generatedAt;
  return normalized;
}

export async function readDemoDecisionOverview(options = {}) {
  const snapshot = await readDemoSnapshotFile();
  // excludeIps: IPs this visitor deleted or allowlisted in the simulated demo.
  const decisions = (snapshot.decisions || []).filter((item) => !options.excludeIps?.has(item.ip || item.value));
  return buildDecisionOverview(decisions, options, snapshot.generatedAt || new Date().toISOString());
}

// Demo mode: the snapshot decisions as active bans. The snapshot is static, so
// the times are made relative to now (each ban has 1 to 4 hours left).
export async function readDemoActiveBans(now = Date.now()) {
  const snapshot = await readDemoSnapshotFile();
  return (snapshot.decisions || []).map((item, index) => {
    const remainingMs = (1 + (index % 4)) * 60 * 60 * 1000;
    const ip = item.ip || item.value;
    return {
      id: String(item.id || `demo-ban-${index}`),
      ip,
      country: item.country || decisionCountry("", ip),
      scenario: String(item.scenario || "ban").replace(/^crowdsecurity\//, ""),
      duration: "4h",
      createdAt: new Date(now - (4 * 60 * 60 * 1000 - remainingMs)).toISOString(),
      until: new Date(now + remainingMs).toISOString(),
      origin: resolveOrigin("crowdsec", item.scenario),
      scope: item.scope || "Ip"
    };
  }).filter((ban) => ban.ip);
}

async function readDemoSnapshotFile() {
  return JSON.parse(await readFile(config.demoSnapshotFile, "utf8"));
}

export function invalidateDecisionCache() {
  decisionCache = null;
  activeBansCache = null;
  // A load that is running was started before the change: its answer must not be kept.
  decisionGeneration += 1;
  decisionLoad = null;
}

// "cscli decisions list" makes CrowdSec load every alert with an active decision: on a big history that
// is 10 to 15 seconds of CPU. The dashboard and the ban notification watcher both need the list, so they
// share one answer for ATTACKS_CACHE_SECONDS, and callers that arrive during a running request wait for it.
let activeBansCache = null;

export function resetActiveBansCacheForTesting() {
  activeBansCache = null;
}

export function readActiveBans(fetcher = fetchActiveBans, now = Date.now()) {
  if (activeBansCache && (activeBansCache.pending || activeBansCache.expiresAt > now)) {
    return activeBansCache.pending || Promise.resolve(activeBansCache.value);
  }
  const ttl = Math.max(0, config.attacksCacheSeconds) * 1000;
  const entry = {};
  entry.pending = fetcher()
    .then((value) => {
      entry.value = value;
      entry.expiresAt = Date.now() + ttl;
      entry.pending = null;
      return value;
    })
    .catch((error) => {
      if (activeBansCache === entry) activeBansCache = null;
      throw error;
    });
  activeBansCache = entry;
  return entry.pending;
}

// The bouncer API answers in milliseconds from the decisions table; "cscli decisions list" makes CrowdSec
// load every alert that has an active decision (10 to 15 seconds of CPU). So the API is tried first and
// cscli stays as the fallback, for example when no bouncer key is configured.
async function fetchActiveBans() {
  try {
    return normalizeActiveBans(await fetchLapiDecisions(0), { ownOnly: true });
  } catch {
    return fetchActiveBansWithCscli();
  }
}

async function fetchActiveBansWithCscli() {
  const command = config.crowdsecContainer
    ? ["docker", ["exec", config.crowdsecContainer, "cscli", "decisions", "list", "-o", "raw", "--limit", "0"]]
    : ["cscli", ["decisions", "list", "-o", "raw", "--limit", "0"]];

  const { stdout } = await execFileAsync(command[0], command[1], { timeout: 15000, maxBuffer: 1024 * 1024 * 8 });
  return normalizeActiveBansRaw(stdout);
}

export async function readActiveBansForIp(ip) {
  const command = config.crowdsecContainer
    ? ["docker", ["exec", config.crowdsecContainer, "cscli", "decisions", "list", "-o", "json", "--ip", ip, "--limit", "0"]]
    : ["cscli", ["decisions", "list", "-o", "json", "--ip", ip, "--limit", "0"]];

  const { stdout } = await execFileAsync(command[0], command[1], { timeout: 15000, maxBuffer: 1024 * 1024 * 8 });
  return normalizeActiveBans(JSON.parse(stdout));
}

export async function readCscliIpDetails(ip) {
  const command = config.crowdsecContainer
    ? ["docker", ["exec", config.crowdsecContainer, "cscli", "alerts", "list", "-o", "human", "--ip", ip, "--limit", "0"]]
    : ["cscli", ["alerts", "list", "-o", "human", "--ip", ip, "--limit", "0"]];

  const { stdout } = await execFileAsync(command[0], command[1], { timeout: 15000, maxBuffer: 1024 * 1024 * 8 });
  return {
    command: formatCommand(command[0], command[1]),
    output: stdout.trim()
  };
}

async function readCscliAlerts() {
  const command = config.crowdsecContainer
    ? ["docker", ["exec", config.crowdsecContainer, "sh", "-lc", config.cscliCommand]]
    : ["sh", ["-lc", config.cscliCommand]];

  const { stdout } = await execFileAsync(command[0], command[1], { timeout: 60000, maxBuffer: 1024 * 1024 * 64 });
  const payload = JSON.parse(stdout);
  return normalizeCrowdSecPayload(payload, "cscli");
}

// The full alert list is the heaviest LAPI call (several seconds on a big history). The dashboard, the
// decision country lookup and MCP all need it, so they share one answer for ATTACKS_CACHE_SECONDS
// and callers that arrive during a running request wait for it instead of starting another one.
let lapiAlertsCache = null;

export function resetLapiAlertsCacheForTesting() {
  lapiAlertsCache = null;
  alertState = null;
  fullLoad = null;
}

function readLapiAlerts() {
  const ttl = Math.max(0, config.attacksCacheSeconds) * 1000;
  if (lapiAlertsCache && (lapiAlertsCache.pending || lapiAlertsCache.expiresAt > Date.now())) {
    return lapiAlertsCache.pending || Promise.resolve(lapiAlertsCache.value);
  }
  const entry = {};
  entry.pending = fetchLapiAlerts()
    .then((value) => {
      entry.value = value;
      entry.expiresAt = Date.now() + ttl;
      entry.pending = null;
      return value;
    })
    .catch((error) => {
      if (lapiAlertsCache === entry) lapiAlertsCache = null;
      throw error;
    });
  lapiAlertsCache = entry;
  return entry.pending;
}

// The alert list is kept in memory. After the first full load only the alerts that appeared since the
// last request are asked for (LAPI "since") and merged by id, so CrowdSec does not walk the whole
// alert table (seconds of CPU on a big history) every minute. A full reload every FULL_RESYNC_MS
// brings in what the incremental requests cannot see: alerts that CrowdSec has flushed, and changed decisions.
const FULL_RESYNC_MS = 6 * 60 * 60 * 1000;
const DELTA_OVERLAP_SECONDS = 120;
let alertState = null;
// The full list is the heaviest call (about 17 seconds on a big history, measured on the real server). It is
// loaded once in the background after the start and again every FULL_RESYNC_MS, and a request that comes in
// meanwhile is answered from the list at hand plus the newest alerts, so opening the map never waits for it.
let fullLoad = null;

function loadFullAlertList(now = Date.now()) {
  if (fullLoad) return fullLoad;
  const url = new URL(`${config.lapiUrl}/v1/alerts`);
  url.searchParams.set("limit", String(config.lapiLimit));
  fullLoad = requestLapiAlerts(url)
    .then((data) => {
      if (config.lapiLimit === 0) alertState = { fullAt: now, fetchedAt: now, alerts: data.alerts };
      return data;
    })
    .finally(() => { fullLoad = null; });
  return fullLoad;
}

// The list at hand is also written to a file (ALERT_LIST_FILE) when the server shuts down (saveAlertListAtShutdown). After a restart or an update it is read back
// at once, so the map does not wait for the 17 seconds of a full load: the alerts that came in since are asked for, and a full
// reload follows in the background when the file is from another version of the app or older than FULL_RESYNC_MS.
const ALERT_LIST_FORMAT = 1;
// What Settings > Diagnostics shows about the file.
const alertListFileState = { savedAt: 0, savedAlerts: 0, savedBytes: 0, saveError: "", restoredAlerts: null };

export function readAlertListFileState() {
  return {
    enabled: Boolean(config.alertListFile) && !config.demoMode && config.lapiLimit === 0,
    file: config.alertListFile ? path.resolve(config.alertListFile) : "",
    ...alertListFileState
  };
}

async function saveAlertList(state) {
  if (!config.alertListFile) return;
  const file = path.resolve(config.alertListFile);
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  const text = JSON.stringify({ format: ALERT_LIST_FORMAT, appVersion, fullAt: state.fullAt, fetchedAt: state.fetchedAt, alerts: state.alerts });
  await writeFile(temporary, text);
  await rename(temporary, file);
  Object.assign(alertListFileState, { savedAt: Date.now(), savedAlerts: state.alerts.length, savedBytes: Buffer.byteLength(text), saveError: "" });
}

// Called when the server shuts down (update, restart). A crash or a hard stop leaves the older file, or none: the next start then loads the list in full.
export async function saveAlertListAtShutdown() {
  if (!alertState || config.demoMode || config.lapiLimit > 0) return;
  try {
    await saveAlertList(alertState);
  } catch (error) {
    alertListFileState.saveError = error.message;
    console.error(`Could not save the alert list: ${error.message}`);
  }
}

async function restoreAlertList() {
  if (!config.alertListFile) return false;
  try {
    const stored = JSON.parse(await readFile(path.resolve(config.alertListFile), "utf8"));
    if (stored?.format !== ALERT_LIST_FORMAT || !Array.isArray(stored.alerts) || !Number.isFinite(stored.fullAt) || !Number.isFinite(stored.fetchedAt)) return false;
    if (alertState) return false;
    // Another version of the app may read more from an alert: use the list now, but reload it in full right away.
    alertState = { fullAt: stored.appVersion === appVersion ? stored.fullAt : 0, fetchedAt: stored.fetchedAt, alerts: stored.alerts };
    alertListFileState.restoredAlerts = stored.alerts.length;
    return true;
  } catch {
    return false;
  }
}

// Starts the first full load right after the start (called once by the server), so the map finds the list ready.
// After that the list is brought up to date once per cache period, whether a page is open or not, so the
// request that opens the map only has a few seconds of new alerts to add.
export function warmAlertList() {
  if (config.demoMode || config.lapiLimit > 0) return;
  restoreAlertList().then((restored) => {
    if (!restored) alertListFileState.restoredAlerts = 0;
    // With the list from the file the newest alerts are enough now (and a full reload follows when it is old).
    const start = restored ? readLapiAlerts() : loadFullAlertList();
    return start.catch((error) => console.error(`Could not load the alert list: ${error.message}`));
  });
  const periodMs = Math.max(30, config.attacksCacheSeconds || 60) * 1000;
  setInterval(() => { readLapiAlerts().catch(() => {}); }, periodMs).unref();
}

async function fetchLapiAlerts(now = Date.now()) {
  if (config.lapiLimit > 0) return loadFullAlertList(now);
  // Nothing loaded yet (the very first request after a start, still waiting for the warm-up): the full list is needed.
  if (!alertState) return loadFullAlertList(now);
  if (now - alertState.fullAt >= FULL_RESYNC_MS && !fullLoad) {
    loadFullAlertList(now).catch((error) => console.error(`Could not reload the alert list: ${error.message}`));
  }

  const seconds = Math.max(1, Math.ceil((now - alertState.fetchedAt) / 1000)) + DELTA_OVERLAP_SECONDS;
  const url = new URL(`${config.lapiUrl}/v1/alerts`);
  url.searchParams.set("since", `${seconds}s`);
  url.searchParams.set("limit", "0");
  const delta = await requestLapiAlerts(url);
  const fresh = new Set(delta.alerts.map((alert) => alert.id));
  const base = alertState;
  const alerts = [...delta.alerts, ...base.alerts.filter((alert) => !fresh.has(alert.id))];
  // A full list that arrived while the newest alerts were being asked for has replaced the state: keep that one.
  if (alertState === base) alertState = { fullAt: base.fullAt, fetchedAt: now, alerts };
  return { source: "lapi-alerts", generatedAt: new Date().toISOString(), totals: buildTotals(alerts), alerts };
}

async function requestLapiAlerts(url) {
  const response = await fetchWithWatcherToken(url);

  if (!response.ok) {
    throw new Error(`LAPI alerts failed with HTTP ${response.status}`);
  }

  return normalizeCrowdSecPayload(await response.json(), "lapi-alerts");
}

// Alerts of the last minutes only (LAPI "since", for example "15m"): small enough to ask often.
// "limit=0" asks for all alerts of that window; without it LAPI stops at 100.
export async function readRecentLapiAlerts(since) {
  const url = new URL(`${config.lapiUrl}/v1/alerts`);
  url.searchParams.set("since", since);
  url.searchParams.set("limit", "0");
  const response = await fetchWithWatcherToken(url);
  if (!response.ok) throw new Error(`LAPI alerts failed with HTTP ${response.status}`);
  return normalizeCrowdSecPayload(await response.json(), "lapi-alerts").alerts;
}

// The background jobs (success notices, history recorder) ask for the same recent window every minute.
// Within SHARED_RECENT_MS they share one request instead of each asking CrowdSec.
const SHARED_RECENT_MS = 30_000;
const sharedRecent = new Map();
export function readSharedRecentLapiAlerts(since, now = Date.now()) {
  const cached = sharedRecent.get(since);
  if (cached && now - cached.at < SHARED_RECENT_MS) return cached.pending;
  const pending = readRecentLapiAlerts(since);
  const entry = { at: now, pending };
  sharedRecent.set(since, entry);
  pending.catch(() => { if (sharedRecent.get(since) === entry) sharedRecent.delete(since); });
  return pending;
}

// The decision list is kept in memory only (nothing is written to disk). Loading it takes seconds on a big list (all bans
// of CrowdSec including the community lists). It is loaded once right after the start and then only when somebody opens
// the view: the list at hand is shown at once (flagged "refreshing") and the page asks again until the new list is in.
// Nobody watching means no load. A ban or unban made through the app clears the list (invalidateDecisionCache), and the
// next request then waits for a fresh load, so a change shows up at once.
let decisionLoad = null;
let decisionGeneration = 0;

function loadDecisionList() {
  if (decisionLoad) return decisionLoad;
  const generation = decisionGeneration;
  const load = (async () => {
    const data = normalizeCrowdSecPayload(await fetchLapiDecisions(0), "lapi-decisions");
    await fillCountriesFromAlerts(data.alerts);
    if (generation !== decisionGeneration) return null;
    decisionCache = { items: data.alerts, cachedAt: new Date().toISOString(), expiresAt: Date.now() + 60_000 };
    decisionOverviewCache = null;
    return decisionCache;
  })().finally(() => { if (decisionLoad === load) decisionLoad = null; });
  decisionLoad = load;
  return load;
}

// A failed background load drops the list, so the next request waits for a new load and shows the error.
function refreshDecisionListInBackground() {
  return loadDecisionList().catch(() => { decisionCache = null; });
}

export function warmDecisionList() {
  if (config.demoMode) return;
  refreshDecisionListInBackground();
}

export async function readLapiDecisionOverview(options = {}) {
  const now = Date.now();
  if (!decisionCache || options.refresh) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (await loadDecisionList()) break;
    }
    if (!decisionCache) throw new Error("The decision list changed while loading, try again");
  } else if (decisionCache.expiresAt <= now && !decisionLoad) {
    refreshDecisionListInBackground();
  }

  const signature = decisionOverviewSignature(options);
  if (!decisionOverviewCache || decisionOverviewCache.signature !== signature) {
    decisionOverviewCache = { signature, value: buildDecisionOverview(decisionCache.items, options, decisionCache.cachedAt) };
  }
  // True while a new list is being loaded: the page shows the list at hand and asks again shortly.
  return { ...decisionOverviewCache.value, refreshing: Boolean(decisionLoad) };
}

// Decisions carry no country; the bundled GeoIP database misses newer ranges. CrowdSec itself knows the country
// of every IP it raised an alert for, so decisions still without one take it from the alert of the same address.
// Best-effort: a failing alert request leaves the decisions as they are.
export function applyAlertCountries(decisions, alerts) {
  const missing = decisions.filter((item) => !item.country && item.ip);
  if (!missing.length) return decisions;
  const byIp = new Map();
  for (const alert of alerts || []) {
    if (alert.ip && alert.country && !byIp.has(alert.ip)) byIp.set(alert.ip, alert.country);
  }
  for (const item of missing) {
    const country = byIp.get(item.ip);
    if (country) item.country = country;
  }
  return decisions;
}

async function fillCountriesFromAlerts(decisions) {
  if (!decisions.some((item) => !item.country && item.ip)) return;
  try {
    const alerts = await readLapiAlerts();
    applyAlertCountries(decisions, alerts.alerts);
  } catch {
    // Keep the decisions without a country.
  }
}

// Search, origin filter and sorting shared by the Decisions table and the JSON export.
export function selectDecisions(decisions, options = {}) {
  const query = String(options.search || "").trim();
  const predicates = buildDecisionPredicates(query);
  const searched = filterDecisions(decisions, predicates);
  // The origin tiles of the Decisions tab act as a filter. The per-origin counts stay based on the search alone,
  // so the other tiles remain visible (and selectable) while one origin is active.
  const originFilter = String(options.origin || "").trim().toLowerCase();
  const filtered = originFilter
    ? searched.filter((item) => canonicalDecisionOrigin(item.origin).key === originFilter)
    : searched;
  const sort = Object.hasOwn(DECISION_FIELDS, options.sort) ? options.sort : "";
  const direction = options.direction === "desc" ? "desc" : "asc";
  const sorted = sort ? sortDecisions(filtered, sort, direction) : filtered;
  return { query, searched, originFilter, filtered, sort, direction, sorted };
}

// All decisions matching the search and origin filter, one entry per decision (not grouped, no paging).
export async function readDecisionExport(options = {}) {
  const now = Date.now();
  if (!decisionCache || decisionCache.expiresAt <= now) await readLapiDecisionOverview({ limit: 1, refresh: true });
  const { sorted } = selectDecisions(decisionCache.items, options);
  return { cachedAt: decisionCache.cachedAt, total: decisionCache.items.length, items: sorted };
}

export async function readDemoDecisionExport(options = {}) {
  const snapshot = await readDemoSnapshotFile();
  const decisions = (snapshot.decisions || []).filter((item) => !options.excludeIps?.has(item.ip || item.value));
  const { sorted } = selectDecisions(decisions, options);
  return { cachedAt: snapshot.generatedAt || new Date().toISOString(), total: decisions.length, items: sorted };
}

export function buildDecisionOverview(decisions, options, cachedAt) {
  const limit = clampNumber(options.limit, 50, 1, 200);
  const offset = clampNumber(options.offset, 0, 0, Number.MAX_SAFE_INTEGER);
  const { query, searched, originFilter, filtered, sort, direction, sorted } = selectDecisions(decisions, options);
  // One row per IP (or range): the decisions of the same address are folded into one group, so the table
  // and its pagination count addresses. Sorting orders the groups by their best-ranked decision.
  // With decisionsGroupable disabled, every decision is its own row (pre-grouping behavior).
  // decisionsGroupableOrigins limits grouping to the listed origins; other decisions stay individual rows.
  const rows = config.decisionsGroupable ? groupDecisions(sorted, decisions, Boolean(query || originFilter)) : null;
  const ordered = rows ? orderDecisionRows(rows, sorted) : sorted;
  const items = ordered.slice(offset, offset + limit);
  const totalRows = ordered.length;
  const blockedIpSummary = summarizeBlockedIps(filtered);
  const originSummary = originFilter ? summarizeBlockedIps(searched) : blockedIpSummary;

  return {
    generatedAt: new Date().toISOString(),
    cachedAt,
    cacheSeconds: 60,
    total: decisions.length,
    matched: filtered.length,
    countries: new Set(filtered.map((item) => item.country).filter(Boolean)).size,
    scenarios: new Set(filtered.map((item) => item.scenario).filter(Boolean)).size,
    topCountries: countDecisionFields(filtered, "country"),
    topScenarios: countDecisionFields(filtered, "scenario"),
    topOrigins: countDecisionFields(filtered, "origin"),
    uniqueBlockedIps: blockedIpSummary.total,
    blockedIpsByOrigin: originSummary.origins,
    sort,
    direction,
    offset,
    limit,
    groupCount: totalRows,
    nextOffset: offset + limit < totalRows ? offset + limit : null,
    items
  };
}

function decisionGroupKey(decision) {
  return `${String(decision.scope || "ip").toLowerCase()}|${String(decision.ip || decision.value || "").trim().toLowerCase()}`;
}

// A decision is grouped only when grouping is enabled and its origin is in the configured origin list
// (all origins when that list is empty).
function isDecisionGroupable(decision) {
  if (!config.decisionsGroupable) return false;
  if (config.decisionsGroupableOrigins.length) {
    const key = canonicalDecisionOrigin(decision.origin).key;
    return config.decisionsGroupableOrigins.some((origin) => canonicalDecisionOrigin(origin).key === key);
  }
  return true;
}

// Merges the group rows into the sorted decision sequence: each group row takes the position of its first
// decision, decisions that are not grouped (non-groupable origins) stay individual rows.
function orderDecisionRows(rows, sorted) {
  if (!rows.length) return sorted;
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const seen = new Set();
  const ordered = [];
  for (const item of sorted) {
    if (isDecisionGroupable(item)) {
      const key = decisionGroupKey(item);
      if (!seen.has(key)) {
        seen.add(key);
        const row = byKey.get(key);
        if (row) ordered.push(row);
      }
    } else {
      ordered.push(item);
    }
  }
  return ordered;
}

// Builds one group per address from the (sorted) matching decisions. With an active search or origin filter
// the group also carries the address's other decisions (matched: false), so a hit on a hidden scenario can
// show its context. The UI keeps such groups collapsed by default.
export function groupDecisions(matching, allDecisions, filterActive) {
  const groups = new Map();
  for (const decision of matching) {
    if (!isDecisionGroupable(decision)) continue;
    const key = decisionGroupKey(decision);
    if (!groups.has(key)) groups.set(key, { key, decisions: [] });
    groups.get(key).decisions.push({ ...decision, matched: true });
  }
  if (filterActive) {
    const matchedSet = new Set(matching);
    for (const decision of allDecisions) {
      if (matchedSet.has(decision)) continue;
      if (!isDecisionGroupable(decision)) continue;
      groups.get(decisionGroupKey(decision))?.decisions.push({ ...decision, matched: false });
    }
  }
  return [...groups.values()].map((group) => {
    const first = group.decisions[0];
    const scenarios = new Set(group.decisions.map((item) => item.scenario || "unknown"));
    const origins = [...new Set(group.decisions.map((item) => item.origin || "unknown"))];
    return {
      key: group.key,
      id: first.id,
      ip: first.ip,
      value: first.value,
      scope: first.scope,
      country: group.decisions.find((item) => item.country)?.country || first.country,
      scenarioCount: scenarios.size,
      origins,
      decisionCount: group.decisions.length,
      longestDuration: longestDecisionDuration(group.decisions),
      decisions: group.decisions
    };
  });
}

// The longest remaining duration of a group, shown in the collapsed row. Unparseable values only win if nothing parses.
export function longestDecisionDuration(decisions) {
  let best = null;
  let bestSeconds = -1;
  let fallback = "";
  for (const decision of decisions) {
    const raw = decision.duration || decision.until || "";
    if (!raw) continue;
    const seconds = durationToSeconds(raw);
    if (seconds === null) {
      fallback ||= raw;
    } else if (seconds > bestSeconds) {
      best = raw;
      bestSeconds = seconds;
    }
  }
  return best ?? fallback;
}

function summarizeBlockedIps(decisions) {
  const ips = new Set();
  const byOrigin = new Map();

  for (const decision of decisions) {
    if (String(decision.scope || "").toLowerCase() !== "ip") continue;
    const ip = String(decision.ip || decision.value || "").trim();
    if (!ip) continue;

    ips.add(ip);
    const origin = canonicalDecisionOrigin(decision.origin);
    if (!byOrigin.has(origin.key)) byOrigin.set(origin.key, { label: origin.label, ips: new Set() });
    byOrigin.get(origin.key).ips.add(ip);
  }

  return {
    total: ips.size,
    origins: [...byOrigin.entries()]
      .map(([key, item]) => ({ key, label: item.label, count: item.ips.size }))
      .sort((left, right) => decisionOriginOrder(left.key) - decisionOriginOrder(right.key) || right.count - left.count || left.label.localeCompare(right.label))
  };
}

function canonicalDecisionOrigin(origin) {
  const key = String(origin || "unknown").trim().toLowerCase() || "unknown";
  const labels = { crowdsec: "CrowdSec", capi: "CAPI", lists: "Lists", honeypot: "Honeypot" };
  return { key, label: labels[key] || String(origin || "Unknown").trim() || "Unknown" };
}

function decisionOriginOrder(origin) {
  return ({ crowdsec: 0, capi: 1, lists: 2 })[origin] ?? 3;
}

export function buildDecisionPredicates(query) {
  if (!query) return [];
  if (query.length > 256) throw decisionQueryError("Search query is limited to 256 characters");

  return query.split(/\s+/).filter(Boolean).map((token) => {
    const fieldMatch = token.match(/^([a-z]+)=(.+)$/i);
    if (fieldMatch) {
      const field = fieldMatch[1].toLowerCase();
      const readField = DECISION_FIELDS[field];
      if (!readField) throw decisionQueryError(`Unknown field '${field}'. Use value, scope, country, scenario, origin, duration or until.`);
      const matcher = buildDecisionMatcher(fieldMatch[2], true);
      return (item) => matcher(readField(item));
    }

    const matcher = buildDecisionMatcher(token);
    return (item) => Object.values(DECISION_FIELDS).some((readField) => matcher(readField(item)));
  });
}

function buildDecisionMatcher(expression, exact = false) {
  if (expression.startsWith("/")) {
    const closingSlash = expression.lastIndexOf("/");
    if (closingSlash <= 0) throw decisionQueryError(`Invalid regex '${expression}': missing closing slash`);
    const pattern = expression.slice(1, closingSlash);
    const flags = expression.slice(closingSlash + 1);
    if (!/^[imu]*$/.test(flags)) throw decisionQueryError(`Invalid regex flags '${flags}'. Supported flags: i, m, u.`);
    try {
      const regex = new RegExp(pattern, flags);
      return (value) => regex.test(String(value || ""));
    } catch (error) {
      throw decisionQueryError(`Invalid regex '${expression}': ${error.message}`);
    }
  }

  const expected = expression.toLowerCase();
  return (value) => exact
    ? String(value || "").toLowerCase() === expected
    : String(value || "").toLowerCase().includes(expected);
}

export function sortDecisions(items, field, direction) {
  const readField = DECISION_FIELDS[field];
  const factor = direction === "desc" ? -1 : 1;
  return items.map((item, index) => ({ item, index })).sort((left, right) => {
    const leftValue = readField(left.item);
    const rightValue = readField(right.item);
    const compared = field === "duration"
      ? compareDecisionDurations(leftValue, rightValue)
      : String(leftValue || "").localeCompare(String(rightValue || ""), undefined, { numeric: true, sensitivity: "base" });
    return compared ? compared * factor : left.index - right.index;
  }).map(({ item }) => item);
}

function compareDecisionDurations(left, right) {
  const leftSeconds = durationToSeconds(left);
  const rightSeconds = durationToSeconds(right);
  if (leftSeconds !== null && rightSeconds !== null) return leftSeconds - rightSeconds;
  if (leftSeconds !== null) return -1;
  if (rightSeconds !== null) return 1;
  return String(left || "").localeCompare(String(right || ""), undefined, { numeric: true, sensitivity: "base" });
}

const durationSecondsCache = new Map();
function durationToSeconds(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return null;
  let cached = durationSecondsCache.get(text);
  if (cached !== undefined) return cached;
  let seconds = 0;
  let matchedLength = 0;
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)([wdhms])/g)) {
    const multiplier = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 }[match[2]];
    seconds += Number(match[1]) * multiplier;
    matchedLength += match[0].length;
  }
  const result = matchedLength === text.length ? seconds : null;
  durationSecondsCache.set(text, result);
  return result;
}

// Custom regex searches run user-supplied patterns, so a catastrophic one such as
// /(a+)+$/ could block the event loop. The filter runs under a hard time limit
// (the V8 watchdog terminates the running regex) and the search is rejected instead.
export const DECISION_FILTER_TIMEOUT_MS = 1000;

export function filterDecisions(decisions, predicates, timeoutMs = DECISION_FILTER_TIMEOUT_MS) {
  if (!predicates.length) return decisions;
  const run = () => decisions.filter((item) => predicates.every((predicate) => predicate(item)));
  try {
    return vm.runInNewContext("run()", { run }, { timeout: timeoutMs });
  } catch (error) {
    if (error?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT") {
      throw decisionQueryError("The search took too long and was cancelled. Simplify the regex (avoid nested quantifiers such as (a+)+).");
    }
    throw error;
  }
}

function decisionQueryError(message) {
  const error = new Error(message);
  error.name = "DecisionQueryError";
  return error;
}

async function fetchLapiDecisions(limit) {
  const apiKey = await getLapiApiKey();
  if (!apiKey) {
    throw new Error("LAPI_API_KEY is missing");
  }

  const url = new URL(`${config.lapiUrl}/v1/decisions`);
  url.searchParams.set("type", "ban");
  if (limit > 0) {
    url.searchParams.set("limit", String(limit));
  }

  const response = await fetch(url, {
    headers: {
      ...lapiHeaders,
      "X-Api-Key": apiKey
    }
  });

  if (!response.ok) {
    throw new Error(`LAPI decisions failed with HTTP ${response.status}`);
  }

  return response.json();
}

function countDecisionFields(items, field, limit = 10) {
  const counts = new Map();
  for (const item of items) {
    const key = item[field] || "unknown";
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
}

function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
}

// One entry per IP. The first decision stays the representative ban; every
// decision of the IP (scenario + origin) is kept in `decisions`, so ban
// notifications can name all scenarios that banned the same address.
export function dedupeBansByIp(bans) {
  const byIp = new Map();
  bans.forEach((ban) => {
    const entry = { scenario: ban.scenario, origin: ban.origin };
    const existing = byIp.get(ban.ip);
    if (existing) {
      existing.decisions.push(entry);
    } else {
      byIp.set(ban.ip, { ...ban, decisions: [entry] });
    }
  });
  return [...byIp.values()].sort((a, b) => a.ip.localeCompare(b.ip));
}

// Decisions that CrowdSec downloads (the community blocklist "CAPI" and subscribed "lists") are not
// part of the active bans: "cscli decisions list" leaves them out too, the LAPI decisions endpoint does not.
const DOWNLOADED_ORIGINS = new Set(["capi", "lists"]);

// Neither the LAPI decisions nor "cscli decisions list -o raw" say when a ban was made. Where the time is
// missing, the newest alert of the same IP stands in (it is what caused the ban), so "last ban" has a time.
export function fillBanTimesFromAlerts(bans, alerts) {
  const newest = new Map();
  for (const alert of alerts || []) {
    const time = Date.parse(alert.createdAt || "");
    if (!alert.ip || !Number.isFinite(time)) continue;
    if (!newest.has(alert.ip) || time > newest.get(alert.ip).time) newest.set(alert.ip, { time, at: alert.createdAt });
  }
  for (const ban of bans || []) {
    if (!ban.createdAt && newest.has(ban.ip)) ban.createdAt = newest.get(ban.ip).at;
  }
  return bans;
}

export function normalizeActiveBans(payload, { ownOnly = false } = {}) {
  const rawItems = Array.isArray(payload) ? payload : payload?.items || payload?.decisions || [];
  const bans = [];

  rawItems.forEach((item, index) => {
    const decisions = Array.isArray(item.decisions) ? item.decisions : [item];
    decisions
      .filter((decision) => decision?.type === "ban" && decision.simulated !== true)
      .filter((decision) => !ownOnly || !DOWNLOADED_ORIGINS.has(String(decision.origin || item.origin || "").trim().toLowerCase()))
      .forEach((decision, decisionIndex) => {
        const ip = decision.value || item.source?.ip || item.value || "";
        if (!ip) {
          return;
        }

        bans.push({
          id: String(decision.id || `${ip}-${index}-${decisionIndex}`),
          ip,
          country: decisionCountry(item.source?.cn || item.country, ip),
          scenario: String(decision.scenario || item.scenario || item.reason || "ban").replace(/^crowdsecurity\//, ""),
          duration: decision.duration || decision.expiration || "",
          createdAt: decision.created_at || decision.createdAt || decision.start_at || item.created_at || item.createdAt || "",
          until: decision.until || decision.expires_at || decision.expiration || "",
          origin: resolveOrigin(decision.origin || item.origin || "", decision.scenario || item.scenario || item.reason),
          scope: decision.scope || item.source?.scope || item.scope || "Ip"
        });
      });
  });

  return dedupeBansByIp(bans);
}

function normalizeActiveBansRaw(output) {
  const lines = String(output || "").trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) {
    return [];
  }

  const headers = parseCsvLine(lines[0]).map((header) => header.trim());
  const indexOf = (name) => headers.indexOf(name);
  const indexes = {
    id: indexOf("id"),
    source: indexOf("source"),
    value: indexOf("ip"),
    reason: indexOf("reason"),
    action: indexOf("action"),
    country: indexOf("country"),
    as: indexOf("as"),
    expiration: indexOf("expiration"),
    simulated: indexOf("simulated")
  };

  const bans = [];
  for (const line of lines.slice(1)) {
    const fields = parseCsvLine(line);
    const action = fields[indexes.action] || "";
    const simulated = fields[indexes.simulated] || "";
    if (action !== "ban" || simulated === "true") {
      continue;
    }

    const scopedValue = fields[indexes.value] || "";
    const [scope, value] = scopedValue.includes(":") ? scopedValue.split(/:(.*)/, 2) : ["Ip", scopedValue];
    if (!value) {
      continue;
    }

    bans.push({
      id: fields[indexes.id] || value,
      ip: value,
      country: decisionCountry(fields[indexes.country], value),
      as: fields[indexes.as] || "",
      scenario: String(fields[indexes.reason] || "ban").replace(/^crowdsecurity\//, ""),
      duration: fields[indexes.expiration] || "",
      createdAt: "",
      until: "",
      origin: resolveOrigin(fields[indexes.source] || "", fields[indexes.reason]),
      scope: scope || "Ip"
    });
  }

  return dedupeBansByIp(bans);
}

function parseCsvLine(line) {
  const fields = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      field += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === "," && !quoted) {
      fields.push(field);
      field = "";
      continue;
    }
    field += char;
  }
  fields.push(field);
  return fields;
}

function formatCommand(binary, args) {
  return [binary, ...args].map(shellQuote).join(" ");
}

function shellQuote(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_./:=@+-]+$/.test(text)) {
    return text;
  }
  return `'${text.replaceAll("'", "'\\''")}'`;
}
