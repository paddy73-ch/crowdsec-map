// Time range of the Live filters: the selection (15 minutes, 1 hour, 24 hours, all) and the hour slider below it.
export function ageLimitMs(filters) {
  let limit = filters.age === "15m" ? 900000 : filters.age === "1h" ? 3600000 : filters.age === "24h" ? 86400000 : 0;
  // The slider narrows "24 hours" and "All" further (null = slider at its end, no extra limit).
  if (filters.hours > 0 && (filters.age === "24h" || filters.age === "all")) limit = Math.min(limit || Infinity, filters.hours * 3600000);
  return limit;
}

// How many hours back the "All current alerts" slider reaches: the age of the oldest alert the Live view holds (CrowdSec keeps alerts as long as its max_age says).
export function alertSpanHours(attacks, now = Date.now()) {
  let oldest = now;
  for (const item of attacks) {
    const time = new Date(item.createdAt).getTime();
    if (time < oldest) oldest = time;
  }
  return Math.max(1, Math.ceil((now - oldest) / 3600000));
}
