import { startGeoDbUpdater } from "./geoDb.js";
import { startCrawlerListUpdater } from "./fakeCrawlers.js";
import { cacheKey, createReadCache } from "./readCache.js";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { limitToOrigin } from "./firstAlerts.js";
import { staticFiles } from "./staticFiles.js";
import { fileURLToPath } from "node:url";
import express from "express";
import { authMiddleware, isAuthEnabled, isOpenRequest } from "./auth.js";
import { authRouter } from "./authRoutes.js";
import { oidcProblems, oidcRouter } from "./oidc.js";
import { usersRouter } from "./usersRoutes.js";
import { mcpRouter } from "./mcpRoutes.js";
import { oauthRouter } from "./mcpOAuth.js";
import { backupRouter } from "./backupRoutes.js";
import { assertBanAllowed, onMcpWrite } from "./mcpWrite.js";
import { allowlistNetwork, banNetwork, checkNetworkBan, deleteNetworkDecisions, parseNetwork, suggestNetworks } from "./networks.js";
import { loadRuntimeSettings } from "./runtimeSettings.js";
import { runSettingsSync } from "./settingsSync.js";
import { startAlertSuccessWatcher, successSummary } from "./alertSuccess.js";
import { readWhyBanned } from "./whyBanned.js";
import { startDigestScheduler } from "./digest.js";
import { startWeeklyReportScheduler } from "./weeklyReport.js";
import { startHistoryRecorder } from "./historyRecorder.js";
import { notifySettingsRouter } from "./notifySettings.js";
import { initPasskeys } from "./passkeys.js";
import { BUILTIN_ID, listUsers, loadUsers } from "./users.js";
import { totpEnabled } from "./totp.js";
import { BAN_DURATIONS, actionError, allowlistIp, assertActionsAvailable, banIp, deleteDecisionsForIp, readAllowlists, removeFromAllowlist, validateIp } from "./actions.js";
import { cleanUpOwnBouncersAtStart, readBouncers, refreshOwnBouncerVersion, runBouncerCleanup } from "./bouncers.js";
import { startOutageWatcher } from "./outageNotify.js";
import { startHeartbeat } from "./heartbeat.js";
import { readAccessSummary, recordAccessVisit } from "./accessLog.js";
import { config } from "./config.js";
import { readIpReputation, readReputationStats } from "./cti.js";
import { honeypotLogsEnabled, readHoneypotSessions, startHoneypotLogReader } from "./honeypotLogs.js";
import { isIpAddress, readAttackWaves, readGroupIps, readWaveIps, readHistorySummary, readHistoryTrends, readIpHistory, recordHistory } from "./history.js";
import { assertOwnDeviceConfirmed, listOwnDevices } from "./ownDevices.js";
import { readInvestigationLogLines, readInvestigationLogSources, readIpInvestigation, readProtectionIps, readProtectionSummary } from "./investigation.js";
import { autoConfigureLapiCredentials, getLapiCredentialsStatus } from "./lapiCredentials.js";
import { groupCounts } from "./normalize.js";
import { peekPublicTargetIp, readPublicTargetIp } from "./publicIp.js";
import { seedDemoData } from "./demoData.js";
import { demoAllowlists, excludedDemoIps, readDemoState, simulateDemoAction } from "./demoState.js";
import { fillBanTimesFromAlerts, warmAlertList, readActiveBans, readDemoActiveBans, readCrowdSecData, readCscliIpDetails, readDemoDecisionOverview, readLapiDecisionOverview, readDecisionExport, readDemoDecisionExport } from "./sources.js";
import { banWave } from "./waveBan.js";
import { trackBans } from "./banTracker.js";
import { notifyNewBans } from "./banNotify.js";
import { startBanNotifyWatcher } from "./banNotifyWatcher.js";
import { enrichAsn } from "./asnLookup.js";
import { renderMetrics } from "./metrics.js";
import { startHaMqtt } from "./haMqtt.js";
import { appVersion } from "./version.js";
import { runDiagnostics } from "./diagnostics.js";
import { setScenarioSimulation } from "./simulation.js";
import { readUpdateStatus, startUpdateNotifier } from "./updateStatus.js";
import { markSelfUpdateStarted, selfUpdateAvailable, selfUpdateRunning, triggerSelfUpdate } from "./selfUpdate.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set("trust proxy", config.trustProxy);
app.disable("x-powered-by");
app.use(authMiddleware());
app.use(authRouter);
app.use(oidcRouter);
app.use(usersRouter);
app.use(oauthRouter);
app.use(mcpRouter);
app.use(backupRouter);
app.use(notifySettingsRouter);

// The dashboard often asks for the same data more than once while it starts
// (or when several browser tabs are open). Cache the assembled response, not
// just individual source calls, so Docker/LAPI and IP lookups are coalesced.
const attacksCache = new Map();

app.get("/api/health", async (request, response) => {
  // Without a valid login only the liveness answer is given.
  if (isAuthEnabled() && !isOpenRequest(request.method, undefined, request.path) && !request.user) {
    response.json({ ok: true });
    return;
  }
  const publicTargetIp = await readPublicTargetIp();
  response.json({
    ok: true,
    source: config.dataSource,
    refreshSeconds: config.refreshSeconds,
    publicTargetIp: publicTargetIp.ip,
    publicTargetIpSource: publicTargetIp.source,
    publicTargetIpWarning: publicTargetIp.warning
  });
});

// Prometheus scrape endpoint. Same login rules as every other read endpoint
// (Bearer token or Basic Auth with AUTH_SCOPE=all, open with AUTH_SCOPE=actions).
app.get("/metrics", async (_request, response) => {
  if (!config.metricsEnabled) {
    response.status(404).type("text/plain").send("Metrics are disabled (METRICS_ENABLED=false)\n");
    return;
  }
  try {
    const data = await readAttacksResponse("auto");
    response.type("text/plain; version=0.0.4; charset=utf-8").send(renderMetrics({
      alerts: data.alerts,
      activeBans: data.activeBans,
      warning: data.warning,
      version: appVersion
    }));
  } catch (error) {
    response.status(500).type("text/plain").send(`# error: ${error.message}\n`);
  }
});

const gzip = promisify(zlib.gzip);

app.get("/api/attacks", async (request, response) => {
  // The home pin is read now, not from the cached answer, so a change in Settings shows at once.
  const full = { ...(await readAttacksResponse(request.query.source || "auto")), home: config.home };
  const body = JSON.stringify(limitToOrigin(full, request.query.origin));
  response.type("application/json");
  // The answer holds every alert CrowdSec keeps (several MB as JSON), so it is compressed here for browsers that accept it.
  if (/\bgzip\b/.test(request.headers["accept-encoding"] || "")) {
    response.set("Content-Encoding", "gzip").set("Vary", "Accept-Encoding");
    response.send(await gzip(body, { level: 4 }));
    return;
  }
  response.send(body);
});

async function readAttacksResponse(source) {
  const cacheKey = String(source || "auto");
  const now = Date.now();
  const cached = attacksCache.get(cacheKey);

  if (cached?.expiresAt > now) {
    return cached.value;
  }
  if (cached?.pending) {
    return cached.pending;
  }

  const pending = buildAttacksResponse(cacheKey)
    .then((value) => {
      // A write action cleared the cache while this was building: the data may be stale, do not keep it.
      if (attacksCache.get(cacheKey)?.pending !== pending) return value;
      attacksCache.set(cacheKey, {
        value,
        expiresAt: Date.now() + Math.max(0, config.attacksCacheSeconds) * 1000
      });
      return value;
    })
    .catch((error) => {
      attacksCache.delete(cacheKey);
      throw error;
    });

  attacksCache.set(cacheKey, { pending });
  return pending;
}

// Runs a step and notes how long it took (milliseconds), so a slow load can be traced to its step.
function timed(timings, name, work) {
  const started = performance.now();
  return Promise.resolve(work).then(
    (value) => { timings[name] = Math.round(performance.now() - started); return value; },
    (error) => { timings[name] = Math.round(performance.now() - started); throw error; }
  );
}

async function buildAttacksResponse(source) {
  const timings = {};
  const buildStarted = performance.now();
  const activeBansRequest = timed(timings, "activeBans", config.demoMode
    ? readDemoActiveBans().then((activeBans) => ({ activeBans, warning: "" })).catch(() => ({ activeBans: [], warning: "" }))
    : readActiveBans()
      .then((activeBans) => ({ activeBans, warning: "" }))
      .catch((error) => ({ activeBans: [], warning: `active-bans: ${error.message}` })));

  // These calls are independent. Running them together makes the response
  // take roughly as long as the slowest source instead of their combined time.
  // The public address is only looked at, never waited for: an outside service must not hold up the map.
  const [data, bans] = await Promise.all([
    timed(timings, "alerts", readCrowdSecData(source)),
    activeBansRequest
  ]);
  const publicTargetIp = peekPublicTargetIp();

  await timed(timings, "asn", enrichAsn(data.alerts));
  fillBanTimesFromAlerts(bans.activeBans, data.alerts);
  const banTrack = config.demoMode || bans.warning
    ? { ended: {}, added: [] }
    : await timed(timings, "tracking", trackBans(bans.activeBans));
  const endedBans = banTrack.ended;
  const newBans = banTrack.added;
  // History persistence must not hold up the live map. It is idempotent and
  // errors are logged for diagnostics instead of failing the dashboard load.
  if (data.source !== "lapi-decisions") {
    recordHistory(data.alerts).catch((error) => console.error(`Could not record alert history: ${error.message}`));
  }

  // Ban notifications (webhook / Gotify) fire and forget; they never hold up the dashboard response.
  notifyNewBans(newBans, data.source).catch((error) => console.error(`Ban notification failed: ${error.message}`));

  return {
    ...data,
    // The HTTP requests of each alert are for MCP only; leaving them out keeps the dashboard answer small.
    // Alerts with a request answered with 2xx keep those few requests (see alertSuccess.js).
    alerts: data.alerts.map(({ requests: _requests, ...alert }) => ({ ...alert, ...successSummary({ ...alert, requests: _requests }) })),
    activeBans: bans.activeBans,
    endedBans,
    refreshSeconds: config.refreshSeconds,
    // Milliseconds each step of building this answer took (shown in Settings > Diagnostics, "This device").
    timings: { ...timings, total: Math.round(performance.now() - buildStarted) },
    publicTargetIp: publicTargetIp.ip,
    publicTargetIpSource: publicTargetIp.source,
    demoMode: config.demoMode,
    // Demo mode offers the buttons, but the actions are only simulated (see demoState.js).
    actionsEnabled: config.actionsEnabled || config.demoMode,
    allowlistEnabled: Boolean(config.crowdsecContainer) || config.demoMode,
    // The Honeypot tab is shown when Cowrie logs are set up (or honeypot alerts arrive).
    honeypotLogs: honeypotLogsEnabled(),
    home: config.home,
    warning: [data.warning, bans.warning, publicTargetIp.warning && `public-ip: ${publicTargetIp.warning}`].filter(Boolean).join(" | "),
    totals: {
      ...data.totals,
      activeBans: bans.activeBans.length
    },
    topCountries: groupCounts(data.alerts, "country"),
    topScenarios: groupCounts(data.alerts, "scenario")
  };
}

// Short-TTL cache for the read endpoints that the client polls
// (allowlists, bouncers, history, history/group, decisions).
// It uses the same TTL as the live dashboard response cache and is size-limited.
const readCache = createReadCache();
const cachedGet = readCache.cachedGet;
setInterval(() => readCache.sweep(), 5 * 60 * 1000).unref();

const DECISION_PARAMS = ["search", "origin", "sort", "direction", "offset", "limit"];
const HISTORY_PARAMS = ["days", "groupBy"];
const HISTORY_TRENDS_PARAMS = ["days", "bucket"];
const HISTORY_WAVES_PARAMS = ["days", "minIps"];
const HISTORY_GROUP_PARAMS = ["days", "groupBy", "label"];

// A change made by an AI assistant through MCP: drop the caches like the buttons do.
onMcpWrite(() => {
  attacksCache.clear();
  readCache.clear();
});

// Write actions: JSON body plus a custom header, so a plain cross-site form
// post cannot trigger them. They stay off unless ACTIONS_ENABLED=true.
function actionRoute(handler, kind) {
  return async (request, response) => {
    try {
      if (config.demoMode) {
        // Demo mode: nothing is executed. The browser records the simulated change.
        if (request.get("x-crowdsec-map-action") !== "1") throw actionError("Missing action header", 403);
        response.json({ ok: true, simulated: true, ...simulateDemoAction(kind, request.body) });
        return;
      }
      assertActionsAvailable();
      if (request.get("x-crowdsec-map-action") !== "1") throw actionError("Missing action header", 403);
      const ip = validateIp(request.body?.ip);
      const result = await handler(ip, request.body?.duration);
      // The ban list changed: drop the cached dashboard response so the next refresh shows the new status.
      attacksCache.clear();
      readCache.clear();
      response.json({ ok: true, ...result });
    } catch (error) {
      response.status(error.status || 500).json({ error: error.message });
    }
  };
}
app.post("/api/actions/delete-decision", express.json({ limit: "1kb" }), actionRoute(deleteDecisionsForIp, "delete-decision"));
app.post("/api/actions/allowlist", express.json({ limit: "1kb" }), actionRoute(allowlistIp, "allowlist"));

// Manual ban from the Decisions view. Same protection as the AI tool: never internal
// addresses, this server's own address, the caller's own address or allowlisted IPs.
app.post("/api/actions/ban", express.json({ limit: "1kb" }), async (request, response) => {
  try {
    if (request.get("x-crowdsec-map-action") !== "1") throw actionError("Missing action header", 403);
    if (config.demoMode) {
      response.json({ ok: true, simulated: true, ...simulateDemoAction("ban", request.body) });
      return;
    }
    assertActionsAvailable();
    // A value with a slash is a network (CIDR range), with stricter size and protection rules.
    if (String(request.body?.ip || "").includes("/")) {
      const range = await checkNetworkBan(request.body.ip, { ip: request.ip });
      assertOwnDeviceConfirmed(range, request.body);
      const result = await banNetwork(range, request.body?.duration, request.body?.reason);
      attacksCache.clear();
      readCache.clear();
      response.json({ ok: true, ...result });
      return;
    }
    const ip = validateIp(request.body?.ip);
    await assertBanAllowed(ip, { ip: request.ip });
    assertOwnDeviceConfirmed(ip, request.body);
    const result = await banIp(ip, request.body?.duration, request.body?.reason);
    attacksCache.clear();
    readCache.clear();
    response.json({ ok: true, ...result });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message, ...(error.ownDevice ? { ownDevice: error.ownDevice } : {}) });
  }
});

// Bans the addresses of one attack wave (History > Waves). The server finds the addresses itself from the
// recorded history; protected, own and already banned addresses are skipped. `dryRun` only counts.
app.post("/api/actions/ban-wave", express.json({ limit: "1kb" }), async (request, response) => {
  try {
    if (request.get("x-crowdsec-map-action") !== "1") throw actionError("Missing action header", 403);
    if (config.demoMode) {
      const wave = await readWaveIps(request.body);
      if (!wave) throw actionError("This wave is no longer in the history. Refresh the list.", 404);
      const duration = String(request.body?.duration || "");
      if (!BAN_DURATIONS.includes(duration)) throw actionError(`Duration must be one of ${BAN_DURATIONS.join(", ")}`);
      const base = { simulated: true, provider: wave.provider, scenario: wave.scenario, total: wave.ips.length, alreadyBanned: 0, protected: [] };
      response.json({ ok: true, ...(request.body?.dryRun === true ? { ...base, dryRun: true, wouldBan: wave.ips.length } : { ...base, duration, banned: wave.ips.length, failed: [] }) });
      return;
    }
    const result = await banWave(request.body, { ip: request.ip });
    if (!result.dryRun) {
      attacksCache.clear();
      readCache.clear();
    }
    response.json({ ok: true, ...result });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

// Own addresses (Settings > "My devices"), so the app can mark them.
app.get("/api/own-devices", (_request, response) => response.json({ devices: listOwnDevices() }));

// Lifts a ban of exactly one network (not the single IP bans inside it).
app.post("/api/actions/delete-network", express.json({ limit: "1kb" }), async (request, response) => {
  try {
    if (request.get("x-crowdsec-map-action") !== "1") throw actionError("Missing action header", 403);
    if (config.demoMode) {
      response.json({ ok: true, simulated: true, ip: parseNetwork(request.body?.ip).text, method: "demo", message: "" });
      return;
    }
    assertActionsAvailable();
    const result = await deleteNetworkDecisions(request.body?.ip);
    attacksCache.clear();
    readCache.clear();
    response.json({ ok: true, ...result });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

// Networks with several attackers banned by CrowdSec itself, offered in the Ban form.
app.get("/api/network-suggestions", async (_request, response) => {
  try {
    const value = await cachedGet("network-suggestions", config.attacksCacheSeconds, async () => {
      const decisions = config.demoMode ? await readDemoDecisionExport({}) : await readDecisionExport({});
      let allowlists = [];
      try {
        allowlists = config.demoMode ? [] : (await readAllowlists()).lists || [];
      } catch {
        // unreadable allowlists: the ban itself still refuses protected networks
      }
      return { suggestions: suggestNetworks(decisions.items, { allowlists }) };
    });
    response.json(value);
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

// Allows a whole network (CIDR) for 15 minutes to 24 hours.
app.post("/api/actions/allowlist-network", express.json({ limit: "1kb" }), async (request, response) => {
  try {
    if (request.get("x-crowdsec-map-action") !== "1") throw actionError("Missing action header", 403);
    if (config.demoMode) {
      response.json({ ok: true, simulated: true, ...simulateDemoAction("allowlist-network", request.body) });
      return;
    }
    assertActionsAvailable();
    const result = await allowlistNetwork(request.body?.ip, request.body?.duration);
    attacksCache.clear();
    readCache.clear();
    response.json({ ok: true, ...result });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

app.post("/api/actions/allowlist-remove", express.json({ limit: "1kb" }), async (request, response) => {
  try {
    if (config.demoMode) {
      if (request.get("x-crowdsec-map-action") !== "1") throw actionError("Missing action header", 403);
      response.json({ ok: true, simulated: true, ...simulateDemoAction("allowlist-remove", request.body) });
      return;
    }
    assertActionsAvailable();
    if (request.get("x-crowdsec-map-action") !== "1") throw actionError("Missing action header", 403);
    const result = await removeFromAllowlist(request.body?.list, request.body?.value);
    readCache.clear();
    response.json({ ok: true, ...result });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

app.get("/api/allowlists", async (request, response) => {
  try {
    if (config.demoMode) {
      // Per-visitor view: the simulated changes arrive in a header, so nothing is cached or shared.
      response.json({ ...demoAllowlists(readDemoState(request)), actionsEnabled: true });
      return;
    }
    const value = await cachedGet(cacheKey(request), config.attacksCacheSeconds, async () => ({
      ...(await readAllowlists()),
      actionsEnabled: config.actionsEnabled && !config.demoMode
    }));
    response.json(value);
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

app.get("/api/bouncers", async (request, response) => {
  try {
    const value = await cachedGet(cacheKey(request), config.attacksCacheSeconds, async () => await readBouncers());
    response.json(value);
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

app.get("/api/history", async (request, response) => {
  try {
    const value = await cachedGet(cacheKey(request, HISTORY_PARAMS), config.attacksCacheSeconds, async () => await readHistorySummary({
      days: request.query.days,
      groupBy: request.query.groupBy
    }));
    response.json(value);
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

function decisionRequestOptions(request) {
  return {
    search: request.query.search,
    origin: request.query.origin,
    sort: request.query.sort,
    direction: request.query.direction,
    offset: request.query.offset,
    limit: request.query.limit
  };
}

// JSON download of all decisions matching the search and origin filter (every decision, no paging).
app.get("/api/export/decisions", async (request, response) => {
  try {
    const options = { search: request.query.search, origin: request.query.origin, sort: request.query.sort, direction: request.query.direction };
    const result = config.demoMode
      ? await readDemoDecisionExport({ ...options, excludeIps: excludedDemoIps(readDemoState(request)) })
      : await readDecisionExport(options);
    response.set("Content-Disposition", `attachment; filename="crowdsec-decisions-${new Date().toISOString().slice(0, 10)}.json"`);
    response.json({
      exportedAt: new Date().toISOString(),
      cachedAt: result.cachedAt,
      filter: { search: String(options.search || ""), origin: String(options.origin || "") },
      total: result.total,
      count: result.items.length,
      decisions: result.items
    });
  } catch (error) {
    response.status(error.name === "DecisionQueryError" ? 400 : 500).json({ error: error.message });
  }
});

app.get("/api/honeypot", async (request, response) => {
  try {
    response.json(await readHoneypotSessions({ days: request.query.days, limit: request.query.limit }));
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

// Export: every honeypot session of the period with all logins and commands (the page view is capped).
app.get("/api/export/honeypot", async (request, response) => {
  try {
    const data = await readHoneypotSessions({ days: request.query.days, full: true });
    if (!data.enabled) return response.status(404).json({ error: "Honeypot sessions are off" });
    response.json({ exportedAt: new Date().toISOString(), days: data.days, count: data.sessions.length, totals: data.totals, sessions: data.sessions });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

app.get("/api/decisions", async (request, response) => {
  // A manual refresh bypasses the read cache. Demo mode does too: the answer depends on the visitor's simulated changes.
  if (request.query.refresh === "1" || config.demoMode) {
    try {
      response.json(await buildDecisionResponse(request));
    } catch (error) {
      response.status(error.name === "DecisionQueryError" ? 400 : 500).json({ error: error.message });
    }
    return;
  }
  try {
    const value = await cachedGet(cacheKey(request, DECISION_PARAMS), config.attacksCacheSeconds, async () => await buildDecisionResponse(request));
    response.json(value);
  } catch (error) {
    response.status(error.name === "DecisionQueryError" ? 400 : 500).json({ error: error.message });
  }
});

async function buildDecisionResponse(request) {
  if (config.demoMode) {
    return readDemoDecisionOverview({ ...decisionRequestOptions(request), excludeIps: excludedDemoIps(readDemoState(request)) });
  }
  return readLapiDecisionOverview({ ...decisionRequestOptions(request), refresh: request.query.refresh === "1" });
}

app.get("/api/history/trends", async (request, response) => {
  try {
    const value = await cachedGet(cacheKey(request, HISTORY_TRENDS_PARAMS), config.attacksCacheSeconds, async () => await readHistoryTrends({
      days: request.query.days,
      bucket: request.query.bucket
    }));
    response.json(value);
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

app.get("/api/history/waves", async (request, response) => {
  try {
    const value = await cachedGet(cacheKey(request, HISTORY_WAVES_PARAMS), config.attacksCacheSeconds, async () => await readAttackWaves({
      days: request.query.days,
      minIps: request.query.minIps
    }));
    response.json(value);
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

app.get("/api/history/group", async (request, response) => {
  try {
    const value = await cachedGet(cacheKey(request, HISTORY_GROUP_PARAMS), config.attacksCacheSeconds, async () => await readGroupIps({
      days: request.query.days,
      groupBy: request.query.groupBy,
      label: request.query.label
    }));
    response.json(value);
  } catch (error) {
    response.status(400).json({ error: error.message });
  }
});

app.get("/api/history/ip/:ip", async (request, response) => {
  if (!isIpAddress(request.params.ip)) {
    response.status(400).json({ error: "Invalid IP address" });
    return;
  }

  const history = await readIpHistory(request.params.ip, { days: request.query.days });
  const ip = request.params.ip;
  const [geo, asn, inv] = await Promise.all([
    Promise.resolve().then(() => lookupGeo?.(ip)).catch(() => null),
    lookupAsn?.(ip).catch(() => null),
    (history?.events || 0) === 0
      ? readIpInvestigation(ip, { days: request.query.days, maxLines: 1 }).catch(() => null)
      : Promise.resolve(null)
  ]);
  const topCountry =
    history?.topCountry && history.topCountry !== "unknown"
      ? history.topCountry
      : asn?.country || geo?.country || "unknown";
  const topAsName =
    history?.topAsName && history.topAsName !== "unknown"
      ? history.topAsName
      : asn?.asName || "unknown";
  const events = (history?.events || 0) > 0 ? history.events : inv?.totalHits || 0;
  const enrichedHistory = {
    ...enrichedHistory,
    topCountry,
    topAsName,
    events,
    geo: geo || null,
    asn: asn || null
  };
  let cscli = "";
  let cscliCommand = "";
  let cscliWarning = "";

  try {
    const cscliDetails = await readCscliIpDetails(request.params.ip);
    cscli = cscliDetails.output;
    cscliCommand = cscliDetails.command;
  } catch (error) {
    cscliWarning = error.message;
  }

  response.json({
    ...enrichedHistory,
    cscli,
    cscliCommand,
    cscliWarning,
    note: "CrowdSec alert records, not active bans. History is filtered by the selected window; raw details depend on CrowdSec alert retention."
  });
});

app.get("/api/reputation/stats", async (_request, response) => {
  try {
    response.json(await readReputationStats());
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

app.get("/api/lapi/credentials/status", async (_request, response) => {
  try {
    response.json(await getLapiCredentialsStatus());
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

app.get("/api/reputation/ip/:ip", async (request, response) => {
  if (!isIpAddress(request.params.ip)) {
    response.status(400).json({ error: "Invalid IP address" });
    return;
  }

  try {
    response.json(await readIpReputation(request.params.ip, { force: request.query.refresh === "1" }));
  } catch (error) {
    response.status(502).json({ error: error.message });
  }
});

// Why an IP was banned: the alerts with the requests behind them (needs a login, like the log lines).
app.get("/api/ip/:ip/why", async (request, response) => {
  if (!isIpAddress(request.params.ip)) {
    response.status(400).json({ error: "Invalid IP address" });
    return;
  }

  try {
    response.json(await readWhyBanned(request.params.ip));
  } catch (error) {
    response.status(502).json({ error: error.message });
  }
});

app.get("/api/investigation/ip/:ip", async (request, response) => {
  if (!isIpAddress(request.params.ip)) {
    response.status(400).json({ error: "Invalid IP address" });
    return;
  }

  try {
    const investigation = await readIpInvestigation(request.params.ip, {
      days: request.query.days,
      maxLines: request.query.maxLines
    });
    const [geo, asn] = await Promise.all([
      Promise.resolve().then(() => lookupGeo?.(request.params.ip)).catch(() => null),
      lookupAsn?.(request.params.ip).catch(() => null)
    ]);
    response.json({
      ...investigation,
      geo: geo || null,
      asn: asn || null,
      country: asn?.country || geo?.country || null,
      asName: asn?.asName || null
    });
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

app.get("/api/investigation/ip/:ip/log-lines", async (request, response) => {
  if (!isIpAddress(request.params.ip)) {
    response.status(400).json({ error: "Invalid IP address" });
    return;
  }

  try {
    response.json(await readInvestigationLogLines(request.params.ip, {
      days: request.query.days,
      path: request.query.path,
      offset: request.query.offset,
      limit: request.query.limit,
      filter: request.query.filter,
      sort: request.query.sort,
      search: request.query.search
    }));
  } catch (error) {
    response.status(400).json({ error: error.message });
  }
});

app.get("/api/investigation/sources", async (_request, response) => {
  try {
    response.json(await readInvestigationLogSources());
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

app.get("/api/protection", async (request, response) => {
  try {
    response.json(await readProtectionSummary({ days: request.query.days, hideInternal: request.query.hideInternal }));
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

app.get("/api/protection/ips", async (request, response) => {
  try {
    if (!request.query.hostname) {
      response.status(400).json({ error: "hostname is required" });
      return;
    }
    response.json(await readProtectionIps({ days: request.query.days, hostname: request.query.hostname, kind: request.query.kind, hideInternal: request.query.hideInternal }));
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

// Diagnostics button: cscli bouncers prune for exactly the list the user confirmed.
app.post("/api/actions/bouncer-cleanup", express.json({ limit: "8kb" }), async (request, response) => {
  try {
    assertActionsAvailable();
    if (request.get("x-crowdsec-map-action") !== "1") throw actionError("Missing action header", 403);
    if (!config.crowdsecContainer) throw actionError("Needs CROWDSEC_CONTAINER and the Docker socket.", 400);
    const result = await runBouncerCleanup(request.body?.names);
    readCache.clear();
    attacksCache.clear();
    if (result.error) throw actionError(result.error, result.status);
    response.json({ ok: true, ...result });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

// Diagnostics: put one scenario in simulation mode (alerts, no blocking) or back to normal. Admin only
// (not in the operator list of auth.js). Writes simulation.yaml; CrowdSec is not restarted.
app.post("/api/actions/scenario-simulation", express.json({ limit: "1kb" }), async (request, response) => {
  try {
    assertActionsAvailable();
    if (request.get("x-crowdsec-map-action") !== "1") throw actionError("Missing action header", 403);
    if (typeof request.body?.simulate !== "boolean") throw actionError("simulate must be true or false");
    const result = await setScenarioSimulation(request.body?.scenario, request.body.simulate);
    readCache.clear();
    response.json({ ok: true, ...result });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

app.get("/api/system/diagnostics", async (_request, response) => {
  try {
    response.json(await runDiagnostics());
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

app.get("/api/system/update-status", async (request, response) => {
  try {
    const status = await readUpdateStatus({ force: request.query.refresh === "1" });
    response.json({ ...status, selfUpdate: selfUpdateAvailable(), ...(status.state === "update_available" && selfUpdateRunning() ? { updating: true } : {}) });
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

// Same guard as the write actions: a custom header blocks cross-site form posts.
app.post("/api/system/update", async (request, response) => {
  try {
    if (request.get("x-crowdsec-map-action") !== "1") {
      response.status(403).json({ error: "Missing action header" });
      return;
    }
    const result = await triggerSelfUpdate();
    // Also when Watchtower did not answer in time or is already updating: it is working, so the page shows it.
    markSelfUpdateStarted();
    response.status(202).json({ ok: true, result });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

const staticRoot = path.resolve(__dirname, "..", config.staticDir);
app.get("/api/access-log/summary", async (request, response) => {
  response.json(await readAccessSummary({ days: request.query.days }));
});

app.use(recordAccessVisit);
app.use(staticFiles(staticRoot));
app.get("/{*splat}", (_request, response) => {
  response.sendFile(path.join(staticRoot, "index.html"));
});

await initPasskeys();
await loadUsers();
await loadRuntimeSettings();
// Take changed env values over and fix partial scenario names; never stops the start.
await runSettingsSync().then((result) => {
  if (result.first) console.log("Settings: taken over from the env file into data/settings.json");
  if (result.adopted.length) console.log(`Settings: taken over again from the env file: ${result.adopted.join(", ")}`);
  for (const item of result.corrected) console.log(`Settings: ${item.key}: ${item.fixed.map((fix) => `${fix.entry} -> ${fix.suggestion}`).join(", ")}`);
}).catch((error) => console.error(`Settings sync failed: ${error.message}`));

app.listen(config.port, async () => {
  console.log(`CrowdSec Map listening on ${config.port}`);
  if (isAuthEnabled()) {
    console.log(config.authScope === "actions"
      ? "Login required for changes only (AUTH_SCOPE=actions); reading is open."
      : "Login required (AUTH_TOKEN / AUTH_USER+AUTH_PASSWORD).");
  } else if (config.actionsEnabled) {
    console.warn("ACTIONS_ENABLED=true without AUTH_TOKEN or AUTH_USER/AUTH_PASSWORD: anyone who can reach this port can delete decisions. Set a login or put the app behind an authenticating proxy.");
  }
  if (config.authScope === "all" && (totpEnabled(BUILTIN_ID) || (await listUsers()).some((user) => user.totp))) {
    console.warn("Two-factor is on for an account, but AUTH_SCOPE=all asks for the login with the browser's password prompt, which cannot take a code. Set AUTH_SCOPE=actions, or switch two-factor off (docs/two-factor.md).");
  }
  if (config.oidcIssuer) {
    const problems = oidcProblems();
    if (problems.length) console.warn(`Single sign-on (OIDC_ISSUER is set) is off. Missing: ${problems.join("; ")}.`);
    else console.log(`Single sign-on is on (${config.oidcIssuer}). Return address: ${config.oidcRedirectUrl || `${config.appUrl}/api/auth/oidc/callback`}`);
  }
  if ((config.authUser && !config.authPassword) || (!config.authUser && config.authPassword)) {
    console.warn("AUTH_USER and AUTH_PASSWORD must both be set for Basic Auth; it is disabled.");
  }
  startUpdateNotifier();
  startBanNotifyWatcher();
  warmAlertList();
  startAlertSuccessWatcher();
  startDigestScheduler();
  startWeeklyReportScheduler();
  startHistoryRecorder();
  startOutageWatcher();
  startHaMqtt({ readData: () => readAttacksResponse("auto"), version: appVersion });
  startHeartbeat();
  startGeoDbUpdater();
  startCrawlerListUpdater();
  startHoneypotLogReader();
  refreshOwnBouncerVersion().then((touched) => touched && cleanUpOwnBouncersAtStart()).catch((error) => console.warn(`Bouncer cleanup failed: ${error.message}`));
  if (config.demoMode) seedDemoData().catch((error) => console.error(`Could not create demo sample data: ${error.message}`));
  autoConfigureLapiCredentials()
    .then((result) => result.configured && console.log(`LAPI automatic setup completed (alerts: ${result.alerts}, decisions: ${result.decisions})`))
    .catch((error) => console.error(`LAPI automatic setup failed: ${error.message}`));
});
