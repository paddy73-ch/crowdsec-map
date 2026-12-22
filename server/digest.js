import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { banNotificationsConfigured, scenarioMatches } from "./banNotify.js";
import { successfulRequests } from "./alertSuccess.js";
import { readRecentLapiAlerts } from "./sources.js";

// Daily summary of the last 24 hours as one Gotify / webhook message, at
// BAN_NOTIFY_DIGEST_HOUR (local time of the container, TZ). It counts every
// alert, also those of scenarios excluded from ban messages, so silenced noise
// stays visible as a number.

const TOP = 8;

export function buildDigest(alerts, now = new Date()) {
  const ips = new Set();
  const byScenario = new Map();
  const countries = new Map();
  let bans = 0;
  let silenced = 0;
  const succeeded = [];
  for (const alert of alerts) {
    ips.add(alert.ip);
    if (alert.decisionType === "ban") bans += 1;
    if ((config.banNotifyExcludedScenarios || []).some((entry) => scenarioMatches(entry, alert.scenario))) silenced += 1;
    const entry = byScenario.get(alert.scenario) || { scenario: alert.scenario, alerts: 0, ips: new Set() };
    entry.alerts += 1;
    entry.ips.add(alert.ip);
    byScenario.set(alert.scenario, entry);
    if (alert.country) countries.set(alert.country, (countries.get(alert.country) || 0) + 1);
    if (successfulRequests(alert).length) succeeded.push(alert);
  }
  const scenarios = [...byScenario.values()]
    .sort((a, b) => b.alerts - a.alerts || a.scenario.localeCompare(b.scenario))
    .map((entry) => ({ scenario: entry.scenario, alerts: entry.alerts, ips: entry.ips.size }));
  return {
    from: new Date(now.getTime() - 24 * 3_600_000).toISOString(),
    to: now.toISOString(),
    alerts: alerts.length,
    ips: ips.size,
    bans,
    silenced,
    possiblySucceeded: succeeded.length,
    scenarios,
    topCountries: [...countries.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([country, count]) => ({ country, count }))
  };
}

export function formatDigest(digest) {
  const lines = [
    `${digest.alerts} alerts from ${digest.ips} IPs, ${digest.bans} bans.`,
    digest.possiblySucceeded ? `Possibly successful (2xx): ${digest.possiblySucceeded} alert${digest.possiblySucceeded === 1 ? "" : "s"}, see the separate messages.` : "Possibly successful (2xx): none.",
    digest.silenced ? `${digest.silenced} of them from scenarios excluded from ban messages.` : null,
    "",
    "Scenarios:",
    ...digest.scenarios.slice(0, TOP).map((item) => `  ${item.alerts}× ${item.scenario} (${item.ips} IP${item.ips === 1 ? "" : "s"})`),
    digest.scenarios.length > TOP ? `  … and ${digest.scenarios.length - TOP} more` : null,
    digest.topCountries.length ? `Top countries: ${digest.topCountries.map((item) => `${item.country} ${item.count}`).join(", ")}` : null
  ];
  return lines.filter((line) => line !== null).join("\n");
}

export function digestActive() {
  return Boolean(config.banNotifyDigest) && banNotificationsConfigured() && !config.demoMode;
}

function localDay(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

async function readLastSent(file) {
  try {
    return JSON.parse(await readFile(file, "utf8")).lastSentDay || "";
  } catch {
    return "";
  }
}

async function writeLastSent(file, day) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify({ lastSentDay: day }));
  await rename(`${file}.tmp`, file);
}

// Sends the digest when the configured hour has come and it was not sent today.
export async function maybeSendDigest(deps = {}) {
  if (!digestActive()) return null;
  const now = deps.now ? deps.now() : new Date();
  if (now.getHours() < config.banNotifyDigestHour) return null;
  const day = localDay(now);
  const file = config.digestFile;
  if ((await readLastSent(file)) === day) return null;
  const alerts = await (deps.readAlerts || (() => readRecentLapiAlerts("24h")))();
  const digest = buildDigest(alerts, now);
  await (deps.send || sendDigest)(digest);
  await writeLastSent(file, day);
  return digest;
}

let timer = null;

export function startDigestScheduler() {
  if (timer) return;
  let lastError = "";
  timer = setInterval(() => {
    maybeSendDigest()
      .then(() => { lastError = ""; })
      .catch((error) => {
        if (error.message !== lastError) console.error(`Daily digest failed: ${error.message}`);
        lastError = error.message;
      });
  }, 60 * 1000);
  timer.unref?.();
}

export async function sendDigest(digest) {
  const link = config.appUrl || "";
  const title = `CrowdSec daily summary: ${digest.alerts} alerts, ${digest.bans} bans`;
  if (config.banNotifyWebhookUrl) {
    const response = await fetch(config.banNotifyWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "digest", ...digest, ...(link ? { url: link } : {}) }),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`webhook returned HTTP ${response.status}`);
  }
  if (config.banNotifyGotifyUrl && config.banNotifyGotifyToken) {
    const response = await fetch(`${config.banNotifyGotifyUrl}/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Gotify-Key": config.banNotifyGotifyToken },
      body: JSON.stringify({
        title,
        message: formatDigest(digest),
        priority: digest.possiblySucceeded ? 6 : 3,
        extras: {
          "client::display": { contentType: "text/plain" },
          ...(link ? { "client::notification": { click: { url: link } } } : {})
        }
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`gotify returned HTTP ${response.status}`);
  }
}
