import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { deliver } from "./notifyChannels.js";
import { banNotificationsConfigured } from "./banNotify.js";
import { readWeeklyHistory } from "./history.js";

// Weekly report of the last 7 days as one message, on BAN_NOTIFY_WEEKLY_DAY
// (1 = Monday ... 7 = Sunday) at BAN_NOTIFY_DIGEST_HOUR, local time of the container (TZ).
// The numbers come from the stored alert history, so sending it never asks CrowdSec
// for the alert list. The same function feeds other consumers (for example MCP).

export async function buildWeeklyReport(deps = {}) {
  return (deps.readHistory || readWeeklyHistory)({ days: 7, now: deps.now ? deps.now().getTime() : undefined });
}

function change(current, previous) {
  if (!previous) return current ? "new" : "same";
  const percent = Math.round(((current - previous) / previous) * 100);
  return percent === 0 ? "same" : `${percent > 0 ? "+" : ""}${percent}%`;
}

export function formatWeeklyReport(report) {
  const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const compare = report.comparable ? ` (last week ${report.previousAlerts}, ${change(report.alerts, report.previousAlerts)})` : "";
  const lines = [
    `${plural(report.alerts, "attack")} from ${plural(report.ips, "IP")}${compare}.`,
    report.bansComplete
      ? `${plural(report.bannedIps, "IP")} banned.`
      : `${plural(report.bannedIps, "IP")} banned (counted from the alerts recorded since the update, earlier ones are unknown).`,
    "",
    report.scenarios.length ? "Top scenarios:" : null,
    ...report.scenarios.map((item) => `  ${item.alerts}× ${item.scenario} (${plural(item.ips, "IP")})`),
    report.countries.length ? `Top countries: ${report.countries.slice(0, 3).map((item) => `${item.country} ${item.alerts}`).join(", ")}` : null,
    report.providers.length ? "Top providers:" : null,
    ...report.providers.map((item) => `  ${item.alerts}× ${item.provider} (${plural(item.ips, "IP")})`),
    !report.comparable ? "New providers: not available yet, the history is shorter than two weeks." : null,
    report.comparable && !report.newProviders.length ? "New providers: none." : null,
    report.newProviders.length ? "New providers:" : null,
    ...report.newProviders.slice(0, 8).map((item) => `  ${item.label} (${plural(item.alerts, "alert")}, ${plural(item.ips, "IP")})`),
    report.newProviders.length > 8 ? `  … and ${report.newProviders.length - 8} more` : null
  ];
  return lines.filter((line) => line !== null).join("\n");
}

export function weeklyActive() {
  return Boolean(config.banNotifyWeekly) && banNotificationsConfigured() && !config.demoMode;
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

// Sends the report when the configured weekday and hour have come and it was not sent today.
export async function maybeSendWeeklyReport(deps = {}) {
  if (!weeklyActive()) return null;
  const now = deps.now ? deps.now() : new Date();
  const weekday = now.getDay() === 0 ? 7 : now.getDay();
  if (weekday !== config.banNotifyWeeklyDay || now.getHours() < config.banNotifyDigestHour) return null;
  const day = localDay(now);
  if ((await readLastSent(config.weeklyFile)) === day) return null;
  const report = await buildWeeklyReport(deps);
  await (deps.send || sendWeeklyReport)(report);
  await writeLastSent(config.weeklyFile, day);
  return report;
}

let timer = null;

export function startWeeklyReportScheduler() {
  if (timer) return;
  let lastError = "";
  timer = setInterval(() => {
    maybeSendWeeklyReport()
      .then(() => { lastError = ""; })
      .catch((error) => {
        if (error.message !== lastError) console.error(`Weekly report failed: ${error.message}`);
        lastError = error.message;
      });
  }, 60 * 1000);
  timer.unref?.();
}

export async function sendWeeklyReport(report) {
  const link = config.appUrl || "";
  await deliver({
    event: "weekly",
    payload: { event: "weekly", ...report, ...(link ? { url: link } : {}) },
    title: `CrowdSec weekly report: ${report.alerts} attacks, ${report.bannedIps} IPs banned`,
    message: formatWeeklyReport(report),
    priority: 3,
    click: link || undefined
  });
}
