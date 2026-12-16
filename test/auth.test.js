import assert from "node:assert/strict";
import { test } from "node:test";
import { authMiddleware, isAuthEnabled, isAuthorized } from "../server/auth.js";

const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
const both = { authToken: "s3cret-token", authUser: "admin", authPassword: "pa:ss" };

test("auth is off unless a token or a complete user/password pair is set", () => {
  assert.equal(isAuthEnabled({ authToken: "", authUser: "", authPassword: "" }), false);
  assert.equal(isAuthEnabled({ authToken: "", authUser: "admin", authPassword: "" }), false);
  assert.equal(isAuthEnabled({ authToken: "t", authUser: "", authPassword: "" }), true);
  assert.equal(isAuthEnabled({ authToken: "", authUser: "a", authPassword: "b" }), true);
});

test("bearer token and X-Auth-Token are accepted, wrong ones are not", () => {
  assert.equal(isAuthorized("Bearer s3cret-token", "", both), true);
  assert.equal(isAuthorized("bearer s3cret-token", "", both), true);
  assert.equal(isAuthorized("", "s3cret-token", both), true);
  assert.equal(isAuthorized("Bearer wrong", "", both), false);
  assert.equal(isAuthorized("", "wrong", both), false);
  assert.equal(isAuthorized("", "", both), false);
});

test("basic auth accepts passwords containing a colon", () => {
  assert.equal(isAuthorized(basic("admin", "pa:ss"), "", both), true);
  assert.equal(isAuthorized(basic("admin", "pa"), "", both), false);
  assert.equal(isAuthorized(basic("root", "pa:ss"), "", both), false);
  assert.equal(isAuthorized("Basic !!!", "", both), false);
});

test("a token-only setup does not accept basic auth and vice versa", () => {
  assert.equal(isAuthorized(basic("admin", "x"), "", { authToken: "t", authUser: "", authPassword: "" }), false);
  assert.equal(isAuthorized("Bearer t", "", { authToken: "", authUser: "a", authPassword: "b" }), false);
});

function run(settings, { path = "/api/attacks", method = "GET", headers = {} } = {}) {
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

test("middleware lets everything through when auth is disabled", () => {
  assert.equal(run({ authToken: "", authUser: "", authPassword: "" }).passed, true);
});

test("middleware answers 401 with a Basic challenge when Basic Auth is configured", () => {
  const result = run(both);
  assert.equal(result.passed, false);
  assert.equal(result.status, 401);
  assert.match(result.headers["WWW-Authenticate"], /^Basic realm=/);
});

test("middleware sends no Basic challenge for token-only setups", () => {
  const result = run({ authToken: "t", authUser: "", authPassword: "" });
  assert.equal(result.status, 401);
  assert.equal(result.headers["WWW-Authenticate"], undefined);
});

test("middleware passes valid logins and leaves only the health probe open", () => {
  assert.equal(run(both, { headers: { authorization: "Bearer s3cret-token" } }).passed, true);
  assert.equal(run(both, { path: "/api/health" }).passed, true);
  assert.equal(run(both, { path: "/api/health", method: "POST" }).passed, false);
  assert.equal(run(both, { path: "/" }).passed, false);
  assert.equal(run(both, { path: "/api/actions/delete-decision", method: "POST" }).passed, false);
});

test("AUTH_SCOPE=actions keeps reading open and protects every change", () => {
  const scoped = { ...both, authScope: "actions" };
  assert.equal(run(scoped, { path: "/api/attacks" }).passed, true);
  assert.equal(run(scoped, { path: "/api/attacks", method: "HEAD" }).passed, true);
  const denied = run(scoped, { path: "/api/actions/delete-decision", method: "POST" });
  assert.equal(denied.passed, false);
  assert.equal(denied.status, 401);
  assert.match(denied.headers["WWW-Authenticate"], /^Basic realm=/);
  assert.equal(run(scoped, { path: "/api/system/update", method: "POST" }).passed, false);
  assert.equal(run(scoped, { path: "/api/actions/allowlist", method: "POST", headers: { authorization: basic("admin", "pa:ss") } }).passed, true);
  assert.equal(run({ ...both, authScope: "all" }, { path: "/api/attacks" }).passed, false);
});

test("AUTH_SCOPE=actions does nothing while auth is disabled", () => {
  assert.equal(run({ authToken: "", authUser: "", authPassword: "", authScope: "actions" }, { method: "POST" }).passed, true);
});
