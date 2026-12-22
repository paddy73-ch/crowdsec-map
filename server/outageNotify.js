import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { banNotificationsConfigured } from "./banNotify.js";
import { lapiHeaders } from "./lapiAuth.js";
import { readBouncers } from "./bouncers.js";

// Messages when CrowdSec itself stops working: the LAPI does not answer, or a
// bouncer stopped pulling decisions (so blocked IPs may not be enforced).
// One message when the problem starts, one when it is over. Same channels as
// the ban messages (webhook, Gotify), switch BAN_NOTIFY_OUTAGE (default on).
// What was already reported is kept in a file, so a restart repeats nothing.

export const OUTAGE_INTERVAL_MS = 60 * 1000;
// The LAPI has to fail this many checks in a row before a message goes out, so a restart
// of CrowdSec or a single lost packet stays quiet.
export const LAPI_FAILURES_BEFORE_MESSAGE = 2;

export function outageNotificationsActive() {
  return Boolean(config.banNotifyOutage) && banNotificationsConfigured() && !config.demoMode;
}

const emptyState = () => ({ lapiDownSince: null, bouncers: {} });

async function readState(file) {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    return { lapiDownSince: parsed.lapiDownSince || null, bouncers: parsed.bouncers && typeof parsed.bouncers === "object" ? parsed.bouncers : {} };
  } catch {
    return emptyState();
  }
}

async function writeState(file, state) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(state));
  await rename(`${file}.tmp`, file);
}

// Any HTTP answer proves the LAPI is there (/health may be missing on old versions).
export async function lapiAnswers(fetcher = fetch) {
  try {
    await fetcher(`${config.lapiUrl}/health`, { headers: lapiHeaders, signal: AbortSignal.timeout(5000) });
    return { up: true };
  } catch (error) {
    return { up: false, reason: error.name === "TimeoutError" ? "no answer within 5 s" : "connection refused or not reachable" };
  }
}

export function formatDuration(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h ${minutes % 60} min` : `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

// Bouncers the dashboard banner warns about: stale or never pulled. The app's own entries never count.
export function problemBouncers(result) {
  if (!result?.available) return null;
  return (result.bouncers || []).filter((item) => !item.own && (item.status === "stale" || item.status === "never"));
}

// Decides what to report. Pure: takes the stored state and the new observations, returns the
// messages and the next state. `failures` is the count of failed LAPI checks in a row.
export function planOutageMessages(state, { lapi, failures, problems, all, now = Date.now() }) {
  const next = { lapiDownSince: state.lapiDownSince, bouncers: { ...state.bouncers } };
  const messages = [];
  const nowIso = new Date(now).toISOString();

  if (lapi.up) {
    if (state.lapiDownSince) {
      messages.push({ kind: "lapi", state: "recovered", title: "CrowdSec is reachable again", message: `The LAPI at ${config.lapiUrl} answers again after about ${formatDuration(now - Date.parse(state.lapiDownSince))}.`, down: false });
      next.lapiDownSince = null;
    }
  } else if (!state.lapiDownSince && failures >= LAPI_FAILURES_BEFORE_MESSAGE) {
    messages.push({ kind: "lapi", state: "down", title: "CrowdSec is not reachable", message: `The LAPI at ${config.lapiUrl} does not answer (${lapi.reason}). New bans are not recorded and decisions cannot be read until it is back.`, down: true });
    next.lapiDownSince = nowIso;
  }

  // Bouncers are only judged while the LAPI answers, and not in the check right after it came back:
  // they could not pull during the outage and need a moment to catch up.
  if (lapi.up && !state.lapiDownSince && Array.isArray(problems)) {
    const current = new Set(problems.map((item) => item.name));
    const started = problems.filter((item) => !state.bouncers[item.name]);
    if (started.length) {
      const lines = started.map((item) => `${item.name}${item.type ? ` (${item.type})` : ""}: ${item.lastPull ? `last pull ${formatDuration(item.ageSeconds * 1000)} ago` : "has never pulled"}`);
      messages.push({
        kind: "bouncer", state: "down", names: started.map((item) => item.name),
        title: started.length === 1 ? `Bouncer ${started[0].name} stopped pulling` : `${started.length} bouncers stopped pulling`,
        message: `Blocked IPs may not be enforced.\n${lines.join("\n")}`, down: true
      });
      for (const item of started) next.bouncers[item.name] = nowIso;
    }
    const back = Object.keys(state.bouncers).filter((name) => !current.has(name));
    // A bouncer that is no longer a problem: still registered and pulling, or deleted on purpose (no message then).
    const recovered = back.filter((name) => bouncerPulls(name, all));
    if (recovered.length) {
      messages.push({
        kind: "bouncer", state: "recovered", names: recovered,
        title: recovered.length === 1 ? `Bouncer ${recovered[0]} pulls again` : `${recovered.length} bouncers pull again`,
        message: recovered.map((name) => `${name}: pulling decisions again`).join("\n"), down: false
      });
    }
    for (const name of back) delete next.bouncers[name];
  }
  return { messages, next };
}

function bouncerPulls(name, all) {
  const item = (all || []).find((entry) => entry.name === name);
  return Boolean(item) && (item.status === "ok" || item.status === "idle");
}

async function sendWebhook(item, link) {
  if (!config.banNotifyWebhookUrl) return;
  const response = await fetch(config.banNotifyWebhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event: "outage", kind: item.kind, state: item.state, title: item.title, message: item.message,
      ...(item.names ? { bouncers: item.names } : {}), notifiedAt: new Date().toISOString(), ...(link ? { url: link } : {})
    }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`webhook returned HTTP ${response.status}`);
}

async function sendGotify(item, link) {
  if (!config.banNotifyGotifyUrl || !config.banNotifyGotifyToken) return;
  const response = await fetch(`${config.banNotifyGotifyUrl}/message`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Gotify-Key": config.banNotifyGotifyToken },
    body: JSON.stringify({
      title: `CrowdSec Map: ${item.title}`,
      message: item.message,
      priority: item.down ? 8 : 4,
      extras: {
        "client::display": { contentType: "text/plain" },
        ...(link ? { "client::notification": { click: { url: link } } } : {})
      }
    }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`gotify returned HTTP ${response.status}`);
}

// Throws when no configured channel took the message, so it is tried again at the next check.
export async function sendOutageMessage(item) {
  const link = config.appUrl || "";
  const results = await Promise.allSettled([sendWebhook(item, link), sendGotify(item, link)]);
  const errors = results.filter((result) => result.status === "rejected").map((result) => result.reason.message);
  const channels = [config.banNotifyWebhookUrl, config.banNotifyGotifyUrl && config.banNotifyGotifyToken].filter(Boolean).length;
  if (errors.length && errors.length >= channels) throw new Error(errors.join("; "));
  if (errors.length) console.error(`Outage message only partly delivered: ${errors.join("; ")}`);
}

let failures = 0;

// One check. deps are for tests.
export async function checkOutages(deps = {}) {
  if (!outageNotificationsActive()) return null;
  const file = config.outageStateFile;
  const state = await readState(file);
  const lapi = await (deps.checkLapi || lapiAnswers)();
  failures = lapi.up ? 0 : failures + 1;
  let problems = null;
  let all = [];
  if (lapi.up) {
    const result = await (deps.readBouncers || readBouncers)();
    problems = problemBouncers(result);
    all = result.bouncers || [];
  }
  const { messages, next } = planOutageMessages(state, { lapi, failures, problems, all, now: deps.now ? deps.now() : Date.now() });
  const send = deps.send || sendOutageMessage;
  // A message that could not be delivered keeps its old state, so it is retried at the next check.
  const kept = { lapiDownSince: next.lapiDownSince, bouncers: { ...next.bouncers } };
  for (const item of messages) {
    try {
      await send(item);
    } catch (error) {
      console.error(`Outage message failed (${item.title}): ${error.message}`);
      if (item.kind === "lapi") kept.lapiDownSince = state.lapiDownSince;
      else if (item.state === "down") for (const name of item.names) delete kept.bouncers[name];
      else for (const name of item.names) kept.bouncers[name] = state.bouncers[name];
    }
  }
  if (JSON.stringify(kept) !== JSON.stringify(state)) await writeState(file, kept);
  return { messages, state: kept };
}

let timer = null;

export function startOutageWatcher() {
  if (timer) return;
  timer = setInterval(() => {
    checkOutages().catch((error) => console.error(`Outage check failed: ${error.message}`));
  }, OUTAGE_INTERVAL_MS);
  timer.unref?.();
}

export function stopOutageWatcher() {
  if (timer) clearInterval(timer);
  timer = null;
}

export function resetOutageFailures() {
  failures = 0;
}
