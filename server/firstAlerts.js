// First answer for the live map: only the alerts CrowdSec detected itself (origin "crowdsec"), so a phone can
// draw the map while the full list (honeypot, community lists and so on) is still on its way.
// The totals stay those of the full list.
export function limitToOrigin(payload, origin) {
  if (!origin) return payload;
  const wanted = String(origin).toLowerCase();
  const alerts = (payload.alerts || []).filter((alert) => String(alert.origin || "").toLowerCase() === wanted);
  return { ...payload, alerts, partial: true };
}
