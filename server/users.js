import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "./config.js";

// Several users with roles, next to the built-in login (AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN).
//   viewer   may look at everything
//   operator may also ban, unban and edit the allowlist
//   admin    may change settings, AI access, backups, users and update the app
// The built-in login from the env file is always an admin and cannot be removed
// here, so nobody can lock themselves out. Passwords are stored as scrypt
// hashes in USERS_FILE (default data/users.json). That file is not part of the backup.

export const ROLES = ["viewer", "operator", "admin"];
export const BUILTIN_ID = "env";
export const MAX_USERS = 50;
export const MIN_PASSWORD_LENGTH = 10;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const scryptAsync = promisify(scrypt);

let state = null;
// Set when the file exists but could not be read: saving then would overwrite users that are still in it.
let loadFailed = "";
let writeQueue = Promise.resolve();

export function roleRank(role) {
  return Math.max(0, ROLES.indexOf(role));
}

function userError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

export async function loadUsers(file = config.usersFile) {
  if (state) return state;
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    state = {
      // Two-factor data of the built-in login (the one from the env file); users carry theirs themselves.
      builtin: parsed.builtin && typeof parsed.builtin === "object" ? parsed.builtin : {},
      users: (Array.isArray(parsed.users) ? parsed.users : []).filter((user) => user && typeof user.id === "string" && typeof user.name === "string" && typeof user.passwordHash === "string" && ROLES.includes(user.role))
    };
  } catch (error) {
    state = { users: [], builtin: {} };
    if (error.code !== "ENOENT") {
      loadFailed = error.message;
      console.error(`Users file ${file} could not be read (${error.message}). Users cannot be changed until it is fixed; the built-in login still works.`);
    }
  }
  return state;
}

export function resetUserState() {
  state = null;
  loadFailed = "";
}

// A hash nobody knows the password of, checked for unknown user names so they take as long as known ones.
export const DUMMY_HASH = `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${randomBytes(16).toString("base64url")}$${randomBytes(SCRYPT.keylen).toString("base64url")}`;

function save(file = config.usersFile) {
  if (loadFailed) return Promise.reject(userError("The users file could not be read at startup, so it is not overwritten. Fix or remove it and restart.", 500));
  writeQueue = writeQueue.then(async () => {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    await writeFile(temp, JSON.stringify(state, null, 2), { mode: 0o600 });
    await rename(temp, file);
    await chmod(file, 0o600).catch(() => {});
  });
  return writeQueue;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(String(password), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64url")}$${Buffer.from(key).toString("base64url")}`;
}

export async function verifyPassword(password, stored) {
  const [kind, n, r, p, salt, hash] = String(stored).split("$");
  if (kind !== "scrypt" || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const key = Buffer.from(await scryptAsync(String(password), Buffer.from(salt, "base64url"), expected.length, { N: Number(n), r: Number(r), p: Number(p) }));
  return key.length === expected.length && timingSafeEqual(key, expected);
}

function checkPassword(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) throw userError(`The password needs at least ${MIN_PASSWORD_LENGTH} characters`);
  if (password.length > 200) throw userError("The password is too long");
}

function checkName(name) {
  const clean = String(name || "").trim();
  if (!/^[A-Za-z0-9._@-]{1,40}$/.test(clean)) throw userError("User name: 1 to 40 letters, digits or . _ @ -");
  return clean;
}

const publicUser = (user) => ({ id: user.id, name: user.name, role: user.role, createdAt: user.createdAt, totp: Boolean(user.totp?.secret) });

export async function listUsers() {
  return (await loadUsers()).users.map(publicUser);
}

// Synchronous lookups for the auth middleware (empty until the file has been loaded at startup).
export function findUserById(id) {
  return state?.users.find((user) => user.id === id) || null;
}

export function findUserByName(name) {
  const wanted = String(name || "").toLowerCase();
  return state?.users.find((user) => user.name.toLowerCase() === wanted) || null;
}

// Two-factor record (see server/totp.js) of a user or of the built-in login.
export function getTotpRecord(id) {
  if (!state) return null;
  return (id === BUILTIN_ID ? state.builtin?.totp : findUserById(id)?.totp) || null;
}

// Saves (or, with null, removes) the two-factor record. A change ends every other
// login session of a user, so a stolen session does not survive turning it on or off.
export async function setTotpRecord(id, record, { endSessions = false } = {}) {
  await loadUsers();
  if (id === BUILTIN_ID) {
    state.builtin ||= {};
    if (record) state.builtin.totp = record;
    else delete state.builtin.totp;
    if (endSessions) state.builtin.tokenVersion = (state.builtin.tokenVersion || 0) + 1;
  } else {
    const user = findUserById(id);
    if (!user) throw userError("User not found", 404);
    if (record) user.totp = record;
    else delete user.totp;
    if (endSessions) user.tokenVersion = (user.tokenVersion || 0) + 1;
  }
  await save();
}

export function sessionVersionOf(id) {
  return (id === BUILTIN_ID ? state?.builtin?.tokenVersion : findUserById(id)?.tokenVersion) || 0;
}

export function hasUsers() {
  return Boolean(state?.users.length);
}

export async function createUser({ name, password, role }, settings = config) {
  const current = await loadUsers();
  const clean = checkName(name);
  if (!ROLES.includes(role)) throw userError("Unknown role");
  checkPassword(password);
  if (current.users.length >= MAX_USERS) throw userError(`At most ${MAX_USERS} users`);
  if (current.users.some((user) => user.name.toLowerCase() === clean.toLowerCase()) || (settings.authUser && settings.authUser.toLowerCase() === clean.toLowerCase())) {
    throw userError("This user name is already taken");
  }
  const user = { id: randomBytes(9).toString("base64url"), name: clean, role, passwordHash: await hashPassword(password), tokenVersion: 0, createdAt: new Date().toISOString() };
  current.users.push(user);
  await save();
  return publicUser(user);
}

export async function updateUser(id, { role, password }) {
  const current = await loadUsers();
  const user = current.users.find((item) => item.id === id);
  if (!user) throw userError("User not found", 404);
  if (role !== undefined) {
    if (!ROLES.includes(role)) throw userError("Unknown role");
    user.role = role;
  }
  if (password !== undefined) {
    checkPassword(password);
    user.passwordHash = await hashPassword(password);
    // Ends every login session of this user.
    user.tokenVersion = (user.tokenVersion || 0) + 1;
  }
  await save();
  return publicUser(user);
}

export async function removeUser(id) {
  const current = await loadUsers();
  const before = current.users.length;
  current.users = current.users.filter((item) => item.id !== id);
  if (current.users.length === before) throw userError("User not found", 404);
  await save();
}

export async function changeOwnPassword(id, currentPassword, newPassword) {
  const user = findUserById(id);
  if (!user) throw userError("The built-in login changes its password in the env file", 400);
  if (!(await verifyPassword(currentPassword, user.passwordHash))) throw userError("The current password is wrong", 403);
  return updateUser(id, { password: newPassword });
}
