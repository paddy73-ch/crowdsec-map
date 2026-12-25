import { ArrowUpCircle, Hourglass, Loader2 } from "lucide-react";
import { t } from "../i18n/index.js";
import { updateLabel } from "../lib/updateLabel.js";

// Spinner while the update runs. Yellow arrow: the update can be installed. Grey hourglass: released, but its image is not there yet.
export function UpdateBadge({ updateStatus, onClick, size, showVersion = false }) {
  const pending = updateStatus?.state === "update_pending";
  if (!pending && updateStatus?.state !== "update_available") return null;
  const label = updateStatus.updating ? t("Updating… the page reloads when the new version is up.") : updateLabel(updateStatus);
  const updating = Boolean(updateStatus.updating);
  const Icon = updating ? Loader2 : pending ? Hourglass : ArrowUpCircle;
  return (
    <button type="button" className={pending ? "updateBadge pending" : "updateBadge"} onClick={onClick} title={label} aria-label={label}>
      {showVersion && <>v{updateStatus.latestVersion} </>}<Icon size={size} className={updating ? "spin" : ""} />
    </button>
  );
}
