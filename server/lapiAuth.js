import { config } from "./config.js";
import { getLapiCredentials } from "./lapiCredentials.js";
import { userAgent } from "./version.js";

// Shared watcher login for everything that talks to the CrowdSec LAPI with a
// JWT (alerts, decision deletes). The token is cached, and when the LAPI
// rejects it with 401 (for example after the CrowdSec container restarted) the
// request logs in again and is retried once.
const TOKEN_TTL_MS = 1000 * 60 * 45;
let tokenCache = null;
let pendingLogin = null;

export const lapiHeaders = { "User-Agent": userAgent };

function lapiError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function invalidateWatcherToken() {
  tokenCache = null;
}

export async function getWatcherToken({ force = false } = {}) {
  if (!force && tokenCache?.expiresAt > Date.now() + 60000) return tokenCache.token;
  // Parallel requests share one login instead of each sending their own.
  pendingLogin ||= loginWatcher().finally(() => { pendingLogin = null; });
  return pendingLogin;
}

async function loginWatcher() {
  const credentials = await getLapiCredentials();
  if (!credentials.login || !credentials.password) throw lapiError("LAPI watcher credentials are missing", 501);

  const response = await fetch(`${config.lapiUrl}/v1/watchers/login`, {
    method: "POST",
    headers: { ...lapiHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({ machine_id: credentials.login, password: credentials.password })
  });
  if (!response.ok) throw lapiError(`Watcher login failed with HTTP ${response.status}`, 502);

  const data = await response.json();
  const token = data.token || data.jwt;
  if (!token) throw lapiError("Watcher login did not return a token", 502);

  tokenCache = { token, expiresAt: Date.now() + TOKEN_TTL_MS };
  return token;
}

// fetch() with the watcher token. On 401 it drops the cached token, logs in
// again and retries exactly once.
export async function fetchWithWatcherToken(url, init = {}) {
  const send = async (token) => fetch(url, {
    ...init,
    headers: { ...lapiHeaders, ...init.headers, Authorization: `Bearer ${token}` }
  });

  let response = await send(await getWatcherToken());
  if (response.status === 401) {
    invalidateWatcherToken();
    response = await send(await getWatcherToken({ force: true }));
  }
  return response;
}
