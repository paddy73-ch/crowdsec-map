import { config } from "./config.js";
import { readActiveBans } from "./sources.js";
import { trackBans } from "./banTracker.js";
import { banNotificationsConfigured, notifyNewBans } from "./banNotify.js";

let watcherTimer = null;

// Polls the active bans in the background, so new bans are notified even
// when no browser fetches /api/attacks. New bans are detected through the
// shared ban tracker state (trackBans), so the dashboard-triggered path in
// buildAttacksResponse does not notify the same ban twice.
export function startBanNotifyWatcher() {
  if (watcherTimer) return;
  watcherTimer = setInterval(() => {
    pollNewBans().catch((error) => console.error(`Ban notification poll failed: ${error.message}`));
  }, Math.max(1, config.refreshSeconds) * 1000);
}

export function stopBanNotifyWatcher() {
  if (watcherTimer) {
    clearInterval(watcherTimer);
    watcherTimer = null;
  }
}

async function pollNewBans() {
  if (!banNotificationsConfigured()) return;

  let bans;
  try {
    bans = await readActiveBans();
  } catch (error) {
    console.error(`Ban notification poll failed to read active bans: ${error.message}`);
    return;
  }
  if (!Array.isArray(bans)) return;

  let added = [];
  try {
    ({ added } = await trackBans(bans));
  } catch (error) {
    console.error(`Ban notification poll failed to track bans: ${error.message}`);
    return;
  }
  if (added.length > 0) {
    await notifyNewBans(added, config.dataSource).catch((error) => console.error(`Ban notification failed: ${error.message}`));
  }
}
