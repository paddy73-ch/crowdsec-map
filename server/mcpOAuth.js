import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import express from "express";
import { isAuthEnabled, isAuthorized } from "./auth.js";
import { config } from "./config.js";
import { SESSION_COOKIE, isValidSessionToken, readCookie } from "./passkeys.js";
import { forgetGrantAccessTokens, getOAuthState, getWriteSettings, isMcpEnabled, rememberAccessToken, saveMcpState } from "./mcpStore.js";

// OAuth 2.1 for the MCP endpoint, so that apps such as Claude on the phone or on
// the web can add this server as a custom connector. Bearer tokens from
// Settings > AI access keep working. Flow: the client finds us through
// /.well-known/..., registers itself (RFC 7591, public client), sends the person
// to /oauth/authorize (login + consent page), then trades the code (PKCE S256
// is required) for a short-lived access token and a rotating refresh token.
// Approved apps appear in Settings > AI access and can be revoked there.

export const oauthRouter = express.Router();
const ACCESS_SECONDS = 3600;
const REFRESH_MS = 30 * 24 * 3600 * 1000;
const CODE_MS = 5 * 60 * 1000;
const FORM_MS = 10 * 60 * 1000;
const MAX_CLIENTS = 50;
const MAX_GRANTS = 20;
const SCOPE = "mcp";
// Where the Claude apps send the person back to. Other clients on this machine (loopback) are fine too.
const DEFAULT_REDIRECTS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

const codes = new Map();
const formSecret = randomBytes(32);
let registerLog = [];

const sha = (value) => createHash("sha256").update(String(value)).digest();
const hex = (value) => sha(value).toString("hex");
const newSecret = (prefix) => `${prefix}${randomBytes(32).toString("base64url")}`;
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

export function allowedRedirects(settings = config) {
  return [...DEFAULT_REDIRECTS, ...String(settings.mcpOauthRedirects || "").split(",").map((item) => item.trim()).filter(Boolean)];
}

export function isAllowedRedirect(uri, settings = config) {
  let url;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "http:" && LOOPBACK.has(url.hostname)) return true;
  return allowedRedirects(settings).includes(uri);
}

function baseUrl(request) {
  return config.appUrl || `${request.protocol}://${request.get("host")}`;
}

function oauthOn() {
  return config.mcpOauth && isAuthEnabled() && !config.demoMode;
}

function jsonError(response, status, error, description) {
  response.set("Cache-Control", "no-store");
  response.status(status).json({ error, error_description: description });
}

// ---- metadata -------------------------------------------------------------

function resourceMetadata(request) {
  const base = baseUrl(request);
  return { resource: `${base}/mcp`, authorization_servers: [base], bearer_methods_supported: ["header"], scopes_supported: [SCOPE] };
}

function serverMetadata(request) {
  const base = baseUrl(request);
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [SCOPE],
    authorization_response_iss_parameter_supported: true
  };
}

async function metadataRoute(build, request, response) {
  if (!oauthOn() || !(await isMcpEnabled())) return response.status(404).json({ error: "OAuth is not available" });
  response.set("Cache-Control", "no-store");
  return response.json(build(request));
}

oauthRouter.get(["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"], (request, response, next) => metadataRoute(resourceMetadata, request, response).catch(next));
oauthRouter.get(["/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/mcp", "/.well-known/openid-configuration"], (request, response, next) => metadataRoute(serverMetadata, request, response).catch(next));

// Used by the 401 answer of /mcp.
export function resourceMetadataUrl(request) {
  return `${baseUrl(request)}/.well-known/oauth-protected-resource`;
}

export function oauthAvailable() {
  return oauthOn();
}

// ---- registration -----------------------------------------------------------

oauthRouter.post("/oauth/register", express.json({ limit: "10kb" }), async (request, response) => {
  try {
    if (!oauthOn() || !(await isMcpEnabled())) return jsonError(response, 404, "invalid_request", "OAuth is not available");
    const now = Date.now();
    registerLog = registerLog.filter((time) => now - time < 60_000);
    if (registerLog.length >= 20) return jsonError(response, 429, "temporarily_unavailable", "Too many registrations, try again in a minute");
    registerLog.push(now);
    const body = request.body || {};
    const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((item) => typeof item === "string").slice(0, 5) : [];
    if (uris.length === 0 || !uris.every((uri) => isAllowedRedirect(uri))) {
      return jsonError(response, 400, "invalid_redirect_uri", "Redirect address not allowed. Allowed: the Claude apps and loopback addresses (see MCP_OAUTH_REDIRECTS).");
    }
    const state = await getOAuthState();
    if (state.clients.length >= MAX_CLIENTS) {
      const used = new Set(state.grants.map((grant) => grant.clientId));
      state.clients = state.clients.filter((client) => used.has(client.id)).slice(-MAX_CLIENTS + 1);
      if (state.clients.length >= MAX_CLIENTS) return jsonError(response, 429, "temporarily_unavailable", "Too many registered apps");
    }
    const client = { id: randomUUID(), name: String(body.client_name || "").trim().slice(0, 60) || "AI client", redirectUris: uris, createdAt: new Date(now).toISOString() };
    state.clients.push(client);
    await saveMcpState();
    response.set("Cache-Control", "no-store");
    response.status(201).json({
      client_id: client.id,
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none"
    });
  } catch (error) {
    console.error(`OAuth registration failed: ${error.message}`);
    jsonError(response, 500, "server_error", "Registration failed");
  }
});

// ---- authorization (login + consent) --------------------------------------

function loggedIn(request) {
  return isAuthorized(request.get("authorization"), request.get("x-auth-token"))
    || isValidSessionToken(readCookie(request.get("cookie"), SESSION_COOKIE));
}

function page(response, status, title, body) {
  response.set({
    "Cache-Control": "no-store",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http:; frame-ancestors 'none'; base-uri 'none'"
  });
  response.status(status).type("html").send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px system-ui,sans-serif;background:#101615;color:#e6efed;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box}main{max-width:460px;width:100%;background:#17211f;border:1px solid #2c3d3a;border-radius:14px;padding:22px}h1{font-size:20px;margin:0 0 12px}p,li{line-height:1.45;color:#b9cbc7}label{display:block;margin:10px 0}.row{display:flex;gap:10px;margin-top:18px}button{flex:1;padding:12px;border-radius:10px;border:1px solid #3b5550;background:#1f2e2b;color:inherit;font-size:16px}button.ok{background:#2f8f6f;border-color:#2f8f6f;color:#fff}code{word-break:break-all}.warn{color:#f0b46a}</style></head><body><main>${body}</main></body></html>`);
}

function signForm(fields, exp) {
  return createHmac("sha256", formSecret).update(JSON.stringify([fields.client_id, fields.redirect_uri, fields.state, fields.code_challenge, fields.resource, Number(exp)])).digest("hex");
}

function validSig(fields, exp, sig) {
  const expected = Buffer.from(signForm(fields, exp), "hex");
  const given = Buffer.from(String(sig || ""), "hex");
  return Number(exp) > Date.now() && given.length === expected.length && timingSafeEqual(given, expected);
}

async function checkAuthorizeRequest(params, request) {
  const state = await getOAuthState();
  const client = state.clients.find((item) => item.id === params.client_id);
  if (!client || !client.redirectUris.includes(params.redirect_uri) || !isAllowedRedirect(params.redirect_uri)) {
    return { fatal: "This app is not registered or the return address does not match. Remove the connector and add it again." };
  }
  const redirect = (error, description) => ({ client, redirectError: { error, description } });
  if (params.response_type !== "code") return redirect("unsupported_response_type", "Only response_type=code is supported");
  if (!params.code_challenge || params.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(params.code_challenge)) return redirect("invalid_request", "PKCE with S256 is required");
  if (params.resource && params.resource !== `${baseUrl(request)}/mcp`) return redirect("invalid_target", "Unknown resource");
  return { client };
}

function sendToClient(response, params, extra) {
  const url = new URL(params.redirect_uri);
  for (const [key, value] of Object.entries({ ...extra, ...(params.state ? { state: params.state } : {}) })) url.searchParams.set(key, value);
  response.set("Cache-Control", "no-store");
  response.redirect(302, url.toString());
}

function fieldsOf(source) {
  const out = {};
  for (const key of ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "resource", "scope"]) {
    const value = source[key];
    out[key] = typeof value === "string" ? value.slice(0, 2048) : "";
  }
  return out;
}

function demandLogin(request, response) {
  if (loggedIn(request)) return false;
  if (config.authUser && config.authPassword) response.set("WWW-Authenticate", 'Basic realm="CrowdSec Map", charset="UTF-8"');
  page(response, 401, "Log in", `<h1>Log in first</h1><p>Log in to CrowdSec Map to connect an app. If you use a passkey, log in in the app's main page, then reload this page.</p>`);
  return true;
}

oauthRouter.get("/oauth/authorize", async (request, response) => {
  try {
    if (!oauthOn() || !(await isMcpEnabled())) return page(response, 404, "Not available", "<h1>Not available</h1><p>OAuth for MCP is switched off.</p>");
    if (demandLogin(request, response)) return undefined;
    const params = fieldsOf(request.query);
    const check = await checkAuthorizeRequest(params, request);
    if (check.fatal) return page(response, 400, "Cannot connect", `<h1>Cannot connect</h1><p>${esc(check.fatal)}</p>`);
    if (check.redirectError) return sendToClient(response, params, { error: check.redirectError.error, error_description: check.redirectError.description, iss: baseUrl(request) });
    const write = (await getWriteSettings()).enabled && config.actionsEnabled;
    const exp = Date.now() + FORM_MS;
    const hidden = Object.entries(params).map(([key, value]) => `<input type="hidden" name="${key}" value="${esc(value)}">`).join("");
    return page(response, 200, "Connect app", `<h1>Connect “${esc(check.client.name)}”?</h1>
<p>This app wants to use the MCP server of this CrowdSec Map. It will be sent back to <code>${esc(new URL(params.redirect_uri).host)}</code>. Only continue if you started this yourself.</p>
<form method="post" action="/oauth/authorize">${hidden}<input type="hidden" name="exp" value="${exp}"><input type="hidden" name="sig" value="${signForm(params, exp)}">
<label><input type="radio" name="level" value="read" checked> Read only: decisions, alerts, history, bouncers</label>
${write ? `<label><input type="radio" name="level" value="actions"> <span class="warn">Read + actions: may also ban, delete decisions and edit the allowlist</span></label>` : ""}
<p>You can revoke access any time in Settings &gt; AI access.</p>
<div class="row"><button name="decision" value="deny" type="submit">Deny</button><button class="ok" name="decision" value="allow" type="submit">Allow</button></div></form>`);
  } catch (error) {
    console.error(`OAuth authorize failed: ${error.message}`);
    return page(response, 500, "Error", "<h1>Something went wrong</h1>");
  }
});

oauthRouter.post("/oauth/authorize", express.urlencoded({ extended: false, limit: "10kb" }), async (request, response) => {
  try {
    if (!oauthOn() || !(await isMcpEnabled())) return page(response, 404, "Not available", "<h1>Not available</h1>");
    if (demandLogin(request, response)) return undefined;
    // The consent form must come from this site.
    const origin = request.get("origin");
    if (origin && new URL(origin).host !== request.get("host")) return page(response, 403, "Refused", "<h1>Refused</h1>");
    const params = fieldsOf(request.body);
    if (!validSig(params, request.body.exp, request.body.sig)) return page(response, 400, "Expired", "<h1>Expired</h1><p>The request is too old or was changed. Start again from the app.</p>");
    const check = await checkAuthorizeRequest(params, request);
    if (check.fatal) return page(response, 400, "Cannot connect", `<h1>Cannot connect</h1><p>${esc(check.fatal)}</p>`);
    const iss = baseUrl(request);
    if (check.redirectError) return sendToClient(response, params, { error: check.redirectError.error, iss });
    if (request.body.decision !== "allow") return sendToClient(response, params, { error: "access_denied", iss });
    let level = request.body.level === "actions" ? "actions" : "read";
    if (level === "actions" && !((await getWriteSettings()).enabled && config.actionsEnabled)) level = "read";
    const code = newSecret("csmc_");
    codes.set(hex(code), { clientId: check.client.id, redirectUri: params.redirect_uri, challenge: params.code_challenge, level, exp: Date.now() + CODE_MS });
    for (const [key, value] of codes) if (value.exp < Date.now()) codes.delete(key);
    return sendToClient(response, params, { code, iss });
  } catch (error) {
    console.error(`OAuth consent failed: ${error.message}`);
    return page(response, 500, "Error", "<h1>Something went wrong</h1>");
  }
});

// ---- token endpoint ---------------------------------------------------------

function issue(grant) {
  const access = newSecret("csmo_");
  rememberAccessToken(access, grant.id, Date.now() + ACCESS_SECONDS * 1000);
  return access;
}

function tokenAnswer(response, grant, refresh) {
  response.set({ "Cache-Control": "no-store", Pragma: "no-cache" });
  response.json({ access_token: issue(grant), token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: SCOPE });
}

function pkceOk(verifier, challenge) {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(String(verifier || ""))) return false;
  const expected = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const given = Buffer.from(String(challenge));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

oauthRouter.post("/oauth/token", express.urlencoded({ extended: false, limit: "10kb" }), async (request, response) => {
  try {
    if (!oauthOn() || !(await isMcpEnabled())) return jsonError(response, 404, "invalid_request", "OAuth is not available");
    const body = request.body || {};
    const state = await getOAuthState();
    const client = state.clients.find((item) => item.id === body.client_id);
    if (!client) return jsonError(response, 401, "invalid_client", "Unknown client");

    if (body.grant_type === "authorization_code") {
      const key = hex(body.code || "");
      const entry = codes.get(key);
      codes.delete(key);
      if (!entry || entry.exp < Date.now() || entry.clientId !== client.id || entry.redirectUri !== body.redirect_uri || !pkceOk(body.code_verifier, entry.challenge)) {
        return jsonError(response, 400, "invalid_grant", "Code invalid, expired or already used");
      }
      // Connecting the same app again replaces its earlier approval.
      for (const old of state.grants.filter((item) => item.clientId === client.id)) forgetGrantAccessTokens(old.id);
      state.grants = state.grants.filter((item) => item.clientId !== client.id);
      if (state.grants.length >= MAX_GRANTS) return jsonError(response, 400, "invalid_grant", "Too many connected apps. Revoke one in Settings > AI access.");
      const refresh = newSecret("csmr_");
      const now = new Date().toISOString();
      const grant = { id: randomUUID(), name: `${client.name} (OAuth)`, level: entry.level, clientId: client.id, refreshHash: hex(refresh), prevRefreshHash: "", refreshExpires: Date.now() + REFRESH_MS, createdAt: now, lastUsedAt: "" };
      state.grants.push(grant);
      await saveMcpState();
      return tokenAnswer(response, grant, refresh);
    }

    if (body.grant_type === "refresh_token") {
      const hash = hex(body.refresh_token || "");
      const grant = state.grants.find((item) => item.clientId === client.id && (item.refreshHash === hash || item.prevRefreshHash === hash));
      if (!grant) return jsonError(response, 400, "invalid_grant", "Refresh token invalid");
      if (grant.prevRefreshHash === hash) {
        // An already used refresh token came back: someone else may hold a copy. End the approval.
        state.grants = state.grants.filter((item) => item.id !== grant.id);
        forgetGrantAccessTokens(grant.id);
        await saveMcpState();
        return jsonError(response, 400, "invalid_grant", "Refresh token was already used. Connect the app again.");
      }
      if (grant.refreshExpires < Date.now()) return jsonError(response, 400, "invalid_grant", "Refresh token expired");
      const refresh = newSecret("csmr_");
      grant.prevRefreshHash = grant.refreshHash;
      grant.refreshHash = hex(refresh);
      grant.refreshExpires = Date.now() + REFRESH_MS;
      await saveMcpState();
      return tokenAnswer(response, grant, refresh);
    }
    return jsonError(response, 400, "unsupported_grant_type", "Use authorization_code or refresh_token");
  } catch (error) {
    console.error(`OAuth token failed: ${error.message}`);
    return jsonError(response, 500, "server_error", "Token request failed");
  }
});
