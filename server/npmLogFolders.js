import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { stat } from "node:fs/promises";
import { config } from "./config.js";
import { expandLogFiles } from "./investigation.js";
import { readAcquisition } from "./acquisition.js";

const execFileAsync = promisify(execFile);

// Nginx Proxy Manager access logs: proxy-host-<id>_access.log. Depending on the image
// and on when a host was last saved, NPM writes them to the folder "log" or "logs"
// (the jlesage image links one to the other at start; if "logs" is a real folder
// instead, the two differ). This check reads every folder listed in
// PROTECTION_LOG_PATHS, tells whether two folders are really two, and warns when
// CrowdSec does not read a log file that NPM is writing to. The map itself only
// displays; attacks are detected by CrowdSec, which needs every folder too.

const NPM_ACCESS_LOG = /_access\.log$/;
// NPM default-site logs (requests for host names that no proxy host has): fallback_access.log, fallback_http_access.log, ...
// and default-host_access.log, which NPM writes when Settings > Default Site is not the "Congratulations" page.
// The latter is in the "combined" format, not the proxy host format.
const FALLBACK_LOG = /^(fallback(_[a-z]+)*|default-host)_access\.log$/;
const MAX_NAMED = 5;
const HOUR = 3600_000;

const hostOf = (file) => file.replace(/_access\.log$/, "");

// files: [{ file, dir, name, mtimeMs, folderId }], acquisitionNames: basenames CrowdSec reads, or null if unknown.
export function analyzeNpmLogs(allFiles, { acquisitionNames = null, readDirs = [], startedAt = null, now = Date.now(), activeHours = 48 } = {}) {
  // One folder reached under two names lists every file twice: keep one per folder and file name.
  const files = [...new Map(allFiles.map((item) => [`${item.folderId}|${item.name}`, item])).values()];
  const folders = new Map();
  for (const item of allFiles) {
    const folder = folders.get(item.folderId) || { dirs: new Set(), files: 0, newest: 0 };
    folder.dirs.add(item.dir);
    folders.set(item.folderId, folder);
  }
  for (const item of files) {
    const folder = folders.get(item.folderId);
    folder.files += 1;
    folder.newest = Math.max(folder.newest, item.mtimeMs);
  }
  const folderList = [...folders.values()].map((folder) => ({ dir: [...folder.dirs].sort()[0], aliases: [...folder.dirs].sort().slice(1), files: folder.files, newest: folder.newest }));
  // Hosts that exist in more than one real folder: the folder with the newest write wins.
  const byHost = new Map();
  for (const item of files) {
    const list = byHost.get(item.name) || [];
    list.push(item);
    byHost.set(item.name, list);
  }
  const lastWrittenIn = new Map();
  for (const [name, list] of byHost) {
    const latest = list.reduce((best, item) => (item.mtimeMs > best.mtimeMs ? item : best));
    const key = [...folders.get(latest.folderId).dirs].sort()[0];
    lastWrittenIn.set(key, [...(lastWrittenIn.get(key) || []), hostOf(name)]);
  }
  // CrowdSec lists a file in its metrics only after it read a line; a file it just started to watch
  // is missing there. So only files written after CrowdSec started count: a line written then would
  // have been read and listed. Without the start time nothing can be said.
  const unread = acquisitionNames && startedAt
    ? files.filter((item) => item.mtimeMs > startedAt && now - item.mtimeMs <= activeHours * HOUR && !acquisitionNames.has(item.name))
    : [];
  const unreadByDir = new Map();
  const fallbackUnread = unread.filter((item) => FALLBACK_LOG.test(item.name)).map((item) => item.name);
  for (const item of unread.filter((entry) => !FALLBACK_LOG.test(entry.name))) {
    const key = [...folders.get(item.folderId).dirs].sort()[0];
    if (!unreadByDir.has(key) || !unreadByDir.get(key).includes(item.name)) unreadByDir.set(key, [...(unreadByDir.get(key) || []), item.name]);
  }
  return { folders: folderList, lastWrittenIn, unreadByDir, crowdsecKnown: Boolean(acquisitionNames), startedKnown: Boolean(startedAt), fallbackUnread, activeHours, readDirs };
}

// Proposal for a second acquisition file, so the user can correct the CrowdSec side.
// readDirs: folders (as CrowdSec sees them) of the access logs it already reads.
export function proposeAcquisition(readDirs, missingFolders) {
  const readDir = readDirs[0];
  const swapped = readDir && { log: "logs", logs: "log" }[path.posix.basename(readDir)];
  const target = readDir ? (swapped ? `${path.posix.dirname(readDir)}/${swapped}` : `${readDir}-2`) : "/var/log/proxy2";
  const folder = missingFolders.map((dir) => path.basename(dir)).find((name) => name === "log" || name === "logs") || "the second NPM log folder";
  return [
    `# Mount the NPM folder ${folder} read-only into the CrowdSec container at ${target},`,
    "# save this as a second file in acquis.d (for example npm-logs-2.yaml), then restart CrowdSec:",
    "filenames:",
    `  - ${target}/*_access.log`,
    "labels:",
    "  type: nginx-proxy-manager"
  ].join("\n");
}

function fallbackHint(names) {
  return `CrowdSec does not read the default-site log${names.length === 1 ? "" : "s"} of Nginx Proxy Manager (${[...new Set(names)].join(", ")}). Requests for host names that no proxy host has, often scanners, are not detected. This is optional: add them to the CrowdSec acquisition if you want them. ${names.includes("default-host_access.log") ? "default-host_access.log is in the combined format, not the format of the proxy hosts: give it its own acquisition entry with type nginx instead of nginx-proxy-manager." : ""}`.trim();
}

export function describeNpmLogs(result) {
  const { folders, unreadByDir, lastWrittenIn, fallbackUnread = [] } = result;
  const parts = [];
  if (folders.length > 1) {
    const list = folders.map((folder) => `${folder.dir} (${folder.files} file${folder.files === 1 ? "" : "s"})`).join(" and ");
    parts.push(`The map reads ${folders.length} different log folders: ${list}. Each host is counted once, from the file written last.`);
    const split = [...lastWrittenIn.entries()].map(([dir, hosts]) => `${dir}: ${hosts.slice(0, MAX_NAMED).join(", ")}${hosts.length > MAX_NAMED ? ` and ${hosts.length - MAX_NAMED} more` : ""}`).join("; ");
    parts.push(`Last written to: ${split}.`);
    parts.push("Two real folders usually mean one of them is a leftover: with the jlesage image the folder logs should be a link to log. If it is a real folder, stop Nginx Proxy Manager, rename logs, start it again: the image creates the link and moves all hosts to log, and then only log has to be mounted. Other images may need both folders.");
  } else {
    const [folder] = folders;
    parts.push(`The map reads one log folder (${folder.dir}, ${folder.files} access log${folder.files === 1 ? "" : "s"})${folder.aliases.length ? `, also reachable as ${folder.aliases.join(", ")}; it is counted once` : ""}.`);
  }
  if (unreadByDir.size > 0) {
    const named = [...unreadByDir.entries()].map(([dir, names]) => `${dir}: ${names.slice(0, MAX_NAMED).map(hostOf).join(", ")}${names.length > MAX_NAMED ? ` and ${names.length - MAX_NAMED} more` : ""}`).join("; ");
    const count = [...unreadByDir.values()].reduce((sum, names) => sum + names.length, 0);
    parts.push(`CrowdSec does not read ${count} access log${count === 1 ? "" : "s"} that were written within the last ${result.activeHours} hours (${named}). Attacks on these hosts are not detected. Mount every folder into the CrowdSec container and add it to its acquisition (the log folder of Nginx Proxy Manager can be called log or logs).`);
    const withSnippet = folders.length > 1 ? { snippet: proposeAcquisition(result.readDirs || [], [...unreadByDir.keys()]) } : {};
    if (fallbackUnread.length) parts.push(fallbackHint(fallbackUnread));
    return { status: "warn", detail: parts.join(" "), ...withSnippet };
  }
  if (fallbackUnread.length) {
    parts.push(fallbackHint(fallbackUnread));
    return { status: "info", detail: parts.join(" ") };
  }
  if (result.crowdsecKnown && !result.startedKnown) parts.push("When CrowdSec started is unknown, so unread logs cannot be told from quiet ones.");
  else if (!result.crowdsecKnown) parts.push("Whether CrowdSec reads the same files cannot be checked here (needs CROWDSEC_CONTAINER and the Docker socket).");
  else parts.push("CrowdSec reads all access logs that were written recently.");
  return { status: result.crowdsecKnown && result.startedKnown ? "ok" : "info", detail: parts.join(" ") };
}

async function folderIdOf(dir) {
  try {
    const { dev, ino } = await stat(dir);
    return ino ? `${dev}:${ino}` : dir;
  } catch {
    return dir;
  }
}

async function readStartedAt() {
  const { stdout } = await execFileAsync("docker", ["inspect", "-f", "{{.State.StartedAt}}", config.crowdsecContainer], { timeout: 6000 });
  const time = Date.parse(stdout.trim());
  return Number.isFinite(time) ? time : null;
}

export async function checkNpmLogFolders(deps = {}) {
  if (config.demoMode) return null;
  const expand = deps.expandLogFiles || expandLogFiles;
  const sources = (await expand(config.protectionLogPaths, { dedupe: false })).filter((source) => NPM_ACCESS_LOG.test(source.name));
  if (sources.length === 0) return null; // no NPM style logs: the line does not apply
  const stat_ = deps.stat || stat;
  const folderIds = new Map();
  const files = [];
  for (const source of sources) {
    const dir = path.dirname(source.file);
    if (!folderIds.has(dir)) folderIds.set(dir, await (deps.folderIdOf || folderIdOf)(dir));
    let mtimeMs = 0;
    try { mtimeMs = (await stat_(source.file)).mtimeMs; } catch { continue; }
    files.push({ file: source.file, dir, name: source.name, mtimeMs, folderId: folderIds.get(dir) });
  }
  if (files.length === 0) return null;
  let acquisitionNames = null;
  let readDirs = [];
  let startedAt = null;
  try {
    const info = await (deps.readAcquisition || readAcquisition)();
    if (info.available && info.sources.length > 0) {
      acquisitionNames = new Set(info.sources.map((item) => path.basename(item.name)));
      readDirs = [...new Set(info.sources.filter((item) => NPM_ACCESS_LOG.test(item.name)).map((item) => path.posix.dirname(item.name)))];
    }
    if (acquisitionNames) startedAt = await (deps.readStartedAt || readStartedAt)();
  } catch { /* CrowdSec side unknown: no warning, the line says so */ }
  return describeNpmLogs(analyzeNpmLogs(files, { acquisitionNames, readDirs, startedAt, now: deps.now, activeHours: config.proxySilentHours > 0 ? config.proxySilentHours : 48 }));
}
