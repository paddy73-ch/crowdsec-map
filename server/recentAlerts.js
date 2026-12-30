// First answer for the live map: only the alerts of the last N hours, so a phone can draw the map
// while the full list (all alerts the app holds) is still on its way. The totals stay those of the full list.
export function recentHoursFromQuery(value) {
  const hours = Number(value);
  return Number.isFinite(hours) && hours > 0 ? hours : 0;
}

export function limitToRecent(payload, hours, now = Date.now()) {
  if (!hours) return payload;
  const cutoff = now - hours * 3600 * 1000;
  const alerts = (payload.alerts || []).filter((alert) => {
    const time = Date.parse(alert.createdAt);
    // An alert without a usable time stays in, like the age filter in the browser treats it.
    return !Number.isFinite(time) || time >= cutoff;
  });
  return { ...payload, alerts, partial: true };
}
