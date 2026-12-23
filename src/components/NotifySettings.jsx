import { useCallback, useEffect, useMemo, useState } from "react";
import { actionFetch } from "../lib/actionFetch.js";
import { readableScenario } from "../lib/events.js";
import { t } from "../i18n/index.js";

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
      setMessage({ ok: true, text: t("Saved. It applies at once.") });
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
    return <div className="settingsGroup"><strong>{t("Notifications")}</strong><small className={message ? "homeError" : ""}>{message ? message.text : t("Loading…")}</small></div>;
  }

  const set = (key, value) => setDraft({ ...draft, [key]: value });
  const resetButton = (key) => byKey[key]?.overridden && (
    <button type="button" className="secondaryButton notifyReset" disabled={busy} title={t("Env file: {value}", { value: toText(byKey[key].envValue) || String(byKey[key].envValue) })} onClick={() => save({ [key]: null })}>{t("Use env file value")}</button>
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
      <strong>{t("Notifications")}</strong>
      <small>{t("Messages go to the channels set in the env file (webhook, Gotify, ntfy, Apprise, MQTT, email).")}{state.channels?.length ? ` ${t("Active now: {value}.", { value: state.channels.join(", ") })}` : ""} {t("What you change here applies at once and is kept in data/settings.json; it overrides the env file until you press \"Use env file value\". AI clients with the \"Change settings\" function change the same values.")}</small>
      {state.demoMode && <small className="passkeyNotice" role="note">{t("Demo: this page shows the settings as they would look. Nothing is sent and nothing can be saved here.")}</small>}
      {!state.demoMode && state.loginMissing && <small className="passkeyNotice" role="note">{t("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first: without a login anybody who reaches the app could switch the messages off, so saving is refused.")}</small>}
      {!state.demoMode && !state.channelConfigured && <small className="passkeyNotice" role="note">{t("No channel is set in the env file (webhook, Gotify, ntfy, Apprise, MQTT or email, see the docs), so nothing is sent.")}</small>}
      {state.channelConfigured && (
        <div className="notifyActions">
          <button type="button" disabled={busy || state.loginMissing} onClick={sendTest}>{t("Send test message")}</button>
          {testResult && <small className={testResult.ok ? "notifyOk" : "homeError"} role="status">{testResult.text}</small>}
        </div>
      )}
      {toggle("banNotifyEnabled", t("Ban messages"), t("One message per new ban and IP."))}
      {toggle("banNotifySuccess", t("Possibly successful requests (2xx)"), t("Own message when a request behind an alert was answered with 2xx. Also for scenarios silenced below."))}
      {toggle("banNotifyOutage", t("CrowdSec outage"), t("Message when CrowdSec does not answer or a bouncer stops pulling decisions, and another when it is back."))}
      <div className="settingsRow notifyDigest">
        <input type="checkbox" id="notify-digest" checked={Boolean(draft.banNotifyDigest)} disabled={busy} onChange={(event) => set("banNotifyDigest", event.target.checked)} />
        <span>
          <label htmlFor="notify-digest"><strong>{t("Daily summary")}</strong></label>{resetButton("banNotifyDigest")}
          <small>{t("Counts of the last 24 hours per scenario, also the silenced ones. Time of the container (TZ).")}</small>
          <select aria-label={t("Hour of the daily summary")} value={draft.banNotifyDigestHour ?? 7} disabled={busy || !draft.banNotifyDigest} onChange={(event) => set("banNotifyDigestHour", Number(event.target.value))}>
            {Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{String(hour).padStart(2, "0")}:00</option>)}
          </select>
        </span>
      </div>
      <div className="settingsRow notifyDigest">
        <input type="checkbox" id="notify-weekly" checked={Boolean(draft.banNotifyWeekly)} disabled={busy} onChange={(event) => set("banNotifyWeekly", event.target.checked)} />
        <span>
          <label htmlFor="notify-weekly"><strong>{t("Weekly report")}</strong></label>{resetButton("banNotifyWeekly")}
          <small>{t("Attacks, banned IPs, top scenarios, countries and providers of the last 7 days, and providers seen for the first time. Sent at the hour of the daily summary.")}</small>
          <select aria-label={t("Weekday of the weekly report")} value={draft.banNotifyWeeklyDay ?? 1} disabled={busy || !draft.banNotifyWeekly} onChange={(event) => set("banNotifyWeeklyDay", Number(event.target.value))}>
            {[t("Monday"), t("Tuesday"), t("Wednesday"), t("Thursday"), t("Friday"), t("Saturday"), t("Sunday")].map((name, index) => <option key={index + 1} value={index + 1}>{name}</option>)}
          </select>
        </span>
      </div>
     </div>

     <div className="settingsGroup">
      <div className="notifyScenarios">
        <strong>{t("Scenarios of the last {days} days", { days: state.scenarioDays })}</strong>
        <small>{t("Tick to silence the ban messages of a scenario. Bans keep working and the alerts stay on the map. A request answered with 2xx is still reported.")}</small>
        {state.scenariosWarning && <small className="homeError">{state.scenariosWarning}</small>}
        {state.scenarios.length === 0 && !state.scenariosWarning && <small>{t("No alerts stored yet. The history grows while the dashboard is open.")}</small>}
        {state.scenarios.length > 0 && (
          <table className="notifyScenarioTable">
            <thead><tr><th>{t("Silence")}</th><th>{t("Scenario")}</th><th>{t("Events")}</th><th>{t("IPs")}</th></tr></thead>
            <tbody>
              {state.scenarios.map((item) => {
                const exact = exactlyExcluded(item.scenario);
                const byPattern = !exact && item.excludedBy && same(toList(draft.banNotifyExcludedScenarios || ""), byKey.banNotifyExcludedScenarios.value) ? item.excludedBy : null;
                return (
                  <tr key={item.scenario}>
                    <td><input type="checkbox" aria-label={t("Silence {scenario}", { scenario: item.scenario })} checked={exact || Boolean(byPattern)} disabled={busy || Boolean(byPattern)} title={byPattern ? t("Silenced by {byPattern}; edit the list below to change it", { byPattern }) : ""} onChange={(event) => toggleSilence(item.scenario, event.target.checked)} /></td>
                    <td title={item.scenario}>{readableScenario(item.scenario)}{byPattern && <small> {t("· by {pattern}", { pattern: byPattern })}</small>}{item.successIgnoredBy && <small> {t("· 2xx normal")}</small>}</td>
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
      <strong>{t("Filters")}</strong>
      {listField("banNotifyExcludedScenarios", t("Silenced scenarios"), t("Comma separated. * is a wildcard: *honeypot*, paddy73/*, CVE-*. Without * the whole name has to match."))}
      {state.unmatched.length > 0 && (
        <small className="passkeyNotice" role="note">{t("Matches no stored scenario:")} {state.unmatched.map((item) => item.suggestion ? t("{entry} (did you mean {suggestion}?)", { entry: item.entry, suggestion: item.suggestion }) : item.entry).join(", ")}.
        </small>
      )}
      {listField("banNotifyScenarios", t("Only these scenarios"), t("Empty: all scenarios that are not silenced."))}
      {listField("banNotifyOrigins", t("Origins"), t("For example crowdsec, cscli, home-assistant, CAPI, lists."))}
      {listField("banNotifySuccessIgnoredScenarios", t("Scenarios where 2xx is normal"), t("Never reported as possibly successful, for example crawling."))}

     </div>

      <div className="notifyActions settingsActionsBar">
        <button type="button" disabled={busy || !dirty || state.loginMissing || state.demoMode} onClick={() => save(changes)}>{t("Save")}</button>
        <button type="button" className="secondaryButton" disabled={busy || !dirty} onClick={() => apply(state)}>{t("Discard changes")}</button>
        {message && <small className={message.ok ? "notifyOk" : "homeError"} role="status">{message.text}</small>}
      </div>
    </div>
  );
}
