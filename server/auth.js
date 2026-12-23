import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";
import { SESSION_COOKIE, hasPasskeysLoaded, readCookie, readSession } from "./passkeys.js";
import { BUILTIN_ID, DUMMY_HASH, findUserById, findUserByName, roleRank, sessionVersionOf, verifyPassword } from "./users.js";
import { totpEnabled } from "./totp.js";

// Optional access protection for the whole app (pages and API).
// Off by default. Ways to log in, any one is enough:
//   - Basic Auth: AUTH_USER + AUTH_PASSWORD (the browser shows a login prompt)
//   - Token: AUTH_TOKEN as "Authorization: Bearer <token>" or "X-Auth-Token: <token>"
//     (for scripts, Home Assistant, reverse proxies)
//   - Users with a role (Settings > Users, see server/users.js), by Basic Auth,
//     by the login form (session cookie) or by passkey
// AUTH_USER/AUTH_PASSWORD and AUTH_TOKEN always count as admin.
// AUTH_SCOPE=actions keeps reading the map open (handy on a trusted LAN) and asks for
// the login for requests that change something (every method except GET, HEAD and
// OPTIONS), e.g. deleting a decision or editing the allowlist, and for reads of log
// lines, diagnostics, the honeypot sessions and exports (isSensitiveRead).
// This does not replace a reverse proxy with real authentication (Authelia etc.)
// and should be combined with HTTPS.

export function isAuthEnabled(settings = config) {
  return Boolean(settings.authToken || (settings.authUser && settings.authPassword));
}

function digest(value) {
  return createHash("sha256").update(String(value)).digest();
}

// Compares hashes, so the check takes the same time for every input length.
export function safeEqual(a, b) {
  return timingSafeEqual(digest(a), digest(b));
}

function parseBasic(authorization) {
  const encoded = String(authorization || "").match(/^Basic\s+(.+)$/i)?.[1]?.trim();
  if (!encoded) return null;
  const decoded = Buffer.from(encoded, "base64").toString("utf8");
  const separator = decoded.indexOf(":");
  return separator >= 0 ? { name: decoded.slice(0, separator), password: decoded.slice(separator + 1) } : null;
}

export function isAuthorized(authorization, tokenHeader, settings = config) {
  const header = String(authorization || "");

  if (settings.authToken) {
    const bearer = header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
    if (bearer && safeEqual(bearer, settings.authToken)) return true;
    if (tokenHeader && safeEqual(tokenHeader, settings.authToken)) return true;
  }

  if (settings.authUser && settings.authPassword) {
    const basic = parseBasic(header);
    if (basic) {
      // Evaluate both comparisons so a wrong user name is not faster to reject.
      const userOk = safeEqual(basic.name, settings.authUser);
      const passwordOk = safeEqual(basic.password, settings.authPassword);
      if (userOk && passwordOk) return true;
    }
  }

  return false;
}

// ---- who is this request? ---------------------------------------------------

const builtinAdmin = (settings, via) => ({ id: BUILTIN_ID, name: settings.authUser || "token", role: "admin", builtin: true, via });

// Throttle for wrong passwords: 10 failures per address (or 40 per user name) in
// 10 minutes lock that address (or name) for 5 minutes.
const failures = new Map();
const FAIL_WINDOW_MS = 10 * 60 * 1000;
const LOCK_MS = 5 * 60 * 1000;

function failureEntry(key) {
  const now = Date.now();
  const entry = failures.get(key);
  if (!entry || now - entry.first > FAIL_WINDOW_MS) {
    if (failures.size > 5000) failures.clear();
    const fresh = { count: 0, first: now, lockedUntil: 0 };
    failures.set(key, fresh);
    return fresh;
  }
  return entry;
}

function isLocked(...keys) {
  return keys.some((key) => (failures.get(key)?.lockedUntil || 0) > Date.now());
}

export function isAddressLocked(address) {
  return isLocked(`ip:${address}`);
}

export function recordFailure(address, name) {
  for (const [key, limit] of [[`ip:${address}`, 10], [`user:${String(name).toLowerCase()}`, 40]]) {
    const entry = failureEntry(key);
    entry.count += 1;
    if (entry.count >= limit) entry.lockedUntil = Date.now() + LOCK_MS;
  }
}

export function resetFailuresForTests() {
  failures.clear();
}

// A password that checked out is remembered for five minutes, so the browser's
// Basic header on every request does not cost a scrypt run each time.
const passwordCacheKey = randomBytes(32);
const passwordCache = new Map();
const CACHE_MS = 5 * 60 * 1000;

function cacheKeyFor(user, password) {
  return createHmac("sha256", passwordCacheKey).update(`${user.id}\0${user.tokenVersion || 0}\0${user.passwordHash}\0${password}`).digest("base64url");
}

function cachedPassword(user, password) {
  const key = cacheKeyFor(user, password);
  const until = passwordCache.get(key);
  if (until && until > Date.now()) return true;
  passwordCache.delete(key);
  return false;
}

function rememberPassword(user, password) {
  if (passwordCache.size > 500) passwordCache.clear();
  passwordCache.set(cacheKeyFor(user, password), Date.now() + CACHE_MS);
}

const managedUser = (user, via) => ({ id: user.id, name: user.name, role: user.role, builtin: false, sso: Boolean(user.oidc), via });

// Checks a user name and password against the built-in login and the user list.
// Returns the user or null. Wrong attempts are counted per address and name.
// With `forLoginForm` an account with two-factor passes this step (the form asks for the code next);
// everywhere else (Basic Auth) such an account is refused, since there is no place for a code.
export async function checkLogin(name, password, address, settings = config, { forLoginForm = false } = {}) {
  if (isLocked(`ip:${address}`, `user:${String(name).toLowerCase()}`)) return null;
  if (String(password).length > 200 || String(name).length > 100) {
    recordFailure(address, String(name).slice(0, 100));
    return null;
  }
  if (settings.authUser && settings.authPassword && safeEqual(name, settings.authUser) && safeEqual(password, settings.authPassword)) {
    return !forLoginForm && totpEnabled(BUILTIN_ID) ? null : builtinAdmin(settings, "password");
  }
  const user = findUserByName(name);
  if (user && cachedPassword(user, password)) return !forLoginForm && totpEnabled(user.id) ? null : managedUser(user, "password");
  // An unknown name costs the same time as a wrong password, so names cannot be probed.
  const ok = await verifyPassword(password, user ? user.passwordHash : DUMMY_HASH);
  if (user && ok) {
    rememberPassword(user, password);
    return !forLoginForm && totpEnabled(user.id) ? null : managedUser(user, "password");
  }
  recordFailure(address, name);
  return null;
}

export function userFromSession(token, settings = config) {
  const session = readSession(token);
  if (!session) return null;
  if (session.id === BUILTIN_ID) return isAuthEnabled(settings) && session.version === sessionVersionOf(BUILTIN_ID) ? builtinAdmin(settings, "session") : null;
  const user = findUserById(session.id);
  // A new password or a deleted user ends the old sessions.
  if (!user || (user.tokenVersion || 0) !== session.version) return null;
  return managedUser(user, "session");
}

// Finds the user of a request without waiting. Returns { user } when known,
// { pending } when a user name and password still has to be checked (scrypt), or {}.
export function identify(request, settings = config) {
  const fromSession = userFromSession(readCookie(request.get("cookie"), SESSION_COOKIE), settings);
  if (fromSession) return { user: fromSession };
  const authorization = request.get("authorization");
  const tokenHeader = request.get("x-auth-token");
  if (settings.authToken && isAuthorized(authorization, tokenHeader, { authToken: settings.authToken })) {
    return { user: builtinAdmin(settings, "token") };
  }
  const basic = parseBasic(authorization);
  if (!basic) return {};
  // A locked address or name gets no answer at all, not even for the right password.
  if (isLocked(`ip:${request.ip || ""}`, `user:${basic.name.toLowerCase()}`)) return {};
  if (settings.authUser && settings.authPassword && isAuthorized(authorization, "", { authUser: settings.authUser, authPassword: settings.authPassword })) {
    // With two-factor on, the browser's password prompt is not enough: the code is asked by the login form.
    return totpEnabled(BUILTIN_ID) ? {} : { user: builtinAdmin(settings, "password") };
  }
  const user = findUserByName(basic.name);
  if (user && totpEnabled(user.id)) return {};
  if (user && cachedPassword(user, basic.password)) return { user: managedUser(user, "password") };
  // Known or not, the password is checked (see checkLogin), so the answer takes equally long.
  return { pending: basic };
}

// ---- what may each role do? ------------------------------------------------

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const OPERATOR_POSTS = new Set(["/api/actions/delete-decision", "/api/actions/allowlist", "/api/actions/ban", "/api/actions/ban-wave", "/api/actions/delete-network", "/api/actions/allowlist-network", "/api/actions/allowlist-remove"]);
// Everyone who is logged in manages their own passkeys and password.
const OWN_ACCOUNT = /^\/api\/auth\/(passkey\/|password$|totp\/)/;

// The role a request needs. Everything not listed here needs an admin.
export function requiredRole(method, requestPath) {
  const verb = String(method).toUpperCase();
  if (READ_METHODS.has(verb)) return requestPath === "/api/users" || requestPath.startsWith("/api/users/") ? "admin" : "viewer";
  if (OPERATOR_POSTS.has(requestPath)) return "operator";
  if (OWN_ACCOUNT.test(requestPath)) return "viewer";
  return "admin";
}

// Reads that show raw log lines, system details or bulk data. They always need a login when a login
// is set up, also with AUTH_SCOPE=actions (which only keeps the map and its tables open).
const SENSITIVE_READS = [
  /^\/api\/investigation(\/|$)/,
  /^\/api\/ip\/[^/]+\/why$/,
  /^\/api\/system\/diagnostics$/,
  /^\/api\/export(\/|$)/,
  /^\/api\/honeypot$/,
  /^\/api\/access-log(\/|$)/
];

export function isSensitiveRead(requestPath) {
  return SENSITIVE_READS.some((pattern) => pattern.test(requestPath));
}

// True when this request may be answered without a login.
export function isOpenRequest(method, settings = config, requestPath = "") {
  return settings.authScope === "actions" && READ_METHODS.has(String(method).toUpperCase()) && !isSensitiveRead(requestPath);
}

// Passkey login, the login form and logout must work before there is a login.
// Single sign-on: the login button and the provider's return address (server/oidc.js checks them itself).
const OPEN_GETS = new Set(["/api/auth/oidc/login", "/api/auth/oidc/callback"]);
const OPEN_POSTS = new Set(["/api/auth/passkey/login/options", "/api/auth/passkey/login/verify", "/api/auth/login", "/api/auth/logout"]);

export function authMiddleware(settings = config) {
  const decide = (request, response, next, user) => {
    request.user = user;
    // Liveness probe for Docker/monitoring: reveals nothing but "ok".
    if (request.path === "/api/health" && request.method === "GET") return next();
    // The MCP endpoint has its own access tokens (Settings > AI access) and answers 401 itself.
    if (request.path === "/mcp") return next();
    // OAuth for MCP: discovery, registration and token calls are public by design;
    // the consent page (/oauth/authorize) checks the login itself.
    if (request.path.startsWith("/.well-known/oauth-") || request.path === "/.well-known/openid-configuration" || request.path.startsWith("/oauth/")) return next();
    if (request.method === "POST" && OPEN_POSTS.has(request.path)) return next();
    if (request.method === "GET" && OPEN_GETS.has(request.path)) return next();
    const needed = requiredRole(request.method, request.path);
    if (user) {
      if (roleRank(user.role) >= roleRank(needed)) return next();
      return response.status(403).json({ error: `Your role (${user.role}) is not allowed to do this. It needs ${needed}.`, role: user.role, needs: needed });
    }
    if (needed === "viewer" && isOpenRequest(request.method, settings, request.path)) return next();

    // The app asks for a passkey first (action header, no "X-Auth-Prompt") and
    // only shows the browser's password prompt when it sends X-Auth-Prompt: 1.
    const passkeyFirst = request.get("x-crowdsec-map-action") === "1" && request.get("x-auth-prompt") !== "1" && hasPasskeysLoaded();
    if (settings.authUser && settings.authPassword && !passkeyFirst) {
      response.set("WWW-Authenticate", 'Basic realm="CrowdSec Map", charset="UTF-8"');
    }
    return response.status(401).json({ error: "Authentication required", passkey: passkeyFirst });
  };

  return (request, response, next) => {
    if (!isAuthEnabled(settings)) {
      request.user = null;
      return next();
    }
    const found = identify(request, settings);
    if (!found.pending) return decide(request, response, next, found.user || null);
    return checkLogin(found.pending.name, found.pending.password, request.ip || "", settings)
      .then((user) => decide(request, response, next, user))
      .catch(next);
  };
}
