import { config } from "./config.js";
import { fetchWithWatcherToken } from "./lapiAuth.js";
import { normalizeCrowdSecPayload } from "./normalize.js";
import { maskSecrets } from "./logMask.js";
import { getLapiApiKey } from "./lapiCredentials.js";
import { lapiHeaders } from "./lapiAuth.js";
import { normalizeActiveBans } from "./sources.js";

// "Why was this IP banned?": the alerts CrowdSec has for one IP with the HTTP requests behind
// each of them (what CrowdSec sent along, see alertRequests.js; no log files are read).
// Paths are masked like log lines (tokens, webhook ids).

const MAX_ALERTS = 10;

export function maskRequest(request) {
  return { ...request, path: maskSecrets(request.path) };
}

// A client that only ever got "403 Forbidden" from a proxied app was probably refused by the app
// itself, not by an attack scenario of CrowdSec. Home Assistant does this after failed logins: it
// writes the address to ip_bans.yaml, never lifts it, and answers every later request with 403.
// The app's own ban cannot be read from here, so this is a hint based on the 403 pattern only.
export function looksLikeAppBan(alerts) {
  const statuses = alerts.filter((alert) => alert.origin !== "honeypot").flatMap((alert) => alert.requests.map((request) => request.status).filter(Boolean));
  return statuses.length >= 2 && statuses.every((status) => status === 403);
}

// The active bans of this one IP (also ranges that contain it), as CrowdSec lists them. Blocklist
// entries (community list, subscribed lists) have no alert on this server, so this is the only
// reason there is for them. Only the one IP is asked for, never the whole decision list.
export function buildDecisionNotes(bans) {
  return bans.map((ban) => ({ scenario: ban.scenario, origin: ban.origin, scope: ban.scope, duration: ban.duration, until: ban.until }));
}

export function buildWhyBanned(ip, alerts, decisions = []) {
  const list = alerts.slice(0, MAX_ALERTS).map((alert) => ({
    id: alert.id,
    scenario: alert.scenario,
    origin: alert.origin,
    createdAt: alert.createdAt,
    count: alert.count,
    duration: alert.duration,
    requests: (alert.requests || []).map(maskRequest)
  }));
  return { ip, alerts: list, decisions: buildDecisionNotes(decisions), appBanHint: looksLikeAppBan(list) };
}

function demoAlerts(ip) {
  const at = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  return [
    { id: "demo-1", scenario: "crowdsecurity/http-sensitive-files", origin: "crowdsec", createdAt: at, count: 3, duration: "4h", requests: [
      { time: at, method: "GET", host: "app.example.test", path: "/.env", status: 404 },
      { time: at, method: "GET", host: "app.example.test", path: "/.git/config", status: 404 },
      { time: at, method: "GET", host: "app.example.test", path: "/backup.sql", status: 404 }
    ] },
    { id: "demo-2", scenario: "crowdsecurity/http-probing", origin: "crowdsec", createdAt: at, count: 2, duration: "4h", requests: [
      { time: at, method: "GET", host: "ha.example.test", path: "/api/websocket", status: 403 },
      { time: at, method: "GET", host: "ha.example.test", path: "/auth/token", status: 403 }
    ] }
  ].map((alert) => ({ ...alert, ip }));
}

async function readIpDecisions(ip) {
  try {
    const apiKey = await getLapiApiKey();
    if (!apiKey) return [];
    const url = new URL(`${config.lapiUrl}/v1/decisions`);
    url.searchParams.set("ip", ip);
    const response = await fetch(url, { headers: { ...lapiHeaders, "X-Api-Key": apiKey } });
    if (!response.ok) return [];
    return normalizeActiveBans(await response.json());
  } catch {
    return [];
  }
}

export async function readWhyBanned(ip) {
  if (config.demoMode) return buildWhyBanned(ip, demoAlerts(ip), []);
  const url = new URL(`${config.lapiUrl}/v1/alerts`);
  url.searchParams.set("ip", ip);
  url.searchParams.set("limit", String(MAX_ALERTS));
  const [response, decisions] = await Promise.all([fetchWithWatcherToken(url), readIpDecisions(ip)]);
  if (!response.ok) throw new Error(`LAPI alerts failed with HTTP ${response.status}`);
  const payload = await response.json();
  return buildWhyBanned(ip, normalizeCrowdSecPayload(payload || [], "lapi-alerts").alerts, decisions);
}
