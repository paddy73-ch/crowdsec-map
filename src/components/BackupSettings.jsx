import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { actionFetch } from "../lib/actionFetch.js";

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
  return `Backup from ${file.createdAt ? new Date(file.createdAt).toLocaleString() : "unknown date"}: ${Object.keys(file.settings || {}).length} browser settings, MCP ${file.mcp ? `with ${tokens} token(s)` : "not included"}, ${entries} allowlist entries.`;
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
      setMessage({ ok: true, text: `Backup saved.${backup.allowlistsNote ? ` Allowlists not included: ${backup.allowlistsNote}` : ""}` });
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
      if (parsed?.format !== "crowdsec-map-backup") throw new Error("This is not a CrowdSec Map backup file");
      setPending(parsed);
    } catch (error) {
      setPending(null);
      setMessage({ ok: false, text: error instanceof SyntaxError ? "The file is not valid JSON" : error.message });
    }
  }

  async function restore() {
    setBusy(true);
    setMessage(null);
    try {
      const result = await readJson(await actionFetch("/api/backup/import", { body: { file: pending, allowlists: withAllowlists } }));
      for (const [key, value] of Object.entries(result.settings || {})) window.localStorage.setItem(key, value);
      const parts = [];
      if (result.mcp) parts.push(`MCP restored (${result.mcp.tokensAdded} token(s) added)`);
      if (result.allowlists) parts.push(`allowlists: ${result.allowlists.added} added, ${result.allowlists.skipped} skipped${result.allowlists.failed ? `, ${result.allowlists.failed} failed` : ""}`);
      parts.push(`${Object.keys(result.settings || {}).length} browser settings`);
      setPending(null);
      setMessage({ ok: true, text: `Restored: ${parts.join(", ")}. Reloading…` });
      setTimeout(() => window.location.reload(), 1500);
    } catch (error) {
      setMessage({ ok: false, text: error.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settingsGroup">
      <strong>Backup and restore</strong>
      <small>
        One JSON file with your browser settings (theme, refresh, home pin, filters), the AI access (MCP) switches and tokens, and the allowlist entries with their notes. Tokens are saved as hashes only, so existing AI clients keep working after a restore, but nobody can read a token from the file. Needs a login (AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN). Passkeys, passwords and environment variables are not included.
      </small>
      <div className="homeInputs passkeyForm">
        <button type="button" disabled={busy} onClick={exportBackup}><Download size={14} /> Download backup</button>
        <button type="button" disabled={busy} onClick={() => input.current?.click()}><Upload size={14} /> Choose backup file…</button>
        <input ref={input} type="file" accept="application/json,.json" hidden onChange={chooseFile} />
      </div>
      {pending && (
        <div className="mcpToken">
          <small>{describe(pending)}</small>
          <label className="settingsRow">
            <input type="checkbox" checked={withAllowlists} onChange={(event) => setWithAllowlists(event.target.checked)} />
            <span><strong>Also restore allowlist entries</strong><small>Adds missing entries to CrowdSec, skips ones that exist or have expired. Needs ACTIONS_ENABLED=true and the Docker socket.</small></span>
          </label>
          <button type="button" disabled={busy} onClick={restore}>Restore now</button>
          <button type="button" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
        </div>
      )}
      {message && <small className={message.ok ? "" : "homeError"} role="status">{message.text}</small>}
    </div>
  );
}
