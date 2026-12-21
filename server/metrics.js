// Prometheus text exposition (version 0.0.4) for GET /metrics.
// Everything is a gauge built from the same data as the dashboard: the alerts
// CrowdSec currently lists, and the active bans. Nothing is counted over time
// here; use Prometheus functions (delta, max_over_time) on the gauges.

function escapeLabel(value) {
  return String(value).replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll('"', '\\"');
}

function sample(name, labels, value) {
  const pairs = Object.entries(labels || {}).map(([key, label]) => `${key}="${escapeLabel(label)}"`);
  return `${name}${pairs.length ? `{${pairs.join(",")}}` : ""} ${value}`;
}

function countBy(items, pick) {
  const counts = new Map();
  for (const item of items) {
    const key = pick(item) || "unknown";
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function uniqueIpsByCountry(items) {
  const byCountry = new Map();
  for (const item of items) {
    if (!item.ip) continue;
    const key = item.country || "unknown";
    if (!byCountry.has(key)) byCountry.set(key, new Set());
    byCountry.get(key).add(item.ip);
  }
  return [...byCountry.entries()].map(([country, ips]) => [country, ips.size]).sort((a, b) => a[0].localeCompare(b[0]));
}

export function renderMetrics({ alerts = [], activeBans = [], warning = "", version = "" } = {}) {
  const lines = [];
  const metric = (name, help, rows) => {
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`, ...rows);
  };

  metric("crowdsec_map_build_info", "Version of CrowdSec Map (always 1).", [sample("crowdsec_map_build_info", { version: version || "unknown" }, 1)]);
  metric("crowdsec_map_source_ok", "1 when the active bans could be read, 0 when reading failed.", [sample("crowdsec_map_source_ok", {}, warning.includes("active-bans:") ? 0 : 1)]);
  metric("crowdsec_map_alerts", "Alerts in the list CrowdSec Map currently shows.", [sample("crowdsec_map_alerts", {}, alerts.length)]);
  metric("crowdsec_map_alerts_by_country", "Current alerts per source country (ISO code).",
    countBy(alerts, (alert) => alert.country).map(([country, count]) => sample("crowdsec_map_alerts_by_country", { country }, count)));
  metric("crowdsec_map_alerts_by_scenario", "Current alerts per scenario.",
    countBy(alerts, (alert) => alert.scenario).map(([scenario, count]) => sample("crowdsec_map_alerts_by_scenario", { scenario }, count)));
  metric("crowdsec_map_attackers_by_country", "Distinct attacker IPs in the current alerts, per country.",
    uniqueIpsByCountry(alerts).map(([country, count]) => sample("crowdsec_map_attackers_by_country", { country }, count)));
  metric("crowdsec_map_active_bans", "Active bans (decisions of type ban).", [sample("crowdsec_map_active_bans", {}, activeBans.length)]);
  metric("crowdsec_map_active_bans_by_country", "Active bans per country (ISO code).",
    countBy(activeBans, (ban) => ban.country).map(([country, count]) => sample("crowdsec_map_active_bans_by_country", { country }, count)));
  metric("crowdsec_map_active_bans_by_origin", "Active bans per origin (crowdsec, cscli, CAPI, lists ...).",
    countBy(activeBans, (ban) => ban.origin).map(([origin, count]) => sample("crowdsec_map_active_bans_by_origin", { origin }, count)));

  return `${lines.join("\n")}\n`;
}
