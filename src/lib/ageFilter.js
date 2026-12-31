// Time range of the Live filters: a fixed choice (15 minutes, 1 hour, 24 hours, all) or the hour slider ("hours", 1 to MAX_SLIDER_HOURS).
export const MAX_SLIDER_HOURS = 48;

export function ageLimitMs(filters) {
  if (filters.age === "hours") return Math.min(Math.max(1, Number(filters.hours) || 1), MAX_SLIDER_HOURS) * 3600000;
  return filters.age === "15m" ? 900000 : filters.age === "1h" ? 3600000 : filters.age === "24h" ? 86400000 : 0;
}
