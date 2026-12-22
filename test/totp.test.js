import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import express from "express";
import { authMiddleware, resetFailuresForTests } from "../server/auth.js";
import { authRouter } from "../server/authRoutes.js";
import { config } from "../server/config.js";
import { initPasskeys } from "../server/passkeys.js";
import { base32Decode, base32Encode, codeForStep, matchCode, otpauthUri, qrSvg, resetTotpGuardForTests, stepAt } from "../server/totp.js";
import { createUser, loadUsers } from "../server/users.js";
import { usersRouter } from "../server/usersRoutes.js";

config.usersFile = path.join(await mkdtemp(path.join(os.tmpdir(), "csm-totp-")), "users.json");
config.passkeyFile = path.join(await mkdtemp(path.join(os.tmpdir(), "csm-totp-pk-")), "passkeys.json");
Object.assign(config, { authUser: "admin", authPassword: "pw-of-admin", authToken: "tok-123", authScope: "actions" });
await initPasskeys();
await loadUsers();
await createUser({ name: "vera", password: "vera-password-1", role: "operator" });

const app = express();
app.use(authMiddleware(config));
app.use(authRouter);
app.use(usersRouter);
app.get("/api/attacks", (_request, response) => response.json({ ok: true }));
app.post("/api/actions/ban", (_request, response) => response.json({ banned: true }));
const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

const ACTION = { "Content-Type": "application/json", "X-CrowdSec-Map-Action": "1" };
async function call(pathname, { method = "POST", body, cookie, headers = {} } = {}) {
  const response = await fetch(base + pathname, { method, headers: { ...ACTION, ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const setCookie = response.headers.get("set-cookie");
  return { status: response.status, body: await response.json().catch(() => ({})), cookie: setCookie ? setCookie.split(";")[0] : null, headers: response.headers };
}
const login = (username, password, code) => call("/api/auth/login", { body: { username, password, code } });
const basic = (user, password) => ({ Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` });

test("codes match the RFC 6238 test vectors and base32 round-trips", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  assert.equal(secret, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  assert.equal(base32Decode(secret).toString(), "12345678901234567890");
  // RFC 6238 appendix B (SHA-1): the 8-digit values end in the 6-digit codes below.
  assert.equal(codeForStep(secret, Math.floor(59 / 30)), "287082");
  assert.equal(codeForStep(secret, Math.floor(1111111109 / 30)), "081804");
  assert.equal(codeForStep(secret, Math.floor(20000000000 / 30)), "353130");
});

test("a code is accepted in its window, once, and not from the far past", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  const now = 1_700_000_000_000;
  const step = stepAt(now);
  assert.equal(matchCode(secret, codeForStep(secret, step), 0, now), step);
  assert.equal(matchCode(secret, codeForStep(secret, step - 1), 0, now), step - 1);
  assert.equal(matchCode(secret, codeForStep(secret, step + 1), 0, now), step + 1);
  assert.equal(matchCode(secret, codeForStep(secret, step - 2), 0, now), null);
  assert.equal(matchCode(secret, codeForStep(secret, step), step, now), null, "same step is a replay");
  assert.equal(matchCode(secret, " " + codeForStep(secret, step).slice(0, 3) + " " + codeForStep(secret, step).slice(3), 0, now), step, "spaces are fine");
  assert.equal(matchCode(secret, "abcdef", 0, now), null);
  assert.equal(matchCode(secret, "12345", 0, now), null);
});

test("the QR code is drawn locally and carries the otpauth address", () => {
  const uri = otpauthUri("ABCDEFGH", "Max Muster");
  assert.match(uri, /^otpauth:\/\/totp\/CrowdSec%20Map:Max%20Muster\?secret=ABCDEFGH&issuer=CrowdSec%20Map&algorithm=SHA1&digits=6&period=30$/);
  assert.match(qrSvg(uri), /^<svg[\s\S]*<\/svg>$/);
});

async function turnOn(name, password) {
  const signedIn = await login(name, password);
  assert.equal(signedIn.status, 200);
  const cookie = signedIn.cookie;
  const wrong = await call("/api/auth/totp/setup", { cookie, body: { password: "nope" } });
  assert.equal(wrong.status, 403);
  const setup = await call("/api/auth/totp/setup", { cookie, body: { password } });
  assert.equal(setup.status, 200);
  assert.match(setup.body.secret, /^[A-Z2-7]{32}$/);
  assert.match(setup.body.qr, /<svg/);
  const badCode = await call("/api/auth/totp/enable", { cookie, body: { code: "000000" } });
  assert.equal(badCode.status === 403 || badCode.status === 400, true);
  const secret = setup.body.secret;
  const enabled = await call("/api/auth/totp/enable", { cookie, body: { code: codeForStep(secret, stepAt()) } });
  assert.equal(enabled.status, 200);
  assert.equal(enabled.body.recoveryCodes.length, 10);
  assert.match(enabled.body.recoveryCodes[0], /^[a-z2-9]{5}-[a-z2-9]{5}$/);
  return { secret, cookie: enabled.cookie, recoveryCodes: enabled.body.recoveryCodes, oldCookie: cookie };
}

// The step after the one used for set-up (still inside the accepted window).
const nextCode = (secret) => codeForStep(secret, stepAt() + 1);

test("with two-factor on, the login form needs the code and a code works only once", async () => {
  resetFailuresForTests();
  resetTotpGuardForTests();
  const mine = await turnOn("vera", "vera-password-1");
  // The session that turned it on goes on working, an older one ends.
  assert.equal((await call("/api/auth/status", { method: "GET", cookie: mine.cookie })).body.user.name, "vera");
  assert.equal((await call("/api/auth/status", { method: "GET", cookie: mine.oldCookie })).body.user, null);

  const noCode = await login("vera", "vera-password-1");
  assert.equal(noCode.status, 401);
  assert.equal(noCode.body.totpRequired, true);
  assert.equal(noCode.cookie, null);
  const wrongPassword = await login("vera", "wrong-password-x", "123456");
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.body.totpRequired, undefined, "the code step is not revealed before the password is right");

  const code = nextCode(mine.secret);
  const ok = await login("vera", "vera-password-1", code);
  assert.equal(ok.status, 200);
  assert.ok(ok.cookie);
  const replay = await login("vera", "vera-password-1", code);
  assert.equal(replay.status, 401, "the same code cannot be used twice");
  assert.equal(replay.cookie, null);
});

test("Basic Auth, the token header apart, does not get past two-factor", async () => {
  resetFailuresForTests();
  const viaBasic = await call("/api/actions/ban", { headers: basic("vera", "vera-password-1") });
  assert.equal(viaBasic.status, 401);
  const viaToken = await call("/api/actions/ban", { headers: { Authorization: "Bearer tok-123" } });
  assert.equal(viaToken.status, 200, "AUTH_TOKEN stays a separate key for scripts");
});

test("recovery codes work once and are counted", async () => {
  resetFailuresForTests();
  resetTotpGuardForTests();
  const admin = await turnOn("admin", "pw-of-admin");
  const [first, second] = admin.recoveryCodes;
  const used = await login("admin", "pw-of-admin", first.toUpperCase());
  assert.equal(used.status, 200);
  assert.equal(used.body.recoveryLeft, 9);
  assert.equal((await login("admin", "pw-of-admin", first)).status, 401);
  assert.equal((await login("admin", "pw-of-admin", second.replace("-", " "))).status, 200);
  // The built-in login's password prompt no longer opens the app either.
  assert.equal((await call("/api/actions/ban", { headers: basic("admin", "pw-of-admin") })).status, 401);
  const saved = JSON.parse(await readFile(config.usersFile, "utf8"));
  assert.equal(saved.builtin.totp.recovery.length, 8);
  assert.equal(JSON.stringify(saved).includes(first), false, "recovery codes are stored hashed");
  assert.equal(saved.builtin.totp.secret, admin.secret);
});

test("five wrong codes lock the code step, even for a right code", async () => {
  resetFailuresForTests();
  resetTotpGuardForTests();
  await createUser({ name: "lena", password: "lena-password-1", role: "viewer" });
  const lena = await turnOn("lena", "lena-password-1");
  resetFailuresForTests();
  for (let index = 0; index < 5; index += 1) assert.equal((await login("lena", "lena-password-1", String(100000 + index))).status, 401);
  resetFailuresForTests();
  const locked = await login("lena", "lena-password-1", codeForStep(lena.secret, stepAt() + 1));
  assert.equal(locked.status, 429);
  assert.equal(locked.cookie, null);
});

test("turning off asks for password and code, and an admin can reset an account", async () => {
  resetFailuresForTests();
  resetTotpGuardForTests();
  await createUser({ name: "otto", password: "otto-password-1", role: "viewer" });
  const otto = await turnOn("otto", "otto-password-1");
  const noCode = await call("/api/auth/totp/disable", { cookie: otto.cookie, body: { password: "otto-password-1" } });
  assert.equal(noCode.status, 403);
  const reset = await call("/api/users/" + (await loadUsers()).users.find((user) => user.name === "otto").id + "/totp", { method: "DELETE", headers: { Authorization: "Bearer tok-123" } });
  assert.equal(reset.status, 200);
  assert.equal((await login("otto", "otto-password-1")).status, 200, "no code needed any more");
  assert.equal((await call("/api/auth/status", { method: "GET", cookie: otto.cookie })).body.user, null, "old sessions ended");
  // A viewer cannot reset anyone.
  const viewer = (await login("otto", "otto-password-1")).cookie;
  assert.equal((await call("/api/users/x/totp", { method: "DELETE", cookie: viewer })).status, 403);
});

test("two-factor is not offered with AUTH_SCOPE=all", async () => {
  resetFailuresForTests();
  config.authScope = "all";
  try {
    const status = await call("/api/auth/status", { method: "GET", headers: { Authorization: "Bearer tok-123" } });
    assert.equal(status.status, 200);
    const setup = await call("/api/auth/totp/setup", { headers: { Authorization: "Bearer tok-123" }, body: { password: "x" } });
    assert.equal(setup.status, 400);
  } finally {
    config.authScope = "actions";
  }
});
