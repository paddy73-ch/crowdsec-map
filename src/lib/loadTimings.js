// What the last page loads of THIS device took, kept in the browser and shown in Settings > Diagnostics.
// Meant to find out where the time goes when the map opens slowly (own files, server, network, drawing).
export const LOAD_TIMINGS_KEY = "crowdsec-map-load-timings";
const KEEP = 16;

export function readLoadTimings(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage.getItem(LOAD_TIMINGS_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveLoadTiming(entry, storage = globalThis.localStorage) {
  try {
    storage.setItem(LOAD_TIMINGS_KEY, JSON.stringify([entry, ...readLoadTimings(storage)].slice(0, KEEP)));
  } catch { /* storage unavailable */ }
}

// Browser timing of one request: how long the server took to start answering, the whole request, and the bytes sent.
export function requestTiming(url, perf = globalThis.performance) {
  try {
    const name = new URL(url, globalThis.location?.href).href;
    const entry = perf.getEntriesByName(name, "resource").at(-1);
    if (!entry) return null;
    return {
      waitMs: Math.round(Math.max(0, entry.responseStart - entry.requestStart)),
      totalMs: Math.round(entry.duration),
      bytes: Number(entry.encodedBodySize) || 0
    };
  } catch {
    return null;
  }
}

export function connectionSummary(connection = globalThis.navigator?.connection) {
  if (!connection) return "";
  return [connection.effectiveType, Number.isFinite(connection.rtt) ? `${connection.rtt} ms` : "", Number.isFinite(connection.downlink) ? `${connection.downlink} Mbit/s` : ""].filter(Boolean).join(", ");
}

// The first load of each of the other views (history, protection, decisions) after opening the page, noted once per view.
// Their time is the request itself (from sending it to the last byte), not counted from opening the page.
const viewsNoted = new Set();
export function recordViewLoad(view, url, version = "") {
  if (viewsNoted.has(view)) return;
  const step = requestTiming(url);
  if (!step) return;
  viewsNoted.add(view);
  saveLoadTiming({ at: new Date().toISOString(), view, version, connection: connectionSummary(), first: { ...step, shownMs: step.totalMs } });
}
