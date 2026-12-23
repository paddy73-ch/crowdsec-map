// Demo mode: write actions are only simulated. The server executes nothing; the
// changes of this visitor live in this browser and travel with every read in the
// X-Demo-State header, so other visitors never see them.
const STORAGE_KEY = "crowdsec-map-demo-state";
const DURATION_MS = { "15m": 15 * 60 * 1000, "1h": 60 * 60 * 1000, "24h": 24 * 60 * 60 * 1000 };
const MAX_ITEMS = 50;
const EMPTY = { unbanned: [], allow: [], removed: [] };

export function readDemoState() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    return stored ? { ...EMPTY, ...stored } : { ...EMPTY };
  } catch {
    return { ...EMPTY };
  }
}

function writeDemoState(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage blocked: the simulated change just does not persist.
  }
}

export function hasDemoState() {
  const state = readDemoState();
  return Boolean(state.unbanned.length || state.allow.length || state.removed.length);
}

export function resetDemoState() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

// Headers for reads whose answer depends on the simulated changes.
export function demoHeaders() {
  const state = readDemoState();
  if (!hasDemoState()) return {};
  // Expired temporary allowlist entries are dropped here to keep the header small.
  const allow = state.allow.filter((item) => !item.expiration || Date.parse(item.expiration) > Date.now());
  return { "X-Demo-State": JSON.stringify({ ...state, allow }) };
}

const addUnique = (list, value) => [value, ...list.filter((item) => item !== value)].slice(0, MAX_ITEMS);

// Called after the server answered a simulated action.
export function recordDemoAction(url, body) {
  const kind = String(url).split("/").pop();
  const state = readDemoState();
  if (kind === "delete-decision") {
    state.unbanned = addUnique(state.unbanned, String(body?.ip || ""));
  } else if (kind === "allowlist") {
    const ip = String(body?.ip || "");
    const now = Date.now();
    const ms = DURATION_MS[body?.duration];
    state.allow = [{ value: ip, createdAt: new Date(now).toISOString(), expiration: ms ? new Date(now + ms).toISOString() : "" }, ...state.allow.filter((item) => item.value !== ip)].slice(0, MAX_ITEMS);
    state.removed = state.removed.filter((item) => item !== ip);
    state.unbanned = addUnique(state.unbanned, ip);
  } else if (kind === "allowlist-network") {
    const value = String(body?.ip || "");
    const now = Date.now();
    const ms = DURATION_MS[body?.duration];
    state.allow = [{ value, createdAt: new Date(now).toISOString(), expiration: ms ? new Date(now + ms).toISOString() : "" }, ...state.allow.filter((item) => item.value !== value)].slice(0, MAX_ITEMS);
    state.removed = state.removed.filter((item) => item !== value);
  } else if (kind === "allowlist-remove") {
    const value = String(body?.value || "");
    state.allow = state.allow.filter((item) => item.value !== value);
    state.removed = addUnique(state.removed, value);
  }
  writeDemoState(state);
}

// Demo mode: the visitor's simulated deletions and allowlist entries apply to the live data, too.
export function applyDemoState(data) {
  if (!data?.demoMode) return data;
  const state = readDemoState();
  const gone = new Set([...state.unbanned, ...state.allow.filter((item) => !item.expiration || Date.parse(item.expiration) > Date.now()).map((item) => item.value)]);
  if (gone.size === 0) return data;
  const activeBans = (data.activeBans || []).filter((ban) => !gone.has(ban.ip));
  const endedBans = { ...(data.endedBans || {}) };
  for (const ip of gone) endedBans[ip] = "deleted";
  return { ...data, activeBans, endedBans, totals: { ...data.totals, activeBans: activeBans.length } };
}
