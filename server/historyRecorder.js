import { config } from "./config.js";
import { enrichAsn } from "./asnLookup.js";
import { readRecorderMark, recordHistory, writeRecorderMark } from "./history.js";
import { readRecentLapiAlerts, readSharedRecentLapiAlerts } from "./sources.js";

// Records alerts into the history even when nobody has the map open. Every minute it asks CrowdSec only for
// the last minutes (never the whole alert list). After a stop or a CrowdSec outage, the next successful run asks
// once for the missed time (at most CATCH_UP_MAX_MS). Recording is idempotent (INSERT OR IGNORE by alert id),
// so overlap with the dashboard or with earlier runs does no harm.

const POLL_MS = 60 * 1000;
const WINDOW_MINUTES = 15;
const CATCH_UP_MAX_MS = 24 * 60 * 60 * 1000;
let timer = null;
let running = false;

export function historyRecorderActive() {
  return !config.demoMode && ["auto", "lapi-alerts"].includes(config.dataSource);
}

// How far back to ask: the usual short window, or the missed time if the last successful run is older.
export function recorderWindow(mark, now = Date.now()) {
  const normal = { since: `${WINDOW_MINUTES}m`, catchUp: false };
  if (!mark || now - mark <= (WINDOW_MINUTES - 2) * 60 * 1000) return normal;
  const gap = Math.min(now - mark, CATCH_UP_MAX_MS);
  return { since: `${Math.ceil(gap / 60000) + 2}m`, catchUp: true };
}

// One run. Returns the number of alerts handed to the history, or null when it did not run.
export async function runHistoryRecorder(deps = {}) {
  if (!(deps.active ?? historyRecorderActive())) return null;
  const now = deps.now ?? Date.now();
  const mark = await (deps.readMark || readRecorderMark)();
  const window = recorderWindow(mark, now);
  const read = window.catchUp ? (deps.readCatchUp || readRecentLapiAlerts) : (deps.readRecent || readSharedRecentLapiAlerts);
  const alerts = await read(window.since);
  await (deps.enrich || enrichAsn)(alerts);
  await (deps.record || recordHistory)(alerts);
  await (deps.writeMark || writeRecorderMark)(now);
  return alerts.length;
}

export function startHistoryRecorder() {
  if (timer || !historyRecorderActive()) return;
  let lastError = "";
  const tick = () => {
    if (running) return;
    running = true;
    runHistoryRecorder()
      .then(() => { lastError = ""; })
      .catch((error) => {
        // CrowdSec unreachable or no watcher login yet: log once, retry next minute. The mark stays, so the gap is caught up later.
        if (error.message !== lastError) console.error(`History recording failed: ${error.message}`);
        lastError = error.message;
      })
      .finally(() => { running = false; });
  };
  timer = setInterval(tick, POLL_MS);
  timer.unref?.();
  setTimeout(tick, 15_000).unref?.();
}

// Tests only.
export function resetHistoryRecorder() {
  if (timer) clearInterval(timer);
  timer = null;
  running = false;
}
