import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

// An alert keeps its original "ban" decision after the decision is gone, so the
// alert itself cannot tell why a ban ended. This tracker watches the active
// bans on every refresh: a ban that disappears at its expiry expired, one that
// the Delete or allowlist button of this app removed is "deleted", and any
// other early removal (for example cscli on the host) is just "ended".
// State is kept in a small JSON file.
const EXPIRY_TOLERANCE_MS = 90 * 1000;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ENDED = 2000;
// When this many bans vanish in one read, the list itself changed (for example downloaded blocklist
// entries are no longer counted), not the bans: they are forgotten instead of recorded as ended.
const MASS_DROP = 500;

let state = null;
let loading = null;
let seeded = false;
const appDeleted = new Map();
const APP_DELETE_MEMORY_MS = 10 * 60 * 1000;

export function parseRemainingMs(value) {
  const text = String(value || "").trim();
  if (!text) return null;
  const units = { d: 86400000, h: 3600000, m: 60000, s: 1000 };
  let total = 0;
  let matched = false;
  for (const part of text.matchAll(/(\d+(?:\.\d+)?)\s*(d|h|m|s)(?![a-z])/g)) {
    total += Number(part[1]) * units[part[2]];
    matched = true;
  }
  return matched ? total : null;
}

export function updateBanState(previous, activeBans, now, deletedByApp = new Set()) {
  const active = { ...previous.active };
  const ended = { ...previous.ended };
  const current = new Set();

  for (const ban of activeBans) {
    const ip = ban.ip || ban.value;
    if (!ip) continue;
    current.add(ip);
    delete ended[ip];
    const remaining = parseRemainingMs(ban.duration);
    // Keep the longest known expiry; a ban without a readable time never expires on its own here.
    active[ip] = { expiresAt: remaining === null ? null : now + remaining };
  }

  const vanished = Object.keys(active).filter((ip) => !current.has(ip));
  const massDrop = vanished.length > MASS_DROP;

  for (const [ip, info] of Object.entries(active)) {
    if (current.has(ip)) continue;
    delete active[ip];
    if (massDrop) continue;
    const expired = info.expiresAt !== null && now >= info.expiresAt - EXPIRY_TOLERANCE_MS;
    const status = deletedByApp.has(ip) ? "deleted" : expired ? "expired" : "ended";
    ended[ip] = { status, at: now };
  }

  const kept = Object.entries(ended)
    .filter(([, info]) => now - info.at < RETENTION_MS)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_ENDED);
  return { active, ended: Object.fromEntries(kept) };
}

async function load() {
  if (state) return state;
  loading ||= readFile(config.banTrackerFile, "utf8")
    .then((text) => {
      const parsed = JSON.parse(text);
      state = { active: parsed.active || {}, ended: parsed.ended || {} };
    })
    .catch(() => {
      state = { active: {}, ended: {} };
    });
  await loading;
  return state;
}

// Saves run one after another: two overlapping saves share the same .tmp file, and the
// second rename then fails with ENOENT because the first one already moved it.
let saveQueue = Promise.resolve();

function save() {
  const run = async () => {
    const file = config.banTrackerFile;
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, JSON.stringify(state));
    await rename(`${file}.tmp`, file);
  };
  const result = saveQueue.then(run, run);
  saveQueue = result.catch(() => {});
  return result;
}

// Called by the Delete and allowlist actions after CrowdSec accepted the change.
export function markDeletedByApp(ip, now = Date.now()) {
  appDeleted.set(ip, now);
}

// Call with a successful active-ban read only. Returns { ended: { ip: "deleted" | "expired" | "ended" }, added: ban[] }.
// `added` lists bans that were not active in the previous read (new bans). The first call
// after startup seeds the state without reporting any ban as new, so already-active bans
// do not trigger notifications on launch.
export async function trackBans(activeBans, now = Date.now()) {
  await load();
  for (const [ip, at] of appDeleted) if (now - at > APP_DELETE_MEMORY_MS) appDeleted.delete(ip);
  const previousActiveIps = new Set(Object.keys(state.active));
  const next = updateBanState(state, activeBans, now, new Set(appDeleted.keys()));
  let added = [];
  if (seeded) {
    added = activeBans.filter((ban) => !previousActiveIps.has(ban.ip));
  } else {
    seeded = true;
  }
  // Only write the file when the state actually changed, so periodic
  // refreshes without changes do not touch the disk.
  if (JSON.stringify(next) !== JSON.stringify(state)) {
    state = next;
    save().catch((error) => console.warn(`Could not save ban state: ${error.message}`));
  }
  for (const ip of Object.keys(state.ended)) if (state.ended[ip].at === now) appDeleted.delete(ip);
  return {
    ended: Object.fromEntries(Object.entries(state.ended).map(([ip, info]) => [ip, info.status])),
    added
  };
}

// Test helper: resets module state so each test starts from a fresh, unseeded tracker.
export function resetBanTrackerForTesting() {
  state = null;
  loading = null;
  seeded = false;
  appDeleted.clear();
}
