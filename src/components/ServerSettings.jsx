import { useCallback, useEffect, useMemo, useState } from "react";
import { actionFetch } from "../lib/actionFetch.js";
import { reloadOwnDevices } from "../lib/ownDevices.jsx";
import { t } from "../i18n/index.js";

async function send(url, body) {
  const response = await actionFetch(url, { body });
  const payload = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, payload };
}

const FIELDS = [
  { key: "ownDevices", type: "list", label: t("My devices"), help: t("Your own addresses, one IP or network each, then a name: 203.0.113.7 Home, 198.51.100.0/24 Phone. They are marked in the tables, and a manual ban of them asks again. Bans by CrowdSec itself are not stopped; for that use an allowlist.") },
  { key: "updateCheckEnabled", type: "boolean", label: t("Look for new releases"), help: t("Update badge and Gotify message for new versions.") },
  { key: "asnLookupEnabled", type: "boolean", label: t("Look up providers (ASN)"), help: t("For addresses CrowdSec gave no provider, through DNS.") },
  { key: "geoipUpdate", type: "boolean", label: t("Update the GeoIP database"), help: t("Monthly download of DB-IP Lite.") },
  { key: "honeypotScenarios", group: "honeypot", type: "list", label: t("Honeypot scenario words"), help: t("Alerts whose scenario contains one of these words get the origin honeypot. Comma separated.") },
  { key: "honeypotStaleMinutes", group: "honeypot", type: "number", min: 1, max: 1440, label: t("Honeypot agent stale after (minutes)"), help: t("Diagnostics warns when the honeypot agent has not reported for this long.") },
  { key: "historyRetentionDays", type: "number", min: 1, max: 180, label: t("Keep alert history (days)"), help: t("History, trends and IP history. Lowering it deletes older entries at the next cleanup.") },
  { key: "protectionRetentionDays", type: "number", min: 1, max: 180, label: t("Keep Protection statistics (days)"), help: t("Hourly counts from the proxy logs. The log files themselves are not touched.") },
  { key: "honeypotRetentionDays", group: "honeypot", type: "number", min: 1, max: 365, label: t("Keep honeypot events (days)"), help: t("Passwords, commands and sessions in the Honeypot tab.") }
];

const toText = (value) => (Array.isArray(value) ? value.join(", ") : value);
const toList = (text) => [...new Set(String(text).split(/[\n,;]/).map((item) => item.trim()).filter(Boolean))];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Settings > Settings: settings of the server that can change while it runs (data/settings.json).
// The retention times are changed here only, never by an AI, and lowering one asks first.
export function ServerSettings({ onUnsaved }) {
  const [state, setState] = useState(null);
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const apply = useCallback((payload) => {
    setState(payload);
    setDraft(Object.fromEntries(payload.settings.map((item) => [item.key, toText(item.value)])));
  }, []);
  useEffect(() => {
    fetch("/api/settings/app").then((response) => response.json()).then(apply).catch((error) => setMessage({ ok: false, text: error.message }));
  }, [apply]);

  const byKey = useMemo(() => Object.fromEntries((state?.settings || []).map((item) => [item.key, item])), [state]);
  const valueOf = (field, raw) => (field.type === "list" ? toList(raw ?? "") : field.type === "number" ? Number(raw) : Boolean(raw));
  const changes = useMemo(() => {
    const out = {};
    for (const field of FIELDS) {
      if (!byKey[field.key]) continue;
      const value = valueOf(field, draft[field.key]);
      if (!same(value, byKey[field.key].value)) out[field.key] = value;
    }
    return out;
  }, [draft, byKey]);

  const save = async (settings) => {
    setBusy(true);
    setMessage(null);
    try {
      let result = await send("/api/settings/app", { settings });
      if (result.status === 409 && result.payload.confirm) {
        const names = result.payload.confirm.map((key) => FIELDS.find((field) => field.key === key)?.label || key).join(", ");
        if (!window.confirm(t("Lowering \"{names}\" deletes the older data for good. Go on?", { names }))) {
          setMessage({ ok: false, text: t("Not saved.") });
          return false;
        }
        result = await send("/api/settings/app", { settings, confirmDataLoss: true });
      }
      if (!result.ok) throw new Error(result.payload.error || `HTTP ${result.status}`);
      apply(result.payload);
      reloadOwnDevices();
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
    onUnsaved(Object.keys(changes).length ? { save: () => save(changes), canSave: !state.loginMissing } : null);
    return () => onUnsaved(null);
  });

  if (!state) return <div className="settingsGroup"><strong>{t("Server settings")}</strong><small className={message ? "homeError" : ""}>{message ? message.text : t("Loading…")}</small></div>;
  if (state.demoMode) return null;
  const dirty = Object.keys(changes).length > 0;
  const reset = (key) => byKey[key]?.overridden && (
    <button type="button" className="secondaryButton notifyReset" disabled={busy} title={t("Env file: {value}", { value: toText(byKey[key].envValue) })} onClick={() => save({ [key]: null })}>{t("Use env file value")}</button>
  );

  const renderField = (field) => field.type === "boolean" ? (
    <label className="settingsRow" key={field.key}>
      <input type="checkbox" checked={Boolean(draft[field.key])} disabled={busy} onChange={(event) => setDraft({ ...draft, [field.key]: event.target.checked })} />
      <span><strong>{field.label}</strong>{reset(field.key)}<small>{field.help}</small></span>
    </label>
  ) : (
    <label className="notifyField" key={field.key}>
      <span><strong>{field.label}</strong>{reset(field.key)}</span>
      {field.type === "list"
        ? <textarea rows={1} value={draft[field.key] ?? ""} disabled={busy} onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })} />
        : <input type="number" min={field.min} max={field.max} value={draft[field.key] ?? ""} disabled={busy} onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })} />}
      <small>{field.help}{field.type === "number" ? ` ${field.min} to ${field.max}.` : ""}</small>
    </label>
  );
  const fields = FIELDS.filter((field) => byKey[field.key]);

  // Two groups (the honeypot ones start the next column of the wide dialog) and one Save bar for both.
  return (
    <>
      <div className="settingsGroup notifySettings">
        <strong>{t("Server settings")}</strong>
        <small>{t("Apply at once and are kept in data/settings.json; they override the env file until \"Use env file value\". The retention times can only be changed here, not by an AI.")}</small>
        {state.loginMissing && <small className="passkeyNotice" role="note">{t("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first. Changing server settings needs a login.")}</small>}
        {fields.filter((field) => field.group !== "honeypot").map(renderField)}
      </div>
      <div className="settingsGroup notifySettings settingsColumnBreak">
        <strong>{t("Honeypot")}</strong>
        <small>{t("Which alerts count as honeypot, when the honeypot agent counts as stale, and how long its events are kept.")}</small>
        {fields.filter((field) => field.group === "honeypot").map(renderField)}
      </div>
      <div className="notifyActions settingsActionsBar">
        <button type="button" disabled={busy || !dirty || state.loginMissing} onClick={() => save(changes)}>{t("Save")}</button>
        <button type="button" className="secondaryButton" disabled={busy || !dirty} onClick={() => apply(state)}>{t("Discard changes")}</button>
        {message && <small className={message.ok ? "notifyOk" : "homeError"} role="status">{message.text}</small>}
      </div>
    </>
  );
}
