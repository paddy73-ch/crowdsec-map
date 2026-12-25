import { config } from "./config.js";

// Watchtower matches this image with any tag.
const IMAGE = "ghcr.io/paddy73-ch/crowdsec-map";

// "Update running" lives on the server, so a reloaded page (or another device) still shows the spinner.
// The container is replaced by the update, which clears this by itself; the time limit covers an update that never happens.
const RUNNING_MS = 3 * 60 * 1000;
const TRIGGER_TIMEOUT_MS = 10000;
let startedAt = 0;

export function markSelfUpdateStarted() {
  startedAt = Date.now();
}

export function selfUpdateRunning() {
  return startedAt > 0 && Date.now() - startedAt < RUNNING_MS;
}

export function selfUpdateAvailable() {
  return Boolean(config.watchtowerUrl && config.watchtowerToken) && !config.demoMode;
}

// Asks Watchtower to update this image. The app needs no Docker socket for this.
// async=true makes Watchtower answer before it stops this container.
// Returns "started", "running" (Watchtower is already updating) or "unconfirmed" (no answer in time: Watchtower
// may still be working, e.g. an older version that answers only at the end). Wrong settings and refusals throw.
export async function triggerSelfUpdate() {
  if (!selfUpdateAvailable()) {
    throw updateError("Updating from the app is disabled. Set WATCHTOWER_URL and WATCHTOWER_TOKEN.", 403);
  }
  const query = new URLSearchParams({ image: IMAGE, async: "true" });
  let response;
  try {
    response = await fetch(`${config.watchtowerUrl}/v1/update?${query}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.watchtowerToken}` },
      signal: AbortSignal.timeout(TRIGGER_TIMEOUT_MS)
    });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "unconfirmed";
    throw updateError(`Watchtower is not reachable: ${error.cause?.message || error.message}`, 502);
  }
  if (response.ok) return "started";
  if (response.status === 401) throw updateError("Watchtower rejected the token. Check WATCHTOWER_TOKEN.", 502);
  if (response.status === 404) throw updateError("The Watchtower update API is not enabled (WATCHTOWER_HTTP_API_ENDPOINTS=update).", 502);
  if (response.status === 429) return "running";
  throw updateError(`Watchtower returned HTTP ${response.status}`, 502);
}

function updateError(message, status) {
  return Object.assign(new Error(message), { status });
}
