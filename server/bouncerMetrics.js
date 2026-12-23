import { config } from "./config.js";
import { demoBouncerMetrics } from "./demoData.js";
import { DOCKER_HINT, SOCKET_SETUP_HINT, isDockerUnavailable, runCscli } from "./actions.js";

// What the bouncers did, from `cscli metrics show bouncers -o json`.
// Display only. Format checked against CrowdSec v1.8.2
// (cmd/crowdsec-cli/climetrics/statbouncer.go): the answer is
// {"bouncers": {"<bouncer>": {"<origin>": {"<metric>": {"<unit>": <number>}}}}}.
// Metrics: "dropped" (blocked), "processed" (checked) and "active_decisions" (unit "ip").
// A metric without origin (processed) has the empty string as origin. The origin tells where
// a block came from: "crowdsec" (your own detections), "CAPI" (community blocklist), "cscli"
// (manual bans) or "lists:<name>" (a subscribed blocklist).
// Only bouncers that send usage metrics show up (new enough bouncers; the Zoraxy plugin does).
// CrowdSec adds up the reports it still stores, so the numbers are not "since forever".

const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
// Units of one bouncer can differ (nginx counts requests, a firewall packets and bytes): show one.
const UNIT_ORDER = ["request", "packet", "byte"];

function pickUnit(units) {
  const found = units.filter((unit) => unit !== "ip");
  return UNIT_ORDER.find((unit) => found.includes(unit)) || found[0] || "";
}

const unitsOf = (metric) => (metric && typeof metric === "object" ? Object.keys(metric) : []);
const valueOf = (metric, unit) => (metric && typeof metric === "object" && unit ? num(metric[unit]) : 0);

export function normalizeBouncerMetrics(payload) {
  const table = payload && typeof payload === "object" && payload.bouncers && typeof payload.bouncers === "object" ? payload.bouncers : payload;
  if (!table || typeof table !== "object" || Array.isArray(table)) return [];
  return Object.entries(table)
    .filter(([, origins]) => origins && typeof origins === "object" && !Array.isArray(origins))
    .map(([name, origins]) => {
      const entries = Object.entries(origins).filter(([, metrics]) => metrics && typeof metrics === "object");
      const unit = pickUnit(entries.flatMap(([, metrics]) => unitsOf(metrics.dropped))) || pickUnit(entries.flatMap(([, metrics]) => unitsOf(metrics.processed))) || "request";
      let blocked = 0;
      let processed = null;
      let active = 0;
      const rows = [];
      for (const [origin, metrics] of entries) {
        if (metrics.processed && unitsOf(metrics.processed).includes(unit)) processed = (processed || 0) + valueOf(metrics.processed, unit);
        // Metrics without origin (processed) have an empty origin and are only counted above.
        if (!origin) continue;
        const dropped = valueOf(metrics.dropped, unit);
        const ips = valueOf(metrics.active_decisions, "ip");
        blocked += dropped;
        active += ips;
        if (dropped > 0 || ips > 0) rows.push({ origin, blocked: dropped, active: ips });
      }
      rows.sort((a, b) => b.blocked - a.blocked || b.active - a.active || a.origin.localeCompare(b.origin));
      return { name, unit, blocked, processed, active, origins: rows };
    })
    .sort((a, b) => b.blocked - a.blocked || a.name.localeCompare(b.name));
}

export async function readBouncerMetrics() {
  const base = { bouncers: [], available: false };
  if (config.demoMode) return { ...base, available: true, demoMode: true, bouncers: normalizeBouncerMetrics(demoBouncerMetrics()) };
  if (!config.crowdsecContainer) return { ...base, warning: `Bouncer numbers are not read. ${SOCKET_SETUP_HINT}` };
  try {
    const { stdout } = await runCscli(["metrics", "show", "bouncers", "-o", "json"]);
    const start = stdout.indexOf("{");
    return { ...base, available: true, bouncers: normalizeBouncerMetrics(JSON.parse(start >= 0 ? stdout.slice(start) : "{}")) };
  } catch (error) {
    if (isDockerUnavailable(error)) return { ...base, warning: DOCKER_HINT };
    const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").slice(-1)[0];
    return { ...base, warning: `cscli failed: ${detail}. This needs the prometheus section enabled in CrowdSec's config.yaml.` };
  }
}

export function describeBouncerMetrics(info) {
  if (!info.available) return { status: "info", detail: info.warning || "Not available." };
  if (info.bouncers.length === 0) {
    return { status: "info", detail: "No bouncer reports usage numbers to CrowdSec. Older bouncers do not, so they do not show up here even when they work; the Bouncer status in the sidebar still shows whether they pull." };
  }
  const names = info.bouncers.slice(0, 3).map((item) => item.name).join(", ");
  const more = info.bouncers.length > 3 ? ` and ${info.bouncers.length - 3} more` : "";
  const origins = new Map();
  for (const item of info.bouncers) for (const row of item.origins) origins.set(row.origin, (origins.get(row.origin) || 0) + row.blocked);
  const top = [...origins].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1])[0];
  const sameUnit = info.bouncers.every((item) => item.unit === info.bouncers[0].unit);
  const topNote = top && sameUnit ? ` Most blocks came from "${top[0]}".` : "";
  // Bouncers count in different units, so there is no grand total.
  const detail = `${info.bouncers.length} bouncer${info.bouncers.length === 1 ? "" : "s"} report numbers (${names}${more}); counts are from the reports CrowdSec still keeps, each in its bouncer's own unit.${topNote} Bouncers without usage reports are not listed.`;
  return { status: "info", detail, bouncerMetrics: info.bouncers };
}

export async function checkBouncerMetrics() {
  return describeBouncerMetrics(await readBouncerMetrics());
}
