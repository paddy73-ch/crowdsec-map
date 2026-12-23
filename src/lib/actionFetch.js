import { recordDemoAction } from "./demoState.js";
import { loadAuthStatus } from "./authStatus.js";
import { t } from "../i18n/index.js";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";

const ACTION_HEADERS = { "Content-Type": "application/json", "X-CrowdSec-Map-Action": "1" };

async function postJson(url, body, extraHeaders = {}, method = "POST") {
  return fetch(url, { method, headers: { ...ACTION_HEADERS, ...extraHeaders }, body: body === undefined ? undefined : JSON.stringify(body) });
}

// Logs in with a registered passkey. Returns true when the server accepted it.
export async function passkeyLogin() {
  try {
    const optionsResponse = await postJson("/api/auth/passkey/login/options", {});
    if (!optionsResponse.ok) return false;
    const { options, challengeId } = await optionsResponse.json();
    const assertion = await startAuthentication({ optionsJSON: options });
    const verifyResponse = await postJson("/api/auth/passkey/login/verify", { challengeId, response: assertion });
    return verifyResponse.ok;
  } catch {
    return false;
  }
}

// POST for write actions. If the server wants a login and passkeys exist, the
// passkey is tried first; if that fails or is cancelled, the browser's
// password prompt is shown instead.
export async function actionFetch(url, { method = "POST", body, headers = {} } = {}) {
  const send = (extraHeaders) => postJson(url, body, { ...headers, ...extraHeaders }, method);
  let response = await send();
  if (response.ok && url.startsWith("/api/actions/")) {
    // Demo mode: the server only simulated the action, so this browser keeps the change.
    const payload = await response.clone().json().catch(() => ({}));
    if (payload.simulated) recordDemoAction(url, body);
  }
  if (response.status !== 401) return response;
  const payload = await response.clone().json().catch(() => ({}));
  if (!payload.passkey) return response;
  response = (await passkeyLogin()) ? await send() : await send({ "X-Auth-Prompt": "1" });
  // The login may have changed who is signed in (and so what the app offers).
  if (response.status !== 401) window.dispatchEvent(new Event("csm-auth-changed"));
  return response;
}

// GET for reads that always need a login (log lines, diagnostics, exports): asks for the login the
// same way as actionFetch (passkey, then the browser's password prompt) and throws a readable
// error when there is still no login, e.g. with only the login form set up.
export async function authedGet(url, { headers } = {}) {
  const response = await actionFetch(url, { method: "GET", headers });
  if (response.status === 401) throw new Error(t("Login required. Sign in under Settings > Account, then try again."));
  return response;
}

// Logs in with a user name and password; the server answers with a session cookie.
// With two-factor on, the first try answers "totpRequired": ask for the code and send it along.
export async function passwordLogin(username, password, code) {
  const response = await postJson("/api/auth/login", { username, password, ...(code ? { code } : {}) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(payload.error || `HTTP ${response.status}`), { totpRequired: Boolean(payload.totpRequired) });
  return payload;
}

// Two-factor (TOTP) of the signed-in account: set up, confirm, turn off, new recovery codes.
export async function totpCall(step, body) {
  const response = await actionFetch(`/api/auth/totp/${step}`, { body });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

export async function changeOwnPassword(currentPassword, newPassword) {
  const response = await actionFetch("/api/auth/password", { body: { currentPassword, newPassword } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
}

export async function usersCall(url, { method = "POST", body } = {}) {
  const response = await actionFetch(url, { method, body });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

export async function loadUsers() {
  const response = await fetch("/api/users");
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

export async function registerPasskey(name) {
  const optionsResponse = await actionFetch("/api/auth/passkey/register/options", { body: {} });
  const optionsPayload = await optionsResponse.json().catch(() => ({}));
  if (!optionsResponse.ok) throw new Error(optionsPayload.error || `HTTP ${optionsResponse.status}`);
  const attestation = await startRegistration({ optionsJSON: optionsPayload.options });
  const verifyResponse = await actionFetch("/api/auth/passkey/register/verify", { body: { challengeId: optionsPayload.challengeId, response: attestation, name } });
  const verifyPayload = await verifyResponse.json().catch(() => ({}));
  if (!verifyResponse.ok) throw new Error(verifyPayload.error || `HTTP ${verifyResponse.status}`);
}

export async function removePasskey(id) {
  const response = await actionFetch(`/api/auth/passkey/${encodeURIComponent(id)}`, { method: "DELETE" });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
}

export async function logoutSession() {
  await postJson("/api/auth/logout", {});
}

export { loadAuthStatus };
