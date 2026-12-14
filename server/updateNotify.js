import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

// Sends one Gotify message per new release. The last notified version is kept in
// a file so a restart does not repeat it.
export function updateNotificationsEnabled() {
  return Boolean(config.gotifyUrl && config.gotifyToken) && !config.demoMode;
}

export async function notifyUpdateAvailable({ currentVersion, latestVersion, releaseUrl }) {
  if (!updateNotificationsEnabled()) return;
  if ((await readLastNotified()) === latestVersion) return;
  const link = config.appUrl ? `${config.appUrl}/#update` : releaseUrl;
  const response = await fetch(`${config.gotifyUrl}/message`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Gotify-Key": config.gotifyToken },
    body: JSON.stringify({
      title: `CrowdSec Map ${latestVersion} available`,
      message: `You run ${currentVersion}. ${config.appUrl ? "Tap to open the app and press Update now." : "See the release notes."}`,
      priority: 5,
      extras: {
        "client::display": { contentType: "text/plain" },
        ...(link ? { "client::notification": { click: { url: link } } } : {})
      }
    }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`Gotify returned HTTP ${response.status}`);
  await writeLastNotified(latestVersion);
}

async function readLastNotified() {
  try {
    return JSON.parse(await readFile(config.updateNotifiedFile, "utf8")).version || "";
  } catch {
    return "";
  }
}

async function writeLastNotified(version) {
  await mkdir(path.dirname(config.updateNotifiedFile), { recursive: true });
  await writeFile(config.updateNotifiedFile, JSON.stringify({ version }), "utf8");
}
