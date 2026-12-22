import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { banNotificationsConfigured, scenarioMatches } from "./banNotify.js";
import { readRecentLapiAlerts } from "./sources.js";

// An attack "may have worked" when one of the HTTP requests behind its alert was
// answered with 2xx: the path existed, for example a .env file or an admin page.
// The requests come from CrowdSec (see alertRequests.js), not from the log files.
// Some scenarios are about normal pages answered with 200 (crawling, bad user
// agents); they are listed in BAN_NOTIFY_SUCCESS_IGNORED_SCENARIOS.

const MAX_SHOWN = 3;
const POLL_MS = 60 * 1000;
const LOOKBACK = "15m";
const MAX_REMEMBERED = 1000;

export function successfulRequests(alert) {
  if (!alert || alert.origin === "honeypot") return [];
  if ((config.banNotifySuccessIgnoredScenarios || []).some((entry) => scenarioMatches(entry, alert.scenario))) return [];
  return (alert.requests || []).filter((request) => request.status >= 200 && request.status <= 299);
}

// For the dashboard: only the few successful requests, the rest stays on the server.
export function successSummary(alert) {
  const requests = successfulRequests(alert);
  return requests.length ? { succeededCount: requests.length, succeeded: requests.slice(0, MAX_SHOWN) } : {};
}

let notified = null;
let timer = null;
let saving = Promise.resolve();

async function loadNotified(file) {
  if (notified) return notified;
  try {
    notified = new Set(JSON.parse(await readFile(file, "utf8")).ids || []);
  } catch {
    notified = new Set();
  }
  return notified;
}

function saveNotified(file) {
  const ids = [...notified].slice(-MAX_REMEMBERED);
  notified = new Set(ids);
  saving = saving.then(async () => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, JSON.stringify({ ids }));
    await rename(`${file}.tmp`, file);
  }).catch((error) => console.error(`Could not save ${file}: ${error.message}`));
  return saving;
}

export function successNotificationsActive() {
  return Boolean(config.banNotifySuccess) && banNotificationsConfigured() && !config.demoMode;
}

// One check: alerts of the last minutes with a 2xx request that were not reported yet.
export async function checkAlertSuccess(deps = {}) {
  if (!successNotificationsActive()) return [];
  const file = config.successNotifyFile;
  const seen = await loadNotified(file);
  const alerts = await (deps.readAlerts || (() => readRecentLapiAlerts(LOOKBACK)))();
  const fresh = alerts.filter((alert) => !seen.has(String(alert.id)) && successfulRequests(alert).length > 0);
  if (!fresh.length) return [];
  const send = deps.send || sendSuccessNotification;
  for (const alert of fresh) {
    seen.add(String(alert.id));
    await send(alert, successfulRequests(alert)).catch((error) => console.error(`Success notification failed for ${alert.ip}: ${error.message}`));
  }
  await saveNotified(file);
  return fresh;
}

export function startAlertSuccessWatcher() {
  if (timer) return;
  let lastError = "";
  timer = setInterval(() => {
    checkAlertSuccess()
      .then(() => { lastError = ""; })
      .catch((error) => {
        // Log a lasting problem (for example no LAPI watcher login) once, not every minute.
        if (error.message !== lastError) console.error(`Success check failed: ${error.message}`);
        lastError = error.message;
      });
  }, POLL_MS);
  timer.unref?.();
}

// Tests only.
export function resetAlertSuccessState() {
  notified = null;
  if (timer) clearInterval(timer);
  timer = null;
}

function describe(request) {
  return `${request.status} ${request.method || "GET"} ${request.host || ""}${request.path || ""}`.trim();
}

async function sendSuccessNotification(alert, requests) {
  const link = config.appUrl || "";
  const payload = {
    event: "possible_success",
    ip: alert.ip,
    scenario: alert.scenario,
    origin: alert.origin,
    country: alert.country,
    createdAt: alert.createdAt,
    requests,
    ...(link ? { url: link } : {})
  };
  if (config.banNotifyWebhookUrl) {
    const response = await fetch(config.banNotifyWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`webhook returned HTTP ${response.status}`);
  }
  if (config.banNotifyGotifyUrl && config.banNotifyGotifyToken) {
    const clickUrl = link ? `${link}/#/ban/${alert.ip}` : undefined;
    const response = await fetch(`${config.banNotifyGotifyUrl}/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Gotify-Key": config.banNotifyGotifyToken },
      body: JSON.stringify({
        title: `Possible successful request: ${alert.ip}`,
        message: [
          `Scenario: ${alert.scenario}`,
          "Answered with 2xx:",
          ...requests.slice(0, 5).map((request) => `  ${describe(request)}`),
          requests.length > 5 ? `  … and ${requests.length - 5} more` : null,
          `IP: ${alert.ip}${alert.country ? ` (${alert.country})` : ""}`,
          "Check whether the target answered with real content."
        ].filter(Boolean).join("\n"),
        priority: 8,
        extras: {
          "client::display": { contentType: "text/plain" },
          ...(clickUrl ? { "client::notification": { click: { url: clickUrl } } } : {})
        }
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`gotify returned HTTP ${response.status}`);
  }
}
