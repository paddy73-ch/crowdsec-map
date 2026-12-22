import express from "express";
import { config } from "./config.js";
import { checkLogin, isAuthEnabled } from "./auth.js";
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
import { changeOwnPassword, findUserById, roleRank } from "./users.js";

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
    user: user ? { name: user.name, role: user.role, builtin: Boolean(user.builtin) } : null,
    role: isAuthEnabled() ? user?.role || null : "admin",
    // Whether the app should offer ban/unban/allowlist buttons. Visitors who are not
    // logged in yet still see them (pressing one asks for the login).
    canOperate: !isAuthEnabled() || !user || roleRank(user.role) >= roleRank("operator"),
    sessionLogin: user?.via === "session",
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
  const { username, password } = request.body || {};
  const user = typeof username === "string" && typeof password === "string" ? await checkLogin(username, password, request.ip || "") : null;
  if (!user) throw Object.assign(new Error("Wrong user name or password"), { status: 401 });
  const token = await createSessionToken(Date.now(), { id: user.id, version: findUserById(user.id)?.tokenVersion || 0 });
  response.set("Set-Cookie", sessionCookieHeader(token.value, token.maxAgeSeconds, request.secure));
  response.json({ ok: true, user: { name: user.name, role: user.role } });
}));

authRouter.post("/api/auth/password", json, route(async (request, response) => {
  requireActionHeader(request);
  const { currentPassword, newPassword } = request.body || {};
  if (!request.user || request.user.builtin) throw Object.assign(new Error("The built-in login changes its password in the env file"), { status: 400 });
  await changeOwnPassword(request.user.id, currentPassword, newPassword);
  // The change ended every session of this user: give this browser a new one.
  const token = await createSessionToken(Date.now(), { id: request.user.id, version: findUserById(request.user.id)?.tokenVersion || 0 });
  response.set("Set-Cookie", sessionCookieHeader(token.value, token.maxAgeSeconds, request.secure));
  response.json({ ok: true });
}));

authRouter.post("/api/auth/passkey/register/options", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLoginEnabled();
  response.json(await registrationOptions(request, request.user?.name));
}));

authRouter.post("/api/auth/passkey/register/verify", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLoginEnabled();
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
