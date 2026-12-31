import { useState } from "react";
import { t } from "../i18n/index.js";
import { readLoadTimings } from "../lib/loadTimings.js";

const seconds = (ms) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : "–");
const kilobytes = (bytes) => (bytes ? `${Math.round(bytes / 1024)} KB` : "–");

// One answer: when the data arrived (counted from opening the page), how long the server took to start answering, and the size.
function stepText(step) {
  if (!step) return "–";
  return `${seconds(step.shownMs)} (${t("server {wait}, {size}", { wait: seconds(step.waitMs), size: kilobytes(step.bytes) })})`;
}

// Settings > Diagnostics, "This device": what the last page loads took here, so a slow start can be read off instead of guessed.
// A list, not a table, so it fits a phone.
export function LoadTimings() {
  const [rows] = useState(() => readLoadTimings());
  return (
    <details className="diagnosticsGroup">
      <summary><strong>{t("This device: load times")}</strong><small>{t("{count} recorded", { count: rows.length })}</small></summary>
      <small className="diagnosticsSummary">{t("Seconds are counted from opening the page. Recorded in this browser only, the last loads after opening the page.")}</small>
      {rows.length > 0 && (
        <ul className="loadTimings">
          {rows.map((row) => (
            <li key={row.at}>
              <strong>{new Date(row.at).toLocaleString()}</strong>
              {row.connection && <small>{row.connection}</small>}
              <span>{t("Page ready")}: {seconds(row.startMs)}</span>
              <span>{t("First data")}: {stepText(row.first)}</span>
              <span>{t("Full list")}: {stepText(row.full)}</span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
