import express from "express";
import { isAuthEnabled } from "./auth.js";
import { config } from "./config.js";
import { listPasskeys, removePasskeysOf } from "./passkeys.js";
import { BUILTIN_ID, MAX_USERS, MIN_PASSWORD_LENGTH, ROLES, createUser, findUserById, listUsers, removeUser, setTotpRecord, updateUser } from "./users.js";
import { oidcEnabled } from "./oidc.js";
import { removeTotp, totpEnabled } from "./totp.js";

// Settings > Users (admins only, enforced in server/auth.js).
export const usersRouter = express.Router();
const json = express.json({ limit: "4kb" });

function guard(request) {
  if (request.get("x-crowdsec-map-action") !== "1") throw Object.assign(new Error("Missing action header"), { status: 403 });
  if (!isAuthEnabled()) throw Object.assign(new Error("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first. Users need a login."), { status: 400 });
}

function route(handler) {
  return async (request, response) => {
    try {
      await handler(request, response);
    } catch (error) {
      const status = error.status || 500;
      if (status === 500) console.error(`User request failed: ${error.message}`);
      response.status(status).json({ error: status === 500 ? "User request failed" : error.message });
    }
  };
}

usersRouter.get("/api/users", route(async (_request, response) => {
  const users = await listUsers();
  const passkeys = await listPasskeys();
  const countFor = async (id) => (await listPasskeys(id)).length;
  const withCounts = [];
  for (const user of users) withCounts.push({ ...user, passkeys: await countFor(user.id) });
  response.json({
    roles: ROLES,
    maxUsers: MAX_USERS,
    minPasswordLength: MIN_PASSWORD_LENGTH,
    scope: config.authScope,
    sso: oidcEnabled(),
    // The login from the env file: always an admin, cannot be changed here.
    builtin: { id: BUILTIN_ID, name: config.authUser || "token", role: "admin", builtin: true, passkeys: await countFor(BUILTIN_ID), totp: totpEnabled(BUILTIN_ID), passwordLogin: Boolean(config.authUser && config.authPassword), tokenLogin: Boolean(config.authToken) },
    users: withCounts,
    totalPasskeys: passkeys.length
  });
}));

usersRouter.post("/api/users", json, route(async (request, response) => {
  guard(request);
  const user = await createUser(request.body || {});
  console.log(`User "${user.name}" (${user.role}) created by ${request.user?.name || "admin"}`);
  response.status(201).json({ ok: true, user });
}));

usersRouter.post("/api/users/:id", json, route(async (request, response) => {
  guard(request);
  const body = request.body || {};
  const user = await updateUser(request.params.id, { role: body.role, password: body.password });
  console.log(`User "${user.name}" changed by ${request.user?.name || "admin"}${body.role ? ` (role ${user.role})` : ""}${body.password ? " (new password)" : ""}`);
  response.json({ ok: true, user });
}));

// An admin switches off two-factor of an account whose phone and recovery codes are lost.
usersRouter.delete("/api/users/:id/totp", route(async (request, response) => {
  guard(request);
  const { id } = request.params;
  if (id !== BUILTIN_ID && !findUserById(id)) throw Object.assign(new Error("User not found"), { status: 404 });
  await removeTotp(id);
  await setTotpRecord(id, null, { endSessions: true });
  console.log(`Two-factor of ${id === BUILTIN_ID ? "the built-in login" : `user ${id}`} reset by ${request.user?.name || "admin"}`);
  response.json({ ok: true });
}));

usersRouter.delete("/api/users/:id", route(async (request, response) => {
  guard(request);
  await removeUser(request.params.id);
  await removePasskeysOf(request.params.id);
  console.log(`User ${request.params.id} deleted by ${request.user?.name || "admin"}`);
  response.json({ ok: true });
}));
