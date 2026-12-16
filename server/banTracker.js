import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

// An alert keeps its original "ban" decision after the decision is gone, so the
// alert itself cannot tell why a ban ended. This tracker watches the active
// bans on every refresh: a ban that disappears before its remaining time ran
// out was deleted by hand (cscli or the Delete button), one that disappears
// at its expiry simply expired. State is kept in a small JSON file.
const EXPIRY_TOLERANCE_MS = 90 * 1000;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ENDED = 2000;

let state = null;
let loading = null;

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

export function updateBanState(previous, activeBans, now) {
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

  for (const [ip, info] of Object.entries(active)) {
    if (current.has(ip)) continue;
    delete active[ip];
    const expired = info.expiresAt !== null && now >= info.expiresAt - EXPIRY_TOLERANCE_MS;
    ended[ip] = { status: expired ? "expired" : "deleted", at: now };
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

async function save() {
  const file = config.banTrackerFile;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(state));
  await rename(`${file}.tmp`, file);
}

// Call with a successful active-ban read only. Returns { ip: "deleted" | "expired" }.
export async function trackBans(activeBans, now = Date.now()) {
  await load();
  state = updateBanState(state, activeBans, now);
  save().catch((error) => console.warn(`Could not save ban state: ${error.message}`));
  return Object.fromEntries(Object.entries(state.ended).map(([ip, info]) => [ip, info.status]));
}
