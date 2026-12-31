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
// The steps the server went through to build the answer, in seconds ("alerts 0.1 s · active bans 16.8 s").
function stepsText(step) {
  const steps = step?.steps;
  if (!steps) return "";
  const names = { alerts: t("alerts"), activeBans: t("active bans"), asn: t("providers"), tracking: t("ban tracking"), total: t("total") };
  return Object.entries(names).filter(([key]) => Number.isFinite(steps[key])).map(([key, label]) => `${label} ${seconds(steps[key])}`).join(" · ");
}

const viewNames = () => ({ history: t("History"), protection: t("Protection"), decisions: t("Decisions") });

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
              <strong>{new Date(row.at).toLocaleString()}{row.view ? ` · ${viewNames()[row.view] || row.view}` : ""}</strong>
              {(row.version || row.connection) && <small>{[row.version, row.connection].filter(Boolean).join(" · ")}</small>}
              {!row.view && <span>{t("Page ready")}: {seconds(row.startMs)}</span>}
              <span>{row.view ? t("Data") : t("First data")}: {stepText(row.first)}</span>
              {!row.view && <span>{t("Full list")}: {stepText(row.full)}</span>}
              {stepsText(row.first || row.full) && <small>{t("Server steps")}: {stepsText(row.first || row.full)}</small>}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
