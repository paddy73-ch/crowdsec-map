import express from "express";
import { config } from "./config.js";
import { isAuthEnabled, isAuthorized } from "./auth.js";
import {
  SESSION_COOKIE,
  authenticationOptions,
  isValidSessionToken,
  listPasskeys,
  readCookie,
  registrationOptions,
  removePasskey,
  sessionCookieHeader,
  verifyAuthentication,
  verifyRegistration
} from "./passkeys.js";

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

function loggedIn(request) {
  return !isAuthEnabled()
    || isAuthorized(request.get("authorization"), request.get("x-auth-token"))
    || isValidSessionToken(readCookie(request.get("cookie"), SESSION_COOKIE));
}

authRouter.get("/api/auth/status", route(async (request, response) => {
  const authorized = loggedIn(request);
  const passkeys = await listPasskeys();
  response.json({
    authEnabled: isAuthEnabled(),
    scope: config.authScope,
    loggedIn: authorized,
    secureContext: request.secure,
    passkeyCount: passkeys.length,
    // Names are only shown to someone who is logged in.
    passkeys: authorized ? passkeys : []
  });
}));

authRouter.post("/api/auth/passkey/register/options", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLoginEnabled();
  response.json(await registrationOptions(request));
}));

authRouter.post("/api/auth/passkey/register/verify", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLoginEnabled();
  response.json({ ok: true, passkey: await verifyRegistration(request, request.body || {}) });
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
  await removePasskey(request.params.id);
  response.json({ ok: true });
}));
