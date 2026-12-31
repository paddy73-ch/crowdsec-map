// Time range of the Live filters: a fixed choice (15 minutes, 1 hour, 24 hours, all) or the hour slider ("hours", 1 to MAX_SLIDER_HOURS).
export const MAX_SLIDER_HOURS = 48;

export function ageLimitMs(filters) {
  if (filters.age === "hours") return Math.min(Math.max(1, Number(filters.hours) || 1), MAX_SLIDER_HOURS) * 3600000;
  return filters.age === "15m" ? 900000 : filters.age === "1h" ? 3600000 : filters.age === "24h" ? 86400000 : 0;
}

// The time range is remembered per browser; 24 hours until something is stored.
export const AGE_STORAGE_KEY = "crowdsec-map:live-time-range";
const FIXED_AGES = ["15m", "1h", "24h", "all"];

export function parseStoredAge(raw) {
  try {
    const stored = JSON.parse(raw);
    if (FIXED_AGES.includes(stored?.age)) return { age: stored.age, hours: null };
    const hours = Number(stored?.hours);
    if (stored?.age === "hours" && Number.isInteger(hours) && hours >= 1 && hours <= MAX_SLIDER_HOURS) return { age: "hours", hours };
  } catch { /* nothing usable stored */ }
  return { age: "24h", hours: null };
}

export function readStoredAge(storage = globalThis.localStorage) {
  try { return parseStoredAge(storage.getItem(AGE_STORAGE_KEY)); } catch { return parseStoredAge(null); }
}
