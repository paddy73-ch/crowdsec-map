import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import express from "express";
import { authMiddleware, isSensitiveRead, recordFailure, resetFailuresForTests } from "../server/auth.js";
import { DEFAULT_TRUSTED_PROXIES, parseTrustProxy } from "../server/config.js";
import { maskSecrets } from "../server/logMask.js";

const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
const scoped = { authUser: "admin", authPassword: "pa:ss", authToken: "", authScope: "actions" };

function run(settings, { path = "/api/attacks", method = "GET", headers = {}, ip = "203.0.113.5" } = {}) {
  const sent = {};
  const request = { path, method, ip, get: (name) => headers[name.toLowerCase()] };
  const response = {
    set() {},
    status(code) { sent.status = code; return this; },
    json(body) { sent.body = body; return this; }
  };
  let passed = false;
  authMiddleware(settings)(request, response, () => { passed = true; });
  return { passed, ...sent };
}

test("a locked address gets no access, not even with the right built-in password", () => {
  resetFailuresForTests();
  const good = { authorization: basic("admin", "pa:ss") };
  assert.equal(run(scoped, { path: "/api/actions/allowlist", method: "POST", headers: good }).passed, true);
  for (let i = 0; i < 10; i += 1) recordFailure("203.0.113.5", "admin");
  assert.equal(run(scoped, { path: "/api/actions/allowlist", method: "POST", headers: good }).passed, false);
  assert.equal(run(scoped, { path: "/api/actions/allowlist", method: "POST", headers: good }).status, 401);
  // Another address is not affected.
  assert.equal(run(scoped, { path: "/api/actions/allowlist", method: "POST", headers: good, ip: "198.51.100.7" }).passed, true);
  resetFailuresForTests();
});

test("with AUTH_SCOPE=actions logs, diagnostics and exports still need a login", () => {
  const good = { authorization: basic("admin", "pa:ss") };
  for (const path of ["/api/investigation/ip/1.2.3.4/log-lines", "/api/investigation/sources", "/api/investigation/ip/1.2.3.4", "/api/ip/1.2.3.4/why", "/api/system/diagnostics", "/api/export/decisions", "/api/honeypot", "/api/access-log/summary"]) {
    assert.equal(isSensitiveRead(path), true, path);
    const open = run(scoped, { path });
    assert.equal(open.passed, false, path);
    assert.equal(open.status, 401, path);
    assert.equal(run(scoped, { path, headers: good }).passed, true, path);
  }
  // The rest of the map stays open as before.
  for (const path of ["/api/attacks", "/api/decisions", "/api/history", "/api/protection", "/api/system/update-status", "/api/settings/notify"]) {
    assert.equal(isSensitiveRead(path), false, path);
    assert.equal(run(scoped, { path }).passed, true, path);
  }
});

test("TRUST_PROXY: default trusts private proxies only, false and lists are kept", () => {
  assert.equal(parseTrustProxy(undefined), DEFAULT_TRUSTED_PROXIES);
  assert.equal(parseTrustProxy(""), DEFAULT_TRUSTED_PROXIES);
  assert.equal(parseTrustProxy("true"), DEFAULT_TRUSTED_PROXIES);
  assert.equal(parseTrustProxy("1"), DEFAULT_TRUSTED_PROXIES);
  assert.equal(parseTrustProxy("false"), false);
  assert.equal(parseTrustProxy("0"), false);
  assert.equal(parseTrustProxy("172.18.0.2, 10.0.0.0/8"), "172.18.0.2, 10.0.0.0/8");
});

async function seenAddress(trustProxy, forwarded) {
  const app = express();
  app.set("trust proxy", trustProxy);
  app.get("/", (request, response) => response.json({ ip: request.ip }));
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  try {
    return await new Promise((resolve, reject) => {
      http.get({ host: "127.0.0.1", port: server.address().port, path: "/", headers: forwarded ? { "X-Forwarded-For": forwarded } : {} }, (response) => {
        let body = "";
        response.on("data", (chunk) => { body += chunk; });
        response.on("end", () => resolve(JSON.parse(body).ip));
      }).on("error", reject);
    });
  } finally {
    server.close();
  }
}

test("a forged X-Forwarded-For value does not count behind a proxy that appends the real address", async () => {
  // The visitor sent "1.1.1.1"; the proxy (loopback here) appended the visitor's real address.
  assert.equal(await seenAddress(parseTrustProxy("true"), "1.1.1.1, 203.0.113.9"), "203.0.113.9");
  assert.equal(await seenAddress(parseTrustProxy("true"), "203.0.113.9"), "203.0.113.9");
  // No proxy header: the address of the connection.
  assert.match(await seenAddress(parseTrustProxy("true"), ""), /127\.0\.0\.1/);
  // Not trusted at all: the header is ignored.
  assert.match(await seenAddress(parseTrustProxy("false"), "1.1.1.1"), /127\.0\.0\.1/);
});

test("a proxy outside the trusted list is not believed", async () => {
  assert.match(await seenAddress("10.0.0.0/8", "203.0.113.9"), /127\.0\.0\.1/);
});

test("maskSecrets hides webhook ids, tokens and credentials but keeps the rest", () => {
  assert.equal(maskSecrets('POST /api/webhook/AbCdEf123456_xyz HTTP/1.1" 200'), 'POST /api/webhook/*** HTTP/1.1" 200');
  assert.equal(maskSecrets("GET /message?token=Abc123&x=1 HTTP/1.1"), "GET /message?token=***&x=1 HTTP/1.1");
  assert.equal(maskSecrets("GET /a?api_key=zzz"), "GET /a?api_key=***");
  assert.equal(maskSecrets("Authorization: Bearer eyJhbGciOi.abc.def"), "Authorization: Bearer ***");
  assert.equal(maskSecrets('"authorization":"Basic dXNlcjpwYXNz"'), '"authorization":"Basic ***"');
  assert.equal(maskSecrets("POST /bot123456:ABC-def_ghi/sendMessage"), "POST /bot123456:***/sendMessage");
  assert.equal(maskSecrets("GET /cb?code=abc123&state=xyz HTTP/1.1"), "GET /cb?code=***&state=*** HTTP/1.1");
  assert.equal(maskSecrets("GET /r?reset_token=aaa&x=1"), "GET /r?reset_token=***&x=1");
  assert.equal(maskSecrets("GET /x?authSig=Zm9v&y=2"), "GET /x?authSig=***&y=2");
  assert.equal(maskSecrets("GET /share/AbCdEf1234567/photos"), "GET /share/***/photos");
  assert.equal(maskSecrets("GET /index.php/s/Xy12abCdEf34gh/download"), "GET /index.php/s/***/download");
  assert.equal(maskSecrets("POST /webhook-test/1234-abcd HTTP/1.1"), "POST /webhook-test/*** HTTP/1.1");
  assert.equal(maskSecrets("POST /webhook-waiting/ab12 HTTP/1.1"), "POST /webhook-waiting/*** HTTP/1.1");
  assert.equal(maskSecrets("GET /a%3Ftoken%3Dsecret%26x%3D1"), "GET /a%3Ftoken%3D***%26x%3D1");
  assert.equal(maskSecrets("GET /share%2FAbCdEf1234567 x"), "GET /share%2F*** x");
  const harmless = "GET /static/s/app.js?codec=h264&q=code&next=/home HTTP/1.1";
  assert.equal(maskSecrets(harmless), harmless);
  const plain = '203.0.113.5 - - [23/Dec/2026:10:00:00 +0000] "GET /index.html HTTP/1.1" 403 12';
  assert.equal(maskSecrets(plain), plain);
});
