import { isInternalIp } from "../../server/internalIp.js";
import { HONEYPOT_MODES } from "./honeypotMode.js";
import { HIDE_INTERNAL_STORAGE_KEY, HONEYPOT_MODE_STORAGE_KEY, HOME_STORAGE_KEY, MAX_TIMELINE_ROWS, RANK_MODES, RANK_MODE_STORAGE_PREFIX, REFRESH_OPTIONS, REFRESH_STORAGE_KEY, THEME_STORAGE_KEY, TIMELINE_ROWS_STORAGE_KEY } from "./constants.js";

export function parseHomeInput(latValue, lonValue) {
  if (String(latValue).trim() === "" || String(lonValue).trim() === "") return null;
  const latitude = Number(String(latValue).trim().replace(",", "."));
  const longitude = Number(String(lonValue).trim().replace(",", "."));
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

export function readStoredHome() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(HOME_STORAGE_KEY) || "null");
    return stored ? parseHomeInput(stored.latitude, stored.longitude) : null;
  } catch {
    return null;
  }
}

export function withoutInternalAlerts(data) {
  if (!data?.alerts) return data;
  const alerts = data.alerts.filter((item) => !isInternalIp(item.ip));
  if (alerts.length === data.alerts.length) return data;
  return {
    ...data,
    alerts,
    activeBans: (data.activeBans || []).filter((ban) => !isInternalIp(ban.ip)),
    totals: {
      ...data.totals,
      alerts: alerts.length,
      countries: new Set(alerts.map((item) => item.country).filter(Boolean)).size,
      scenarios: new Set(alerts.map((item) => item.scenario).filter(Boolean)).size,
      bans: alerts.filter((item) => item.decisionType === "ban").length,
      activeBans: (data.activeBans || []).filter((ban) => !isInternalIp(ban.ip)).length
    }
  };
}

export function readStoredHoneypotMode() {
  try {
    const stored = window.localStorage.getItem(HONEYPOT_MODE_STORAGE_KEY);
    return HONEYPOT_MODES.includes(stored) ? stored : "show";
  } catch {
    return "show";
  }
}

export function readStoredHideInternal() {
  try {
    return window.localStorage.getItem(HIDE_INTERNAL_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function readStoredRankMode(storageKey, fallback) {
  try {
    const stored = window.localStorage.getItem(`${RANK_MODE_STORAGE_PREFIX}:${storageKey}`);
    return RANK_MODES.some(([value]) => value === stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

export function readStoredTimelineRows() {
  try {
    const stored = Number(window.localStorage.getItem(TIMELINE_ROWS_STORAGE_KEY));
    return Number.isInteger(stored) ? Math.max(1, Math.min(MAX_TIMELINE_ROWS, stored)) : 1;
  } catch {
    return 1;
  }
}

export function readStoredRefreshSeconds() {
  try {
    const stored = Number(window.localStorage.getItem(REFRESH_STORAGE_KEY));
    return REFRESH_OPTIONS.some(([value]) => value === stored) ? stored : 30;
  } catch {
    return 30;
  }
}

export function readStoredTheme() {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}
