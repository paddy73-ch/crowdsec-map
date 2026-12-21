import { createHash, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";
import { SESSION_COOKIE, hasPasskeysLoaded, isValidSessionToken, readCookie } from "./passkeys.js";

// Optional access protection for the whole app (pages and API).
// Off by default. Two independent ways to log in, either one is enough:
//   - Basic Auth: AUTH_USER + AUTH_PASSWORD (the browser shows a login prompt)
//   - Token: AUTH_TOKEN as "Authorization: Bearer <token>" or "X-Auth-Token: <token>"
//     (for scripts, Home Assistant, reverse proxies)
// AUTH_SCOPE=actions keeps reading open (handy on a trusted LAN) and asks for
// the login only for requests that change something (every method except
// GET, HEAD and OPTIONS), e.g. deleting a decision or editing the allowlist.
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

export function isAuthorized(authorization, tokenHeader, settings = config) {
  const header = String(authorization || "");

  if (settings.authToken) {
    const bearer = header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
    if (bearer && safeEqual(bearer, settings.authToken)) return true;
    if (tokenHeader && safeEqual(tokenHeader, settings.authToken)) return true;
  }

  if (settings.authUser && settings.authPassword) {
    const encoded = header.match(/^Basic\s+(.+)$/i)?.[1]?.trim();
    if (encoded) {
      const decoded = Buffer.from(encoded, "base64").toString("utf8");
      const separator = decoded.indexOf(":");
      if (separator >= 0) {
        // Evaluate both comparisons so a wrong user name is not faster to reject.
        const userOk = safeEqual(decoded.slice(0, separator), settings.authUser);
        const passwordOk = safeEqual(decoded.slice(separator + 1), settings.authPassword);
        if (userOk && passwordOk) return true;
      }
    }
  }

  return false;
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// True when this request may be answered without a login.
export function isOpenRequest(method, settings = config) {
  return settings.authScope === "actions" && READ_METHODS.has(String(method).toUpperCase());
}

// Passkey login and logout must work before there is a login.
const OPEN_POSTS = new Set(["/api/auth/passkey/login/options", "/api/auth/passkey/login/verify", "/api/auth/logout"]);

function hasSession(request) {
  return isValidSessionToken(readCookie(request.get("cookie"), SESSION_COOKIE));
}

export function authMiddleware(settings = config) {
  return (request, response, next) => {
    if (!isAuthEnabled(settings)) return next();
    // Liveness probe for Docker/monitoring: reveals nothing but "ok".
    if (request.path === "/api/health" && request.method === "GET") {
      return next();
    }
    // The MCP endpoint has its own access tokens (Settings > AI access) and answers 401 itself.
    if (request.path === "/mcp") return next();
    // OAuth for MCP: discovery, registration and token calls are public by design;
    // the consent page (/oauth/authorize) checks the login itself.
    if (request.path.startsWith("/.well-known/oauth-") || request.path === "/.well-known/openid-configuration" || request.path.startsWith("/oauth/")) return next();
    if (isOpenRequest(request.method, settings)) return next();
    if (request.method === "POST" && OPEN_POSTS.has(request.path)) return next();
    if (isAuthorized(request.get("authorization"), request.get("x-auth-token"), settings)) return next();
    if (hasSession(request)) return next();

    // The app asks for a passkey first (action header, no "X-Auth-Prompt") and
    // only shows the browser's password prompt when it sends X-Auth-Prompt: 1.
    const passkeyFirst = request.get("x-crowdsec-map-action") === "1" && request.get("x-auth-prompt") !== "1" && hasPasskeysLoaded();
    if (settings.authUser && settings.authPassword && !passkeyFirst) {
      response.set("WWW-Authenticate", 'Basic realm="CrowdSec Map", charset="UTF-8"');
    }
    response.status(401).json({ error: "Authentication required", passkey: passkeyFirst });
  };
}
