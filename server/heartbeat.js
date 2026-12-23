import { config } from "./config.js";

// Regular "I am alive" ping to an external service (healthchecks.io, Uptime Kuma push monitor,
// Better Stack, ...). The service raises the alarm when the pings stop, so a total outage of the
// server (host down, container crashed, network gone) is noticed too: the app cannot report that itself.
// Off until HEARTBEAT_URL is set. The URL works like a secret and is never logged or shown in full.

export const MIN_INTERVAL_SECONDS = 10;

export function heartbeatActive() {
  return Boolean(config.heartbeatUrl) && !config.demoMode;
}

// For log lines and Diagnostics: host only, no path or query (those hold the secret).
export function heartbeatTarget(url = config.heartbeatUrl) {
  try {
    return new URL(url).host;
  } catch {
    return "invalid URL";
  }
}

export function heartbeatIntervalMs(seconds = config.heartbeatIntervalSeconds) {
  const value = Number(seconds);
  return Math.max(MIN_INTERVAL_SECONDS, Number.isFinite(value) ? value : 60) * 1000;
}

export const heartbeatState = { lastOk: null, lastError: null };

export async function sendHeartbeat(fetcher = fetch) {
  if (!heartbeatActive()) return null;
  try {
    const response = await fetcher(config.heartbeatUrl, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(10000), headers: { "user-agent": "crowdsec-map-heartbeat" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    heartbeatState.lastOk = new Date().toISOString();
    heartbeatState.lastError = null;
    return { ok: true };
  } catch (error) {
    // error.message can contain the URL in some fetch versions: report only the kind of failure.
    const reason = error.name === "TimeoutError" ? "no answer within 10 s" : /^HTTP \d+$/.test(error.message) ? error.message : "not reachable";
    heartbeatState.lastError = { at: new Date().toISOString(), reason };
    return { ok: false, reason };
  }
}

let timer = null;
let lastLogged = null;

export function startHeartbeat() {
  if (timer || !heartbeatActive()) return;
  console.log(`Heartbeat ping to ${heartbeatTarget()} every ${heartbeatIntervalMs() / 1000} s.`);
  const tick = async () => {
    const result = await sendHeartbeat();
    // Log only changes, so a long outage of the monitor does not fill the log.
    const key = result?.ok ? "ok" : result?.reason;
    if (key !== lastLogged) {
      lastLogged = key;
      if (result && !result.ok) console.warn(`Heartbeat ping to ${heartbeatTarget()} failed: ${result.reason}`);
      else if (result?.ok) console.log("Heartbeat ping works again.");
    }
  };
  tick();
  timer = setInterval(tick, heartbeatIntervalMs());
  timer.unref?.();
}

export function stopHeartbeat() {
  if (timer) clearInterval(timer);
  timer = null;
  lastLogged = null;
}
