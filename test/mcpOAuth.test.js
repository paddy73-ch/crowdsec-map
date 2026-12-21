import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import express from "express";
import { authMiddleware } from "../server/auth.js";
import { config } from "../server/config.js";
import { isAllowedRedirect, oauthRouter } from "../server/mcpOAuth.js";
import { mcpRouter } from "../server/mcpRoutes.js";
import { listTokens, resetMcpState, revokeToken, setMcpEnabled, verifyToken } from "../server/mcpStore.js";

async function start() {
  const dir = await mkdtemp(path.join(tmpdir(), "oauth-"));
  Object.assign(config, { mcpFile: path.join(dir, "mcp.json"), mcpAuditFile: path.join(dir, "a.jsonl"), authUser: "u", authPassword: "p", authToken: "", authScope: "all", mcpOauth: true, demoMode: false, appUrl: "" });
  resetMcpState();
  await setMcpEnabled(true);
  const app = express();
  app.use(authMiddleware());
  app.use(oauthRouter);
  app.use(mcpRouter);
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

const basic = { Authorization: `Basic ${Buffer.from("u:p").toString("base64")}` };
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

async function register(base, redirect = REDIRECT) {
  return fetch(`${base}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: [redirect] }) });
}

function pkce() {
  const verifier = randomBytes(40).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

async function authorize(base, clientId, challenge, decision = "allow", level = "read") {
  const query = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, state: "xyz", code_challenge: challenge, code_challenge_method: "S256" });
  const form = await fetch(`${base}/oauth/authorize?${query}`, { headers: basic });
  const html = await form.text();
  const field = (name) => html.match(new RegExp(`name="${name}" value="([^"]*)"`))?.[1];
  const body = new URLSearchParams({ decision, level });
  for (const name of ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "resource", "scope", "exp", "sig"]) body.set(name, (field(name) ?? "").replaceAll("&amp;", "&"));
  return fetch(`${base}/oauth/authorize`, { method: "POST", headers: { ...basic, "content-type": "application/x-www-form-urlencoded" }, body, redirect: "manual" });
}

const token = (base, params) => fetch(`${base}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params) });

test("redirect addresses: Claude and loopback only", () => {
  assert.equal(isAllowedRedirect(REDIRECT), true);
  assert.equal(isAllowedRedirect("http://127.0.0.1:8123/cb"), true);
  assert.equal(isAllowedRedirect("https://evil.example/cb"), false);
  assert.equal(isAllowedRedirect("http://claude.ai/api/mcp/auth_callback"), false);
  assert.equal(isAllowedRedirect("not a url"), false);
});

test("full flow: metadata, registration, consent, token, refresh rotation, revoke", async () => {
  const { server, base } = await start();
  try {
    const meta = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
    assert.equal(meta.token_endpoint, `${base}/oauth/token`);
    assert.deepEqual(meta.code_challenge_methods_supported, ["S256"]);
    const unauth = await fetch(`${base}/mcp`, { method: "POST" });
    assert.equal(unauth.status, 401);
    assert.match(unauth.headers.get("www-authenticate"), /resource_metadata=".*oauth-protected-resource"/);

    const client = await (await register(base)).json();
    assert.equal((await register(base, "https://evil.example/cb")).status, 400);
    const { verifier, challenge } = pkce();

    assert.equal((await fetch(`${base}/oauth/authorize?client_id=${client.client_id}`)).status, 401);
    const denied = await authorize(base, client.client_id, challenge, "deny");
    assert.match(denied.headers.get("location"), /error=access_denied/);

    const allowed = await authorize(base, client.client_id, challenge);
    const location = new URL(allowed.headers.get("location"));
    assert.equal(location.searchParams.get("state"), "xyz");
    const code = location.searchParams.get("code");

    const wrong = await token(base, { grant_type: "authorization_code", client_id: client.client_id, code, redirect_uri: REDIRECT, code_verifier: pkce().verifier });
    assert.equal(wrong.status, 400);
    // The code is single use, even after a failed attempt.
    assert.equal((await token(base, { grant_type: "authorization_code", client_id: client.client_id, code, redirect_uri: REDIRECT, code_verifier: verifier })).status, 400);

    const second = new URL((await authorize(base, client.client_id, challenge)).headers.get("location")).searchParams.get("code");
    const issued = await (await token(base, { grant_type: "authorization_code", client_id: client.client_id, code: second, redirect_uri: REDIRECT, code_verifier: verifier })).json();
    assert.match(issued.access_token, /^csmo_/);
    const info = await verifyToken(issued.access_token);
    assert.equal(info.level, "read");
    const rpc = await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${issued.access_token}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) });
    assert.equal(rpc.status, 200);

    const refreshed = await (await token(base, { grant_type: "refresh_token", client_id: client.client_id, refresh_token: issued.refresh_token })).json();
    assert.notEqual(refreshed.refresh_token, issued.refresh_token);
    // Reusing the old refresh token ends the approval.
    assert.equal((await token(base, { grant_type: "refresh_token", client_id: client.client_id, refresh_token: issued.refresh_token })).status, 400);
    assert.equal((await token(base, { grant_type: "refresh_token", client_id: client.client_id, refresh_token: refreshed.refresh_token })).status, 400);
    assert.equal(await verifyToken(refreshed.access_token), null);
  } finally {
    server.close();
  }
});

test("revoking a connected app stops its access token; actions level needs the switches", async () => {
  const { server, base } = await start();
  try {
    const client = await (await register(base)).json();
    const { verifier, challenge } = pkce();
    const code = new URL((await authorize(base, client.client_id, challenge, "allow", "actions")).headers.get("location")).searchParams.get("code");
    const issued = await (await token(base, { grant_type: "authorization_code", client_id: client.client_id, code, redirect_uri: REDIRECT, code_verifier: verifier })).json();
    assert.equal((await verifyToken(issued.access_token)).level, "read");
    const [grant] = await listTokens();
    assert.equal(grant.oauth, true);
    assert.equal(Object.hasOwn(grant, "refreshHash"), false);
    await revokeToken(grant.id);
    assert.equal(await verifyToken(issued.access_token), null);
  } finally {
    server.close();
  }
});

test("OAuth is off without a login or with MCP_OAUTH=false", async () => {
  const { server, base } = await start();
  try {
    config.mcpOauth = false;
    assert.equal((await fetch(`${base}/.well-known/oauth-authorization-server`)).status, 404);
    assert.equal((await register(base)).status, 404);
    config.mcpOauth = true;
    config.authUser = "";
    config.authPassword = "";
    assert.equal((await register(base)).status, 404);
  } finally {
    server.close();
  }
});
