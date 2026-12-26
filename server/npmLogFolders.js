import path from "node:path";
import { stat } from "node:fs/promises";
import { config } from "./config.js";
import { expandLogFiles } from "./investigation.js";
import { readAcquisition } from "./acquisition.js";

// Nginx Proxy Manager access logs: proxy-host-<id>_access.log. Depending on the image
// and on when a host was last saved, NPM writes them to the folder "log" or "logs"
// (the jlesage image links one to the other at start; if "logs" is a real folder
// instead, the two differ). This check reads every folder listed in
// PROTECTION_LOG_PATHS, tells whether two folders are really two, and warns when
// CrowdSec does not read a log file that NPM is writing to. The map itself only
// displays; attacks are detected by CrowdSec, which needs every folder too.

const NPM_ACCESS_LOG = /_access\.log$/;
const MAX_NAMED = 5;
const HOUR = 3600_000;

const hostOf = (file) => file.replace(/_access\.log$/, "");

// files: [{ file, dir, name, mtimeMs, folderId }], acquisitionNames: basenames CrowdSec reads, or null if unknown.
export function analyzeNpmLogs(allFiles, { acquisitionNames = null, readDirs = [], now = Date.now(), activeHours = 48 } = {}) {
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
  const unread = acquisitionNames
    ? files.filter((item) => now - item.mtimeMs <= activeHours * HOUR && !acquisitionNames.has(item.name))
    : [];
  const unreadByDir = new Map();
  for (const item of unread) {
    const key = [...folders.get(item.folderId).dirs].sort()[0];
    if (!unreadByDir.has(key) || !unreadByDir.get(key).includes(item.name)) unreadByDir.set(key, [...(unreadByDir.get(key) || []), item.name]);
  }
  return { folders: folderList, lastWrittenIn, unreadByDir, crowdsecKnown: Boolean(acquisitionNames), activeHours, readDirs };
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

export function describeNpmLogs(result) {
  const { folders, unreadByDir, lastWrittenIn } = result;
  const parts = [];
  if (folders.length > 1) {
    const list = folders.map((folder) => `${folder.dir} (${folder.files} file${folder.files === 1 ? "" : "s"})`).join(" and ");
    parts.push(`The map reads ${folders.length} different log folders: ${list}. Each host is counted once, from the file written last.`);
    const split = [...lastWrittenIn.entries()].map(([dir, hosts]) => `${dir}: ${hosts.slice(0, MAX_NAMED).join(", ")}${hosts.length > MAX_NAMED ? ` and ${hosts.length - MAX_NAMED} more` : ""}`).join("; ");
    parts.push(`Last written to: ${split}.`);
  } else {
    const [folder] = folders;
    parts.push(`The map reads one log folder (${folder.dir}, ${folder.files} access log${folder.files === 1 ? "" : "s"})${folder.aliases.length ? `, also reachable as ${folder.aliases.join(", ")}; it is counted once` : ""}.`);
  }
  if (unreadByDir.size > 0) {
    const named = [...unreadByDir.entries()].map(([dir, names]) => `${dir}: ${names.slice(0, MAX_NAMED).map(hostOf).join(", ")}${names.length > MAX_NAMED ? ` and ${names.length - MAX_NAMED} more` : ""}`).join("; ");
    const count = [...unreadByDir.values()].reduce((sum, names) => sum + names.length, 0);
    parts.push(`CrowdSec does not read ${count} access log${count === 1 ? "" : "s"} that were written within the last ${result.activeHours} hours (${named}). Attacks on these hosts are not detected. Mount every folder into the CrowdSec container and add it to its acquisition (the log folder of Nginx Proxy Manager can be called log or logs).`);
    return { status: "warn", detail: parts.join(" "), snippet: proposeAcquisition(result.readDirs || [], [...unreadByDir.keys()]) };
  }
  if (!result.crowdsecKnown) parts.push("Whether CrowdSec reads the same files cannot be checked here (needs CROWDSEC_CONTAINER and the Docker socket).");
  else parts.push("CrowdSec reads all access logs that were written recently.");
  return { status: result.crowdsecKnown ? "ok" : "info", detail: parts.join(" ") };
}

async function folderIdOf(dir) {
  try {
    const { dev, ino } = await stat(dir);
    return ino ? `${dev}:${ino}` : dir;
  } catch {
    return dir;
  }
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
  try {
    const info = await (deps.readAcquisition || readAcquisition)();
    if (info.available && info.sources.length > 0) {
      acquisitionNames = new Set(info.sources.map((item) => path.basename(item.name)));
      readDirs = [...new Set(info.sources.filter((item) => NPM_ACCESS_LOG.test(item.name)).map((item) => path.posix.dirname(item.name)))];
    }
  } catch { /* CrowdSec side unknown: no warning, the line says so */ }
  return describeNpmLogs(analyzeNpmLogs(files, { acquisitionNames, readDirs, now: deps.now, activeHours: config.proxySilentHours > 0 ? config.proxySilentHours : 48 }));
}
