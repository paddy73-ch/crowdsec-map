import { useCallback, useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { actionFetch } from "../lib/actionFetch.js";

async function readJson(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

function snippets(url, token) {
  const secret = token || "<TOKEN>";
  return [
    { id: "code", label: "Claude Code", text: `claude mcp add --transport http crowdsec-map ${url} --header "Authorization: Bearer ${secret}"` },
    {
      id: "desktop",
      label: "Claude Desktop (claude_desktop_config.json)",
      text: JSON.stringify({ mcpServers: { "crowdsec-map": { command: "npx", args: ["-y", "mcp-remote", url, "--header", `Authorization: Bearer ${secret}`] } } }, null, 2)
    }
  ];
}

// Settings > AI access (MCP): switch the read-only MCP server on, create and revoke tokens, see what an AI did.
export function McpSettings() {
  const [status, setStatus] = useState(null);
  const [name, setName] = useState("");
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [copied, setCopied] = useState("");

  const refresh = useCallback(() => fetch("/api/mcp/status").then(readJson).then(setStatus).catch((error) => setMessage({ ok: false, text: error.message })), []);
  useEffect(() => { refresh(); }, [refresh]);

  const run = async (task) => {
    setBusy(true);
    setMessage(null);
    try {
      await task();
      await refresh();
    } catch (error) {
      setMessage({ ok: false, text: error.message });
    } finally {
      setBusy(false);
    }
  };

  const copy = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
    } catch {
      setMessage({ ok: false, text: "Copy is not available here. Select the text instead." });
    }
  };

  if (!status) {
    return <div className="settingsGroup"><strong>AI access (MCP)</strong><small className={message ? "homeError" : ""}>{message ? message.text : "Loading…"}</small></div>;
  }

  const url = `${window.location.origin}/mcp`;
  return (
    <div className="settingsGroup mcpSettings">
      <strong>AI access (MCP)</strong>
      <small>
        Lets an AI assistant such as Claude read decisions, alerts, IP history, bouncers, allowlists and diagnostics. Read only: it cannot ban, delete or change anything. Off by default, needs a login and a token.
      </small>
      {status.loginMissing && <small className="passkeyNotice" role="note">Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first. AI access needs a login so that only you can create tokens.</small>}
      <label className="settingsRow">
        <input type="checkbox" checked={status.enabled} disabled={busy} onChange={(event) => run(async () => readJson(await actionFetch("/api/mcp/enabled", { body: { enabled: event.target.checked } })))} />
        <span><strong>Enable MCP server</strong><small>Endpoint: {url}</small></span>
      </label>
      {status.enabled && (
        <>
          <ul className="passkeyList">
            {status.tokens.length === 0 && <li><small>No token yet.</small></li>}
            {status.tokens.map((token) => (
              <li key={token.id}>
                <span>{token.name}<small> · read only · created {new Date(token.createdAt).toLocaleDateString()} · {token.lastUsedAt ? `used ${new Date(token.lastUsedAt).toLocaleString()}` : "never used"}</small></span>
                <button type="button" disabled={busy} onClick={() => run(async () => readJson(await actionFetch(`/api/mcp/tokens/${encodeURIComponent(token.id)}`, { method: "DELETE" })))}>Revoke</button>
              </li>
            ))}
          </ul>
          <div className="homeInputs passkeyForm">
            <label><span>Name</span><input type="text" value={name} maxLength={60} placeholder="e.g. Claude Desktop" onChange={(event) => setName(event.target.value)} /></label>
            <button type="button" disabled={busy || status.tokens.length >= status.maxTokens} onClick={() => run(async () => {
              const result = await readJson(await actionFetch("/api/mcp/tokens", { body: { name } }));
              setCreated(result.token);
              setName("");
            })}>Create token</button>
          </div>
          {created && (
            <div className="mcpToken">
              <small>Copy the token now. It is shown only once.</small>
              <code>{created}</code>
              <button type="button" onClick={() => copy("token", created)}><Copy size={13} /> {copied === "token" ? "Copied" : "Copy token"}</button>
            </div>
          )}
          {snippets(url, created).map((snippet) => (
            <div className="mcpSnippet" key={snippet.id}>
              <small>{snippet.label}{created ? "" : " (replace <TOKEN> with your token)"}</small>
              <pre>{snippet.text}</pre>
              <button type="button" onClick={() => copy(snippet.id, snippet.text)}><Copy size={13} /> {copied === snippet.id ? "Copied" : "Copy"}</button>
            </div>
          ))}
          <strong className="mcpAuditTitle">Audit log</strong>
          {status.audit.length === 0 ? <small>No requests yet.</small> : (
            <ul className="mcpAudit">
              {status.audit.map((entry) => (
                <li key={`${entry.at}-${entry.tool}`} className={entry.ok ? "" : "homeError"}>
                  <span>{new Date(entry.at).toLocaleString()} · {entry.token || "?"} · <b>{entry.tool}</b> {Object.keys(entry.args || {}).length > 0 ? JSON.stringify(entry.args) : ""}{entry.ok ? "" : ` · failed: ${entry.error || ""}`}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {message && <small className={message.ok ? "" : "homeError"}>{message.text}</small>}
    </div>
  );
}
