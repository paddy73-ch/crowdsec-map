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

export async function readBouncers(now = Date.now()) {
  const base = { generatedAt: new Date(now).toISOString(), staleMinutes: config.bouncerStaleMinutes, bouncers: [], available: false, problems: 0 };
  if (config.demoMode) {
    // Invented bouncers, one of them stale on purpose (see demoData.js).
    const bouncers = normalizeBouncers(demoBouncerPayload(now), config.bouncerStaleMinutes, now);
    return { ...base, bouncers, available: true, demoMode: true, problems: bouncers.filter((item) => item.status !== "ok" && item.status !== "idle").length };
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
  return { ...base, bouncers, available: true, problems: bouncers.filter((item) => item.status !== "ok" && item.status !== "idle").length };
}

const OWN_BOUNCER = /^crowdsec-map(@.+)?$/;

// Never passes api keys on: only the fields shown in the UI.
export function normalizeBouncers(payload, staleMinutes, now = Date.now()) {
  const items = Array.isArray(payload) ? payload : [];
  const list = items.filter((item) => item && item.name);
  // Of the app's own "crowdsec-map@<ip>" entries only the one that pulled most
  // recently is current; the rest are leftovers of earlier containers, which
  // CrowdSec cannot delete one by one. The UI hides them.
  const ownPulls = list.filter((item) => OWN_BOUNCER.test(String(item.name)) && pullTime(item) !== null);
  ownPulls.sort((left, right) => pullTime(right) - pullTime(left));
  const currentName = ownPulls.length ? String(ownPulls[0].name) : null;
  return list.map((item) => {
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
    if (own && (status === "stale" || status === "never")) status = "idle";
    return {
      own,
      old: own && currentName !== null && String(item.name) !== currentName,
      name: String(item.name),
      type: String(item.type || ""),
      version: String(item.version || ""),
      ip: String(item.ip_address || item.ip || ""),
      lastPull: lastPull === null ? "" : new Date(lastPull).toISOString(),
      ageSeconds,
      revoked,
      status
    };
  }).sort((left, right) => left.name.localeCompare(right.name));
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

export function findOwnLeftovers(payload, ours, now = Date.now()) {
  if (!ours) return [];
  return (Array.isArray(payload) ? payload : [])
    .filter((item) => item && item.name !== ours.name && LEFTOVER_NAME.test(String(item.name)) && !item.revoked)
    .filter((item) => {
      const time = pullTime(item);
      return time === null || now - time > FRESH_MS;
    })
    .map((item) => String(item.name));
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
  await fetch(url, { headers: { ...lapiHeaders, "X-Api-Key": apiKey }, signal: AbortSignal.timeout(8000) });
}

export async function cleanupOwnBouncers() {
  if (!config.bouncerCleanup || config.demoMode || !config.crowdsecContainer) return { removed: [], stuck: [], reason: "disabled" };
  const apiKey = await getLapiApiKey();
  if (!apiKey) return { removed: [], reason: "no LAPI API key" };
  let payload = await listBouncers();
  let ours = findOwnEntry(payload, apiKey);
  if (!ours) {
    await touchOwnKey(apiKey);
    payload = await listBouncers();
    ours = findOwnEntry(payload, apiKey);
  }
  if (!ours) return { removed: [], reason: "own bouncer entry not identified, nothing deleted" };
  const names = findOwnLeftovers(payload, ours);
  for (const name of names) {
    // Newer CrowdSec versions refuse to delete auto-created "<bouncer>@<ip>"
    // entries (they only log a warning and exit 0), so check the result.
    await runCscli(["bouncers", "delete", name]);
  }
  if (!names.length) return { removed: [], stuck: [], reason: "nothing to remove" };
  const after = new Set((await listBouncers()).map((item) => String(item?.name)));
  const removed = names.filter((name) => !after.has(name));
  const stuck = names.filter((name) => after.has(name));
  return { removed, stuck, reason: stuck.length ? "CrowdSec refused to delete some entries" : "" };
}

// The old container often pulled seconds before it was replaced, so a cleanup
// right at startup sees its entry as "live" and skips it. Run again shortly
// after startup and then regularly, so such an entry goes at the next pass.
export const CLEANUP_DELAYS_MS = [0, 2 * 60 * 1000];
export const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function startBouncerCleanup(run = cleanupOwnBouncers, log = console) {
  const pass = () => run()
    .then((result) => {
      if (result.removed.length) log.log(`Removed ${result.removed.length} leftover bouncer entr${result.removed.length === 1 ? "y" : "ies"} of this app: ${result.removed.join(", ")}`);
      if (result.stuck?.length) log.warn(`Bouncer cleanup: CrowdSec does not delete auto-created entries (${result.stuck.join(", ")}); see BOUNCER_CLEANUP in the docs for the manual command.`);
      else if (result.reason && result.reason !== "disabled" && result.reason !== "nothing to remove") log.log(`Bouncer cleanup: ${result.reason}`);
    })
    .catch((error) => log.warn(`Bouncer cleanup skipped: ${error.message}`));
  const timers = CLEANUP_DELAYS_MS.map((delay) => setTimeout(pass, delay));
  timers.push(setInterval(pass, CLEANUP_INTERVAL_MS));
  for (const timer of timers) timer.unref?.();
  return () => timers.forEach((timer) => { clearTimeout(timer); clearInterval(timer); });
}
