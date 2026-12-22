// Honeypot display level on the Live page (kept free of imports so tests can load it).
export function isHoneypotAlert(item) {
  return String(item.origin || "").trim() === "honeypot";
}

// Honeypot display level on the Live page: "show" (everything), "list" (hidden from table, tiles and chart, map dots stay),
// "nomap" (shown in table, tiles and chart, no map dots) or "all" (hidden everywhere, map included).
export const HONEYPOT_MODES = ["show", "list", "nomap", "all"];

export function honeypotHiddenInList(mode) {
  return mode === "list" || mode === "all";
}

export function honeypotHiddenOnMap(mode) {
  return mode === "nomap" || mode === "all";
}

export function applyHoneypotMode(attacks, mode) {
  const withoutHoneypot = () => attacks.filter((item) => !isHoneypotAlert(item));
  return {
    listAttacks: honeypotHiddenInList(mode) ? withoutHoneypot() : attacks,
    mapAttacks: honeypotHiddenOnMap(mode) ? withoutHoneypot() : attacks
  };
}

// Sidebar and metric tiles follow the list level: with honeypot hidden they no longer count honeypot hits.
export function withoutHoneypotAlerts(data) {
  if (!data?.alerts) return data;
  const alerts = data.alerts.filter((item) => !isHoneypotAlert(item));
  if (alerts.length === data.alerts.length) return data;
  const activeBans = (data.activeBans || []).filter((ban) => ban.origin !== "honeypot");
  return {
    ...data,
    alerts,
    activeBans,
    totals: {
      ...data.totals,
      alerts: alerts.length,
      countries: new Set(alerts.map((item) => item.country).filter(Boolean)).size,
      scenarios: new Set(alerts.map((item) => item.scenario).filter(Boolean)).size,
      bans: alerts.filter((item) => item.decisionType === "ban").length,
      activeBans: activeBans.length
    }
  };
}
