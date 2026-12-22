import { Fragment, useCallback, useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { actionFetch } from "../lib/actionFetch.js";
import { activeLocale, t } from "../i18n/index.js";

async function readJson(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

const READ_LABELS = {
  get_decisions: [t("Read the decisions (bans)"), t("Active bans grouped per IP, with search and filters.")],
  get_alerts: [t("Read the alerts"), t("Recent alerts, filtered by IP, scenario, country, provider, origin and age.")],
  get_stats: [t("Read the statistics"), t("Totals and top countries, scenarios, providers and origins.")],
  get_ip_info: [t("Look up one IP"), t("Alert history and active decisions of one address.")],
  get_history: [t("Read the stored history"), t("Grouped by IP, /24, provider, country or scenario.")],
  get_bouncers: [t("Read the bouncers"), t("Which bouncers are registered and when they last pulled.")],
  get_allowlists: [t("Read the allowlists"), t("Allowlists and their entries, with expiry.")],
  run_diagnostics: [t("Run the diagnostics"), t("The Diagnostics checks (no secrets).")],
  get_config: [t("Read the settings"), t("Non-secret settings of this instance and which switches are on.")]
};

const WRITE_LABELS = {
  ban_ip: [t("Ban an IP (15 min to 7 days)"), t("Never permanent. Refuses internal addresses, this server's own address, the AI client's address and anything on an allowlist. Needs the Docker socket.")],
  delete_decisions: [t("Remove the bans of an IP"), t("Deletes every decision of one address.")],
  allowlist_ip: [t("Allowlist an IP temporarily (15 min, 1 h, 24 h)"), t("Also unbans it. The entry expires by itself. Needs the Docker socket.")],
  allowlist_permanent: [t("Allowlist an IP permanently"), t("Most dangerous: an attacker stays unblocked until someone removes the entry. Needs the Docker socket.")],
  allowlist_remove: [t("Remove an allowlist entry"), t("Removes one IP or range from an allowlist. Needs the Docker socket.")],
  set_config: [t("Change settings"), t("Needs the switch of the settings group below as well. Never logins, tokens, URLs or secrets. Needs no Docker socket.")]
};

const formatSetting = (value) => (Array.isArray(value) ? (value.length ? value.join(", ") : "(empty)") : String(value));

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
  const [level, setLevel] = useState("read");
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
      setMessage({ ok: false, text: t("Copy is not available here. Select the text instead.") });
    }
  };

  if (!status) {
    return <div className="settingsGroup"><strong>{t("AI access (MCP)")}</strong><small className={message ? "homeError" : ""}>{message ? message.text : t("Loading…")}</small></div>;
  }

  const locked = Boolean(status.demoMode);
  const url = `${window.location.origin}/mcp`;
  const readCall = (tool, on) => run(async () => readJson(await actionFetch("/api/mcp/read", { body: { tools: { [tool]: on } } })));
  const writeCall = (body) => run(async () => readJson(await actionFetch("/api/mcp/write", { body })));
  return (
    <div className="settingsColumns mcpSettings">
      <div className="settingsGroup">
        <strong>{t("AI access (MCP)")}</strong>
        <small>{t("Lets an AI assistant such as Claude read decisions, alerts, IP history, bouncers, allowlists and diagnostics. By default it can only read. Actions (ban, delete, allowlist) and changing settings exist only when you switch them on, one by one. Off by default, needs a login and a token.")}</small>
        {locked && <small className="passkeyNotice" role="note">{t("Demo: the tokens and the audit log below are examples. Nothing is connected and nothing can be changed here.")}</small>}
        {status.loginMissing && <small className="passkeyNotice" role="note">{t("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first. AI access needs a login so that only you can create tokens.")}</small>}
        <label className="settingsRow">
          <input type="checkbox" checked={status.enabled} disabled={locked || busy} onChange={(event) => run(async () => readJson(await actionFetch("/api/mcp/enabled", { body: { enabled: event.target.checked } })))} />
          <span><strong>{t("Enable MCP server")}</strong><small>{t("Endpoint: {url}", { url })}</small></span>
        </label>
        {message && <small className={message.ok ? "" : "homeError"}>{message.text}</small>}
      </div>
      {status.enabled && (
        <>
          <div className="settingsGroup">
            <strong>{t("Allow actions (read only)")}</strong>
            <small>{t("What an AI may look at. All on by default. A function you switch off disappears for the AI and is refused. Nothing here changes anything.")}</small>
            {(status.readTools || []).map((tool) => (
              <label className="settingsRow" key={tool}>
                <input type="checkbox" checked={status.read?.tools?.[tool] !== false} disabled={locked || busy} onChange={(event) => readCall(tool, event.target.checked)} />
                <span><strong>{(READ_LABELS[tool] || [tool])[0]}</strong><small>{(READ_LABELS[tool] || ["", ""])[1]}</small></span>
              </label>
            ))}
          </div>
          <div className="settingsGroup mcpWrite">
            <strong>{t("Allow actions (dangerous)")}</strong>
            <small>{t("An AI that may change things can lock you out or let attackers in. Every function has its own switch and everything is off until you turn it on. Each call is limited to 20 changes per hour per token and is written to the audit log.")}</small>
            {!status.actionsEnabled && <small className="passkeyNotice" role="note">{t("ACTIONS_ENABLED=true is not set on the server, so no action can run even if you switch it on here (changing settings does not need it).")}</small>}
            <label className="settingsRow">
              <input type="checkbox" checked={status.write.enabled} disabled={locked || busy} onChange={(event) => writeCall({ enabled: event.target.checked })} />
              <span><strong>{t("Allow actions (master switch)")}</strong><small>{t("Off: only the read tools work, whatever the switches below say.")}</small></span>
            </label>
            {status.writeTools.map((tool) => (
              <Fragment key={tool}>
                <label className="settingsRow">
                  <input type="checkbox" checked={Boolean(status.write.tools[tool])} disabled={locked || busy || !status.write.enabled} onChange={(event) => writeCall({ tools: { [tool]: event.target.checked } })} />
                  <span><strong>{(WRITE_LABELS[tool] || [tool])[0]}</strong><small>{(WRITE_LABELS[tool] || ["", ""])[1]}</small></span>
                </label>
                {tool === "set_config" && (status.settingGroups || []).map((group) => (
                  <label className="settingsRow mcpSubSwitch" key={group.id} title={group.keys.join(", ")}>
                    <input type="checkbox" checked={Boolean(status.write.settingGroups?.[group.id])} disabled={locked || busy || !status.write.enabled || !status.write.tools.set_config} onChange={(event) => writeCall({ settingGroups: { [group.id]: event.target.checked } })} />
                    <span><strong>{t("Settings: {group}", { group: t(group.label) })}</strong><small>{t("{description}. Off: an AI cannot change these.", { description: t(group.description) })}</small></span>
                  </label>
                ))}
              </Fragment>
            ))}
            {status.settings?.some((item) => item.overridden) && (
              <div className="mcpOverrides">
                <small>{t("Changed in the app or by an AI (the env file value is ignored until you reset it):")}</small>
                <ul className="passkeyList">
                  {status.settings.filter((item) => item.overridden).map((item) => (
                    <li key={item.key}>
                      <span>{item.key}<small> {t("· now {value} · env file {envValue}", { value: formatSetting(item.value), envValue: formatSetting(item.envValue) })}</small></span>
                      <button type="button" className="secondaryButton" disabled={locked || busy} onClick={() => run(async () => readJson(await actionFetch("/api/mcp/settings/reset", { body: { key: item.key } })))}>{t("Reset")}</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="settingsGroup">
            <strong>{t("Tokens and connected apps")}</strong>
            <ul className="passkeyList">
              {status.tokens.length === 0 && <li><small>{t("No token or connected app yet.")}</small></li>}
              {status.tokens.map((token) => (
                <li key={token.id}>
                  <span>{token.name}<small> · {token.oauth ? `${t("connected app")} · ` : ""}{token.level === "actions" ? t("read + actions") : t("read only")} · {t("created {date}", { date: new Date(token.createdAt).toLocaleDateString(activeLocale()) })} · {token.lastUsedAt ? t("used {value}", { value: new Date(token.lastUsedAt).toLocaleString(activeLocale()) }) : t("never used")}</small></span>
                  <button type="button" disabled={locked || busy} onClick={() => run(async () => readJson(await actionFetch(`/api/mcp/tokens/${encodeURIComponent(token.id)}`, { method: "DELETE" })))}>{t("Revoke")}</button>
                </li>
              ))}
            </ul>
            <div className="homeInputs passkeyForm">
              <label><span>{t("Name")}</span><input type="text" value={name} maxLength={60} placeholder={t("e.g. Claude Desktop")} onChange={(event) => setName(event.target.value)} /></label>
              <label><span>{t("Access")}</span>
                <select value={level} onChange={(event) => setLevel(event.target.value)}>
                  <option value="read">{t("Read only")}</option>
                  <option value="actions">{t("Read + actions")}</option>
                </select>
              </label>
              <button type="button" disabled={locked || busy || status.tokens.length >= status.maxTokens} onClick={() => run(async () => {
                const result = await readJson(await actionFetch("/api/mcp/tokens", { body: { name, level } }));
                setCreated(result.token);
                setName("");
              })}>{t("Create token")}</button>
            </div>
            {created && (
              <div className="mcpToken">
                <small>{t("Copy the token now. It is shown only once.")}</small>
                <code>{created}</code>
                <button type="button" onClick={() => copy("token", created)}><Copy size={13} /> {copied === "token" ? t("Copied") : t("Copy token")}</button>
              </div>
            )}
          </div>
          <div className="settingsGroup">
            <strong>{t("Connect a client")}</strong>
            <small>{t("Claude app (phone, web): add a custom connector with {url} and choose dynamic client registration (DCR). Needs a public https address. Only on your own computer or network? The token snippets below are enough. Details: docs/mcp.md.", { url })}</small>
            {snippets(url, created).map((snippet) => (
              <div className="mcpSnippet" key={snippet.id}>
                <small>{snippet.label}{created ? "" : ` ${t("(replace <TOKEN> with your token)")}`}</small>
                <pre>{snippet.text}</pre>
                <button type="button" onClick={() => copy(snippet.id, snippet.text)}><Copy size={13} /> {copied === snippet.id ? t("Copied") : t("Copy")}</button>
              </div>
            ))}
          </div>
          <div className="settingsGroup">
            <strong>{t("Audit log")}</strong>
            {status.audit.length === 0 ? <small>{t("No requests yet.")}</small> : (
              <ul className="mcpAudit">
                {status.audit.map((entry) => (
                  <li key={`${entry.at}-${entry.tool}`} className={entry.ok ? "" : "homeError"}>
                    <span>{new Date(entry.at).toLocaleString(activeLocale())} · {entry.token || "?"} · <b>{entry.tool}</b> {Object.keys(entry.args || {}).length > 0 ? JSON.stringify(entry.args) : ""}{entry.ok ? "" : ` · ${t("failed: {error}", { error: entry.error || "" })}`}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
