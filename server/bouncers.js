import { config } from "./config.js";
import { lapiHeaders } from "./lapiAuth.js";
import { getLapiApiKey } from "./lapiCredentials.js";
import { demoBouncerPayload } from "./demoData.js";
import { DOCKER_HINT, SOCKET_SETUP_HINT, isDockerUnavailable, runCscli, runInCrowdsecWithInput } from "./actions.js";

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

// Bouncers that pull come first; the ones shown with an info icon (AppSec-only keys, then the app's own entry) go last.
const listRank = (item) => item.own ? 2 : item.status === "appsec" ? 1 : 0;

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
  }).sort((left, right) => listRank(left) - listRank(right) || left.name.localeCompare(right.name)).map(markLeftovers);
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

function pullTime(item) {
  const time = Date.parse(item?.last_pull || "");
  return Number.isFinite(time) && time > 0 && !String(item.last_pull).startsWith("0001") ? time : null;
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

// CrowdSec cannot delete an auto-created "crowdsec-map@<ip>" entry on its own: it only deletes it together
// with its parent, the bouncer registered as "crowdsec-map" (cscli bouncers delete <parent>, which also removes
// every "<parent>@..." child and nothing else). `cscli bouncers prune` is not an option, it would also remove
// other bouncers that never pulled (an AppSec key). So the app removes ONLY its own entries: it
// (1) makes sure the parent "crowdsec-map" exists, (2) deletes it with its children, (3) registers it
// again with the same key, so the key keeps working. The key is handed over on stdin, not as an argument.
// After that the first request registers the current container, and the next IP change adds one new entry
// that the next start cleans up in the same way.
const OWN_CLEANUP_SCRIPT = [
  "read -r K || exit 2",
  '[ -n "$K" ] || exit 2',
  'cscli bouncers add crowdsec-map -k "$K" >/dev/null 2>&1',
  "cscli bouncers delete crowdsec-map >/dev/null 2>&1 || exit 3",
  'cscli bouncers add crowdsec-map -k "$K" >/dev/null 2>&1 || cscli bouncers add crowdsec-map -k "$K" >/dev/null 2>&1 || exit 4'
].join("\n");

// Which of the app's own entries are old: all but the one that pulled last. Nothing is planned if one of
// them was not created by this app (its type comes from our User-Agent, "crowdsec-map"; an entry that
// never pulled has none).
export function planOwnCleanup(payload) {
  const own = (Array.isArray(payload) ? payload : []).filter((item) => item && OWN_BOUNCER.test(String(item.name)));
  if (own.length < 2) return { entries: [] };
  if (own.some((item) => item.type && item.type !== "crowdsec-map")) return { entries: [], reason: "An entry named crowdsec-map… was not created by this app, so nothing is removed." };
  const newest = own.reduce((best, item) => (pullTime(item) || 0) > (pullTime(best) || 0) ? item : best);
  return { entries: own.filter((item) => item !== newest).map((item) => ({ name: String(item.name), own: true, type: String(item.type || ""), lastPull: pullTime(item) === null ? "" : new Date(pullTime(item)).toISOString() })) };
}

const CLEANUP_ERRORS = {
  2: "no LAPI API key to register the bouncer again",
  3: "CrowdSec could not delete the old entries (nothing was changed)",
  4: "The old entries were deleted but the key could not be registered again. Run: docker exec <crowdsec> cscli bouncers add crowdsec-map -k <your LAPI_API_KEY>"
};

// What the cleanup would remove right now, without changing anything.
export async function previewBouncerCleanup() {
  if (config.demoMode || !config.crowdsecContainer) return { available: false, entries: [] };
  const apiKey = await getLapiApiKey();
  if (apiKey) await touchOwnKey(apiKey).catch(() => {});
  return { available: true, ...planOwnCleanup(await listBouncers()) };
}

// Removes the app's old entries (see above). `confirmedNames`: when given (button in Diagnostics), only
// runs if the entries to remove are exactly those the user saw.
export async function runBouncerCleanup(confirmedNames) {
  if (config.demoMode || !config.crowdsecContainer) return { error: "Needs CROWDSEC_CONTAINER and the Docker socket.", status: 400 };
  const apiKey = await getLapiApiKey();
  if (!apiKey) return { error: CLEANUP_ERRORS[2], status: 400 };
  await touchOwnKey(apiKey).catch(() => {});
  const plan = planOwnCleanup(await listBouncers());
  if (plan.reason) return { error: plan.reason, status: 409 };
  const names = plan.entries.map((entry) => entry.name);
  if (!names.length) return { removed: [], stuck: [], reason: "nothing to remove" };
  if (confirmedNames) {
    const confirmed = new Set((Array.isArray(confirmedNames) ? confirmedNames : []).map(String));
    const extra = names.filter((name) => !confirmed.has(name));
    if (extra.length) return { error: `The list changed: ${extra.join(", ")} would be removed as well. Open Diagnostics again and check the list.`, status: 409 };
  }
  try {
    await runInCrowdsecWithInput(["sh", "-c", OWN_CLEANUP_SCRIPT], `${apiKey}\n`);
  } catch (error) {
    return { error: CLEANUP_ERRORS[error.code] || `cscli failed: ${String(error.stderr || error.message).trim().split("\n").slice(-1)[0]}`, status: 500 };
  }
  // The first request after the new registration attaches the running container to the entry.
  await touchOwnKey(apiKey).catch(() => {});
  const after = new Set((await listBouncers()).map((item) => String(item?.name)));
  return { removed: names.filter((name) => !after.has(name)), stuck: names.filter((name) => after.has(name)) };
}

// At startup: remove old entries of earlier containers, unless BOUNCER_CLEANUP=false.
export async function cleanUpOwnBouncersAtStart() {
  if (!config.bouncerCleanup || config.demoMode || !config.crowdsecContainer) return null;
  const result = await runBouncerCleanup();
  if (result.error) console.warn(`Bouncer cleanup: ${result.error}`);
  else if (result.removed?.length) console.log(`Bouncer cleanup: removed ${result.removed.join(", ")}`);
  return result;
}
