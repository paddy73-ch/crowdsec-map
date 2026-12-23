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
  get_config: [t("Read the settings"), t("Non-secret settings of this instance and which switches are on.")],
  get_waves: [t("Read the attack waves"), t("Waves from the history: many addresses of one provider with the same scenario.")],
  get_shortcut: [t("Use the shortcuts"), t("Lets the AI list and read the shortcuts you defined below. Shortcuts add no rights.")]
};

const WRITE_LABELS = {
  ban_ip: [t("Ban an IP (15 min to 7 days)"), t("Never permanent. Refuses internal addresses, this server's own address, the AI client's address and anything on an allowlist. Needs the Docker socket.")],
  ban_wave: [t("Ban a whole attack wave (15 min to 7 days)"), t("Bans every address of one wave from the history. Skips internal, own, allowlisted and already banned addresses; at most 300 addresses; the AI previews first. Needs the Docker socket.")],
  delete_decisions: [t("Remove the bans of an IP"), t("Deletes every decision of one address.")],
  allowlist_ip: [t("Allowlist an IP temporarily (15 min, 1 h, 24 h)"), t("Also unbans it. The entry expires by itself. Needs the Docker socket.")],
  allowlist_permanent: [t("Allowlist an IP permanently"), t("Most dangerous: an attacker stays unblocked until someone removes the entry. Needs the Docker socket.")],
  allowlist_remove: [t("Remove an allowlist entry"), t("Removes one IP or range from an allowlist. Needs the Docker socket.")],
  set_config: [t("Change settings"), t("Needs the switch of the settings group below as well. Never logins, tokens, URLs or secrets. Needs no Docker socket.")]
};

const formatSetting = (value) => (Array.isArray(value) ? (value.length ? value.join(", ") : "(empty)") : String(value));

const CLIENTS = [
  { id: "code", label: "Claude Code" },
  { id: "desktop", label: "Claude Desktop (claude_desktop_config.json)" }
];

function snippet(client, url, token) {
  const secret = token || "<TOKEN>";
  if (client === "code") return `claude mcp add --transport http crowdsec-map ${url} --header "Authorization: Bearer ${secret}"`;
  return JSON.stringify({ mcpServers: { "crowdsec-map": { command: "npx", args: ["-y", "mcp-remote", url, "--header", `Authorization: Bearer ${secret}`] } } }, null, 2);
}

// A connector from the Claude cloud needs a public https address, not localhost or a LAN address.
function isPublicHttps(address) {
  try {
    const url = new URL(address);
    const host = url.hostname;
    if (url.protocol !== "https:") return false;
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".lan") || host.endsWith(".internal") || !host.includes(".")) return false;
    if (/^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

const EXAMPLE_SHORTCUTS = [
  { name: "weekly-report", title: "Weekly report", text: "Write a weekly report for the last 7 days: number of attacks, bans, the countries, providers and scenarios that stand out and which providers are new this week. Use get_stats and get_history with days=7 and compare with the 7 days before. Keep it short." },
  { name: "ban-wave", title: "Ban the current attack wave", text: "Call get_waves and pick the active wave with the most addresses. Tell me provider, scenario and number of addresses, then preview with ban_wave (dryRun true) for 24h and show me how many would be banned and which addresses are protected. Only after I answer yes, call ban_wave again with dryRun false. Never ban without my yes." },
  { name: "check-ip", title: "Check an IP", text: "I will give you an IP address. Look it up with get_ip_info, say why it is banned or not, how dangerous it looks and what you would do. Change nothing." }
];

// Settings > AI access (MCP): switch the read-only MCP server on, create and revoke tokens, see what an AI did.
export function McpSettings() {
  const [status, setStatus] = useState(null);
  const [name, setName] = useState("");
  const [level, setLevel] = useState("read");
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [copied, setCopied] = useState("");
  const [way, setWay] = useState("");
  const [client, setClient] = useState("code");
  const [urlDraft, setUrlDraft] = useState(null);
  const [shortcutDraft, setShortcutDraft] = useState(null);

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
  const appUrlItem = (status.settings || []).find((item) => item.key === "appUrl");
  const appUrl = appUrlItem ? appUrlItem.value : "";
  const baseAddress = appUrl || window.location.origin;
  const url = `${baseAddress}/mcp`;
  const urlText = urlDraft ?? appUrl;
  const saveAppUrl = (value) => run(async () => {
    const result = await actionFetch("/api/settings/app", { body: { settings: { appUrl: value } } });
    await readJson(result);
    setUrlDraft(null);
  });
  const createToken = (tokenName, tokenLevel) => run(async () => {
    const result = await readJson(await actionFetch("/api/mcp/tokens", { body: { name: tokenName, level: tokenLevel } }));
    setCreated(result.token);
    return result;
  });
  const shortcuts = shortcutDraft ?? status.shortcuts ?? [];
  const editShortcut = (index, patch) => setShortcutDraft(shortcuts.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const saveShortcuts = () => run(async () => {
    await readJson(await actionFetch("/api/mcp/shortcuts", { body: { shortcuts } }));
    setShortcutDraft(null);
  });
  const readCall = (tool, on) => run(async () => readJson(await actionFetch("/api/mcp/read", { body: { tools: { [tool]: on } } })));
  const writeCall = (body) => run(async () => readJson(await actionFetch("/api/mcp/write", { body })));
  return (
    <div className="settingsColumns mcpSettings">
      {status.enabled && (
        <>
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
          </div>
          <div className="settingsGroup">
            <strong>{t("App address (APP_URL)")}</strong>
            <small>{t("The public address of this app, for example https://map.example.com. Used for the Claude connector, single sign-on and the links in messages. Leave it empty to use the address of this browser tab.")}</small>
            <label className="notifyField">
              <span><strong>{t("Address")}</strong>{appUrlItem?.overridden && <button type="button" className="secondaryButton notifyReset" disabled={locked || busy} title={t("Env file: {value}", { value: appUrlItem.envValue || "(empty)" })} onClick={() => saveAppUrl(null)}>{t("Use env file value")}</button>}</span>
              <input type="url" value={urlText} placeholder="https://map.example.com" disabled={locked || busy} onChange={(event) => setUrlDraft(event.target.value)} />
            </label>
            <div className="notifyActions">
              <button type="button" disabled={locked || busy || urlDraft === null || urlDraft === appUrl} onClick={() => saveAppUrl(urlDraft)}>{t("Save")}</button>
              {urlDraft !== null && <button type="button" className="secondaryButton" disabled={busy} onClick={() => setUrlDraft(null)}>{t("Discard changes")}</button>}
            </div>
            {message && <small className={message.ok ? "" : "homeError"}>{message.text}</small>}
            {appUrl && !isPublicHttps(appUrl) && <small className="passkeyNotice" role="note">{t("This is not a public https address. Fine for tokens on your own network, but the Claude app cannot reach it.")}</small>}
          </div>
          <div className="settingsGroup mcpAssistant">
            <strong>{t("Connect an AI assistant")}</strong>
            <small>{t("Pick the way that fits. This guide checks what is needed and shows the exact steps. Details: docs/mcp.md.")}</small>
            <div className="mcpWays" role="radiogroup" aria-label={t("Way to connect")}>
              <label className="settingsRow">
                <input type="radio" name="mcp-way" checked={way === "connector"} onChange={() => setWay("connector")} />
                <span><strong>{t("Claude app on phone or web")}</strong><small>{t("Connector with sign-in (OAuth). Needs a public https address.")}</small></span>
              </label>
              <label className="settingsRow">
                <input type="radio" name="mcp-way" checked={way === "token"} onChange={() => setWay("token")} />
                <span><strong>{t("Claude Desktop or Claude Code")}</strong><small>{t("Token on your own computer. Works on your own network too.")}</small></span>
              </label>
            </div>
            {message && <small className={message.ok ? "" : "homeError"}>{message.text}</small>}
            {way === "connector" && (() => {
              const checks = [
                { ok: !status.loginMissing, text: t("A login is set (AUTH_USER and AUTH_PASSWORD)."), fix: t("Set AUTH_USER and AUTH_PASSWORD in the env file and restart.") },
                { ok: Boolean(status.oauthEnabled), text: t("Sign-in for connectors is on (MCP_OAUTH)."), fix: t("Set MCP_OAUTH=true in the env file and restart.") },
                { ok: isPublicHttps(baseAddress), text: t("The app address is a public https address."), fix: t("Enter your public https address in the field above and save it.") }
              ];
              const ready = checks.every((check) => check.ok);
              return (
                <ol className="mcpSteps">
                  <li><strong>{t("Check")}</strong>
                    <ul>{checks.map((check) => <li key={check.text} className={check.ok ? "" : "homeError"}>{check.ok ? "✓ " : "✗ "}{check.text}{check.ok ? "" : ` ${check.fix}`}</li>)}</ul>
                  </li>
                  {ready && (
                    <>
                      <li><strong>{t("Let the Claude cloud through")}</strong> <small>{t("The Claude cloud connects to your app, not your phone. If your proxy has an IP or country allowlist, allow 160.79.104.0/21 (see docs/mcp.md).")}</small></li>
                      <li><strong>{t("Add the connector in Claude")}</strong> <small>{t("Settings > Connectors > Add custom connector. Paste this address. Under the advanced settings choose sign-in method “OAuth” and OAuth client “Automatic registration (DCR)”. Leave client ID and secret empty.")}</small>
                        <div className="mcpSnippet"><pre>{url}</pre><button type="button" onClick={() => copy("connector", url)}><Copy size={13} /> {copied === "connector" ? t("Copied") : t("Copy")}</button></div>
                      </li>
                      <li><strong>{t("Approve")}</strong> <small>{t("Claude opens a page of this app. Sign in and approve. The connector then shows up under Tokens and connected apps.")}</small></li>
                    </>
                  )}
                </ol>
              );
            })()}
            {way === "token" && (
              <ol className="mcpSteps">
                <li><strong>{t("Which client?")}</strong>
                  <select value={client} onChange={(event) => setClient(event.target.value)}>
                    {CLIENTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                  </select>
                  {client === "desktop" && <small>{t("Needs Node.js on that computer (for mcp-remote).")}</small>}
                </li>
                <li><strong>{t("Create a token")}</strong>
                  <div className="homeInputs passkeyForm">
                    <label><span>{t("Name")}</span><input type="text" value={name} maxLength={60} placeholder={t("e.g. Claude Desktop")} onChange={(event) => setName(event.target.value)} /></label>
                    <label><span>{t("Access")}</span>
                      <select value={level} onChange={(event) => setLevel(event.target.value)}>
                        <option value="read">{t("Read only")}</option>
                        <option value="actions">{t("Read + actions")}</option>
                      </select>
                    </label>
                    <button type="button" disabled={locked || busy || status.tokens.length >= status.maxTokens} onClick={() => createToken(name || CLIENTS.find((item) => item.id === client).label.split(" (")[0], level).then(() => setName(""))}>{t("Create token")}</button>
                  </div>
                  {status.loginMissing && <small className="passkeyNotice" role="note">{t("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first. AI access needs a login so that only you can create tokens.")}</small>}
                </li>
                <li><strong>{client === "code" ? t("Run this command") : t("Put this into claude_desktop_config.json")}</strong>{" "}
                  <small>{created ? t("The token is filled in. It is shown only once, so copy it now.") : t("Replace <TOKEN> with your token, or create one in the step above.")}</small>
                  <div className="mcpSnippet"><pre>{snippet(client, url, created)}</pre><button type="button" onClick={() => copy(client, snippet(client, url, created))}><Copy size={13} /> {copied === client ? t("Copied") : t("Copy")}</button></div>
                </li>
              </ol>
            )}
          </div>
        </>
      )}
      <div className="settingsGroup">
        <strong>{t("AI access (MCP)")}</strong>
        <small>{t("Lets an AI assistant such as Claude read decisions, alerts, IP history, bouncers, allowlists and diagnostics. By default it can only read. Actions (ban, delete, allowlist) and changing settings exist only when you switch them on, one by one. Off by default, needs a login and a token.")}</small>
        {locked && <small className="passkeyNotice" role="note">{t("Demo: the tokens and the audit log below are examples. Nothing is connected and nothing can be changed here.")}</small>}
        {status.loginMissing && <small className="passkeyNotice" role="note">{t("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first. AI access needs a login so that only you can create tokens.")}</small>}
        <label className="settingsRow">
          <input type="checkbox" checked={status.enabled} disabled={locked || busy} onChange={(event) => run(async () => readJson(await actionFetch("/api/mcp/enabled", { body: { enabled: event.target.checked } })))} />
          <span><strong>{t("Enable MCP server")}</strong><small>{t("Endpoint: {url}", { url })}</small></span>
        </label>
        {!status.enabled && message && <small className="homeError">{message.text}</small>}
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
          <div className="settingsGroup mcpShortcuts">
            <strong>{t("Shortcuts")}</strong>
            <small>{t("Your own saved instructions for the AI, for example a weekly report. Claude Code and the Claude web app offer them as prompts; in the phone app say “run shortcut weekly-report”. A shortcut gives the AI no extra rights: changes still need the switches above.")}</small>
            {shortcuts.length === 0 && <small>{t("No shortcuts yet.")}</small>}
            {shortcuts.map((item, index) => (
              <div className="mcpShortcut" key={index}>
                <div className="homeInputs">
                  <label><span>{t("Name")}</span><input type="text" value={item.name} maxLength={40} placeholder="weekly-report" disabled={locked || busy} onChange={(event) => editShortcut(index, { name: event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "-") })} /></label>
                  <label><span>{t("Title")}</span><input type="text" value={item.title} maxLength={80} disabled={locked || busy} onChange={(event) => editShortcut(index, { title: event.target.value })} /></label>
                </div>
                <label className="notifyField"><span><strong>{t("Instruction")}</strong></span>
                  <textarea rows={4} value={item.text} maxLength={4000} disabled={locked || busy} onChange={(event) => editShortcut(index, { text: event.target.value })} />
                </label>
                <button type="button" className="secondaryButton" disabled={locked || busy} onClick={() => setShortcutDraft(shortcuts.filter((_, i) => i !== index))}>{t("Remove")}</button>
              </div>
            ))}
            <div className="notifyActions">
              <button type="button" className="secondaryButton" disabled={locked || busy || shortcuts.length >= (status.maxShortcuts || 20)} onClick={() => setShortcutDraft([...shortcuts, { name: "", title: "", text: "" }])}>{t("Add shortcut")}</button>
              {shortcuts.length === 0 && <button type="button" className="secondaryButton" disabled={locked || busy} onClick={() => setShortcutDraft(EXAMPLE_SHORTCUTS)}>{t("Add examples")}</button>}
              <button type="button" disabled={locked || busy || shortcutDraft === null || status.loginMissing} onClick={saveShortcuts}>{t("Save")}</button>
              {shortcutDraft !== null && <button type="button" className="secondaryButton" disabled={busy} onClick={() => setShortcutDraft(null)}>{t("Discard changes")}</button>}
            </div>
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
