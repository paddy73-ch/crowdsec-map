import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Info, RefreshCw, XCircle } from "lucide-react";
import { t } from "../i18n/index.js";

const ICONS = { ok: CheckCircle2, warn: AlertTriangle, fail: XCircle, info: Info };

function toReport(result) {
  const lines = result.checks.map((check) => `[${check.status.toUpperCase()}] ${check.label}: ${check.detail}`);
  return [`CrowdSec Map ${result.version ? `v${result.version}` : ""} diagnostics, ${result.generatedAt}`, ...lines].join("\n");
}

// Settings > Diagnostics: green/red checks of the connection to CrowdSec and the setup.
export function DiagnosticsSettings() {
  const [state, setState] = useState({ busy: false, result: null, error: "", copied: false, confirm: false });

  async function run() {
    setState((current) => ({ ...current, busy: true, error: "", copied: false }));
    try {
      const response = await fetch("/api/system/diagnostics");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setState({ busy: false, result: await response.json(), error: "", copied: false });
    } catch (error) {
      setState((current) => ({ ...current, busy: false, error: error.message }));
    }
  }

  // The checks run once whenever the Diagnostics tab is opened.
  useEffect(() => {
    run();
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(toReport(state.result));
      setState((current) => ({ ...current, copied: true }));
    } catch {
      setState((current) => ({ ...current, error: t("Copy is not available here. Select the text instead.") }));
    }
  }

  async function cleanup(names) {
    setState((current) => ({ ...current, busy: true, error: "", confirm: false }));
    try {
      const response = await fetch("/api/actions/bouncer-cleanup", { method: "POST", headers: { "Content-Type": "application/json", "X-CrowdSec-Map-Action": "1" }, body: JSON.stringify({ names: names }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      if (payload.stuck?.length) throw new Error(t("CrowdSec still lists: {value}", { value: payload.stuck.join(", ") }));
    } catch (error) {
      setState((current) => ({ ...current, busy: false, error: error.message }));
      return;
    }
    await run();
  }

  const { busy, result, error, copied, confirm } = state;
  return (
    <div className="settingsGroup diagnostics">
      <div className="diagnosticsHead">
        <strong>{t("Diagnostics")}</strong>
        <button type="button" className="diagnosticsIcon" disabled={busy} onClick={run} title={t("Run again")} aria-label={t("Run again")}>
          <RefreshCw size={14} className={busy ? "spin" : ""} />
        </button>
        {result && <button type="button" className="diagnosticsCopy" onClick={copy}><Copy size={13} /> {copied ? t("Copied") : t("Copy report")}</button>}
      </div>
      <small>{t("Checks the connection to CrowdSec, Docker, log files and login. No passwords or keys are shown.")}</small>
      <small className="diagnosticsSummary">
        {busy ? t("Checking…") : result ? t("Last run: {time}", { time: new Date(result.generatedAt).toLocaleString() }) : ""}
      </small>
      {error && <small className="homeError">{error}</small>}
      {result && (
        <>
          <small className="diagnosticsSummary">{t("{fail} failed · {warn} warnings · {ok} ok", { fail: result.summary.fail, warn: result.summary.warn, ok: result.summary.ok })}</small>
          <ul className="diagnosticsList">
            {result.checks.map((check) => {
              const Icon = ICONS[check.status] || Info;
              return (
                <li key={check.id} className={`diagnostic ${check.status}`}>
                  <Icon size={16} aria-label={check.status} />
                  <span>
                    <strong>{check.label}</strong>
                    <small>{check.detail}</small>
                    {check.action && confirm && (
                      <small>{t("cscli bouncers prune removes permanently:")} {check.action.entries.map((entry) => `${entry.name}${entry.own ? "" : ` ${t("(NOT from this app)")}`}`).join(", ")}
                      </small>
                    )}
                    {check.action && (
                      <span className="homeInputs diagnosticsActions">
                        {!confirm
                          ? <button type="button" disabled={busy || !check.action.enabled} title={check.action.hint} onClick={() => setState((current) => ({ ...current, confirm: true }))}>{check.action.label}</button>
                          : <>
                              <button type="button" disabled={busy} onClick={() => cleanup(check.action.entries.map((entry) => entry.name))}>{t("Yes, remove")}</button>
                              <button type="button" disabled={busy} onClick={() => setState((current) => ({ ...current, confirm: false }))}>{t("Cancel")}</button>
                            </>}
                        {check.action.hint && <small>{check.action.hint}</small>}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
