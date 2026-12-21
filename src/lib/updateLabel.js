export function updateLabel({ state, latestVersion, imageOverdue }) {
  if (state === "update_available") return `Update available: v${latestVersion}`;
  if (state === "update_pending") return imageOverdue ? `v${latestVersion} released, image not available yet` : `v${latestVersion} released, image is still being built`;
  if (state === "current") return "Up to date";
  if (state === "disabled") return "Update check disabled (UPDATE_CHECK=false)";
  return "Check unavailable";
}
