import { isIP } from "node:net";
import { networkSize, parseNetwork, parseNetworkAllowDuration, touchesInternalSpace } from "./networks.js";
import { BAN_DURATIONS, actionError, parseAllowlistDuration, validateAllowlistValue, validateIp } from "./actions.js";

// Demo mode simulates write actions. Nothing is executed and the server keeps
// no state: each visitor's browser stores its own simulated changes and sends
// them with every read in the X-Demo-State header, so visitors cannot change
// the demo for each other.
const MAX_HEADER_BYTES = 4096;
const MAX_ITEMS = 50;
const ALLOWLIST_NAME = "cs_map_allow";

// Example entries in the reserved documentation ranges (RFC 5737); no real addresses.
const BASE_ALLOWLIST = [
  { value: "192.0.2.10", description: "Office VPN (example)", createdAt: "2026-01-05T08:00:00Z", expiration: "" },
  { value: "198.51.100.0/24", description: "Uptime monitoring (example)", createdAt: "2026-01-05T08:05:00Z", expiration: "" },
  { value: "203.0.113.25", description: "Backup server (example)", createdAt: "2026-01-12T17:30:00Z", expiration: "" }
];

const emptyState = () => ({ unbanned: [], allow: [], removed: [] });

export function sanitizeDemoState(raw) {
  const state = emptyState();
  if (!raw || typeof raw !== "object") return state;
  const ips = (list) => (Array.isArray(list) ? list : []).map((item) => String(item || "")).filter((item) => isIP(item)).slice(0, MAX_ITEMS);
  state.unbanned = ips(raw.unbanned);
  state.removed = (Array.isArray(raw.removed) ? raw.removed : []).map((item) => String(item || "")).filter((item) => validValue(item)).slice(0, MAX_ITEMS);
  for (const item of (Array.isArray(raw.allow) ? raw.allow : []).slice(0, MAX_ITEMS)) {
    const value = String(item?.value || "");
    if (!validValue(value)) continue;
    const date = (text) => (Number.isFinite(Date.parse(text)) ? new Date(text).toISOString() : "");
    state.allow.push({ value, description: "Added from CrowdSec Map (demo)", createdAt: date(item?.createdAt) || new Date().toISOString(), expiration: date(item?.expiration) });
  }
  return state;
}

function validValue(value) {
  try {
    validateAllowlistValue(value);
    return true;
  } catch {
    return false;
  }
}

export function readDemoState(request) {
  const header = String(request?.get?.("x-demo-state") || "");
  if (!header || header.length > MAX_HEADER_BYTES) return emptyState();
  try {
    return sanitizeDemoState(JSON.parse(header));
  } catch {
    return emptyState();
  }
}

// Decisions of IPs the visitor deleted or allowlisted disappear from their view.
export function excludedDemoIps(state) {
  return new Set([...state.unbanned, ...state.allow.map((item) => item.value)]);
}

export function demoAllowlists(state, now = Date.now()) {
  const removed = new Set(state.removed);
  const byValue = new Map();
  for (const item of [...BASE_ALLOWLIST, ...state.allow]) byValue.set(item.value, item);
  const items = [...byValue.values()].filter((item) => !removed.has(item.value) && !(item.expiration && Date.parse(item.expiration) <= now));
  return {
    generatedAt: new Date(now).toISOString(),
    available: true,
    demoMode: true,
    total: items.length,
    lists: [{ name: ALLOWLIST_NAME, description: "IPs allowed from CrowdSec Map (demo, simulated)", items }]
  };
}

// The answer the action endpoints give in demo mode. The browser records the change.
export function simulateDemoAction(kind, body) {
  if (kind === "delete-decision") return { ip: validateIp(body?.ip), method: "demo", message: "" };
  if (kind === "allowlist") {
    const ip = validateIp(body?.ip);
    return { ip, allowlist: ALLOWLIST_NAME, expiration: parseAllowlistDuration(body?.duration) || "", decisionsMessage: "" };
  }
  if (kind === "allowlist-network") {
    const range = parseNetwork(body?.ip);
    return { ip: range.text, network: range.text, addresses: networkSize(range).toString(), allowlist: ALLOWLIST_NAME, expiration: parseNetworkAllowDuration(body?.duration), decisionsMessage: "" };
  }
  if (kind === "ban" && String(body?.ip || "").includes("/")) {
    // Networks: the same size and internal-address rules as the real thing.
    const range = parseNetwork(body.ip);
    if (touchesInternalSpace(range)) throw actionError("Refused: this network contains internal addresses (LAN, loopback, VPN).", 403);
    if (!BAN_DURATIONS.includes(String(body?.duration || ""))) throw actionError(`Duration must be one of ${BAN_DURATIONS.join(", ")}`);
    return { ip: range.text, network: range.text, duration: body.duration, message: "" };
  }
  if (kind === "ban") {
    const ip = validateIp(body?.ip);
    if (!BAN_DURATIONS.includes(String(body?.duration || ""))) throw actionError(`Duration must be one of ${BAN_DURATIONS.join(", ")}`);
    return { ip, duration: body.duration, message: "" };
  }
  if (kind === "allowlist-remove") return { allowlist: ALLOWLIST_NAME, value: validateAllowlistValue(body?.value), message: "" };
  throw actionError("Unknown action", 404);
}
