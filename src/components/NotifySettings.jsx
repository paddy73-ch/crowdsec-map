import { useCallback, useEffect, useMemo, useState } from "react";
import { actionFetch } from "../lib/actionFetch.js";
import { readableScenario } from "../lib/events.js";

async function readJson(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

const LIST_KEYS = ["banNotifyOrigins", "banNotifyScenarios", "banNotifyExcludedScenarios", "banNotifySuccessIgnoredScenarios"];
const toText = (value) => (Array.isArray(value) ? value.join(", ") : "");
const toList = (text) => [...new Set(String(text).split(/[\n,;]/).map((item) => item.trim()).filter(Boolean))];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const normalize = (value) => String(value || "").trim().replace(/^crowdsecurity\//i, "").toLowerCase();

// Settings > Notifications: ban messages, the messages for requests answered with 2xx and the
// daily summary. Saved in data/settings.json (overrides the env file until reset).
export function NotifySettings({ onUnsaved }) {
  const [state, setState] = useState(null);
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [testResult, setTestResult] = useState(null);

  const apply = useCallback((payload) => {
    setState(payload);
    const values = {};
    for (const item of payload.settings) values[item.key] = LIST_KEYS.includes(item.key) ? toText(item.value) : item.value;
    setDraft(values);
  }, []);
  const refresh = useCallback(() => fetch("/api/settings/notify").then(readJson).then(apply).catch((error) => setMessage({ ok: false, text: error.message })), [apply]);
  useEffect(() => { refresh(); }, [refresh]);

  const byKey = useMemo(() => Object.fromEntries((state?.settings || []).map((item) => [item.key, item])), [state]);
  const excluded = toList(draft.banNotifyExcludedScenarios || "");
  const changes = useMemo(() => {
    const out = {};
    for (const item of state?.settings || []) {
      const value = LIST_KEYS.includes(item.key) ? toList(draft[item.key] || "") : draft[item.key];
      if (!same(value, item.value)) out[item.key] = value;
    }
    return out;
  }, [draft, state]);

  const save = async (settings) => {
    setBusy(true);
    setMessage(null);
    try {
      apply(await readJson(await actionFetch("/api/settings/notify", { body: { settings } })));
      setMessage({ ok: true, text: "Saved. It applies at once." });
      return true;
    } catch (error) {
      setMessage({ ok: false, text: error.message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    onUnsaved(Object.keys(changes).length ? { save: () => save(changes), canSave: !state.loginMissing && !state.demoMode } : null);
    return () => onUnsaved(null);
  });

  // The checkbox adds or removes the exact name; a wildcard entry can only be edited in the text field.
  const toggleSilence = (scenario, silence) => {
    const name = normalize(scenario);
    const next = silence ? [...excluded, scenario] : excluded.filter((entry) => normalize(entry) !== name);
    setDraft({ ...draft, banNotifyExcludedScenarios: toText([...new Set(next)]) });
  };
  const exactlyExcluded = (scenario) => excluded.some((entry) => normalize(entry) === normalize(scenario));

  if (!state) {
    return <div className="settingsGroup"><strong>Notifications</strong><small className={message ? "homeError" : ""}>{message ? message.text : "Loading…"}</small></div>;
  }

  const set = (key, value) => setDraft({ ...draft, [key]: value });
  const resetButton = (key) => byKey[key]?.overridden && (
    <button type="button" className="secondaryButton notifyReset" disabled={busy} title={`Env file: ${toText(byKey[key].envValue) || String(byKey[key].envValue)}`} onClick={() => save({ [key]: null })}>Use env file value</button>
  );
  const listField = (key, label, help) => (
    <label className="notifyField">
      <span><strong>{label}</strong>{resetButton(key)}</span>
      <textarea rows={key === "banNotifyOrigins" ? 1 : 2} value={draft[key] || ""} disabled={busy} onChange={(event) => set(key, event.target.value)} />
      <small>{help}</small>
    </label>
  );
  const toggle = (key, label, help) => (
    <label className="settingsRow">
      <input type="checkbox" checked={Boolean(draft[key])} disabled={busy} onChange={(event) => set(key, event.target.checked)} />
      <span><strong>{label}</strong>{resetButton(key)}<small>{help}</small></span>
    </label>
  );
  const dirty = Object.keys(changes).length > 0;
  const sendTest = async () => {
    setBusy(true);
    setTestResult(null);
    try {
      const response = await actionFetch("/api/settings/notify/test", { body: {} });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok && !payload.results) throw new Error(payload.error || `HTTP ${response.status}`);
      setTestResult({ ok: payload.ok, text: payload.results.map((item) => `${item.channel}: ${item.detail}`).join(" · ") });
    } catch (error) {
      setTestResult({ ok: false, text: error.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settingsColumns notifySettings">
     <div className="settingsGroup">
      <strong>Notifications</strong>
      <small>Messages go to the channels set in the env file (webhook, Gotify, ntfy, Apprise, MQTT, email).{state.channels?.length ? ` Active now: ${state.channels.join(", ")}.` : ""} What you change here applies at once and is kept in data/settings.json; it overrides the env file until you press "Use env file value". AI clients with the "Change settings" function change the same values.</small>
      {state.demoMode && <small className="passkeyNotice" role="note">Demo: this page shows the settings as they would look. Nothing is sent and nothing can be saved here.</small>}
      {!state.demoMode && state.loginMissing && <small className="passkeyNotice" role="note">Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first: without a login anybody who reaches the app could switch the messages off, so saving is refused.</small>}
      {!state.demoMode && !state.channelConfigured && <small className="passkeyNotice" role="note">No channel is set in the env file (webhook, Gotify, ntfy, Apprise, MQTT or email, see the docs), so nothing is sent.</small>}
      {state.channelConfigured && (
        <div className="notifyActions">
          <button type="button" disabled={busy || state.loginMissing} onClick={sendTest}>Send test message</button>
          {testResult && <small className={testResult.ok ? "notifyOk" : "homeError"} role="status">{testResult.text}</small>}
        </div>
      )}
      {toggle("banNotifyEnabled", "Ban messages", "One message per new ban and IP.")}
      {toggle("banNotifySuccess", "Possibly successful requests (2xx)", "Own message when a request behind an alert was answered with 2xx. Also for scenarios silenced below.")}
      {toggle("banNotifyOutage", "CrowdSec outage", "Message when CrowdSec does not answer or a bouncer stops pulling decisions, and another when it is back.")}
      <div className="settingsRow notifyDigest">
        <input type="checkbox" id="notify-digest" checked={Boolean(draft.banNotifyDigest)} disabled={busy} onChange={(event) => set("banNotifyDigest", event.target.checked)} />
        <span>
          <label htmlFor="notify-digest"><strong>Daily summary</strong></label>{resetButton("banNotifyDigest")}
          <small>Counts of the last 24 hours per scenario, also the silenced ones. Time of the container (TZ).</small>
          <select aria-label="Hour of the daily summary" value={draft.banNotifyDigestHour ?? 7} disabled={busy || !draft.banNotifyDigest} onChange={(event) => set("banNotifyDigestHour", Number(event.target.value))}>
            {Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{String(hour).padStart(2, "0")}:00</option>)}
          </select>
        </span>
      </div>
     </div>

     <div className="settingsGroup">
      <div className="notifyScenarios">
        <strong>Scenarios of the last {state.scenarioDays} days</strong>
        <small>Tick to silence the ban messages of a scenario. Bans keep working and the alerts stay on the map. A request answered with 2xx is still reported.</small>
        {state.scenariosWarning && <small className="homeError">{state.scenariosWarning}</small>}
        {state.scenarios.length === 0 && !state.scenariosWarning && <small>No alerts stored yet. The history grows while the dashboard is open.</small>}
        {state.scenarios.length > 0 && (
          <table className="notifyScenarioTable">
            <thead><tr><th>Silence</th><th>Scenario</th><th>Events</th><th>IPs</th></tr></thead>
            <tbody>
              {state.scenarios.map((item) => {
                const exact = exactlyExcluded(item.scenario);
                const byPattern = !exact && item.excludedBy && same(toList(draft.banNotifyExcludedScenarios || ""), byKey.banNotifyExcludedScenarios.value) ? item.excludedBy : null;
                return (
                  <tr key={item.scenario}>
                    <td><input type="checkbox" aria-label={`Silence ${item.scenario}`} checked={exact || Boolean(byPattern)} disabled={busy || Boolean(byPattern)} title={byPattern ? `Silenced by ${byPattern}; edit the list below to change it` : ""} onChange={(event) => toggleSilence(item.scenario, event.target.checked)} /></td>
                    <td title={item.scenario}>{readableScenario(item.scenario)}{byPattern && <small> · by {byPattern}</small>}{item.successIgnoredBy && <small> · 2xx normal</small>}</td>
                    <td>{item.events}</td>
                    <td>{item.ips}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
     </div>

     <div className="settingsGroup">
      <strong>Filters</strong>
      {listField("banNotifyExcludedScenarios", "Silenced scenarios", "Comma separated. * is a wildcard: *honeypot*, paddy73/*, CVE-*. Without * the whole name has to match.")}
      {state.unmatched.length > 0 && (
        <small className="passkeyNotice" role="note">
          Matches no stored scenario: {state.unmatched.map((item) => item.suggestion ? `${item.entry} (did you mean ${item.suggestion}?)` : item.entry).join(", ")}.
        </small>
      )}
      {listField("banNotifyScenarios", "Only these scenarios", "Empty: all scenarios that are not silenced.")}
      {listField("banNotifyOrigins", "Origins", "For example crowdsec, cscli, home-assistant, CAPI, lists.")}
      {listField("banNotifySuccessIgnoredScenarios", "Scenarios where 2xx is normal", "Never reported as possibly successful, for example crawling.")}

     </div>

      <div className="notifyActions settingsActionsBar">
        <button type="button" disabled={busy || !dirty || state.loginMissing || state.demoMode} onClick={() => save(changes)}>Save</button>
        <button type="button" className="secondaryButton" disabled={busy || !dirty} onClick={() => apply(state)}>Discard changes</button>
        {message && <small className={message.ok ? "notifyOk" : "homeError"} role="status">{message.text}</small>}
      </div>
    </div>
  );
}
