import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from "@simplewebauthn/server";
import { config } from "./config.js";
import { sessionVersionOf } from "./users.js";
import { totpEnabled } from "./totp.js";

// Passkeys (WebAuthn) as an additional way to log in, next to the password.
// Browsers only allow them on HTTPS (or localhost). A passkey is registered
// while logged in with the password/token. A successful passkey login sets a
// short-lived signed cookie that counts as a login for the whole app.
// Everything lives in one small JSON file (PASSKEY_FILE, default data/passkeys.json).

export const SESSION_COOKIE = "csm_session";
const SESSION_MS = 12 * 60 * 60 * 1000;
const CHALLENGE_MS = 2 * 60 * 1000;
const MAX_CHALLENGES = 50;
const MAX_PASSKEYS = 20;

const challenges = new Map();
let state = null;
let writeQueue = Promise.resolve();

function emptyState() {
  return { sessionSecret: randomBytes(32).toString("base64url"), credentials: [] };
}

async function load(file = config.passkeyFile) {
  if (state) return state;
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    state = {
      sessionSecret: typeof parsed.sessionSecret === "string" && parsed.sessionSecret ? parsed.sessionSecret : randomBytes(32).toString("base64url"),
      credentials: Array.isArray(parsed.credentials) ? parsed.credentials : []
    };
  } catch {
    state = emptyState();
  }
  return state;
}

function save(file = config.passkeyFile) {
  writeQueue = writeQueue.then(async () => {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    await writeFile(temp, JSON.stringify(state, null, 2), { mode: 0o600 });
    await rename(temp, file);
    await chmod(file, 0o600).catch(() => {});
  });
  return writeQueue;
}

export function resetPasskeyState() {
  state = null;
  challenges.clear();
}

// Passkeys without an owner (made before there were several users) belong to the built-in login.
const ownerOf = (credential) => credential.userId || "env";

export async function listPasskeys(userId) {
  return (await load()).credentials
    .filter((credential) => userId === undefined || ownerOf(credential) === userId)
    .map(({ id, name, createdAt }) => ({ id, name, createdAt }));
}

export async function hasPasskeys() {
  return (await load()).credentials.length > 0;
}

// Synchronous variant for the auth middleware (false until loaded).
export function hasPasskeysLoaded() {
  return Boolean(state?.credentials.length);
}

// --- session cookie -------------------------------------------------------

function sign(secret, text) {
  return createHmac("sha256", secret).update(String(text)).digest("base64url");
}

// The token carries who logged in: expires.userId.version.mac. Older tokens
// (expires.mac) belong to the built-in login.
export async function createSessionToken(now = Date.now(), identity = { id: "env", version: 0 }) {
  const { sessionSecret } = await load();
  const expires = now + SESSION_MS;
  const body = `${expires}.${identity.id}.${identity.version || 0}`;
  return { value: `${body}.${sign(sessionSecret, body)}`, maxAgeSeconds: Math.floor(SESSION_MS / 1000) };
}

export function readCookie(header, name) {
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}

// Synchronous on purpose (used by the auth middleware): returns false until the
// passkey file has been loaded once, which happens on startup.
// Returns { id, version } of the logged-in user, or null.
export function readSession(token, now = Date.now()) {
  if (!state || !token) return null;
  const parts = String(token).split(".");
  if (parts.length !== 2 && parts.length !== 4) return null;
  const mac = parts[parts.length - 1];
  const body = parts.slice(0, -1).join(".");
  const expires = Number(parts[0]);
  if (!Number.isFinite(expires) || expires < now || !mac) return null;
  const expected = Buffer.from(sign(state.sessionSecret, parts.length === 2 ? expires : body));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return parts.length === 2 ? { id: "env", version: 0 } : { id: parts[1], version: Number(parts[2]) || 0 };
}

export function isValidSessionToken(token, now = Date.now()) {
  return readSession(token, now) !== null;
}

export function sessionCookieHeader(value, maxAgeSeconds, secure) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
}

export async function initPasskeys() {
  await load();
}

// --- WebAuthn ceremonies ------------------------------------------------------

export function relyingParty(request) {
  const origin = config.webauthnOrigin || `${request.protocol}://${request.host}`;
  const rpID = config.webauthnRpId || request.hostname;
  return { origin, rpID };
}

function rememberChallenge(challenge, purpose) {
  const now = Date.now();
  for (const [key, entry] of challenges) if (entry.expiresAt < now) challenges.delete(key);
  if (challenges.size >= MAX_CHALLENGES) challenges.delete(challenges.keys().next().value);
  const id = randomBytes(16).toString("base64url");
  challenges.set(id, { challenge, purpose, expiresAt: now + CHALLENGE_MS });
  return id;
}

function takeChallenge(id, purpose) {
  const entry = challenges.get(String(id));
  challenges.delete(String(id));
  if (!entry || entry.purpose !== purpose || entry.expiresAt < Date.now()) {
    const error = new Error("Challenge expired, please try again");
    error.status = 400;
    throw error;
  }
  return entry.challenge;
}

export async function registrationOptions(request, userName = "CrowdSec Map") {
  const { credentials } = await load();
  if (credentials.length >= MAX_PASSKEYS) {
    const error = new Error(`At most ${MAX_PASSKEYS} passkeys`);
    error.status = 400;
    throw error;
  }
  const { rpID } = relyingParty(request);
  const options = await generateRegistrationOptions({
    rpName: "CrowdSec Map",
    rpID,
    userName,
    attestationType: "none",
    excludeCredentials: credentials.map((credential) => ({ id: credential.id, transports: credential.transports })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" }
  });
  return { options, challengeId: rememberChallenge(options.challenge, "register") };
}

export async function verifyRegistration(request, { challengeId, response, name }, userId = "env") {
  const expectedChallenge = takeChallenge(challengeId, "register");
  const { origin, rpID } = relyingParty(request);
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origin,
    expectedRPID: rpID
  });
  if (!verification.verified || !verification.registrationInfo) {
    const error = new Error("Passkey could not be verified");
    error.status = 400;
    throw error;
  }
  const { credential } = verification.registrationInfo;
  const current = await load();
  if (current.credentials.some((item) => item.id === credential.id)) {
    const error = new Error("This passkey is already registered");
    error.status = 400;
    throw error;
  }
  const entry = {
    id: credential.id,
    publicKey: Buffer.from(credential.publicKey).toString("base64url"),
    counter: credential.counter,
    transports: credential.transports || [],
    name: String(name || "Passkey").trim().slice(0, 60) || "Passkey",
    userId,
    createdAt: new Date().toISOString()
  };
  current.credentials.push(entry);
  await save();
  return { id: entry.id, name: entry.name, createdAt: entry.createdAt };
}

export async function authenticationOptions(request) {
  const { rpID } = relyingParty(request);
  const { credentials } = await load();
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "preferred",
    allowCredentials: credentials.map((credential) => ({ id: credential.id, transports: credential.transports }))
  });
  return { options, challengeId: rememberChallenge(options.challenge, "login") };
}

export async function verifyAuthentication(request, { challengeId, response }) {
  const expectedChallenge = takeChallenge(challengeId, "login");
  const { origin, rpID } = relyingParty(request);
  const current = await load();
  const stored = current.credentials.find((item) => item.id === response?.id);
  if (!stored) {
    const error = new Error("Unknown passkey");
    error.status = 401;
    throw error;
  }
  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: {
      id: stored.id,
      publicKey: Buffer.from(stored.publicKey, "base64url"),
      counter: stored.counter,
      transports: stored.transports
    }
  });
  if (!verification.verified) {
    const error = new Error("Passkey could not be verified");
    error.status = 401;
    throw error;
  }
  const owner = ownerOf(stored);
  // An account with two-factor must not be opened by a passkey that only proves possession:
  // the passkey has to confirm the person too (PIN, fingerprint, face), which counts as the second factor.
  if (totpEnabled(owner) && !verification.authenticationInfo.userVerified) {
    const error = new Error("This account uses two-factor. The passkey must be confirmed with your PIN or biometrics, or sign in with password and code.");
    error.status = 401;
    throw error;
  }
  stored.counter = verification.authenticationInfo.newCounter;
  await save();
  const version = sessionVersionOf(owner);
  return createSessionToken(Date.now(), { id: owner, version });
}

// A passkey can be removed by its owner, or by an admin (userId undefined).
export async function removePasskey(id, userId) {
  const current = await load();
  const before = current.credentials.length;
  current.credentials = current.credentials.filter((item) => item.id !== id || (userId !== undefined && ownerOf(item) !== userId));
  if (current.credentials.length === before) {
    const error = new Error("Passkey not found");
    error.status = 404;
    throw error;
  }
  await save();
}

// Used when a user is deleted: their passkeys go with them.
export async function removePasskeysOf(userId) {
  const current = await load();
  const before = current.credentials.length;
  current.credentials = current.credentials.filter((item) => ownerOf(item) !== userId);
  if (current.credentials.length !== before) await save();
}
