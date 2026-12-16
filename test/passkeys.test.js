import assert from "node:assert/strict";
import { test } from "node:test";
import { authMiddleware } from "../server/auth.js";
import { SESSION_COOKIE, createSessionToken, initPasskeys, isValidSessionToken, readCookie, relyingParty, sessionCookieHeader } from "../server/passkeys.js";

await initPasskeys();

function run(settings, { path = "/api/actions/allowlist", method = "POST", headers = {} } = {}) {
  const sent = { headers: {} };
  const request = { path, method, get: (name) => headers[name.toLowerCase()] };
  const response = {
    set: (name, value) => { sent.headers[name] = value; },
    status(code) { sent.status = code; return this; },
    json(body) { sent.body = body; return this; }
  };
  let passed = false;
  authMiddleware(settings)(request, response, () => { passed = true; });
  return { passed, ...sent };
}

const settings = { authToken: "", authUser: "admin", authPassword: "pw", authScope: "actions" };

test("session tokens are signed, expire and reject tampering", async () => {
  const now = Date.now();
  const { value } = await createSessionToken(now);
  assert.equal(isValidSessionToken(value, now + 1000), true);
  assert.equal(isValidSessionToken(value, now + 13 * 60 * 60 * 1000), false);
  const [expires, mac] = value.split(".");
  assert.equal(isValidSessionToken(`${Number(expires) + 1}.${mac}`, now + 1000), false);
  assert.equal(isValidSessionToken("", now), false);
  assert.equal(isValidSessionToken("garbage", now), false);
});

test("cookie helpers parse and build the session cookie", () => {
  assert.equal(readCookie("a=1; csm_session=abc.def; b=2", SESSION_COOKIE), "abc.def");
  assert.equal(readCookie("a=1", SESSION_COOKIE), "");
  const header = sessionCookieHeader("v", 60, true);
  assert.match(header, /HttpOnly; SameSite=Strict; Max-Age=60; Secure$/);
});

test("a valid session cookie counts as login, a bad one does not", async () => {
  const { value } = await createSessionToken();
  const ok = run(settings, { headers: { cookie: `${SESSION_COOKIE}=${value}` } });
  assert.equal(ok.passed, true);
  const bad = run(settings, { headers: { cookie: `${SESSION_COOKIE}=1.x` } });
  assert.equal(bad.passed, false);
});

test("passkey login endpoints are reachable without a login, other posts are not", () => {
  assert.equal(run(settings, { path: "/api/auth/passkey/login/options" }).passed, true);
  assert.equal(run(settings, { path: "/api/auth/passkey/login/verify" }).passed, true);
  assert.equal(run(settings, { path: "/api/auth/passkey/register/options" }).passed, false);
  assert.equal(run(settings, { path: "/api/auth/passkey/login/options", method: "GET" }).passed, true);
});

test("relying party comes from the request unless configured", () => {
  const request = { protocol: "https", host: "crowdsec-map.example.ch", hostname: "crowdsec-map.example.ch" };
  assert.deepEqual(relyingParty(request), { origin: "https://crowdsec-map.example.ch", rpID: "crowdsec-map.example.ch" });
});
