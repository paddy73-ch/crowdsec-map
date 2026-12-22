import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import qrcode from "qrcode-generator";
import { getTotpRecord, setTotpRecord } from "./users.js";

// Optional second factor for logins: time-based one-time codes (TOTP, RFC 6238,
// 6 digits, 30 seconds, SHA-1, as every authenticator app expects) plus ten
// single-use recovery codes. Everything is computed here: the secret never
// leaves the server except once, as QR code and text, to the person setting it up.
//
// Stored per account in the users file (data/users.json, mode 600, not in the backup):
//   totp: { secret, enabledAt, lastStep, recovery: [sha256 of each unused code] }

const STEP_SECONDS = 30;
const DIGITS = 6;
const WINDOW = 1; // accept the code of the previous and the next step too (clock drift)
const RECOVERY_COUNT = 10;
const ISSUER = "CrowdSec Map";
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o/1/l/i
const PENDING_MS = 10 * 60 * 1000;

function totpError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text) {
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of String(text).toUpperCase().replace(/[\s=-]/g, "")) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error("Invalid base32");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateSecret() {
  return base32Encode(randomBytes(20));
}

// The code for one time step (RFC 4226 with the step as counter).
export function codeForStep(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const number = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(number % 10 ** DIGITS).padStart(DIGITS, "0");
}

export const stepAt = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

function sameText(a, b) {
  const left = createHash("sha256").update(String(a)).digest();
  const right = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(left, right);
}

// Returns the time step the code belongs to, or null. Steps at or before
// `afterStep` are refused: a code works once, even inside its time window.
export function matchCode(secret, code, afterStep = 0, now = Date.now()) {
  const clean = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const current = stepAt(now);
  let found = null;
  // Every step is compared, so the time taken does not show which one was close.
  for (let step = current - WINDOW; step <= current + WINDOW; step += 1) {
    if (sameText(codeForStep(secret, step), clean) && step > afterStep) found = step;
  }
  return found;
}

export function otpauthUri(secret, accountName) {
  const label = `${encodeURIComponent(ISSUER)}:${encodeURIComponent(accountName)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

// The QR code is drawn here (SVG), no outside service sees the secret.
export function qrSvg(text) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

// ---- recovery codes ---------------------------------------------------------

const normalizeRecovery = (code) => String(code || "").toLowerCase().replace(/[\s-]/g, "");
const hashRecovery = (code) => createHash("sha256").update(normalizeRecovery(code)).digest("hex");

export function newRecoveryCodes() {
  const codes = [];
  for (let index = 0; index < RECOVERY_COUNT; index += 1) {
    let raw = "";
    for (let char = 0; char < 10; char += 1) raw += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return codes;
}

// ---- state per account -------------------------------------------------------

export function totpEnabled(id) {
  return Boolean(getTotpRecord(id)?.secret);
}

export function totpStatus(id) {
  const record = getTotpRecord(id);
  return { enabled: Boolean(record?.secret), recoveryLeft: record?.recovery?.length || 0 };
}

// Secrets that are shown but not confirmed yet are only kept in memory.
const pending = new Map();

export function startSetup(id, accountName, now = Date.now()) {
  if (totpEnabled(id)) throw totpError("Two-factor is already on. Turn it off first to set it up again.");
  if (pending.size > 100) pending.clear();
  const secret = generateSecret();
  pending.set(id, { secret, expires: now + PENDING_MS });
  const uri = otpauthUri(secret, accountName);
  return { secret, uri, qr: qrSvg(uri) };
}

// ---- guessing protection ----------------------------------------------------
// Only someone who already knows the password gets as far as the code, and the
// code has just a million values. So wrong codes lock the account's second step
// early and for longer each time: every 5th wrong code in a row, 30 minutes,
// doubling up to a day. A correct code ends the streak.

const streaks = new Map();
const LOCK_BASE_MS = 30 * 60 * 1000;
const LOCK_MAX_MS = 24 * 60 * 60 * 1000;

export function lockedFor(id, now = Date.now()) {
  const until = streaks.get(id)?.lockedUntil || 0;
  return until > now ? until - now : 0;
}

function assertNotLocked(id) {
  const wait = lockedFor(id);
  if (wait) throw totpError(`Too many wrong codes. Try again in ${Math.ceil(wait / 60000)} minutes.`, 429);
}

function recordWrongCode(id, now = Date.now()) {
  if (streaks.size > 1000) streaks.clear();
  const entry = streaks.get(id) || { wrong: 0, lockedUntil: 0 };
  entry.wrong += 1;
  if (entry.wrong % 5 === 0) entry.lockedUntil = now + Math.min(LOCK_MAX_MS, LOCK_BASE_MS * 2 ** (entry.wrong / 5 - 1));
  streaks.set(id, entry);
}

export function resetTotpGuardForTests() {
  streaks.clear();
  pending.clear();
}

// ---- checks ----------------------------------------------------------------

// Checks a code from the authenticator app or a recovery code at login.
// Returns { ok, usedRecovery, recoveryLeft }. Never returns true twice for one code.
export async function checkSecondFactor(id, code, now = Date.now()) {
  const record = getTotpRecord(id);
  if (!record?.secret) return { ok: true };
  assertNotLocked(id);
  record.recovery ||= [];
  const clean = String(code || "").trim();
  const step = matchCode(record.secret, clean, record.lastStep || 0, now);
  if (step !== null) {
    streaks.delete(id);
    // Claim the step before any await: a second request with the same code now fails.
    record.lastStep = step;
    await setTotpRecord(id, record);
    return { ok: true, usedRecovery: false, recoveryLeft: record.recovery.length };
  }
  const hash = hashRecovery(clean);
  const index = clean.replace(/\s/g, "").length >= 10 ? (record.recovery || []).findIndex((item) => sameText(item, hash)) : -1;
  if (index >= 0) {
    record.recovery.splice(index, 1);
    streaks.delete(id);
    await setTotpRecord(id, record);
    return { ok: true, usedRecovery: true, recoveryLeft: record.recovery.length };
  }
  recordWrongCode(id, now);
  return { ok: false };
}

// Confirms the secret from startSetup with a first code and switches two-factor on.
// Returns the recovery codes, which are shown only this once.
export async function confirmSetup(id, code, now = Date.now()) {
  const waiting = pending.get(id);
  if (!waiting || waiting.expires < now) {
    pending.delete(id);
    throw totpError("The set-up has expired. Start again.");
  }
  assertNotLocked(id);
  const step = matchCode(waiting.secret, code, 0, now);
  if (step === null) {
    recordWrongCode(id, now);
    throw totpError("That code is not right. Check the clock of your phone and try the next code.", 403);
  }
  streaks.delete(id);
  pending.delete(id);
  const recoveryCodes = newRecoveryCodes();
  await setTotpRecord(id, { secret: waiting.secret, enabledAt: new Date(now).toISOString(), lastStep: step, recovery: recoveryCodes.map(hashRecovery) });
  return { recoveryCodes };
}

export async function replaceRecoveryCodes(id) {
  const record = getTotpRecord(id);
  if (!record?.secret) throw totpError("Two-factor is not on");
  const recoveryCodes = newRecoveryCodes();
  record.recovery = recoveryCodes.map(hashRecovery);
  await setTotpRecord(id, record);
  return { recoveryCodes };
}

export async function removeTotp(id) {
  pending.delete(id);
  streaks.delete(id);
  await setTotpRecord(id, null);
}
