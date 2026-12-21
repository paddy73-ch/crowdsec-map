import { ArrowUpCircle, Hourglass } from "lucide-react";
import { updateLabel } from "../lib/updateLabel.js";

// Yellow arrow: the update can be installed. Grey hourglass: released, but its image is not there yet.
export function UpdateBadge({ updateStatus, onClick, size, showVersion = false }) {
  const pending = updateStatus?.state === "update_pending";
  if (!pending && updateStatus?.state !== "update_available") return null;
  const label = updateLabel(updateStatus);
  const Icon = pending ? Hourglass : ArrowUpCircle;
  return (
    <button type="button" className={pending ? "updateBadge pending" : "updateBadge"} onClick={onClick} title={label} aria-label={label}>
      {showVersion && <>v{updateStatus.latestVersion} </>}<Icon size={size} />
    </button>
  );
}
