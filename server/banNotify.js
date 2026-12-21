import { config } from "./config.js";

function normalizeScenario(value) {
  return String(value || "").replace(/^crowdsecurity\//, "").trim().toLowerCase();
}

export function banNotificationsEnabled() {
  return Boolean(config.banNotifyEnabled) && !config.demoMode;
}

function hasConfiguredChannel() {
  return Boolean(config.banNotifyWebhookUrl || (config.banNotifyGotifyUrl && config.banNotifyGotifyToken));
}

export function banNotificationsConfigured() {
  return banNotificationsEnabled() && hasConfiguredChannel();
}

function scenarioAllowed(scenario) {
  const name = normalizeScenario(scenario);
  const excluded = new Set((config.banNotifyExcludedScenarios || []).map((s) => normalizeScenario(s)));
  if (excluded.has(name)) return false;
  const filter = new Set(config.banNotifyScenarios.map((s) => normalizeScenario(s)));
  if (filter.size === 0) return true;
  return filter.has(name);
}

export function originIsAllowed(ban) {
  const origin = String(ban?.origin || "").trim().toLowerCase();
  return config.banNotifyOrigins.some((allowed) => String(allowed || "").trim().toLowerCase() === origin);
}

// One bucket per banned IP and origin: all scenarios that banned the address
// in the same refresh cycle go out as a single notification.
export function bucketBans(bans) {
  const buckets = new Map();
  for (const ban of bans) {
    const decisions = Array.isArray(ban.decisions) && ban.decisions.length > 0
      ? ban.decisions
      : [{ scenario: ban.scenario, origin: ban.origin }];
    for (const decision of decisions) {
      const candidate = { ...ban, scenario: decision.scenario, origin: decision.origin };
      if (!originIsAllowed(candidate) || !scenarioAllowed(candidate.scenario)) continue;
      const key = `${ban.ip}|${String(decision.origin || "").trim().toLowerCase()}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { ...candidate, scenarios: [] };
        delete bucket.decisions;
        buckets.set(key, bucket);
      }
      const scenario = decision.scenario || "ban";
      if (!bucket.scenarios.includes(scenario)) bucket.scenarios.push(scenario);
    }
  }
  return [...buckets.values()];
}

export async function notifyNewBans(bans, source) {
  if (!banNotificationsConfigured()) return;
  if (source === "sample" || source === "demo-snapshot") return;

  const link = config.appUrl ? config.appUrl : undefined;
  const notifiedAt = new Date().toISOString();

  await Promise.allSettled(bucketBans(bans).map((bucket) => sendBanNotification(bucket, link, notifiedAt)));
}

async function sendBanNotification(ban, link, notifiedAt) {
  const payload = {
    event: "ban",
    ip: ban.ip,
    scenario: ban.scenarios.join(", "),
    scenarios: ban.scenarios,
    scenarioCount: ban.scenarios.length,
    origin: ban.origin,
    country: ban.country,
    duration: ban.duration,
    createdAt: ban.createdAt,
    notifiedAt,
    ...(link ? { url: link } : {})
  };

  await sendWebhook(payload).catch((error) => console.error(`Ban webhook failed for ${ban.ip}: ${error.message}`));
  await sendGotify(ban, link).catch((error) => console.error(`Ban gotify failed for ${ban.ip}: ${error.message}`));
}

async function sendWebhook(payload) {
  if (!config.banNotifyWebhookUrl) return;
  const response = await fetch(config.banNotifyWebhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`webhook returned HTTP ${response.status}`);
}

async function sendGotify(ban, link) {
  if (!config.banNotifyGotifyUrl || !config.banNotifyGotifyToken) return;
  const clickUrl = link ? `${link}/#/ban/${ban.ip}` : undefined;
  const response = await fetch(`${config.banNotifyGotifyUrl}/message`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Gotify-Key": config.banNotifyGotifyToken },
    body: JSON.stringify({
      title: `New CrowdSec ban: ${ban.ip}`,
      message: [
        `IP: ${ban.ip}`,
        ban.scenarios.length > 1 ? `Scenarios (${ban.scenarios.length}): ${ban.scenarios.join(", ")}` : `Scenario: ${ban.scenarios[0] || "ban"}`,
        `Origin: ${ban.origin || "crowdsec"}`,
        ban.country ? `Country: ${ban.country}` : null,
        ban.duration ? `Duration: ${ban.duration}` : null,
        ban.createdAt ? `Created: ${ban.createdAt}` : null
      ].filter(Boolean).join("\n"),
      priority: 5,
      extras: {
        "client::display": { contentType: "text/plain" },
        ...(clickUrl ? { "client::notification": { click: { url: clickUrl } } } : {})
      }
    }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`gotify returned HTTP ${response.status}`);
}
