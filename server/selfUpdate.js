import { config } from "./config.js";
import { actionError, assertActionsAvailable } from "./actions.js";

// Watchtower answers only after it has finished the update, and the update restarts
// this very container. So the request is cut off after a short wait: a timeout
// means "started", every other failure is reported.
const START_WAIT_MS = 4000;

export function selfUpdateAvailable() {
  return Boolean(config.watchtowerUrl) && config.actionsEnabled && !config.demoMode;
}

export async function triggerSelfUpdate() {
  assertActionsAvailable();
  if (!config.watchtowerUrl) throw actionError("Self-update is not configured. Set WATCHTOWER_URL.", 403);
  const url = new URL(`${config.watchtowerUrl}/v1/update`);
  if (config.watchtowerImage) url.searchParams.set("image", config.watchtowerImage);
  const headers = config.watchtowerToken ? { Authorization: `Bearer ${config.watchtowerToken}` } : {};
  try {
    const response = await fetch(url, { method: "POST", headers, signal: AbortSignal.timeout(START_WAIT_MS) });
    if (response.status === 401 || response.status === 403) throw actionError("Watchtower rejected the token. Check WATCHTOWER_TOKEN.", 502);
    if (!response.ok) throw actionError(`Watchtower returned HTTP ${response.status}`, 502);
  } catch (error) {
    if (error.status) throw error;
    if (error.name !== "TimeoutError" && error.name !== "AbortError") {
      throw actionError(`Could not reach Watchtower at ${config.watchtowerUrl}: ${error.cause?.code || error.message}`, 502);
    }
  }
  return { started: true };
}
