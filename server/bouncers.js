import { createHash } from "node:crypto";
import { config } from "./config.js";
import { lapiHeaders } from "./lapiAuth.js";
import { getLapiApiKey } from "./lapiCredentials.js";
import { demoBouncerPayload } from "./demoData.js";
import { DOCKER_HINT, SOCKET_SETUP_HINT, isDockerUnavailable, runCscli } from "./actions.js";

// Bouncer status like `cscli bouncers list`: name, type, version, last API pull.
// The LAPI has no public endpoint for this, so it is read with cscli through
// the CrowdSec container (needs CROWDSEC_CONTAINER and the Docker socket).
// A bouncer that stopped pulling keeps its entry, so the app flags it as
// stale after BOUNCER_STALE_MINUTES.

// Does AppSec get requests? `cscli metrics show appsec -o json` lists the requests the AppSec
// engine processed and blocked since CrowdSec started. green: requests came in. orange: the
// engine is not listed or processed none yet (not loaded, or the proxy does not ask it).
// red: the metrics cannot be read. The reading is only taken when an AppSec key is listed.
export function parseAppsecMetrics(payload) {
  const engines = payload && typeof payload === "object" ? payload["appsec-engine"] || payload.appsec_engine || payload.appsec_engines : null;
  let processed = 0;
  let blocked = 0;
  for (const entry of Object.values(engines && typeof engines === "object" ? engines : {})) {
    processed += Number(entry?.processed ?? entry?.Processed ?? 0) || 0;
    blocked += Number(entry?.blocked ?? entry?.Blocked ?? 0) || 0;
  }
  if (processed > 0) return { state: "ok", processed, blocked, detail: `AppSec works: ${processed} request${processed === 1 ? "" : "s"} processed, ${blocked} blocked since CrowdSec started.` };
  return { state: "warn", processed: 0, blocked: 0, detail: "AppSec has not processed any request since CrowdSec started: it may not be loaded, or the proxy does not ask it yet." };
}

async function readAppsecState() {
  try {
    const { stdout } = await runCscli(["metrics", "show", "appsec-engine", "-o", "json"]);
    return parseAppsecMetrics(JSON.parse(stdout || "{}"));
  } catch (error) {
    if (isDockerUnavailable(error)) return null;
    return { state: "error", processed: 0, blocked: 0, detail: "The AppSec metrics cannot be read (cscli metrics failed). Is the Prometheus metrics endpoint of CrowdSec on?" };
  }
}

export async function readBouncers(now = Date.now()) {
  const base = { generatedAt: new Date(now).toISOString(), staleMinutes: config.bouncerStaleMinutes, bouncers: [], available: false, problems: 0 };
  if (config.demoMode) {
    // Invented bouncers, one of them stale on purpose (see demoData.js).
    const bouncers = normalizeBouncers(demoBouncerPayload(now), config.bouncerStaleMinutes, now);
    return { ...base, bouncers, available: true, demoMode: true, ...(bouncers.some((item) => item.status === "appsec") ? { appsec: parseAppsecMetrics({ appsec_engine: { demo: { processed: 1840, blocked: 12 } } }) } : {}), problems: bouncers.filter(isProblemBouncer).length };
  }
  if (!config.crowdsecContainer) return { ...base, warning: `Bouncer status is not enabled. ${SOCKET_SETUP_HINT}` };

  let parsed;
  try {
    const { stdout } = await runCscli(["bouncers", "list", "-o", "json"]);
    parsed = JSON.parse(stdout || "[]");
  } catch (error) {
    if (isDockerUnavailable(error)) return { ...base, warning: DOCKER_HINT };
    const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").slice(-1)[0];
    return { ...base, warning: `cscli failed: ${detail}` };
  }

  const bouncers = normalizeBouncers(parsed, config.bouncerStaleMinutes, now);
  const appsec = bouncers.some((item) => item.status === "appsec") ? await readAppsecState() : null;
  return { ...base, bouncers, available: true, ...(appsec ? { appsec } : {}), problems: bouncers.filter(isProblemBouncer).length };
}

// Statuses that need no attention: pulling, on demand (own entry) or an AppSec-only key.
export const NEUTRAL_STATUSES = ["ok", "idle", "appsec"];
export const isProblemBouncer = (item) => !NEUTRAL_STATUSES.includes(item.status);

const OWN_BOUNCER = /^crowdsec-map(@.+)?$/;

// Never passes api keys on: only the fields shown in the UI.
export function normalizeBouncers(payload, staleMinutes, now = Date.now(), ignore = config.bouncerIgnore) {
  const items = Array.isArray(payload) ? payload : [];
  return items.filter((item) => item && item.name).map((item) => {
    const lastPullTime = Date.parse(item.last_pull || "");
    const lastPull = Number.isFinite(lastPullTime) && lastPullTime > 0 && !String(item.last_pull).startsWith("0001") ? lastPullTime : null;
    const ageSeconds = lastPull === null ? null : Math.max(0, Math.round((now - lastPull) / 1000));
    const revoked = Boolean(item.revoked) || item.valid === false;
    let status = "ok";
    if (revoked) status = "revoked";
    else if (lastPull === null) status = "never";
    else if (staleMinutes > 0 && ageSeconds > staleMinutes * 60) status = "stale";
    // crowdsec-map's own key asks for decisions on demand (Decisions view), so
    // a long pause is normal. Recreating the container also registers the key
    // again as "crowdsec-map@<ip>"; those leftovers never pull either.
    const own = OWN_BOUNCER.test(String(item.name));
    if (own && status !== "revoked") status = "idle";
    // A key that only authenticates against CrowdSec's AppSec component (port 7422) never pulls
    // decisions. Matched by name and only while it has never pulled: if it pulled once and stopped,
    // that is a real outage and stays flagged.
    const lowerName = String(item.name).toLowerCase();
    const appsec = !own && status === "never" && (ignore || []).some((part) => lowerName.includes(part));
    if (appsec) status = "appsec";
    return {
      own,
      name: String(item.name),
      type: String(item.type || ""),
      version: String(item.version || ""),
      ip: String(item.ip_address || item.ip || ""),
      lastPull: lastPull === null ? "" : new Date(lastPull).toISOString(),
      ageSeconds,
      revoked,
      status
    };
  }).sort((left, right) => left.name.localeCompare(right.name)).map(markLeftovers);
}

// After an update the container often gets a new IP, and CrowdSec keeps the old
// "crowdsec-map@<ip>" entry. Of the app's own entries only the one that pulled last is
// current; the others are flagged as leftovers so the sidebar can hide them (cleanup stays in Diagnostics).
function markLeftovers(item, _index, all) {
  if (!item.own) return item;
  const own = all.filter((entry) => entry.own);
  if (own.length < 2) return item;
  const newest = own.reduce((best, entry) => (Date.parse(entry.lastPull || "") || 0) > (Date.parse(best.lastPull || "") || 0) ? entry : best);
  return newest === item ? item : { ...item, leftover: true };
}

// Every container recreate can leave another "crowdsec-map@<ip>" entry behind.
// Only "crowdsec-map@<ip>" entries that are NOT the app's own current entry,
// have not pulled for a while (within the last minute counts as live) and are
// not revoked are deleted. The own entry is found by the
// SHA-256 of our API key (how CrowdSec stores it, if cscli shows it) or, if not,
// as the entry that pulled in the last minute after the app used its key once.
// If the own entry cannot be identified, nothing is deleted.
const LEFTOVER_NAME = /^crowdsec-map@[A-Za-z0-9.:_-]+$/;
const OWN_NAME = /^crowdsec-map(@[A-Za-z0-9.:_-]+)?$/;
const FRESH_MS = 60 * 1000;

function pullTime(item) {
  const time = Date.parse(item?.last_pull || "");
  return Number.isFinite(time) && time > 0 && !String(item.last_pull).startsWith("0001") ? time : null;
}

export function findOwnEntry(payload, apiKey, now = Date.now()) {
  const items = (Array.isArray(payload) ? payload : []).filter((item) => item && OWN_NAME.test(String(item.name)));
  if (!apiKey) return null;
  const keyHash = createHash("sha256").update(apiKey).digest("hex");
  const byHash = items.find((item) => String(item.api_key || "").toLowerCase() === keyHash);
  if (byHash) return byHash;
  const fresh = items.filter((item) => pullTime(item) !== null && now - pullTime(item) <= FRESH_MS);
  fresh.sort((left, right) => pullTime(right) - pullTime(left));
  return fresh[0] || null;
}

async function listBouncers() {
  const { stdout } = await runCscli(["bouncers", "list", "-o", "json"]);
  return JSON.parse(stdout || "[]");
}

// Uses the app's own key once, so its entry shows a fresh last_pull.
async function touchOwnKey(apiKey) {
  const url = new URL(`${config.lapiUrl}/v1/decisions`);
  url.searchParams.set("type", "ban");
  url.searchParams.set("limit", "1");
  return fetch(url, { headers: { ...lapiHeaders, "X-Api-Key": apiKey }, signal: AbortSignal.timeout(8000) });
}

// CrowdSec stores the bouncer version from the User-Agent of the last request made with
// the key, and the app only uses its key on demand. After an update the app's own entry would
// keep the old version until someone opens the Decisions view, so the key is used once at
// startup. CrowdSec may not be reachable yet, so it retries a few times and then gives up.
const VERSION_REFRESH_DELAYS_MS = [0, 10_000, 30_000, 90_000, 300_000];

export async function refreshOwnBouncerVersion(delays = VERSION_REFRESH_DELAYS_MS, touch = touchOwnKey, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), getKey = getLapiApiKey) {
  if (config.demoMode) return false;
  for (const delay of delays) {
    if (delay) await wait(delay);
    try {
      const apiKey = await getKey();
      if (!apiKey) continue;
      const response = await touch(apiKey);
      if (!response || response.status < 500) return true;
    } catch {
      // LAPI not up yet: try again later.
    }
  }
  return false;
}

// CrowdSec refuses to delete auto-created "<bouncer>@<ip>" entries one by one,
// so the only way is `cscli bouncers prune -d 2m`. It removes EVERY bouncer that
// has not pulled for 2 minutes, so the app only runs it after the user has seen
// and confirmed the exact list (Settings > Diagnostics), and refuses if the
// list has changed since then.
export const PRUNE_MINUTES = 2;

// A leftover is any crowdsec-map@<ip> entry that is not the app's current one.
export function planPrune(payload, ours, now = Date.now()) {
  const items = (Array.isArray(payload) ? payload : []).filter((item) => item && item.name);
  const affected = items.filter((item) => {
    const time = pullTime(item);
    return time === null || now - time > PRUNE_MINUTES * 60 * 1000;
  }).map((item) => {
    const name = String(item.name);
    return { name, own: Boolean(ours) && name !== ours.name && LEFTOVER_NAME.test(name), type: String(item.type || ""), lastPull: pullTime(item) === null ? "" : new Date(pullTime(item)).toISOString() };
  });
  return { entries: affected, hasOwn: affected.some((entry) => entry.own) };
}

export const foreignPruneMessage = (names) => `Not removed: cscli bouncers prune would also delete ${names.join(", ")}, which is not an old crowdsec-map entry (for example an AppSec key that never pulls decisions).`;

async function currentPlan(now = Date.now()) {
  const apiKey = await getLapiApiKey();
  if (!apiKey) return { error: "no LAPI API key" };
  // Use the app's own key first so its current entry counts as fresh and is not listed.
  await touchOwnKey(apiKey).catch(() => {});
  const payload = await listBouncers();
  const ours = findOwnEntry(payload, apiKey, now);
  if (!ours) return { error: "own bouncer entry not identified, nothing will be removed" };
  return { plan: planPrune(payload, ours, now) };
}

// What a prune would remove right now, without changing anything.
export async function previewBouncerCleanup() {
  if (config.demoMode || !config.crowdsecContainer) return { available: false, entries: [], hasOwn: false };
  const result = await currentPlan();
  if (result.error) return { available: true, entries: [], hasOwn: false, reason: result.error };
  return { available: true, ...result.plan };
}

// Runs the prune for the entries the user confirmed. Refuses if prune would hit anything else.
export async function runBouncerCleanup(confirmedNames) {
  const confirmed = new Set((Array.isArray(confirmedNames) ? confirmedNames : []).map(String));
  const result = await currentPlan();
  if (result.error) return { error: result.error, status: 400 };
  const names = result.plan.entries.map((entry) => entry.name);
  if (!names.length) return { removed: [], stuck: [], reason: "nothing to remove" };
  // prune cannot skip anyone: a foreign entry in the list (for example an AppSec key that never
  // pulls) would be deleted too, so nothing is run then, whatever was confirmed.
  const foreign = result.plan.entries.filter((entry) => !entry.own).map((entry) => entry.name);
  if (foreign.length) return { error: foreignPruneMessage(foreign), status: 409 };
  const extra = names.filter((name) => !confirmed.has(name));
  if (extra.length) return { error: `The list changed: ${extra.join(", ")} would be removed as well. Open Diagnostics again and check the list.`, status: 409 };
  await runCscli(["bouncers", "prune", "-d", `${PRUNE_MINUTES}m`, "--force"]);
  const after = new Set((await listBouncers()).map((item) => String(item?.name)));
  return { removed: names.filter((name) => !after.has(name)), stuck: names.filter((name) => after.has(name)) };
}
