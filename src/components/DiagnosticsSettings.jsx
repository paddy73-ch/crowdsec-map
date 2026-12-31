import { Fragment, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Info, RefreshCw, XCircle } from "lucide-react";
import { t } from "../i18n/index.js";
import { authedGet } from "../lib/actionFetch.js";
import { LoadTimings } from "./LoadTimings.jsx";

const ICONS = { ok: CheckCircle2, warn: AlertTriangle, fail: XCircle, info: Info };

// Diagnostics groups for the checks that are fine (closed by default).
// Texts are looked up at render time so they follow the language; unknown check ids land in "Other".
const GROUPS = [
  { id: "system", title: () => t("System"), ids: ["version", "setup", "data", "alertList", "settings"] },
  { id: "crowdsec", title: () => t("CrowdSec connection"), ids: ["lapi", "watcher", "apiKey", "docker", "hub", "simulation"] },
  { id: "bouncers", title: () => t("Bouncers and logs"), ids: ["bouncers", "bouncerMetrics", "honeypot", "acquisition", "logs", "silentHosts", "traefikHosts", "npmLogs", "npmHosts", "zoraxyHosts"] },
  { id: "access", title: () => t("Access and notifications"), ids: ["auth", "sso", "mcp", "banNotify", "asn"] }
];

// Checks that need a look come first as one "To do" block; the fine ones sit in closed groups below.
function groupChecks(checks) {
  const todo = checks.filter(needsLook);
  const fine = checks.filter((check) => !needsLook(check));
  const known = new Set(GROUPS.flatMap((group) => group.ids));
  const groups = GROUPS.map((group) => ({ id: group.id, title: group.title(), checks: fine.filter((check) => group.ids.includes(check.id)) }));
  const other = fine.filter((check) => !known.has(check.id));
  if (other.length) groups.push({ id: "other", title: t("Other"), checks: other });
  return [...(todo.length ? [{ id: "todo", title: t("To do"), todo: true, checks: todo }] : []), ...groups.filter((group) => group.checks.length > 0)];
}

// A check needs a look when it is not ok, or when it still lists first-run steps that are missing.
function needsLook(check) {
  if (check.status === "fail" || check.status === "warn") return true;
  return Boolean(check.setup?.some((step) => !step.done));
}

function unitLabel(unit) {
  if (unit === "packet") return t("packets");
  if (unit === "byte") return t("bytes");
  return t("requests");
}

// Where a block came from: CrowdSec's own origin names, explained.
export function originLabel(origin) {
  if (origin === "CAPI") return t("CAPI (community blocklist)");
  if (origin === "crowdsec") return t("crowdsec (own detections)");
  if (origin === "cscli") return t("cscli (manual bans)");
  if (origin === "lists") return t("lists (subscribed blocklist)");
  if (origin.startsWith("lists:")) return t("{name} (blocklist)", { name: origin.slice(6) });
  return origin;
}

// First-run steps of the "Setup steps" line. Texts are looked up at render time so they follow the language.
const SETUP_TEXTS = {
  login: () => [t("Login"), t("Without a login nobody can change anything, and AI access cannot be switched on.")],
  actions: () => [t("Action buttons"), t("Needed for Delete decision, Allowlist IP and Ban IP. Needs a login and the Docker socket.")],
  proxyLogs: () => [t("Proxy logs"), t("Without the proxy access logs the Protection view stays empty.")],
  notifications: () => [t("Ban messages"), t("Without a channel you only see new bans when you open the map.")],
  timezone: () => [t("Time zone"), t("The daily summary is sent at the hour of this time zone.")]
};

function SetupSteps({ steps }) {
  const [target, setTarget] = useState("docker");
  const [copied, setCopied] = useState("");
  async function copyCommand(id, text) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
    } catch {
      setCopied("");
    }
  }
  return (
    <div className="setupSteps">
      <span className="setupTarget" role="group" aria-label={t("Where CrowdSec Map runs")}>
        <button type="button" className={target === "docker" ? "active" : ""} onClick={() => setTarget("docker")}>{t("Docker")}</button>
        <button type="button" className={target === "compose" ? "active" : ""} onClick={() => setTarget("compose")}>{t("Own Compose")}</button>
        <button type="button" className={target === "unraid" ? "active" : ""} onClick={() => setTarget("unraid")}>{t("Unraid")}</button>
      </span>
      <small>{target === "docker"
        ? t("Needs a checkout of the repository (git clone) with its scripts folder: run the command there (add sudo if you are not root). Without a checkout, e.g. an image-only install, use Own Compose. The app does not start scripts itself.")
        : target === "compose"
        ? t("Own Compose file: add the lines to the env file of the service (e.g. crowdsec-map.env), then recreate only this service. The app does not change the server itself.")
        : t("Set these values in the template of the container (Edit) and apply. The app does not change the server itself.")}</small>
      {steps.map((step) => {
        const [title, why] = (SETUP_TEXTS[step.id] || (() => [step.id, ""]))();
        const command = step.commands?.[target] || "";
        return (
          <div key={step.id} className={`setupStep ${step.done ? "done" : "missing"}`}>
            <b>{step.done ? "✓" : "○"} {title}</b>
            {step.done ? <small>{t("Done.")}</small> : (
              <>
                <small>{why}</small>
                <pre><code>{command}</code></pre>
                <button type="button" className="diagnosticsCopy" onClick={() => copyCommand(step.id, command)}><Copy size={13} /> {copied === step.id ? t("Copied") : t("Copy")}</button>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Called at render time so the texts follow the chosen language.
const HUB_TYPES = {
  collections: () => t("collection"),
  scenarios: () => t("scenario"),
  parsers: () => t("parser"),
  postoverflows: () => t("postoverflow"),
  contexts: () => t("context"),
  "appsec-configs": () => t("AppSec config"),
  "appsec-rules": () => t("AppSec rule")
};
const HUB_STATES = {
  outdated: () => t("update available"),
  modified: () => t("changed locally"),
  local: () => t("your own")
};

function toReport(result) {
  const lines = result.checks.map((check) => `[${check.status.toUpperCase()}] ${check.label}: ${check.detail}`);
  return [`CrowdSec Map ${result.version ? `v${result.version}` : ""} diagnostics, ${result.generatedAt}`, ...lines].join("\n");
}

// Settings > Diagnostics: green/red checks of the connection to CrowdSec and the setup.
export function DiagnosticsSettings() {
  const [state, setState] = useState({ busy: false, result: null, error: "", copied: false, confirm: false });
  // Scenario simulation: the scenario being typed, the change waiting for confirmation, and the answer.
  const [sim, setSim] = useState({ name: "", pending: null, note: "" });
  // Groups the user opened or closed by hand; the others follow the results.
  const [openGroups, setOpenGroups] = useState({});

  async function run() {
    setState((current) => ({ ...current, busy: true, error: "", copied: false }));
    try {
      const response = await authedGet("/api/system/diagnostics");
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

  async function changeSimulation(scenario, simulate) {
    setState((current) => ({ ...current, busy: true, error: "" }));
    try {
      const response = await fetch("/api/actions/scenario-simulation", { method: "POST", headers: { "Content-Type": "application/json", "X-CrowdSec-Map-Action": "1" }, body: JSON.stringify({ scenario, simulate }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setSim({ name: "", pending: null, note: payload.changed
        ? t("Saved for {scenario}. CrowdSec applies it only after a restart: {command}", { scenario, command: payload.restartCommand })
        : t("{scenario} was already set that way.", { scenario }) });
    } catch (failure) {
      setSim((current) => ({ ...current, pending: null }));
      setState((current) => ({ ...current, busy: false, error: failure.message }));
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
      {!result && <LoadTimings />}
      {result && (
        <>
          <small className="diagnosticsSummary">{t("{fail} failed · {warn} warnings · {ok} ok", { fail: result.summary.fail, warn: result.summary.warn, ok: result.summary.ok })}</small>
          {(() => {
            const groups = groupChecks(result.checks);
            const after = groups.map((group) => group.todo).lastIndexOf(true);
            // The load times of this device sit right below the "To do" group, or on top when nothing needs a look.
            return groups.length === 0 ? <LoadTimings /> : groups.map((group, index) => {
            const open = group.todo || (openGroups[group.id] ?? false);
            return (
          <Fragment key={group.id}>
          {after < 0 && index === 0 && <LoadTimings />}
          <details className={`diagnosticsGroup${group.todo ? " todo" : ""}`} open={open} onToggle={(event) => { const now = event.currentTarget.open; if (!group.todo && now !== open) setOpenGroups((current) => ({ ...current, [group.id]: now })); }}>
          <summary><strong>{group.title}</strong><small>{group.todo ? t("{count} need a look", { count: group.checks.length }) : t("{count} checks fine", { count: group.checks.length })}</small></summary>
          <ul className="diagnosticsList">
            {group.checks.map((check) => {
              const Icon = ICONS[check.status] || Info;
              return (
                <li key={check.id} className={`diagnostic ${check.status}${check.sources?.length || check.bouncerMetrics?.length || check.hub?.attention?.length || check.simulation || check.setup || check.snippet ? " wide" : ""}`}>
                  <Icon size={16} aria-label={check.status} />
                  <span>
                    <strong>{check.label}</strong>
                    <small>{check.detail}</small>
                    {check.snippet && <pre className="diagnosticSnippet" aria-label={t("Proposed acquisition entry")}>{check.snippet}</pre>}
                    {check.sources?.length > 0 && (
                      <div className="acquisitionTable" role="region" aria-label={check.label} tabIndex={0}>
                        <table>
                          <thead>
                            <tr><th>{t("Log source")}</th><th>{t("Read")}</th><th>{t("Parsed")}</th><th>{t("Not parsed")}</th><th>{t("Poured")}</th></tr>
                          </thead>
                          <tbody>
                            {check.sources.map((item) => (
                              <tr key={item.source} className={item.flag ? "flagged" : ""}>
                                <td title={item.source}>
                                  <span>{item.name}</span>
                                  {item.type && <em>{item.type}</em>}
                                  {item.flag && <b>{item.flag === "nothing-read" ? t("nothing read") : t("nothing parsed")}</b>}
                                </td>
                                <td>{item.reads.toLocaleString()}</td>
                                <td>{item.parsed.toLocaleString()}</td>
                                <td>{item.unparsed.toLocaleString()}</td>
                                <td>{item.poured.toLocaleString()}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {check.bouncerMetrics?.length > 0 && (
                      <div className="acquisitionTable bouncerTable" role="region" aria-label={check.label} tabIndex={0}>
                        <table>
                          <thead>
                            <tr><th>{t("Bouncer")}</th><th>{t("Blocked")}</th><th>{t("Checked")}</th><th>{t("Active bans")}</th></tr>
                          </thead>
                          <tbody>
                            {check.bouncerMetrics.map((item) => (
                              <Fragment key={item.name}>
                                <tr>
                                  <td title={item.name}><span>{item.name}</span><em>{unitLabel(item.unit)}</em></td>
                                  <td>{item.blocked.toLocaleString()}</td>
                                  <td>{item.processed === null ? "–" : item.processed.toLocaleString()}</td>
                                  <td>{item.active.toLocaleString()}</td>
                                </tr>
                                {item.origins.map((row) => (
                                  <tr key={row.origin} className="subrow">
                                    <td>{originLabel(row.origin)}</td>
                                    <td>{row.blocked.toLocaleString()}</td>
                                    <td></td>
                                    <td>{row.active.toLocaleString()}</td>
                                  </tr>
                                ))}
                              </Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {check.hub?.attention?.length > 0 && (
                      <div className="acquisitionTable hubTable" role="region" aria-label={check.label} tabIndex={0}>
                        <table>
                          <thead>
                            <tr><th>{t("Hub item")}</th><th>{t("Version")}</th><th>{t("State")}</th></tr>
                          </thead>
                          <tbody>
                            {check.hub.attention.map((item) => (
                              <tr key={`${item.type}/${item.name}`} className={item.state === "outdated" ? "flagged" : ""}>
                                <td title={item.name}>
                                  <span>{item.name}</span>
                                  <em>{HUB_TYPES[item.type]?.() || item.type}</em>
                                </td>
                                <td>{item.version || "–"}</td>
                                <td className="hubState">{HUB_STATES[item.state]?.() || item.state}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {check.simulation && !check.simulation.global && (
                      <div className="simulationBox">
                        {check.simulation.scenarios.length > 0 && (
                          <ul className="simulationList">
                            {check.simulation.scenarios.map((name) => (
                              <li key={name}>
                                <span>{name}</span>
                                <button type="button" disabled={busy || !check.simulation.canChange} title={check.simulation.canChange ? "" : t("Needs ACTIONS_ENABLED=true and the Docker socket; changing it is for admins.")} onClick={() => setSim((current) => ({ ...current, pending: { name, simulate: false } }))}>{t("Block again")}</button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {!sim.pending && (
                          <span className="homeInputs diagnosticsActions">
                            <input list="simulationScenarios" value={sim.name} onChange={(event) => setSim((current) => ({ ...current, name: event.target.value }))} placeholder={t("Scenario to test, e.g. crowdsecurity/ssh-bf")} aria-label={t("Scenario to put in simulation")} spellCheck="false" disabled={!check.simulation.canChange} />
                            <datalist id="simulationScenarios">{check.simulation.installed.filter((name) => !check.simulation.scenarios.includes(name)).map((name) => <option key={name} value={name} />)}</datalist>
                            <button type="button" disabled={busy || !check.simulation.canChange || !sim.name.trim()} onClick={() => setSim((current) => ({ ...current, pending: { name: current.name.trim(), simulate: true } }))}>{t("Simulate")}</button>
                          </span>
                        )}
                        {sim.pending && (
                          <span className="simulationConfirm">
                            <small>{sim.pending.simulate
                              ? t("Put {scenario} in simulation? It will still raise alerts, but its bans are not enforced once CrowdSec restarts.", { scenario: sim.pending.name })
                              : t("Make {scenario} block again? This applies after CrowdSec restarts.", { scenario: sim.pending.name })}</small>
                            <span className="homeInputs diagnosticsActions">
                              <button type="button" disabled={busy} onClick={() => setSim((current) => ({ ...current, pending: null }))}>{t("Cancel")}</button>
                              <button type="button" className="danger" disabled={busy} onClick={() => changeSimulation(sim.pending.name, sim.pending.simulate)}>{t("Confirm")}</button>
                            </span>
                          </span>
                        )}
                        {sim.note && <small>{sim.note}</small>}
                      </div>
                    )}
                    {check.setup && <SetupSteps steps={check.setup} />}
                    {check.action && confirm && (
                      <small>{t("These old crowdsec-map entries are removed permanently, no other bouncer is touched:")} {check.action.entries.map((entry) => entry.name).join(", ")}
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
          </details>
          {index === after && <LoadTimings />}
          </Fragment>
            );
            });
          })()}
        </>
      )}
    </div>
  );
}
