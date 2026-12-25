import { config } from "./config.js";
import { readHostActivity } from "./investigation.js";

// A proxy host that used to appear in the access logs but has been silent for
// PROXY_SILENT_HOURS (default 48, 0 = off) while other hosts still log. Typical
// cause: the host lost its log (Nginx Proxy Manager: "Custom Nginx
// Configuration" with its own access_log, a changed host id, a disabled log, a
// log path that is no longer mounted). A host that never logged cannot be found,
// because the map only knows host names from log lines.

const MIN_REQUESTS = 10; // fewer requests in the retention period: too quiet to tell
const ACTIVE_HOURS = 6; // the logs as a whole must be fresh, else the problem is the log mount, not one host
const MAX_NAMED = 5;
const SCANNER_BLOCK_SHARE = 0.8; // hosts where most requests were refused are names made up by scanners (Host header), not served sites

function isIgnored(hostname, patterns) {
  const name = String(hostname || "").toLowerCase();
  return patterns.some((pattern) => (pattern.startsWith("*.") ? name.endsWith(pattern.slice(1)) : name === pattern));
}

export function findSilentHosts(rows, { now = Date.now(), silentHours = 48, retentionDays = 7, ignore = [] } = {}) {
  const hours = Math.min(silentHours, Math.max(1, retentionDays * 24 - 1));
  const newest = rows.reduce((max, row) => Math.max(max, row.lastMs), 0);
  const logsFresh = newest > 0 && now - newest <= ACTIVE_HOURS * 3600_000;
  const silent = rows
    .filter((row) => !isIgnored(row.hostname, ignore) && row.requests >= MIN_REQUESTS && !((row.blocked || 0) / row.requests >= SCANNER_BLOCK_SHARE) && now - row.lastMs > hours * 3600_000)
    .map((row) => ({ hostname: row.hostname, hoursAgo: Math.floor((now - row.lastMs) / 3600_000), requests: row.requests }))
    .sort((a, b) => a.hoursAgo - b.hoursAgo || a.hostname.localeCompare(b.hostname));
  return { hours, logsFresh, newest, silent, hosts: rows.length };
}

export function describeSilentHosts(result) {
  if (result.hosts === 0) return { status: "info", detail: "No host names in the proxy logs yet, so there is nothing to compare." };
  if (!result.logsFresh) {
    return { status: "warn", detail: `No proxy host has logged a request for more than 6 hours. Check that the proxy still writes its access logs and that they are mounted (PROTECTION_LOG_PATHS).` };
  }
  if (result.silent.length === 0) return { status: "ok", detail: `All ${result.hosts} hosts seen in the proxy logs logged a request within the last ${result.hours} hours.` };
  const named = result.silent.slice(0, MAX_NAMED).map((item) => `${item.hostname} (${item.hoursAgo} h)`).join(", ");
  const more = result.silent.length > MAX_NAMED ? ` and ${result.silent.length - MAX_NAMED} more` : "";
  return {
    status: "warn",
    detail: `${result.silent.length} proxy host${result.silent.length === 1 ? "" : "s"} did not log a request for more than ${result.hours} hours although other hosts did: ${named}${more}. Either nobody visited, or the host no longer writes its access log (check the host's log file and any custom access_log in the proxy). Hosts that are rarely visited can be skipped with PROXY_SILENT_IGNORE. CrowdSec cannot see attacks on a host without a log.`
  };
}

export async function checkSilentHosts(deps = {}) {
  if (config.demoMode) return null;
  if (!(config.proxySilentHours > 0)) return { status: "info", detail: "Switched off (PROXY_SILENT_HOURS=0)." };
  if (config.protectionLogPaths.length === 0) return null;
  const rows = await (deps.readHostActivity || readHostActivity)();
  return describeSilentHosts(findSilentHosts(rows, { now: deps.now, silentHours: config.proxySilentHours, retentionDays: config.protectionRetentionDays, ignore: config.proxySilentIgnore }));
}
