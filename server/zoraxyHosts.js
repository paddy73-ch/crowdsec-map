import path from "node:path";
import { readdir, readFile } from "node:fs/promises";
import { config } from "./config.js";
import { readHostActivity } from "./investigation.js";
import { isIgnored } from "./npmHosts.js";

// Zoraxy keeps one JSON file per proxy host (conf/proxy/<host>.config). Only the host
// names (RootOrMatchingDomain, MatchingDomainAlias), Disabled and the three logging
// switches are read. The files also hold authentication settings: nothing else is kept,
// shown or logged.

const MAX_NAMED = 5;
const MAX_CONF_BYTES = 1024 * 1024;
const HOST_NAME = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

export function parseZoraxyHost(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== "object") return null;
  const names = [data.RootOrMatchingDomain, ...(Array.isArray(data.MatchingDomainAlias) ? data.MatchingDomainAlias : [])]
    .map((name) => String(name || "").trim().toLowerCase())
    .filter((name, index, all) => HOST_NAME.test(name) && name.includes(".") && all.indexOf(name) === index);
  return { names, disabled: data.Disabled === true, loggingOff: data.DisableLogging === true, errorsOff: data.DisableErrorRequestLogging === true, successOff: data.DisableSuccRequestLogging === true };
}

export function findZoraxyHostsWithoutLog(hosts, { activeNames, ignore = [] }) {
  const loggingOff = [];
  const partlyOff = [];
  const noLines = [];
  for (const host of hosts) {
    if (host.disabled || host.names.length === 0) continue;
    const visible = host.names.filter((name) => !isIgnored(name, ignore));
    if (visible.length === 0) continue;
    const item = { hostname: visible[0] };
    if (host.loggingOff) { loggingOff.push(item); continue; }
    if (!host.names.some((name) => activeNames.has(name))) noLines.push(item);
    if (host.errorsOff || host.successOff) partlyOff.push({ hostname: visible[0], what: host.errorsOff && host.successOff ? "errors and successful requests" : host.errorsOff ? "rejected and failed requests" : "successful requests" });
  }
  const byName = (a, b) => a.hostname.localeCompare(b.hostname);
  return { total: hosts.filter((host) => !host.disabled && host.names.length > 0).length, loggingOff: loggingOff.sort(byName), partlyOff: partlyOff.sort(byName), noLines: noLines.sort(byName) };
}

const list = (items, key) => {
  const named = items.slice(0, MAX_NAMED).map(key).join(", ");
  return items.length > MAX_NAMED ? `${named} and ${items.length - MAX_NAMED} more` : named;
};

export function describeZoraxyHosts(result, { retentionDays = 7 } = {}) {
  const { loggingOff, partlyOff, noLines, total } = result;
  if (!loggingOff.length && !partlyOff.length && !noLines.length) return { status: "ok", detail: `All ${total} Zoraxy hosts have delivered a log line within the last ${retentionDays} days and have logging switched on.` };
  const parts = [];
  if (loggingOff.length) parts.push(`Logging is switched off in Zoraxy for ${loggingOff.length} host${loggingOff.length === 1 ? "" : "s"}: ${list(loggingOff, (item) => item.hostname)}. These hosts never appear in the logs, so CrowdSec cannot see attacks on them.`);
  if (partlyOff.length) parts.push(`Zoraxy does not log some requests for ${list(partlyOff, (item) => `${item.hostname} (${item.what})`)}. What Zoraxy rejects or leaves out is missing in CrowdSec and in the Protection view.`);
  if (noLines.length) parts.push(`${noLines.length} host${noLines.length === 1 ? " has" : "s have"} no log line in the last ${retentionDays} days: ${list(noLines, (item) => item.hostname)}. Probably nobody has visited yet (a new host looks the same).`);
  parts.push("Hosts that are rarely visited can be skipped with PROXY_SILENT_IGNORE.");
  return { status: loggingOff.length || partlyOff.length ? "warn" : "info", detail: parts.join(" ") };
}

export async function readZoraxyHostFiles(dir) {
  const entries = await readdir(dir);
  const hosts = [];
  for (const name of entries.filter((entry) => entry.endsWith(".config") && entry !== "root.config").sort()) {
    try {
      const text = await readFile(path.join(dir, name), "utf8");
      if (text.length > MAX_CONF_BYTES) continue;
      const host = parseZoraxyHost(text);
      if (host) hosts.push(host);
    } catch { /* unreadable file: skip it */ }
  }
  return hosts;
}

export async function checkZoraxyHosts(deps = {}) {
  if (config.demoMode) return null;
  const dir = config.zoraxyProxyConfDir;
  if (!dir || config.protectionLogPaths.length === 0) return null;
  let hosts;
  try { hosts = await (deps.readZoraxyHostFiles || readZoraxyHostFiles)(dir); } catch { return null; } // not mounted: the line does not apply
  if (hosts.length === 0) return null;
  const rows = await (deps.readHostActivity || readHostActivity)();
  if (rows.length === 0) return { status: "info", detail: "No host names in the proxy logs yet, so there is nothing to compare with the Zoraxy host files." };
  return describeZoraxyHosts(findZoraxyHostsWithoutLog(hosts, { activeNames: new Set(rows.map((row) => String(row.hostname).toLowerCase())), ignore: config.proxySilentIgnore }), { retentionDays: config.protectionRetentionDays });
}
