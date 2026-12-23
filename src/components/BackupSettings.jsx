import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { actionFetch } from "../lib/actionFetch.js";
import { activeLocale, t } from "../i18n/index.js";

const LOCAL_PREFIX = "crowdsec-map-";

async function readJson(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

function readLocalSettings() {
  const settings = {};
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(LOCAL_PREFIX)) settings[key] = window.localStorage.getItem(key);
    }
  } catch { /* storage unavailable */ }
  return settings;
}

function describe(file) {
  const tokens = Array.isArray(file.mcp?.tokens) ? file.mcp.tokens.length : 0;
  const entries = (file.allowlists || []).reduce((sum, list) => sum + (list.items?.length || 0), 0);
  return t("Backup from {date}: {settings} browser settings, MCP {mcp}, {entries} allowlist entries.", { date: file.createdAt ? new Date(file.createdAt).toLocaleString(activeLocale()) : t("unknown date"), settings: Object.keys(file.settings || {}).length, mcp: file.mcp ? t("with {tokens} token(s)", { tokens }) : t("not included"), entries });
}

// Settings > Backup: download all settings as one JSON file and restore them later.
export function BackupSettings() {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [pending, setPending] = useState(null);
  const [withAllowlists, setWithAllowlists] = useState(true);

  async function exportBackup() {
    setBusy(true);
    setMessage(null);
    try {
      const backup = await readJson(await actionFetch("/api/backup/export", { body: { settings: readLocalSettings() } }));
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `crowdsec-map-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
      setMessage({ ok: true, text: `${t("Backup saved.")}${backup.allowlistsNote ? ` ${t("Allowlists not included: {allowlistsNote}", { allowlistsNote: backup.allowlistsNote })}` : ""}` });
    } catch (error) {
      setMessage({ ok: false, text: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function chooseFile(event) {
    const [file] = event.target.files || [];
    event.target.value = "";
    if (!file) return;
    setMessage(null);
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed?.format !== "crowdsec-map-backup") throw new Error(t("This is not a CrowdSec Map backup file"));
      setPending(parsed);
    } catch (error) {
      setPending(null);
      setMessage({ ok: false, text: error instanceof SyntaxError ? t("The file is not valid JSON") : error.message });
    }
  }

  async function restore() {
    setBusy(true);
    setMessage(null);
    try {
      const result = await readJson(await actionFetch("/api/backup/import", { body: { file: pending, allowlists: withAllowlists } }));
      for (const [key, value] of Object.entries(result.settings || {})) window.localStorage.setItem(key, value);
      const parts = [];
      if (result.mcp) parts.push(t("MCP restored ({tokensAdded} token(s) added)", { tokensAdded: result.mcp.tokensAdded }));
      if (result.allowlists) parts.push(t("allowlists: {added} added, {skipped} skipped", { added: result.allowlists.added, skipped: result.allowlists.skipped }) + (result.allowlists.failed ? `, ${t("{failed} failed", { failed: result.allowlists.failed })}` : ""));
      parts.push(t("{length} browser settings", { length: Object.keys(result.settings || {}).length }));
      setPending(null);
      setMessage({ ok: true, text: t("Restored: {value}. Reloading…", { value: parts.join(", ") }) });
      setTimeout(() => window.location.reload(), 1500);
    } catch (error) {
      setMessage({ ok: false, text: error.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settingsGroup">
      <strong>{t("Backup and restore")}</strong>
      <small>{t("One JSON file with your browser settings (theme, refresh, home pin, filters), the AI access (MCP) switches and tokens, and the allowlist entries with their notes. Tokens are saved as hashes only, so existing AI clients keep working after a restore, but nobody can read a token from the file. Needs a login (AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN). Passkeys, passwords and environment variables are not included.")}</small>
      <div className="homeInputs passkeyForm">
        <button type="button" disabled={busy} onClick={exportBackup}><Download size={14} /> {t("Download backup")}</button>
        <button type="button" disabled={busy} onClick={() => input.current?.click()}><Upload size={14} /> {t("Choose backup file…")}</button>
        <input ref={input} type="file" accept="application/json,.json" hidden onChange={chooseFile} />
      </div>
      {pending && (
        <div className="mcpToken">
          <small>{describe(pending)}</small>
          <label className="settingsRow">
            <input type="checkbox" checked={withAllowlists} onChange={(event) => setWithAllowlists(event.target.checked)} />
            <span><strong>{t("Also restore allowlist entries")}</strong><small>{t("Adds missing entries to CrowdSec, skips ones that exist or have expired. Needs ACTIONS_ENABLED=true and the Docker socket.")}</small></span>
          </label>
          <button type="button" disabled={busy} onClick={restore}>{t("Restore now")}</button>
          <button type="button" disabled={busy} onClick={() => setPending(null)}>{t("Cancel")}</button>
        </div>
      )}
      {message && <small className={message.ok ? "" : "homeError"} role="status">{message.text}</small>}
    </div>
  );
}
