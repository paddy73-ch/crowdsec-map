import { config } from "./config.js";
import { notifyUpdateAvailable } from "./updateNotify.js";
import { appVersion } from "./version.js";

const REPOSITORY = "paddy73-ch/crowdsec-map";
// One GitHub request per hour at most (limit: 60 an hour); a newer release shows up within the hour.
const SUCCESS_CACHE_MS = 60 * 60 * 1000;
const FAILURE_CACHE_MS = 30 * 60 * 1000;
// The release is published a few minutes before its image: look again soon.
const PENDING_CACHE_MS = 5 * 60 * 1000;
// Registry not reachable: assume the image exists once the release is this old.
const IMAGE_GRACE_MS = 60 * 60 * 1000;
const MAX_NOTES_LENGTH = 20_000;
// Manual re-checks skip the cache but never hit GitHub more often than this.
const FORCE_MIN_INTERVAL_MS = 15 * 1000;
const currentVersion = appVersion;
let cachedStatus = null;
let cacheExpiresAt = 0;
let lastFetchAt = 0;

// Compares the running version with the latest GitHub release. Until the
// container image of a new release can be pulled the state is "update_pending":
// the release notes are readable, but there is no notification and no update button.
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
    const newer = isNewer(release.version, currentVersion);
    const pending = newer && !(await imageReady(release));
    status = {
      state: pending ? "update_pending" : newer ? "update_available" : "current",
      currentVersion,
      latestVersion: release.version,
      releaseUrl: release.url,
      ...(newer ? { releaseNotes: release.notes } : {}),
      // The image is late: the build has probably failed.
      ...(pending ? { imageOverdue: Date.now() - release.publishedAt >= IMAGE_GRACE_MS } : {}),
      checkedAt: new Date().toISOString()
    };
    cacheExpiresAt = Date.now() + (pending ? PENDING_CACHE_MS : SUCCESS_CACHE_MS);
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
  return { version: version.join("."), url: release.html_url || `https://github.com/${REPOSITORY}/releases/tag/${release.tag_name}`, publishedAt: Date.parse(release.published_at), notes: String(release.body || "").slice(0, MAX_NOTES_LENGTH) };
}

// True when the image of this release is in the registry. If the registry gives
// no clear answer (blocked, down), the age of the release decides, so an update
// is never hidden for good.
async function imageReady({ version, publishedAt }) {
  try {
    const access = await fetch(`https://ghcr.io/token?service=ghcr.io&scope=repository:${REPOSITORY}:pull`, { signal: AbortSignal.timeout(5000) });
    if (!access.ok) throw new Error(`Registry token: HTTP ${access.status}`);
    const { token } = await access.json();
    const manifest = await fetch(`https://ghcr.io/v2/${REPOSITORY}/manifests/${version}`, {
      method: "HEAD",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json"
      },
      signal: AbortSignal.timeout(5000)
    });
    if (manifest.ok) return true;
    if (manifest.status === 404) return false;
    throw new Error(`Registry: HTTP ${manifest.status}`);
  } catch {
    return !(Date.now() - publishedAt < IMAGE_GRACE_MS);
  }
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
// UPDATE_CHECK can change while the app runs (Settings), so the loop keeps going and readUpdateStatus checks it.
export function startUpdateNotifier() {
  const run = async () => {
    const status = await readUpdateStatus().catch(() => null);
    setTimeout(run, (status?.state === "update_pending" ? PENDING_CACHE_MS : SUCCESS_CACHE_MS) + 60 * 1000).unref();
  };
  setTimeout(run, 60 * 1000).unref();
}
