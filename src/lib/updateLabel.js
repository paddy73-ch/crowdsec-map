import { t } from "../i18n/index.js";
export function updateLabel({ state, latestVersion, imageOverdue }) {
  if (state === "update_available") return t("Update available: v{latestVersion}", { latestVersion });
  if (state === "update_pending") return imageOverdue ? t("v{latestVersion} released, image not available yet", { latestVersion }) : t("v{latestVersion} released, image is still being built", { latestVersion });
  if (state === "current") return t("Up to date");
  if (state === "disabled") return t("Update check disabled (UPDATE_CHECK=false)");
  return t("Check unavailable");
}
