import path from "node:path";
import { readdir, readFile } from "node:fs/promises";
import { config } from "./config.js";
import { expandLogFiles, readHostActivity } from "./investigation.js";

// Nginx Proxy Manager keeps one file per proxy host (nginx/proxy_host/<id>.conf) with its
// server_name and access_log. The map only knows host names from log lines, so a host
// that never logged is invisible to the "Proxy hosts delivering logs" line. Reading the
// host files closes that gap. Only host names and log file names are taken from the
// files, nothing else (they can hold a person's own nginx lines).

const MAX_NAMED = 5;
const MAX_CONF_BYTES = 256 * 1024;

export function isIgnored(hostname, patterns) {
  const name = String(hostname || "").toLowerCase();
  return patterns.some((pattern) => (pattern.startsWith("*.") ? name.endsWith(pattern.slice(1)) : name === pattern));
}

// Returns { names: [host names], logFile: basename of the host's access log or "" }.
export function parseProxyHostConf(text, fileName = "") {
  const lines = String(text).split(/\r?\n/).map((line) => line.replace(/#.*$/, "").trim());
  const names = [];
  let logFile = "";
  for (const line of lines) {
    const serverName = /^server_name\s+([^;]+);/.exec(line);
    if (serverName) {
      for (const name of serverName[1].split(/\s+/)) {
        const lower = name.toLowerCase();
        // wildcards, regex names and the catch-all "_" are not a single host
        if (/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(lower) && lower.includes(".") && !names.includes(lower)) names.push(lower);
      }
    }
    const accessLog = /^access_log\s+([^\s;]+)/.exec(line);
    if (accessLog && !logFile && accessLog[1] !== "off") logFile = path.posix.basename(accessLog[1]);
  }
  if (!logFile && /^\d+\.conf$/.test(fileName)) logFile = `proxy-host-${fileName.replace(/\.conf$/, "")}_access.log`;
  return { names, logFile };
}

// hosts: parsed conf files, activeNames: host names seen in log lines, logNames: log file names the map reads.
export function findHostsWithoutLog(hosts, { activeNames, logNames, ignore = [] }) {
  const missingFile = [];
  const noLines = [];
  for (const host of hosts) {
    if (host.names.length === 0) continue;
    const visible = host.names.filter((name) => !isIgnored(name, ignore));
    if (visible.length === 0) continue;
    if (host.names.some((name) => activeNames.has(name))) continue;
    (logNames.has(host.logFile) ? noLines : missingFile).push({ hostname: visible[0], logFile: host.logFile });
  }
  const byName = (a, b) => a.hostname.localeCompare(b.hostname);
  return { total: hosts.length, missingFile: missingFile.sort(byName), noLines: noLines.sort(byName) };
}

const list = (items, key) => {
  const named = items.slice(0, MAX_NAMED).map((item) => key(item)).join(", ");
  return items.length > MAX_NAMED ? `${named} and ${items.length - MAX_NAMED} more` : named;
};

export function describeHostsWithoutLog(result, { retentionDays = 7 } = {}) {
  const { missingFile, noLines, total } = result;
  if (missingFile.length === 0 && noLines.length === 0) return { status: "ok", detail: `All ${total} Nginx Proxy Manager hosts have delivered a log line within the last ${retentionDays} days.` };
  const parts = [];
  if (missingFile.length > 0) {
    parts.push(`${missingFile.length} Nginx Proxy Manager host${missingFile.length === 1 ? " has" : "s have"} an access log that the map does not read: ${list(missingFile, (item) => `${item.hostname} (${item.logFile || "no access_log"})`)}. The log folder may not be mounted, or the host writes to a custom path. CrowdSec cannot see attacks on these hosts.`);
  }
  if (noLines.length > 0) {
    parts.push(`${noLines.length} host${noLines.length === 1 ? " has" : "s have"} a log file but no log line in the last ${retentionDays} days: ${list(noLines, (item) => item.hostname)}. Probably nobody has visited yet (a new host looks the same); if it was visited, check the log file.`);
  }
  parts.push("Hosts that are rarely visited can be skipped with PROXY_SILENT_IGNORE.");
  return { status: missingFile.length > 0 ? "warn" : "info", detail: parts.join(" ") };
}

export async function readProxyHostFiles(dir) {
  const entries = await readdir(dir);
  const hosts = [];
  for (const name of entries.filter((entry) => entry.endsWith(".conf")).sort()) {
    try {
      const text = await readFile(path.join(dir, name), "utf8");
      if (text.length > MAX_CONF_BYTES) continue;
      hosts.push(parseProxyHostConf(text, name));
    } catch { /* unreadable file: skip it */ }
  }
  return hosts;
}

export async function checkNpmHosts(deps = {}) {
  if (config.demoMode) return null;
  const dir = config.npmProxyHostDir;
  if (!dir || config.protectionLogPaths.length === 0) return null;
  let hosts;
  try { hosts = await (deps.readProxyHostFiles || readProxyHostFiles)(dir); } catch { return null; } // not mounted: the line does not apply
  if (hosts.length === 0) return null;
  const rows = await (deps.readHostActivity || readHostActivity)();
  if (rows.length === 0) return { status: "info", detail: "No host names in the proxy logs yet, so there is nothing to compare with the proxy host files." };
  const files = await (deps.expandLogFiles || expandLogFiles)(config.protectionLogPaths, { dedupe: false });
  const result = findHostsWithoutLog(hosts, { activeNames: new Set(rows.map((row) => String(row.hostname).toLowerCase())), logNames: new Set(files.map((file) => file.name)), ignore: config.proxySilentIgnore });
  return describeHostsWithoutLog(result, { retentionDays: config.protectionRetentionDays });
}
