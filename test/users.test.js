import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { authMiddleware, requiredRole, resetFailuresForTests } from "../server/auth.js";
import { config } from "../server/config.js";
import { SESSION_COOKIE, createSessionToken, initPasskeys } from "../server/passkeys.js";
import { createUser, loadUsers, removeUser, updateUser, verifyPassword } from "../server/users.js";

config.usersFile = path.join(await mkdtemp(path.join(os.tmpdir(), "csm-users-")), "users.json");
config.passkeyFile = path.join(await mkdtemp(path.join(os.tmpdir(), "csm-pk-")), "passkeys.json");
await initPasskeys();
await loadUsers();

const settings = { authToken: "", authUser: "admin", authPassword: "pw-of-admin", authScope: "actions" };
const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

function run(options, { path: urlPath = "/api/attacks", method = "GET", headers = {} } = {}) {
  return new Promise((resolve) => {
    const sent = { headers: {} };
    const request = { path: urlPath, method, ip: "10.0.0.1", get: (name) => headers[name.toLowerCase()] };
    const response = {
      set: (name, value) => { sent.headers[name] = value; },
      status(code) { sent.status = code; return this; },
      json(body) { sent.body = body; resolve({ passed: false, ...sent, request }); return this; }
    };
    authMiddleware(options)(request, response, () => resolve({ passed: true, ...sent, request }));
  });
}

test("each request is mapped to the role it needs", () => {
  assert.equal(requiredRole("GET", "/api/attacks"), "viewer");
  assert.equal(requiredRole("GET", "/api/users"), "admin");
  assert.equal(requiredRole("POST", "/api/actions/ban"), "operator");
  assert.equal(requiredRole("POST", "/api/actions/delete-decision"), "operator");
  assert.equal(requiredRole("POST", "/api/actions/allowlist-remove"), "operator");
  assert.equal(requiredRole("POST", "/api/actions/delete-network"), "operator");
  assert.equal(requiredRole("POST", "/api/actions/bouncer-cleanup"), "admin");
  assert.equal(requiredRole("POST", "/api/actions/scenario-simulation"), "admin");
  assert.equal(requiredRole("POST", "/api/system/update"), "admin");
  assert.equal(requiredRole("POST", "/api/settings/notify"), "admin");
  assert.equal(requiredRole("POST", "/api/mcp/tokens"), "admin");
  assert.equal(requiredRole("DELETE", "/api/mcp/tokens/abc"), "admin");
  assert.equal(requiredRole("POST", "/api/backup/import"), "admin");
  assert.equal(requiredRole("POST", "/api/users"), "admin");
  assert.equal(requiredRole("POST", "/api/auth/password"), "viewer");
  assert.equal(requiredRole("DELETE", "/api/auth/passkey/x"), "viewer");
  // Unknown changes default to the strictest role.
  assert.equal(requiredRole("POST", "/api/something/new"), "admin");
});

test("users get a scrypt hash, unique names and a password of at least 10 characters", async () => {
  const viewer = await createUser({ name: "Vera", password: "long-enough-pw", role: "viewer" }, settings);
  assert.equal(viewer.role, "viewer");
  assert.equal("passwordHash" in viewer, false);
  await assert.rejects(createUser({ name: "vera", password: "long-enough-pw", role: "viewer" }, settings), /already taken/);
  await assert.rejects(createUser({ name: "Admin", password: "long-enough-pw", role: "viewer" }, settings), /already taken/);
  await assert.rejects(createUser({ name: "x", password: "short", role: "viewer" }, settings), /at least 10/);
  await assert.rejects(createUser({ name: "bad name!", password: "long-enough-pw", role: "viewer" }, settings), /User name/);
  await assert.rejects(createUser({ name: "y", password: "long-enough-pw", role: "boss" }, settings), /role/);
  const { users } = await loadUsers();
  assert.match(users[0].passwordHash, /^scrypt\$/);
  assert.equal(await verifyPassword("long-enough-pw", users[0].passwordHash), true);
  assert.equal(await verifyPassword("wrong", users[0].passwordHash), false);
  await removeUser(viewer.id);
});

test("viewer reads, operator bans, admin changes settings, built-in login is admin", async () => {
  resetFailuresForTests();
  await createUser({ name: "vera", password: "viewer-password", role: "viewer" }, settings);
  await createUser({ name: "olaf", password: "operator-password", role: "operator" }, settings);
  await createUser({ name: "anna", password: "admin-password-1", role: "admin" }, settings);
  const as = (name, password) => ({ headers: { authorization: basic(name, password) } });

  assert.equal((await run(settings, { path: "/api/attacks", ...as("vera", "viewer-password") })).passed, true);
  const denied = await run(settings, { path: "/api/actions/ban", method: "POST", ...as("vera", "viewer-password") });
  assert.equal(denied.passed, false);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.needs, "operator");
  assert.equal((await run(settings, { path: "/api/actions/ban", method: "POST", ...as("olaf", "operator-password") })).passed, true);
  assert.equal((await run(settings, { path: "/api/settings/notify", method: "POST", ...as("olaf", "operator-password") })).status, 403);
  assert.equal((await run(settings, { path: "/api/settings/notify", method: "POST", ...as("anna", "admin-password-1") })).passed, true);
  assert.equal((await run(settings, { path: "/api/users", ...as("anna", "admin-password-1") })).passed, true);
  assert.equal((await run(settings, { path: "/api/users", ...as("vera", "viewer-password") })).status, 403);
  const builtin = await run(settings, { path: "/api/users", ...as("admin", "pw-of-admin") });
  assert.equal(builtin.passed, true);
  assert.equal(builtin.request.user.role, "admin");
  assert.equal(builtin.request.user.builtin, true);
});

test("a changed role applies at once, a new password ends the old session, deleting ends all", async () => {
  resetFailuresForTests();
  const user = await createUser({ name: "rita", password: "first-password", role: "operator" }, settings);
  const token = await createSessionToken(Date.now(), { id: user.id, version: 0 });
  const withCookie = { headers: { cookie: `${SESSION_COOKIE}=${token.value}` } };
  assert.equal((await run(settings, { path: "/api/actions/ban", method: "POST", ...withCookie })).passed, true);
  await updateUser(user.id, { role: "viewer" });
  assert.equal((await run(settings, { path: "/api/actions/ban", method: "POST", ...withCookie })).status, 403);
  await updateUser(user.id, { password: "second-password" });
  assert.equal((await run(settings, { path: "/api/actions/ban", method: "POST", ...withCookie })).status, 401);
  await removeUser(user.id);
  assert.equal((await run(settings, { path: "/api/attacks", ...withCookie })).passed, true);
  assert.equal((await run({ ...settings, authScope: "all" }, { path: "/api/attacks", ...withCookie })).status, 401);
});

test("a wrong password is rejected and repeated failures lock the address", async () => {
  resetFailuresForTests();
  await createUser({ name: "lena", password: "lena-password-1", role: "viewer" }, settings).catch(() => {});
  const all = { ...settings, authScope: "all" };
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await run(all, { headers: { authorization: basic("lena", "nope") } })).status, 401);
  }
  // Locked: even the right password is refused for a while.
  assert.equal((await run(all, { headers: { authorization: basic("lena", "lena-password-1") } })).status, 401);
  resetFailuresForTests();
  assert.equal((await run(all, { headers: { authorization: basic("lena", "lena-password-1") } })).passed, true);
});

test("under AUTH_SCOPE=actions anonymous visitors still read and a login form needs no login", async () => {
  resetFailuresForTests();
  assert.equal((await run(settings, { path: "/api/attacks" })).passed, true);
  assert.equal((await run(settings, { path: "/api/users" })).status, 401);
  assert.equal((await run(settings, { path: "/api/actions/ban", method: "POST" })).status, 401);
  assert.equal((await run(settings, { path: "/api/auth/login", method: "POST" })).passed, true);
});

test("unknown names go through the same password check as known ones", async () => {
  resetFailuresForTests();
  const all = { ...settings, authScope: "all" };
  const ghost = await run(all, { headers: { authorization: basic("nobody", "whatever-password") } });
  assert.equal(ghost.status, 401);
  assert.match(ghost.headers["WWW-Authenticate"], /^Basic/);
  const long = await run(all, { headers: { authorization: basic("lena", "x".repeat(5000)) } });
  assert.equal(long.status, 401);
});
