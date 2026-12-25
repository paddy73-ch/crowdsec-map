import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import changelogText from "../../CHANGELOG.md?raw";
import { APP_VERSION } from "../lib/constants.js";
import { formatChangelogDate } from "../lib/format.js";
import { actionFetch } from "../lib/actionFetch.js";
import { updateLabel } from "../lib/updateLabel.js";
import { UpdateCheckButton } from "./UpdateCheckButton.jsx";
import { t } from "../i18n/index.js";

// Minimal renderer for the subset of Markdown used in CHANGELOG.md.
function renderInline(text) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    return part.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  });
}

export function ChangelogModal({ onClose, updateStatus, updateChecking, onCheckUpdate, onUpdateRunning, updateError = "", onUpdateFailed }) {
  const pending = updateStatus?.state === "update_pending";
  // The bundled changelog ends at the running version; the notes of a newer release come from GitHub in the same format.
  const text = updateStatus?.releaseNotes ? changelogText.replace(/^## /m, () => `${updateStatus.releaseNotes}\n\n## `) : changelogText;
  const blocks = [];
  let list = null;
  text.split("\n").forEach((line, index) => {
    const bullet = line.match(/^\s*[*-]\s+(.*)$/);
    if (bullet) {
      if (!list) { list = []; blocks.push(<ul key={`l${index}`}>{list}</ul>); }
      list.push(<li key={index}>{renderInline(bullet[1])}</li>);
      return;
    }
    list = null;
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const Tag = `h${heading[1].length + 2}`;
      // release-please writes "## [0.7.0](compare-url) (2026-12-11)": show the date as its own muted label.
      const release = heading[1].length === 2 && heading[2].match(/^(.*?)\s*\((\d{4}-\d{2}-\d{2})\)\s*$/);
      blocks.push(release
        ? <Tag key={index} className="changelogRelease"><span>{renderInline(release[1])}</span><time dateTime={release[2]}>{formatChangelogDate(release[2])}</time></Tag>
        : <Tag key={index}>{renderInline(heading[2])}</Tag>);
    } else if (line.trim()) {
      blocks.push(<p key={index}>{renderInline(line)}</p>);
    }
  });
  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="hiddenMenuModal changelogModal" role="dialog" aria-modal="true" aria-labelledby="changelog-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="changelog-title">{t("Changelog")}</h3>
            <p>{t("Running {version}", { version: APP_VERSION })}</p>
          </div>
          <div className="changelogActions">
            <UpdateCheckButton className="changelogUpdateCheck" updateStatus={updateStatus} checking={updateChecking} onCheck={onCheckUpdate} size={16} />
            <button type="button" onClick={onClose} title={t("Close")} aria-label={t("Close")}>
              <X size={18} />
            </button>
          </div>
        </header>
        {updateStatus?.state === "update_available" && <div className="updateNotice">
          <strong>{t("Update available: v{latestVersion}", { latestVersion: updateStatus.latestVersion })}</strong>
          {updateStatus.selfUpdate
            ? <SelfUpdate currentVersion={updateStatus.currentVersion} running={Boolean(updateStatus.updating)} onRunning={onUpdateRunning} error={updateError} onFailed={onUpdateFailed} />
            : <span>{t("Docker Compose:")} <code>docker compose pull &amp;&amp; docker compose up -d</code> · {t("Unraid: Force Update")}</span>}
          <a href={updateStatus.releaseUrl} target="_blank" rel="noreferrer">{t("Release notes")}</a>
        </div>}
        {pending && <div className="updateNotice pending">
          <strong>{updateLabel(updateStatus)}</strong>
          <span>{updateStatus.imageOverdue ? t("The build may have failed. The update can be installed once the image is there; the changes are already listed below.") : t("Usually ready within a few minutes. The update can be installed once the image is there; the changes are already listed below.")}</span>
          <a href={updateStatus.releaseUrl} target="_blank" rel="noreferrer">{t("Release notes")}</a>
        </div>}
        <div className="hiddenMenuContent changelogBody">{blocks}</div>
      </section>
    </div>
  );
}

const UPDATE_POLL_MS = 3000;

const UPDATE_TIMEOUT_MS = 3 * 60 * 1000;

// Triggers Watchtower, then reloads once the restarted app reports a new version.
function SelfUpdate({ currentVersion, running, onRunning, error = "", onFailed }) {
  const [localPhase, setPhase] = useState("idle");
  const phase = running ? "running" : localPhase;
  const [message, setMessage] = useState("");
  const timer = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    // The wait keeps going when the dialog is closed, so the page still reloads (the badge shows the progress).
    return () => { mounted.current = false; };
  }, []);

  const waitForRestart = (deadline) => {
    timer.current = window.setTimeout(async () => {
      try {
        const payload = await (await fetch("/api/system/update-status")).json();
        if (payload.currentVersion && payload.currentVersion !== currentVersion) {
          window.location.reload();
          return;
        }
      } catch {
        // The app is unreachable while its container is replaced.
      }
      if (Date.now() < deadline) {
        waitForRestart(deadline);
        return;
      }
      onRunning?.(false);
      setPhase("idle");
      setMessage(t("Still on the old version. The new image may not be published yet; check the Watchtower log."));
    }, UPDATE_POLL_MS);
  };

  const start = async () => {
    setPhase("running");
    onRunning?.(true);
    setMessage("");
    try {
      const response = await actionFetch("/api/system/update");
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      waitForRestart(Date.now() + UPDATE_TIMEOUT_MS);
    } catch (failure) {
      onRunning?.(false);
      setPhase("idle");
      setMessage(failure.message);
      // The dialog may have been closed meanwhile: the app reopens it so the error is not missed.
      onFailed?.(failure.message);
    }
  };

  return (
    <div className="selfUpdate">
      {phase === "idle" && <button type="button" onClick={() => setPhase("confirm")}>{t("Update now")}</button>}
      {phase === "confirm" && <>
        <span>{t("Watchtower replaces the container; the app is unreachable for a moment.")}</span>
        <button type="button" onClick={start}>{t("Confirm update")}</button>
        <button type="button" onClick={() => setPhase("idle")}>{t("Cancel")}</button>
      </>}
      {phase === "running" && <span role="status">{t("Updating… the page reloads when the new version is up.")}</span>}
      {(message || error) && <span role="alert">{message || error}</span>}
    </div>
  );
}
