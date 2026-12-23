import express from "express";
import { config } from "./config.js";
import { checkLogin, isAuthEnabled, recordFailure } from "./auth.js";
import {
  authenticationOptions,
  createSessionToken,
  listPasskeys,
  registrationOptions,
  removePasskey,
  sessionCookieHeader,
  verifyAuthentication,
  verifyRegistration
} from "./passkeys.js";
import { changeOwnPassword, getTotpRecord, roleRank, sessionVersionOf, setTotpRecord } from "./users.js";
import { oidcEnabled, oidcLabel } from "./oidc.js";
import { checkSecondFactor, confirmSetup, removeTotp, replaceRecoveryCodes, startSetup, totpEnabled, totpStatus } from "./totp.js";

// Login status and passkey management. See server/passkeys.js.
export const authRouter = express.Router();
const json = express.json({ limit: "20kb" });

function requireActionHeader(request) {
  if (request.get("x-crowdsec-map-action") !== "1") {
    const error = new Error("Missing action header");
    error.status = 403;
    throw error;
  }
}

function requireLoginEnabled() {
  if (!isAuthEnabled()) {
    const error = new Error("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first");
    error.status = 400;
    throw error;
  }
}

// Two-factor needs a way to ask for the code: the login form. The browser's own password
// prompt (AUTH_SCOPE=all, Basic Auth) cannot, so there it is not offered.
function totpAvailable(user) {
  // A single sign-on account has its second step at the provider.
  if (user.sso) return false;
  if (config.authScope === "all") return false;
  if (user.builtin) return Boolean(config.authUser && config.authPassword);
  return true;
}

// Setting up or changing two-factor asks for the password again, so a stolen session alone cannot do it.
async function confirmOwnPassword(request, password) {
  const user = request.user;
  if (!user || user.via === "token" || !totpAvailable(user)) {
    throw Object.assign(new Error(config.authScope === "all" ? "Two-factor needs AUTH_SCOPE=actions: the browser's password prompt cannot ask for a code." : "Sign in with a user name and password to use two-factor."), { status: 400 });
  }
  const name = user.builtin ? config.authUser : user.name;
  const checked = typeof password === "string" ? await checkLogin(name, password, request.ip || "", config, { forLoginForm: true }) : null;
  if (!checked || checked.id !== user.id) throw Object.assign(new Error("The password is wrong"), { status: 403 });
  return user;
}

async function reissueSession(request, response, user) {
  const token = await createSessionToken(Date.now(), { id: user.id, version: sessionVersionOf(user.id) });
  response.set("Set-Cookie", sessionCookieHeader(token.value, token.maxAgeSeconds, request.secure));
}

function route(handler) {
  return async (request, response) => {
    try {
      await handler(request, response);
    } catch (error) {
      const status = error.status || (error.name === "SimpleWebAuthnError" ? 400 : 500);
      if (status === 500) console.error(`Passkey request failed: ${error.message}`);
      response.status(status).json({ error: status === 500 ? "Passkey request failed" : error.message });
    }
  };
}

authRouter.get("/api/auth/status", route(async (request, response) => {
  const user = request.user || null;
  const authorized = !isAuthEnabled() || Boolean(user);
  response.json({
    authEnabled: isAuthEnabled(),
    scope: config.authScope,
    loggedIn: authorized,
    // Who is logged in. Without a login set up everyone counts as admin.
    user: user ? { name: user.name, role: user.role, builtin: Boolean(user.builtin), sso: Boolean(user.sso) } : null,
    role: isAuthEnabled() ? user?.role || null : "admin",
    // Whether the app should offer ban/unban/allowlist buttons. Visitors who are not
    // logged in yet still see them (pressing one asks for the login).
    canOperate: !isAuthEnabled() || !user || roleRank(user.role) >= roleRank("operator"),
    sessionLogin: user?.via === "session",
    // Two-factor (TOTP) of the signed-in account. `available` is false where it cannot work.
    totp: user && user.via !== "token" ? { ...totpStatus(user.id), available: totpAvailable(user) } : null,
    // Single sign-on button of the login form (null when it is not set up).
    sso: oidcEnabled() ? { label: oidcLabel() } : null,
    secureContext: request.secure,
    passkeyCount: (await listPasskeys()).length,
    // Own passkeys, only shown to someone who is logged in.
    passkeys: user ? await listPasskeys(user.id) : []
  });
}));

// Login form: user name + password, answered with a session cookie (12 hours).
authRouter.post("/api/auth/login", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLoginEnabled();
  const { username, password, code } = request.body || {};
  const user = typeof username === "string" && typeof password === "string" ? await checkLogin(username, password, request.ip || "", config, { forLoginForm: true }) : null;
  if (!user) throw Object.assign(new Error("Wrong user name or password"), { status: 401 });
  let recoveryLeft;
  if (totpEnabled(user.id)) {
    // The password was right; the second step is the code (or a recovery code).
    if (typeof code !== "string" || !code.trim()) return response.status(401).json({ error: "Enter the code from your authenticator app.", totpRequired: true });
    let result;
    try {
      result = await checkSecondFactor(user.id, code);
    } catch (error) {
      if (error.status === 429) return response.status(429).json({ error: error.message, totpRequired: true });
      throw error;
    }
    if (!result.ok) {
      recordFailure(request.ip || "", username);
      return response.status(401).json({ error: "That code is not right.", totpRequired: true });
    }
    if (result.usedRecovery) {
      recoveryLeft = result.recoveryLeft;
      console.log(`Recovery code used to sign in as "${user.name}" (${recoveryLeft} left)`);
    }
  }
  await reissueSession(request, response, user);
  response.json({ ok: true, user: { name: user.name, role: user.role }, ...(recoveryLeft === undefined ? {} : { recoveryLeft }) });
}));

authRouter.post("/api/auth/password", json, route(async (request, response) => {
  requireActionHeader(request);
  const { currentPassword, newPassword } = request.body || {};
  if (!request.user || request.user.builtin) throw Object.assign(new Error("The built-in login changes its password in the env file"), { status: 400 });
  await changeOwnPassword(request.user.id, currentPassword, newPassword);
  // The change ended every session of this user: give this browser a new one.
  await reissueSession(request, response, request.user);
  response.json({ ok: true });
}));

// ---- two-factor (TOTP) -------------------------------------------------------
// Turn on: setup (password) shows the secret as QR code, enable (code) confirms it and shows
// ten recovery codes once. Turning off and new recovery codes need the password and a current code.

authRouter.post("/api/auth/totp/setup", json, route(async (request, response) => {
  requireActionHeader(request);
  const user = await confirmOwnPassword(request, (request.body || {}).password);
  response.set("Cache-Control", "no-store");
  response.json({ ok: true, ...startSetup(user.id, user.name) });
}));

authRouter.post("/api/auth/totp/enable", json, route(async (request, response) => {
  requireActionHeader(request);
  if (!request.user || request.user.via === "token" || !totpAvailable(request.user)) throw Object.assign(new Error("Two-factor is not available for this login"), { status: 400 });
  const { recoveryCodes } = await confirmSetup(request.user.id, (request.body || {}).code);
  await endOtherSessions(request.user.id);
  await reissueSession(request, response, request.user);
  console.log(`Two-factor turned on for "${request.user.name}"`);
  response.set("Cache-Control", "no-store");
  response.json({ ok: true, recoveryCodes });
}));

authRouter.post("/api/auth/totp/disable", json, route(async (request, response) => {
  requireActionHeader(request);
  const user = await confirmOwnPassword(request, (request.body || {}).password);
  if (!totpEnabled(user.id)) throw Object.assign(new Error("Two-factor is not on"), { status: 400 });
  await requireCode(user, request.body?.code, request);
  await removeTotp(user.id);
  await endOtherSessions(user.id);
  await reissueSession(request, response, user);
  console.log(`Two-factor turned off for "${user.name}"`);
  response.json({ ok: true });
}));

authRouter.post("/api/auth/totp/recovery", json, route(async (request, response) => {
  requireActionHeader(request);
  const user = await confirmOwnPassword(request, (request.body || {}).password);
  if (!totpEnabled(user.id)) throw Object.assign(new Error("Two-factor is not on"), { status: 400 });
  await requireCode(user, request.body?.code, request);
  response.set("Cache-Control", "no-store");
  response.json({ ok: true, ...(await replaceRecoveryCodes(user.id)) });
}));

async function requireCode(user, code, request) {
  const result = typeof code === "string" && code.trim() ? await checkSecondFactor(user.id, code) : { ok: false };
  if (!result.ok) {
    recordFailure(request.ip || "", user.name);
    throw Object.assign(new Error("That code is not right."), { status: 403 });
  }
}

// A change to two-factor ends the other sessions of the account (this browser gets a new one).
async function endOtherSessions(id) {
  const record = getTotpRecord(id);
  await setTotpRecord(id, record, { endSessions: true });
}

// A passkey would let someone in after the provider took their group away, so SSO accounts get none.
function refuseSso(request) {
  if (request.user?.sso) throw Object.assign(new Error("Single sign-on accounts sign in through the provider and cannot add passkeys."), { status: 400 });
}

authRouter.post("/api/auth/passkey/register/options", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLoginEnabled();
  refuseSso(request);
  response.json(await registrationOptions(request, request.user?.name));
}));

authRouter.post("/api/auth/passkey/register/verify", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLoginEnabled();
  refuseSso(request);
  response.json({ ok: true, passkey: await verifyRegistration(request, request.body || {}, request.user?.id) });
}));

authRouter.post("/api/auth/passkey/login/options", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLoginEnabled();
  response.json(await authenticationOptions(request));
}));

authRouter.post("/api/auth/passkey/login/verify", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLoginEnabled();
  const token = await verifyAuthentication(request, request.body || {});
  response.set("Set-Cookie", sessionCookieHeader(token.value, token.maxAgeSeconds, request.secure));
  response.json({ ok: true });
}));

authRouter.post("/api/auth/logout", route(async (request, response) => {
  requireActionHeader(request);
  response.set("Set-Cookie", sessionCookieHeader("", 0, request.secure));
  response.json({ ok: true });
}));

authRouter.delete("/api/auth/passkey/:id", route(async (request, response) => {
  requireActionHeader(request);
  requireLoginEnabled();
  await removePasskey(request.params.id, request.user?.id);
  response.json({ ok: true });
}));
