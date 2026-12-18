import { useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Info, XCircle } from "lucide-react";

const ICONS = { ok: CheckCircle2, warn: AlertTriangle, fail: XCircle, info: Info };

function toReport(result) {
  const lines = result.checks.map((check) => `[${check.status.toUpperCase()}] ${check.label}: ${check.detail}`);
  return [`CrowdSec Map ${result.version ? `v${result.version}` : ""} diagnostics, ${result.generatedAt}`, ...lines].join("\n");
}

// Settings > Diagnostics: green/red checks of the connection to CrowdSec and the setup.
export function DiagnosticsSettings() {
  const [state, setState] = useState({ busy: false, result: null, error: "", copied: false });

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

  async function copy() {
    try {
      await navigator.clipboard.writeText(toReport(state.result));
      setState((current) => ({ ...current, copied: true }));
    } catch {
      setState((current) => ({ ...current, error: "Copy is not available here. Select the text instead." }));
    }
  }

  const { busy, result, error, copied } = state;
  return (
    <div className="settingsGroup diagnostics">
      <strong>Diagnostics</strong>
      <small>Checks the connection to CrowdSec, Docker, log files and login. No passwords or keys are shown.</small>
      <div className="homeInputs diagnosticsActions">
        <button type="button" disabled={busy} onClick={run}>{busy ? "Checking…" : result ? "Run again" : "Run checks"}</button>
        {result && <button type="button" onClick={copy}><Copy size={13} /> {copied ? "Copied" : "Copy report"}</button>}
      </div>
      {error && <small className="homeError">{error}</small>}
      {result && (
        <>
          <small className="diagnosticsSummary">{result.summary.fail} failed · {result.summary.warn} warnings · {result.summary.ok} ok</small>
          <ul className="diagnosticsList">
            {result.checks.map((check) => {
              const Icon = ICONS[check.status] || Info;
              return (
                <li key={check.id} className={`diagnostic ${check.status}`}>
                  <Icon size={16} aria-label={check.status} />
                  <span><strong>{check.label}</strong><small>{check.detail}</small></span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
