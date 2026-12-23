import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";
import { groupsFrom, oidcEnabled, oidcProblems, redirectUrl, roleForGroups } from "../server/oidc.js";
import { initPasskeys } from "../server/passkeys.js";
import { createUser, endOidcSessions, findOidcUser, findUserByName, listUsers, loadUsers, sessionVersionOf, updateUser, upsertOidcUser } from "../server/users.js";

config.usersFile = path.join(await mkdtemp(path.join(os.tmpdir(), "csm-oidc-users-")), "users.json");
config.passkeyFile = path.join(await mkdtemp(path.join(os.tmpdir(), "csm-oidc-pk-")), "passkeys.json");
await initPasskeys();
await loadUsers();

const base = {
  oidcIssuer: "https://id.example.test", oidcClientId: "map", oidcClientSecret: "s3cret", oidcRedirectUrl: "", appUrl: "https://map.example.test",
  oidcAdminGroups: ["csm-admins"], oidcOperatorGroups: ["csm-ops"], oidcViewerGroups: ["csm-viewers"],
  authUser: "admin", authPassword: "pw", authToken: "", authScope: "actions"
};

test("single sign-on is off unless everything it needs is set", () => {
  assert.equal(oidcEnabled(base), true);
  assert.equal(oidcEnabled({ ...base, oidcIssuer: "" }), false);
  assert.deepEqual(oidcProblems({ ...base, oidcIssuer: "" }), []);
  assert.match(oidcProblems({ ...base, oidcClientSecret: "" }).join(), /OIDC_CLIENT_SECRET/);
  assert.match(oidcProblems({ ...base, oidcAdminGroups: [], oidcOperatorGroups: [], oidcViewerGroups: [] }).join(), /GROUPS/);
  assert.match(oidcProblems({ ...base, appUrl: "" }).join(), /APP_URL/);
  assert.match(oidcProblems({ ...base, authUser: "", authPassword: "" }).join(), /local login/);
  assert.match(oidcProblems({ ...base, authScope: "all" }).join(), /AUTH_SCOPE=actions/);
});

test("the return address comes from the settings, never from a request", () => {
  assert.equal(redirectUrl(base), "https://map.example.test/api/auth/oidc/callback");
  assert.equal(redirectUrl({ ...base, oidcRedirectUrl: "https://x.test/cb" }), "https://x.test/cb");
});

test("the highest matching group decides the role, no match means no entry", () => {
  assert.equal(roleForGroups(["csm-viewers", "csm-admins"], base), "admin");
  assert.equal(roleForGroups(["csm-viewers", "csm-ops"], base), "operator");
  assert.equal(roleForGroups(["csm-viewers"], base), "viewer");
  assert.equal(roleForGroups(["family", "CSM-ADMINS"], base), "");
  assert.equal(roleForGroups([], base), "");
});

test("groups are read from a list or a single string, nothing else", () => {
  assert.deepEqual(groupsFrom({ groups: ["a", "b", 3, null] }, "groups"), ["a", "b"]);
  assert.deepEqual(groupsFrom({ roles: "a" }, "roles"), ["a"]);
  assert.deepEqual(groupsFrom({ groups: { a: 1 } }, "groups"), []);
  assert.deepEqual(groupsFrom(undefined, "groups"), []);
});

test("an SSO account is found by issuer and subject, never by name, and is not a password login", async () => {
  await createUser({ name: "anna", password: "a-long-password", role: "operator" }, base);
  const sso = await upsertOidcUser({ issuer: "https://id.example.test", subject: "u-1", name: "anna", role: "admin" }, base);
  // Same name as the local user: it must not take it over.
  assert.equal(sso.name, "anna (SSO)");
  assert.equal(findUserByName("anna").oidc, undefined);
  assert.equal(findUserByName("anna (SSO)"), null);
  assert.equal(findOidcUser("https://id.example.test", "u-1").id, sso.id);
  assert.equal(findOidcUser("https://other.example.test", "u-1"), null);
  assert.equal(findOidcUser("https://id.example.test", "anna"), null);
  // Nor the built-in login.
  const clash = await upsertOidcUser({ issuer: "https://id.example.test", subject: "u-2", name: "Admin", role: "viewer" }, base);
  assert.equal(clash.name, "Admin (SSO)");
});

test("a changed role ends the open sessions, an unchanged one does not", async () => {
  const user = await upsertOidcUser({ issuer: "https://id.example.test", subject: "u-3", name: "carl", role: "viewer" }, base);
  const before = sessionVersionOf(user.id);
  await upsertOidcUser({ issuer: "https://id.example.test", subject: "u-3", name: "carl", role: "viewer" }, base);
  assert.equal(sessionVersionOf(user.id), before);
  await upsertOidcUser({ issuer: "https://id.example.test", subject: "u-3", name: "carl", role: "operator" }, base);
  assert.equal(sessionVersionOf(user.id), before + 1);
  await endOidcSessions("https://id.example.test", "u-3");
  assert.equal(sessionVersionOf(user.id), before + 2);
});

test("an SSO account has no password and no hand-set role", async () => {
  const user = await upsertOidcUser({ issuer: "https://id.example.test", subject: "u-4", name: "dora", role: "viewer" }, base);
  await assert.rejects(() => updateUser(user.id, { role: "admin" }), /provider/);
  await assert.rejects(() => updateUser(user.id, { password: "another-long-password" }), /provider/);
  const listed = (await listUsers()).find((item) => item.id === user.id);
  assert.equal(listed.sso, true);
  assert.equal("passwordHash" in listed, false);
});

test("odd names from the provider are cleaned up", async () => {
  const user = await upsertOidcUser({ issuer: "https://id.example.test", subject: "u-5", name: "  ev\u0000il\n  name ".padEnd(80, "x"), role: "viewer" }, base);
  assert.ok(user.name.length <= 40);
  assert.doesNotMatch(user.name, /\p{Cc}/u);
});

test("the diagnostic check reports off, missing pieces, a reachable and an unreachable provider", async () => {
  const { checkOidc } = await import("../server/oidc.js");
  assert.equal((await checkOidc({ ...base, oidcIssuer: "" })).status, "info");
  const missing = await checkOidc({ ...base, oidcClientSecret: "" });
  assert.equal(missing.status, "warn");
  assert.match(missing.detail, /OIDC_CLIENT_SECRET/);
  const ok = await checkOidc(base, async () => ({ serverMetadata: () => ({ code_challenge_methods_supported: ["S256"] }) }));
  assert.equal(ok.status, "ok");
  assert.match(ok.detail, /api\/auth\/oidc\/callback/);
  assert.doesNotMatch(ok.detail, /s3cret/);
  const noPkce = await checkOidc(base, async () => ({ serverMetadata: () => ({ code_challenge_methods_supported: ["plain"] }) }));
  assert.equal(noPkce.status, "warn");
  const down = await checkOidc(base, async () => { throw new Error("connect ECONNREFUSED"); });
  assert.equal(down.status, "fail");
});
