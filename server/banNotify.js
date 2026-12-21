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
  const filter = new Set(config.banNotifyScenarios.map((s) => normalizeScenario(s)));
  if (filter.size === 0) return true;
  return filter.has(normalizeScenario(scenario));
}

export function originIsAllowed(ban) {
  const origin = String(ban?.origin || "").trim().toLowerCase();
  return config.banNotifyOrigins.some((allowed) => String(allowed || "").trim().toLowerCase() === origin);
}

export async function notifyNewBans(bans, source) {
  if (!banNotificationsConfigured()) return;
  if (source === "sample" || source === "demo-snapshot") return;

  const link = config.appUrl ? config.appUrl : undefined;
  const notifiedAt = new Date().toISOString();

  await Promise.allSettled(
    bans
      .filter((ban) => originIsAllowed(ban) && scenarioAllowed(ban.scenario))
      .map((ban) => sendBanNotification(ban, link, notifiedAt))
  );
}

async function sendBanNotification(ban, link, notifiedAt) {
  const payload = {
    event: "ban",
    ip: ban.ip,
    scenario: ban.scenario,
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
        `Scenario: ${ban.scenario || "ban"}`,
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
