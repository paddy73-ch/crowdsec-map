import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import express from "express";
import * as client from "openid-client";
import { config } from "./config.js";
import { isAddressLocked, isAuthEnabled, recordFailure } from "./auth.js";
import { createSessionToken, readCookie, sessionCookieHeader } from "./passkeys.js";
import { endOidcSessions, sessionVersionOf, upsertOidcUser } from "./users.js";

// Single sign-on through an OpenID Connect provider (Authelia, Authentik, Keycloak ...).
// Authorization code flow with PKCE (S256), state and nonce. The library (openid-client)
// does the protocol work: discovery, ID token signature, issuer, audience, expiry, nonce, state.
//   - Off unless OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and at least one group list are set.
//   - Needs a local login (AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN) as the way back in, and AUTH_SCOPE=actions:
//     the browser's own password prompt of AUTH_SCOPE=all has no place for a "Sign in with ..." button.
//   - The role comes from the provider's groups at every sign-in (highest wins). No allowed group, no entry.
//   - A provider account is found by issuer + subject only, never by name or e-mail.

const PENDING_MS = 10 * 60 * 1000;
const MAX_PENDING = 200;
const MAX_PENDING_PER_ADDRESS = 10;
const HTTP_TIMEOUT_SECONDS = 15;
const CONFIG_MS = 60 * 60 * 1000;
const PENDING_COOKIE = "csm_oidc";
const CALLBACK_PATH = "/api/auth/oidc/callback";
export const OIDC_PATHS = new Set(["/api/auth/oidc/login", CALLBACK_PATH]);

export const oidcRouter = express.Router();

// state -> { verifier, nonce, binding, exp }. Single use, lives ten minutes, in memory only.
const pending = new Map();
let discovered = null;

const sha256 = (value) => createHash("sha256").update(String(value)).digest();

export function redirectUrl(settings = config) {
  if (settings.oidcRedirectUrl) return settings.oidcRedirectUrl;
  return settings.appUrl ? `${settings.appUrl}${CALLBACK_PATH}` : "";
}

// What is missing for single sign-on to work (empty list: it is on).
export function oidcProblems(settings = config) {
  if (!settings.oidcIssuer) return [];
  const problems = [];
  if (!settings.oidcClientId || !settings.oidcClientSecret) problems.push("OIDC_CLIENT_ID and OIDC_CLIENT_SECRET");
  if (!settings.oidcAdminGroups.length && !settings.oidcOperatorGroups.length && !settings.oidcViewerGroups.length) problems.push("at least one of OIDC_ADMIN_GROUPS, OIDC_OPERATOR_GROUPS, OIDC_VIEWER_GROUPS");
  if (!redirectUrl(settings)) problems.push("APP_URL (or OIDC_REDIRECT_URL)");
  else if (!/^https?:\/\//i.test(redirectUrl(settings))) problems.push("an APP_URL / OIDC_REDIRECT_URL that starts with https://");
  if (!isAuthEnabled(settings)) problems.push("a local login (AUTH_USER + AUTH_PASSWORD, or AUTH_TOKEN) as the way back in");
  if (settings.authScope !== "actions") problems.push("AUTH_SCOPE=actions");
  return problems;
}

export function oidcEnabled(settings = config) {
  return Boolean(settings.oidcIssuer) && oidcProblems(settings).length === 0;
}

export function oidcLabel(settings = config) {
  return settings.oidcButtonLabel || "";
}

// The role for a list of provider groups: the highest one that has a match, or "" for none.
export function roleForGroups(groups, settings = config) {
  const have = new Set(groups);
  const hit = (list) => list.some((group) => have.has(group));
  if (hit(settings.oidcAdminGroups)) return "admin";
  if (hit(settings.oidcOperatorGroups)) return "operator";
  if (hit(settings.oidcViewerGroups)) return "viewer";
  return "";
}

// Reads the groups out of a claim set: a list of strings, or one string.
export function groupsFrom(claims, claimName) {
  const value = claims?.[claimName];
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string").slice(0, 500);
  return typeof value === "string" && value ? [value] : [];
}

function displayName(claims) {
  return [claims.preferred_username, claims.name, claims.email, claims.sub].find((value) => typeof value === "string" && value.trim()) || "";
}

async function providerConfig(settings = config) {
  if (discovered && discovered.key === `${settings.oidcIssuer}|${settings.oidcClientId}` && discovered.until > Date.now()) return discovered.config;
  const options = { timeout: HTTP_TIMEOUT_SECONDS, ...(settings.oidcAllowHttp ? { execute: [client.allowInsecureRequests] } : {}) };
  const first = await client.discovery(new URL(settings.oidcIssuer), settings.oidcClientId, { client_secret: settings.oidcClientSecret }, undefined, options);
  const methods = first.serverMetadata().token_endpoint_auth_methods_supported;
  let result = first;
  // The spec default is client_secret_basic; use the form body only where the provider says it does not offer it.
  if (!methods || methods.includes("client_secret_basic")) {
    result = new client.Configuration(first.serverMetadata(), settings.oidcClientId, { client_secret: settings.oidcClientSecret }, client.ClientSecretBasic(settings.oidcClientSecret));
    result.timeout = HTTP_TIMEOUT_SECONDS;
    if (settings.oidcAllowHttp) client.allowInsecureRequests(result);
  }
  discovered = { key: `${settings.oidcIssuer}|${settings.oidcClientId}`, config: result, until: Date.now() + CONFIG_MS };
  return result;
}

// For Settings > Diagnostics: is single sign-on off, misconfigured, or working (the provider answers its discovery).
export async function checkOidc(settings = config, discover = providerConfig) {
  if (!settings.oidcIssuer) return { status: "info", detail: "Off (set OIDC_ISSUER to sign in through an identity provider, see docs/oidc.md)." };
  const problems = oidcProblems(settings);
  if (problems.length) return { status: "warn", detail: `OIDC_ISSUER is set but single sign-on is off. Missing: ${problems.join("; ")}.` };
  try {
    const provider = await discover(settings);
    const metadata = provider.serverMetadata();
    const note = metadata.code_challenge_methods_supported && !metadata.code_challenge_methods_supported.includes("S256") ? " The provider does not list PKCE S256." : "";
    return { status: note ? "warn" : "ok", detail: `Provider reachable. Return address: ${redirectUrl(settings)}. Groups claim "${settings.oidcGroupsClaim}", ${settings.oidcAdminGroups.length} admin / ${settings.oidcOperatorGroups.length} operator / ${settings.oidcViewerGroups.length} viewer group names.${note}` };
  } catch (error) {
    return { status: "fail", detail: `The provider could not be reached or answered unexpectedly: ${String(error.message).slice(0, 160)}` };
  }
}

export function resetOidcForTests() {
  pending.clear();
  discovered = null;
}

function pendingCookie(value, maxAge, secure) {
  return `${PENDING_COOKIE}=${value}; Path=/api/auth/oidc; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function finish(response, request, result) {
  response.set({ "Set-Cookie": [pendingCookie("", 0, request.secure)], "Cache-Control": "no-store" });
  return response.redirect(303, `/?sso=${result}`);
}

// 1) The login button leads here: remember state, nonce and PKCE verifier, send the browser to the provider.
oidcRouter.get("/api/auth/oidc/login", async (request, response) => {
  if (!oidcEnabled()) return response.status(404).json({ error: "Single sign-on is not set up" });
  try {
    if (isAddressLocked(request.ip || "")) return response.status(429).json({ error: "Too many attempts. Try again in a few minutes." });
    for (const [key, entry] of pending) if (entry.exp < Date.now()) pending.delete(key);
    // One address cannot fill the table and keep others from signing in.
    const address = request.ip || "";
    if (pending.size >= MAX_PENDING || [...pending.values()].filter((entry) => entry.address === address).length >= MAX_PENDING_PER_ADDRESS) {
      return response.status(429).json({ error: "Too many sign-ins in progress. Try again in a minute." });
    }
    const provider = await providerConfig();
    const state = randomBytes(24).toString("base64url");
    const nonce = randomBytes(24).toString("base64url");
    const browser = randomBytes(24).toString("base64url");
    const verifier = client.randomPKCECodeVerifier();
    pending.set(state, { verifier, nonce, binding: sha256(browser), address, exp: Date.now() + PENDING_MS });
    const url = client.buildAuthorizationUrl(provider, {
      redirect_uri: redirectUrl(),
      scope: config.oidcScopes,
      state,
      nonce,
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256"
    });
    response.set({ "Set-Cookie": pendingCookie(browser, Math.floor(PENDING_MS / 1000), request.secure), "Cache-Control": "no-store" });
    return response.redirect(303, url.href);
  } catch (error) {
    console.error(`SSO login could not start: ${error.message}`);
    return response.redirect(303, "/?sso=unreachable");
  }
});

// 2) The provider sends the browser back here with a code.
oidcRouter.get(CALLBACK_PATH, async (request, response) => {
  if (!oidcEnabled()) return response.status(404).json({ error: "Single sign-on is not set up" });
  const address = request.ip || "";
  const fail = (result, why) => {
    recordFailure(address, "sso");
    console.warn(`SSO sign-in refused (${why})`);
    return finish(response, request, result);
  };
  try {
    if (isAddressLocked(address)) return response.status(429).json({ error: "Too many attempts. Try again in a few minutes." });
    const state = typeof request.query.state === "string" ? request.query.state : "";
    const entry = state ? pending.get(state) : null;
    // The state is single use, whatever happens next.
    if (entry) pending.delete(state);
    const browser = readCookie(request.get("cookie"), PENDING_COOKIE);
    if (!entry || entry.exp < Date.now() || !browser || !timingSafeEqual(sha256(browser), entry.binding)) return fail("expired", "unknown or expired state, or another browser");
    if (typeof request.query.error === "string") return fail("failed", `provider answered ${request.query.error.slice(0, 60)}`);

    // The address the provider returned to is the configured one plus the query of this request, never the Host header.
    const current = new URL(redirectUrl());
    current.search = new URL(request.originalUrl, "http://localhost").search;
    const provider = await providerConfig();
    const tokens = await client.authorizationCodeGrant(provider, current, {
      pkceCodeVerifier: entry.verifier,
      expectedState: state,
      expectedNonce: entry.nonce,
      idTokenExpected: true
    });
    const claims = tokens.claims();
    if (!claims?.sub || typeof claims.sub !== "string" || claims.sub.length > 255) return fail("failed", "ID token without a usable subject");
    let merged = { ...claims };
    // Groups (and names) often only come from the userinfo endpoint; its subject must match the ID token.
    if (!Array.isArray(claims[config.oidcGroupsClaim]) || !displayName(claims) || displayName(claims) === claims.sub) {
      try {
        const info = await client.fetchUserInfo(provider, tokens.access_token, claims.sub);
        merged = { ...info, ...claims, ...(Array.isArray(claims[config.oidcGroupsClaim]) ? {} : { [config.oidcGroupsClaim]: info[config.oidcGroupsClaim] }) };
      } catch (error) {
        console.warn(`SSO userinfo not available: ${error.message}`);
      }
    }
    const issuer = provider.serverMetadata().issuer;
    const role = roleForGroups(groupsFrom(merged, config.oidcGroupsClaim));
    if (!role) {
      await endOidcSessions(issuer, claims.sub);
      return fail("denied", `subject ${JSON.stringify(claims.sub.slice(0, 40))} is in no allowed group`);
    }
    const user = await upsertOidcUser({ issuer, subject: claims.sub, name: displayName(merged), role });
    const token = await createSessionToken(Date.now(), { id: user.id, version: sessionVersionOf(user.id) });
    console.log(`SSO sign-in: "${user.name}" as ${user.role}`);
    response.set({ "Set-Cookie": [sessionCookieHeader(token.value, token.maxAgeSeconds, request.secure), pendingCookie("", 0, request.secure)], "Cache-Control": "no-store" });
    return response.redirect(303, "/?sso=ok");
  } catch (error) {
    return fail("failed", error.message);
  }
});
