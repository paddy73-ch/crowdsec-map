import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "./config.js";
import { CHANNEL_HELP, checkChannels } from "./notifyChannels.js";
import { isAuthEnabled } from "./auth.js";
import { checkOidc } from "./oidc.js";
import { getServers } from "node:dns";
import { asnCacheStats, lookupAsn } from "./asnLookup.js";
import { isDockerUnavailable } from "./actions.js";
import { isProblemBouncer, previewBouncerCleanup, readBouncers } from "./bouncers.js";
import { checkAcquisition } from "./acquisition.js";
import { checkSimulation } from "./simulation.js";
import { checkHub } from "./hubStatus.js";
import { checkSilentHosts } from "./silentHosts.js";
import { checkTraefikHosts } from "./traefikHost.js";
import { checkNpmLogFolders } from "./npmLogFolders.js";
import { checkNpmHosts } from "./npmHosts.js";
import { checkZoraxyHosts } from "./zoraxyHosts.js";
import { checkBouncerMetrics } from "./bouncerMetrics.js";
import { checkHoneypotAgent } from "./honeypotAgent.js";
import { readInvestigationLogSources } from "./investigation.js";
import { getWatcherToken, lapiHeaders } from "./lapiAuth.js";
import { getLapiApiKey, getLapiCredentials } from "./lapiCredentials.js";
import { banNotificationsConfigured, unmatchedScenarioEntries } from "./banNotify.js";
import { readHistoryScenarios } from "./history.js";
import { checkSettingsSync } from "./settingsSync.js";
import { READ_TOOLS, WRITE_TOOLS, getReadSettings, getWriteSettings, isMcpEnabled, listTokens } from "./mcpStore.js";
import { checkSetup } from "./setupSteps.js";
import { demoDiagnostics } from "./demoData.js";
import { appVersion } from "./version.js";
import { readAlertListFileState } from "./sources.js";

const execFileAsync = promisify(execFile);
const CHECK_TIMEOUT_MS = 8000;
const SLOW_CHECK_TIMEOUT_MS = 20000;

// Diagnostics page (Settings > Diagnostics). Every check answers with
// { id, label, status, detail } where status is "ok", "warn", "fail" or "info".
// Nothing secret goes into a detail: no passwords, tokens, API keys or user names.
//
// To add a check, write an async function that returns { status, detail } and
// add it to CHECKS below (the bouncer status goes there as well).
export const CHECKS = [
  { id: "version", label: "Version and runtime", run: checkRuntime },
  { id: "setup", label: "Setup steps", run: checkSetup },
  { id: "lapi", label: "CrowdSec LAPI reachable", run: checkLapiReachable },
  { id: "watcher", label: "LAPI login (alerts)", run: checkWatcherLogin },
  { id: "apiKey", label: "LAPI API key (decisions)", run: checkApiKey },
  { id: "docker", label: "Docker socket and CrowdSec container", run: checkDocker },
  { id: "bouncers", label: "Bouncers pulling decisions", run: checkBouncers },
  { id: "bouncerMetrics", label: "What the bouncers blocked", run: checkBouncerMetrics },
  { id: "honeypot", label: "Honeypot agent reporting", run: checkHoneypotAgent },
  { id: "acquisition", label: "Log sources read by CrowdSec", run: checkAcquisition },
  { id: "hub", label: "CrowdSec hub (collections, scenarios, parsers)", run: checkHub },
  { id: "simulation", label: "Scenarios in simulation mode", run: checkSimulation },
  { id: "logs", label: "Log files (Investigation)", run: checkLogPaths },
  { id: "silentHosts", label: "Proxy hosts delivering logs", run: () => checkSilentHosts(), timeoutMs: SLOW_CHECK_TIMEOUT_MS },
  { id: "traefikHosts", label: "Traefik log has host names", run: () => checkTraefikHosts() },
  { id: "npmLogs", label: "Nginx Proxy Manager log folders", run: () => checkNpmLogFolders() },
  { id: "npmHosts", label: "Nginx Proxy Manager hosts without a log", run: () => checkNpmHosts() },
  { id: "zoraxyHosts", label: "Zoraxy hosts without a log", run: () => checkZoraxyHosts() },
  { id: "data", label: "Data folder writable", run: checkDataFolder },
  { id: "alertList", label: "Alert list kept in a file", run: checkAlertListFile },
  { id: "auth", label: "Login and actions", run: checkAuth },
  { id: "sso", label: "Single sign-on (OIDC)", run: () => checkOidc() },
  { id: "settings", label: "App settings (env file)", run: () => checkSettingsSync() },
  { id: "asn", label: "ASN lookup (DNS)", run: checkAsn, timeoutMs: SLOW_CHECK_TIMEOUT_MS },
  { id: "mcp", label: "AI access (MCP)", run: checkMcp },
  { id: "banNotify", label: "Ban notifications", run: checkBanNotify }
];

// context.mcpClient is the token entry of the calling AI client when the checks run through the MCP tool.
export async function runDiagnostics(checks = CHECKS, context = {}) {
  // The public demo shows example results instead of a list of "Demo mode." lines.
  if (config.demoMode && checks === CHECKS) return demoDiagnostics(appVersion);
  const results = (await Promise.all(checks.map(async (check) => {
    try {
      const outcome = await withTimeout(check.run({}, context), check.timeoutMs || CHECK_TIMEOUT_MS);
      if (!outcome) return null; // the check does not apply (not configured): no line
      return { id: check.id, label: check.label, status: outcome.status, detail: outcome.detail, ...(outcome.action ? { action: outcome.action } : {}), ...(outcome.sources ? { sources: outcome.sources } : {}), ...(outcome.bouncerMetrics ? { bouncerMetrics: outcome.bouncerMetrics } : {}), ...(outcome.simulation ? { simulation: outcome.simulation } : {}), ...(outcome.hub ? { hub: outcome.hub } : {}), ...(outcome.setup ? { setup: outcome.setup } : {}), ...(outcome.snippet ? { snippet: outcome.snippet } : {}) };
    } catch (error) {
      return { id: check.id, label: check.label, status: "fail", detail: safeMessage(error) };
    }
  }))).filter(Boolean);
  return { generatedAt: new Date().toISOString(), version: appVersion, summary: summarize(results), checks: results };
}

export function summarize(results) {
  const count = (status) => results.filter((item) => item.status === status).length;
  return { ok: count("ok"), warn: count("warn"), fail: count("fail"), info: count("info") };
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${ms / 1000} s`)), ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

// Error text without anything that could carry a secret (URLs with credentials).
export function safeMessage(error) {
  const code = error?.cause?.code || error?.code;
  const text = String(error?.message || error || "Unknown error").split("\n")[0];
  return (code && !text.includes(code) ? `${text} (${code})` : text).replace(/\/\/[^/\s@]+@/g, "//");
}

// Host and port of a URL, never the credentials or the path.
export function displayHost(value) {
  try {
    return new URL(value).host;
  } catch {
    return "invalid URL";
  }
}

async function checkRuntime() {
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  const user = uid === null ? "unknown user" : uid === 0 ? "root" : `non-root (uid ${uid})`;
  const source = config.demoMode ? "demo mode" : `data source ${config.dataSource}`;
  return { status: "info", detail: `v${appVersion || "unknown"}, Node ${process.versions.node}, running as ${user}, ${source}` };
}

async function checkLapiReachable() {
  if (config.demoMode) return { status: "info", detail: "Demo mode: the LAPI is not used." };
  const host = displayHost(config.lapiUrl);
  try {
    const response = await fetch(`${config.lapiUrl}/health`, { headers: lapiHeaders, signal: AbortSignal.timeout(5000) });
    // Any HTTP answer proves the LAPI is there; /health may be absent on old versions.
    return { status: "ok", detail: `${host} answered (HTTP ${response.status})` };
  } catch (error) {
    return { status: "fail", detail: `${host} is not reachable: ${safeMessage(error)}. Check LAPI_URL and that the containers share a network.` };
  }
}

async function checkWatcherLogin() {
  if (config.demoMode) return { status: "info", detail: "Demo mode." };
  const credentials = await getLapiCredentials();
  if (!credentials.login || !credentials.password) {
    return { status: config.dataSource === "cscli" ? "info" : "warn", detail: "No watcher login configured (LAPI_LOGIN / LAPI_PASSWORD or LAPI_AUTO_SETUP). Alerts then come from cscli or sample data." };
  }
  try {
    await getWatcherToken();
    return { status: "ok", detail: "Watcher login accepted." };
  } catch (error) {
    return { status: "fail", detail: `${safeMessage(error)}. Check LAPI_LOGIN and LAPI_PASSWORD (cscli machines list).` };
  }
}

async function checkApiKey() {
  if (config.demoMode) return { status: "info", detail: "Demo mode." };
  const apiKey = await getLapiApiKey();
  if (!apiKey) return { status: "info", detail: "No LAPI_API_KEY set. Needed only for the Decisions view." };
  try {
    const url = new URL(`${config.lapiUrl}/v1/decisions`);
    url.searchParams.set("type", "ban");
    url.searchParams.set("limit", "1");
    const response = await fetch(url, { headers: { ...lapiHeaders, "X-Api-Key": apiKey }, signal: AbortSignal.timeout(5000) });
    if (response.ok) return { status: "ok", detail: "API key accepted." };
    if (response.status === 401 || response.status === 403) return { status: "fail", detail: `API key rejected (HTTP ${response.status}). Create a new one with cscli bouncers add.` };
    return { status: "fail", detail: `LAPI answered HTTP ${response.status}.` };
  } catch (error) {
    return { status: "fail", detail: safeMessage(error) };
  }
}

async function checkDocker() {
  if (!config.crowdsecContainer) {
    return { status: "info", detail: "CROWDSEC_CONTAINER is not set. Optional: needed for allowlists and cscli data." };
  }
  try {
    const { stdout } = await execFileAsync("docker", ["inspect", "-f", "{{.State.Status}}", config.crowdsecContainer], { timeout: 6000 });
    const state = stdout.trim();
    if (state === "running") return { status: "ok", detail: `Container "${config.crowdsecContainer}" found and running.` };
    return { status: "warn", detail: `Container "${config.crowdsecContainer}" found but ${state || "not running"}.` };
  } catch (error) {
    if (isDockerUnavailable(error)) {
      return { status: "fail", detail: "Docker socket not reachable. Mount /var/run/docker.sock, or remove CROWDSEC_CONTAINER to use the LAPI only." };
    }
    if (/no such (object|container)/i.test(`${error.stderr || ""}${error.message}`)) {
      return { status: "fail", detail: `Docker works, but no container named "${config.crowdsecContainer}" exists. Check CROWDSEC_CONTAINER (docker ps).` };
    }
    return { status: "fail", detail: safeMessage(error) };
  }
}

async function checkBouncers() {
  if (config.demoMode) return { status: "info", detail: "Demo mode." };
  const info = await readBouncers();
  if (!info.available) return { status: "info", detail: info.warning || "Not available." };
  if (info.bouncers.length === 0) return { status: "warn", detail: "No bouncer is registered, so nothing enforces the decisions. Add one (cscli bouncers add)." };
  const problems = info.bouncers.filter(isProblemBouncer);
  if (problems.length) {
    return { status: "warn", detail: `${problems.map((item) => `${item.name}: ${item.status}`).join(", ")} (of ${info.bouncers.length}). A bouncer that does not pull enforces nothing.` };
  }
  const real = info.bouncers.filter((item) => !item.own).length;
  const preview = await previewBouncerCleanup().catch(() => null);
  const own = preview?.entries || [];
  let note = "";
  let action;
  if (own.length) {
    note = ` ${own.length} old "crowdsec-map@…" entr${own.length === 1 ? "y is a leftover" : "ies are leftovers"} from container recreates (${own.map((entry) => entry.name).join(", ")}). crowdsec-map asks for decisions on demand, so its own entries are not flagged.${config.bouncerCleanup ? " They are removed automatically at the next start." : " Automatic cleanup is off (BOUNCER_CLEANUP=false)."} Remove old entries deletes only these entries (through the bouncer crowdsec-map) and leaves every other bouncer alone.`;
    action = { id: "bouncer-cleanup", label: "Remove old entries", entries: preview.entries, enabled: config.actionsEnabled, hint: config.actionsEnabled ? "" : "Needs ACTIONS_ENABLED=true." };
  } else if (preview?.reason) note = ` ${preview.reason}`;
  if (real === 0) return { status: "warn", detail: `Only crowdsec-map itself is registered, so nothing enforces the decisions. Add a bouncer (cscli bouncers add).${note}`, action };
  // The live entry of the map itself is shown in the sidebar, so say why it is not in the count.
  const self = info.bouncers.filter((item) => item.own && item.status === "ok").length;
  const selfText = self ? ` (crowdsec-map itself asks on demand and is not counted${self > 1 ? `, ${self} entries` : ""})` : "";
  return { status: "ok", detail: `${real} bouncer${real === 1 ? "" : "s"} pulling${selfText}.${note}`, action };
}

async function checkLogPaths() {
  const info = await readInvestigationLogSources();
  const patterns = info.configuredPaths.length;
  if (info.sources.length === 0) {
    return { status: "warn", detail: `No readable log file found (${patterns} configured path${patterns === 1 ? "" : "s"}${info.autoDetectEnabled ? ", auto-detect on" : ""}). Mount the logs read-only and set INVESTIGATION_LOG_PATHS; the Investigation view stays empty without them.` };
  }
  const names = info.sources.slice(0, 3).map((source) => source.name).join(", ");
  const more = info.sources.length > 3 ? ` and ${info.sources.length - 3} more` : "";
  return { status: "ok", detail: `${info.sources.length} log file${info.sources.length === 1 ? "" : "s"} readable: ${names}${more}.` };
}

async function checkDataFolder() {
  const folders = [...new Set([config.historyDatabaseFile, config.banTrackerFile].map((file) => path.dirname(path.resolve(file))))];
  const failed = [];
  for (const folder of folders) {
    try {
      await access(await nearestExisting(folder), constants.W_OK);
    } catch {
      failed.push(folder);
    }
  }
  if (failed.length) return { status: "fail", detail: `Not writable: ${failed.join(", ")}. History and ban tracking cannot be saved; fix the volume permissions (container user uid 1000, or RUN_AS_ROOT=true).` };
  return { status: "ok", detail: `${folders.join(", ")} is writable.` };
}

// The full alert list takes about 17 seconds on a big history. It is written to a file at shutdown so a restart or update does not wait for it,
// which only works when the data folder survives the restart (a volume, on Unraid the appdata path).
async function checkAlertListFile() {
  const state = readAlertListFileState();
  if (!state.enabled) return { status: "ok", detail: "Not used here (demo mode, LAPI_LIMIT above 0 or ALERT_LIST_FILE empty)." };
  const survive = "It survives a restart or update only if the data folder is a volume (Unraid: the appdata path of /app/data).";
  if (state.saveError) return { status: "warn", detail: `Could not write ${state.file}: ${state.saveError}. After a restart or update the first map waits for the full load (about 17 seconds on a big history). ${survive}` };
  const start = state.restoredAlerts === null ? "" : state.restoredAlerts > 0 ? ` At the start ${state.restoredAlerts.toLocaleString()} alerts were read from the file, so the first map did not wait.` : " At the start no file was found, so the list was loaded in full (normal after the first start or when the data folder was not kept).";
  if (!state.savedAt) return { status: "ok", detail: `${state.file}: written when the server shuts down (update or restart), not yet since this start.${start} ${survive}` };
  return { status: "ok", detail: `${state.file}: ${state.savedAlerts.toLocaleString()} alerts, ${(state.savedBytes / 1048576).toFixed(1)} MB, saved ${new Date(state.savedAt).toISOString()} (written at shutdown).${start} ${survive}` };
}

// The data folder may not exist yet (it is created on first write): then its parent must be writable.
async function nearestExisting(folder) {
  let current = folder;
  for (;;) {
    try {
      await access(current);
      return current;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return current;
      current = parent;
    }
  }
}

async function checkAuth() {
  const enabled = isAuthEnabled();
  const scope = config.authScope === "actions" ? "only changes need a login" : "everything needs a login";
  if (config.demoMode) return { status: "info", detail: "Demo mode: actions are off." };
  if (enabled) {
    return { status: "ok", detail: `Login active (${scope}). Actions are ${config.actionsEnabled ? "enabled" : "disabled"}.` };
  }
  if (config.actionsEnabled) {
    return { status: "warn", detail: "Actions are enabled but no login is set: anyone who can reach this page can delete decisions. Set AUTH_USER and AUTH_PASSWORD." };
  }
  return { status: "info", detail: "No login set. Actions are disabled, so the app is read-only." };
}

export async function checkBanNotify(deps = {}) {
  if (config.demoMode) return { status: "info", detail: "Demo mode: ban notifications are off." };
  if (!config.banNotifyEnabled) return { status: "info", detail: "Disabled (set BAN_NOTIFY_ENABLED=true)." };
  if (!banNotificationsConfigured()) {
    return { status: "warn", detail: `Enabled but no channel: set ${CHANNEL_HELP}.` };
  }
  const origins = config.banNotifyOrigins.join(", ") || "crowdsec";
  const scenarios = config.banNotifyScenarios.length > 0 ? config.banNotifyScenarios.join(", ") : "all";
  const excludedList = config.banNotifyExcludedScenarios || [];
  const excluded = excludedList.length > 0 ? `, excluded [${excludedList.join(", ")}]` : "";
  const channels = await (deps.checkChannels || checkChannels)();
  if (channels.length > 0 && channels.some((channel) => !channel.ok)) {
    return { status: "warn", detail: `Configured channel${channels.length > 1 ? "s" : ""} not reachable: ${channels.filter((channel) => !channel.ok).map((channel) => channel.name).join(", ")}. Check the BAN_NOTIFY_* settings of these channels.` };
  }
  const details = channels.map((channel) => `${channel.name}: ${channel.detail}`).join("; ");
  const success = config.banNotifySuccess
    ? ` Possibly successful requests (2xx) are reported separately${config.banNotifySuccessIgnoredScenarios.length ? `, except for [${config.banNotifySuccessIgnoredScenarios.join(", ")}]` : ""}.`
    : " Messages for possibly successful requests are off.";
  const digest = config.banNotifyDigest ? ` Daily summary at ${String(config.banNotifyDigestHour).padStart(2, "0")}:00 (container time).` : "";
  const outage = config.banNotifyOutage ? " Outage messages (LAPI down, bouncer stopped) are on." : " Outage messages are off.";
  const summary = `Enabled: origins [${origins}], scenarios [${scenarios}]${excluded}. ${details}.${success}${outage}${digest}`;
  // List entries that never matched a scenario of the stored history are often typos or partial names.
  let seen = null;
  try {
    seen = await (deps.readHistoryScenarios || readHistoryScenarios)();
  } catch { /* history not readable: skip this part */ }
  if (!seen) return { status: "ok", detail: summary };
  const unmatched = unmatchedScenarioEntries([...config.banNotifyScenarios, ...excludedList, ...(config.banNotifySuccessIgnoredScenarios || [])], seen);
  const partial = unmatched.filter((item) => item.suggestion);
  const unseen = unmatched.filter((item) => !item.suggestion);
  const notes = [];
  if (partial.length) notes.push(`Only part of a scenario name, so it matches nothing: ${partial.map((item) => `${item.entry} (did you mean ${item.suggestion}?)`).join(", ")}. Use * as wildcard.`);
  if (unseen.length) notes.push(`Not seen in the stored history yet: ${unseen.map((item) => item.entry).join(", ")}.`);
  return { status: partial.length ? "warn" : "ok", detail: [summary, ...notes].join(" ") };
}

// AI access (MCP): state of the switch, tokens and write functions. No token values, only counts and names of functions.
// Also says how the clients are set up: a fixed token in a .json config (or Claude Code), or a connector (OAuth).
export async function checkMcp(deps = {}, context = {}) {
  if (config.demoMode) return { status: "info", detail: "Demo mode: AI access is not used." };
  const enabled = await (deps.isMcpEnabled || isMcpEnabled)();
  if (!enabled) return { status: "info", detail: "Off (switch it on in Settings > AI access)." };
  const tokens = await (deps.listTokens || listTokens)();
  const write = await (deps.getWriteSettings || getWriteSettings)();
  const read = await (deps.getReadSettings || getReadSettings)();
  const actionsTokens = tokens.filter((token) => token.level === "actions").length;
  const summary = `On, ${tokens.length} token${tokens.length === 1 ? "" : "s"} (${tokens.length - actionsTokens} read only, ${actionsTokens} read + actions)`;
  const connectors = tokens.filter((token) => token.oauth).length;
  const ways = [];
  if (tokens.length > connectors) ways.push(`.json config / token (${tokens.length - connectors})`);
  if (connectors > 0) ways.push(`connector / OAuth (${connectors})`);
  let setup = ways.length > 0 ? ` Set up via: ${ways.join(", ")}.` : "";
  if (context.mcpClient) setup += ` This request came via: ${context.mcpClient.oauth ? "connector / OAuth" : ".json config / token"}.`;
  const problems = [];
  if (!(deps.isAuthEnabled || isAuthEnabled)()) problems.push("no login is set (AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN), so tokens cannot be created or changed");
  if (tokens.length === 0) problems.push("no token yet, so no AI client can connect");
  const readOff = READ_TOOLS.filter((name) => read.tools[name] === false);
  if (readOff.length > 0) setup += ` Read functions switched off: ${readOff.join(", ")}.`;
  const functions = WRITE_TOOLS.filter((name) => write.tools[name]);
  let actions = "actions off";
  if (write.enabled) {
    actions = functions.length > 0 ? `actions on: ${functions.join(", ")}` : "actions master on, but no function switched on";
    if (!config.actionsEnabled) problems.push("actions are switched on here, but ACTIONS_ENABLED=true is not set on the server, so none can run");
    if (functions.some((name) => name !== "delete_decisions") && !config.crowdsecContainer) problems.push("ban and allowlist functions need CROWDSEC_CONTAINER and the Docker socket");
    if (actionsTokens === 0 && functions.length > 0) problems.push("no token has \"read + actions\", so the switched-on functions are unused");
  }
  if (problems.length > 0) return { status: "warn", detail: `${summary}; ${actions}. Check: ${problems.join("; ")}.${setup}` };
  return { status: "ok", detail: `${summary}; ${actions}.${setup}` };
}

async function checkAsn() {
  if (!config.asnLookupEnabled) return { status: "info", detail: "Disabled (ASN_LOOKUP=false)." };
  const cached = asnCacheStats().found;
  try {
    const found = await lookupAsn("8.8.8.8");
    if (found) return { status: "ok", detail: `DNS lookup works (test: ${found.asName}).` };
    return { status: "warn", detail: "DNS answered, but without an AS for the test address." };
  } catch (error) {
    const servers = getServers().join(", ") || "none";
    const earlier = cached ? ` ${cached} AS name${cached === 1 ? " was" : "s were"} resolved since the start, so it mostly works; the answer is probably just slow.` : "";
    return { status: "warn", detail: `Test query to Team Cymru failed: ${safeMessage(error)}. DNS servers used: ${servers}.${earlier} A timeout usually means the DNS server is slow or blocks asn.cymru.com (DNS filter). Alerts without an AS stay blank; set ASN_LOOKUP=false to turn this off.` };
  }
}
