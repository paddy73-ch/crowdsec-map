import { config } from "./config.js";
import { notifyUpdateAvailable } from "./updateNotify.js";
import { appVersion } from "./version.js";

const REPOSITORY = "paddy73-ch/crowdsec-map";
const SUCCESS_CACHE_MS = 6 * 60 * 60 * 1000;
const FAILURE_CACHE_MS = 30 * 60 * 1000;
// Manual re-checks skip the cache but never hit GitHub more often than this.
const FORCE_MIN_INTERVAL_MS = 15 * 1000;
const currentVersion = appVersion;
let cachedStatus = null;
let cacheExpiresAt = 0;
let lastFetchAt = 0;

// Compares the running version with the latest GitHub release.
// Never throws: when GitHub is unreachable the state is "unavailable".
// With force the cache is skipped (manual "check now"), rate-limited to one GitHub request per 15 s.
export async function readUpdateStatus({ force = false } = {}) {
  if (!config.updateCheckEnabled) {
    return { state: "disabled", currentVersion };
  }
  const now = Date.now();
  const fresh = cachedStatus && cacheExpiresAt > now;
  if (fresh && (!force || now - lastFetchAt < FORCE_MIN_INTERVAL_MS)) {
    return cachedStatus;
  }
  lastFetchAt = now;
  let status;
  try {
    const release = await fetchLatestRelease();
    status = {
      state: isNewer(release.version, currentVersion) ? "update_available" : "current",
      currentVersion,
      latestVersion: release.version,
      releaseUrl: release.url,
      checkedAt: new Date().toISOString()
    };
    cacheExpiresAt = Date.now() + SUCCESS_CACHE_MS;
    if (status.state === "update_available") {
      notifyUpdateAvailable(status).catch((error) => console.error(`Update notification failed: ${error.message}`));
    }
  } catch (error) {
    status = { state: "unavailable", currentVersion, message: error.message, checkedAt: new Date().toISOString() };
    cacheExpiresAt = Date.now() + FAILURE_CACHE_MS;
  }
  cachedStatus = status;
  return status;
}

async function fetchLatestRelease() {
  const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "crowdsec-map" },
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) {
    throw new Error(`GitHub returned HTTP ${response.status}`);
  }
  const release = await response.json();
  const version = parseVersion(release.tag_name);
  if (!version) {
    throw new Error("GitHub returned no valid release tag");
  }
  return { version: version.join("."), url: release.html_url || `https://github.com/${REPOSITORY}/releases/tag/${release.tag_name}` };
}

export function parseVersion(value) {
  const match = String(value || "").trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function isNewer(latest, current) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

// Checks in the background so the Gotify message does not depend on someone opening the app.
export function startUpdateNotifier() {
  if (!config.updateCheckEnabled) return;
  const run = () => readUpdateStatus().catch(() => {});
  setTimeout(run, 60 * 1000).unref();
  setInterval(run, SUCCESS_CACHE_MS + 60 * 1000).unref();
}
