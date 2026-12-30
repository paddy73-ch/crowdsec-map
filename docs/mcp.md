# AI access (MCP)

CrowdSec Map can act as an [MCP](https://modelcontextprotocol.io) server, so an AI assistant such as Claude can answer questions like "why is 203.0.113.7 banned?" or "which scenarios hit me most this week?" from your live data.

By default it is **read only** and **off**. Actions (ban, delete, allowlist) exist only when you switch them on, each one separately, see [Actions](#actions-dangerous).

Daily use, example questions and tips: [CrowdsecMap.md](CrowdsecMap.md).

## Examples

You write normal sentences, the AI picks the right query by itself. The answers below are examples with made-up data; the wording differs from chat to chat, the facts come from your map.

You do not have to type. **Dictation** (microphone icon in the chat field) is a normal way to ask: you speak, the app turns it into a text message, and everything on this page works exactly the same. Voice mode (Claude answers aloud) is also possible, but whether a custom connector like this one is available there varies by app and version, and some users report it missing in voice mode although it works in text chat. If it is missing, use dictation.

**1. "Which attacks hit me most in the last 7 days?"**

> In the last 7 days CrowdSec Map saw 412 alerts. The top three scenarios:
> 1. `ssh-bf` (188 alerts), mostly from the Netherlands and Russia
> 2. `http-probing` (121 alerts)
> 3. `http-bad-user-agent` (54 alerts)
>
> The most active provider is "Example Hosting Ltd" with 63 alerts from 9 different addresses.

**2. "Why is 203.0.113.7 banned?"**

> 203.0.113.7 (Example Hosting Ltd, Netherlands) has an active ban for 3 h 41 min more. Reason: scenario `ssh-bf`, 6 failed logins within a minute, origin `crowdsec`. It was seen 14 times in the last 7 days, always on SSH. Nothing suggests a false alarm.

**3. "Is everything healthy? Explain any warnings."** (diagnostics)

> 11 checks passed and one warning: the bouncer "firewall-bouncer" last contacted CrowdSec 25 minutes ago, the limit is 10 minutes. Probably the bouncer is stopped or cannot reach CrowdSec. Check the service on that host. Everything else, including AI access, is fine.

**4. "Show me the daily statistics of CrowdSec Map. Show the honeypot separately in the chart and colour it purple."**

> Here are the alerts per day for the last 7 days. 204, 112 and 36 alerts on the first three days, 295 and 213 after that, 422 on Dec 21. On Dec 22 there are 917 so far: 482 ordinary alerts and, in purple, 435 from the honeypot. The honeypot had nothing before that day, so the jump is the honeypot going live, not a sudden wave of attacks on your services.

![Bar chart of alerts per day, the honeypot part of Dec 22 in purple](images/mcp-daily-stats.svg)

In the Claude app the answer can come as a chart you can hover and filter. [daily-stats.html](examples/daily-stats.html) is such a chart as a single file without external scripts. GitHub only shows its source, so download it (open the file, then "Download raw file") and open it in your browser: hover a bar for the numbers, click "Honeypot" in the legend to hide it. Add `?lang=de` to the address for German.

**5. "Compare the attacks of the last 7 days by country and make a statistic out of it."**

> In the last 7 days there were 412 alerts. By country:
>
> | Country | Alerts | Share |
> | --- | --- | --- |
> | Netherlands | 131 | 32 % |
> | Russia | 96 | 23 % |
> | China | 74 | 18 % |
> | United States | 48 | 12 % |
> | Germany | 27 | 7 % |
> | Other | 36 | 9 % |
>
> The Netherlands lead, mostly from a few hosting providers. Together with Russia and China they make up almost three quarters of all alerts.

![Bar chart of alerts by country, last 7 days](images/mcp-countries.svg)

With actions switched on (see [Actions](#actions-dangerous)) the same way works for changes:

**"Ban 203.0.113.7 for 24 hours because of the SSH attack."**

> Done: 203.0.113.7 is banned for 24 hours (reason "MCP: SSH attack"). It is not on an allowlist and is not one of your own addresses.

**"Only announce bans from origin crowdsec."** (needs "Change settings", see [Changing settings](#changing-settings))

> Changed `banNotifyOrigins` from `crowdsec, CAPI` to `crowdsec`. The setting overrides the env file until you press Reset in Settings > AI access.

More sentences to copy: [CrowdsecMap.md](CrowdsecMap.md).

## Which way: token or connector?

| | Token (Claude Code, `claude_desktop_config.json`) | Connector (OAuth, Claude app) |
| --- | --- | --- |
| Works in | Claude Code and Claude Desktop on your computer | Claude on the phone, claude.ai and Claude Desktop (once added to your account) |
| Connection | Directly from your computer to the map, LAN or VPN is enough | From the Claude cloud to the map |
| Needs | A token from Settings > AI access (and Node.js for Claude Desktop) | Public `https://` address, `APP_URL` set to it, proxy lets the Claude cloud through |
| Sign-in | Token pasted once | Map login and consent in the browser, no token |

Use the token way if the map is only reachable inside your network and you work at your computer. Use the connector if you want it on the phone or in the browser, or do not want a long-lived token on your computer. You can use both; a connector in your Claude account also shows up in Claude Desktop, so the `claude_desktop_config.json` entry is then redundant.

## Guided setup in the app

Settings > AI access starts with **Tokens and connected apps**, then the **App address (APP_URL)** field, then **Connect an AI assistant**. The assistant asks which way you want (Claude app on phone or web, or Claude Desktop / Claude Code), checks what is missing (login, `MCP_OAUTH`, a public `https://` address) and shows the exact steps. For the token way it creates the token and puts it into the command or the `claude_desktop_config.json` entry for you.

The App address field changes `APP_URL` while the app runs (kept in `data/settings.json`, part of the backup). It overrides the env file until you press "Use env file value", needs the login, and can only be changed in the app, never by an AI.

## Switch it on

1. Set a login (`AUTH_USER` + `AUTH_PASSWORD`, or `AUTH_TOKEN`). AI access refuses to start without one, because tokens give read access to the whole dashboard.
2. Open Settings > AI access, tick "Enable MCP server".
3. Open "Connect an AI assistant", choose "Claude Desktop or Claude Code", enter a name (for example "Claude Desktop") and press "Create token". The token is shown **once**; copy it. Only a hash is stored in `data/mcp.json`.
4. Copy the snippet that appears below, with the token filled in.

Claude Code:

```bash
claude mcp add --transport http crowdsec-map https://map.example.com/mcp --header "Authorization: Bearer csm_..."
```

Claude Desktop (`claude_desktop_config.json`, needs Node.js for `npx`):

```json
{ "mcpServers": { "crowdsec-map": { "command": "npx", "args": ["-y", "mcp-remote", "https://map.example.com/mcp", "--header", "Authorization: Bearer csm_..."] } } }
```

Use an `https://` address when the map is reachable from outside your LAN, because the token travels in the `Authorization` header.

## Claude app on the phone or web (OAuth)

Claude on the phone and on claude.ai adds MCP servers as a custom connector and signs in with OAuth instead of a pasted token. This works out of the box once MCP is on and a login is set:

1. The map must be reachable from the internet over `https://` (reverse proxy; the Claude cloud connects to it, not your phone). Set `APP_URL` to this public address (for example `APP_URL=https://map.example.com`, or enter it in the App address field in Settings > AI access). If `APP_URL` still holds a LAN address (used for links in notifications), the sign-in data names that address and Claude cannot connect. If the proxy has an IP or country allowlist, let the Claude cloud through: Anthropic's outgoing addresses are published in its documentation (`160.79.104.0/21` at the time of writing). Better only for the connector paths: with Nginx Proxy Manager see [Let Claude reach only the MCP endpoint](#nginx-proxy-manager-let-claude-reach-only-the-mcp-endpoint).
2. In Claude: Settings > Connectors > Add custom connector, URL `https://map.example.com/mcp`. Under the advanced settings choose sign-in method “OAuth” and OAuth client “Automatic registration (DCR)”. Client ID metadata documents (CIMD) and your own client ID are not supported, and no client ID or secret is needed.
3. Claude opens the map's consent page in your browser. If your proxy only lets your LAN or VPN reach the map, do this step from there. Log in (password, or a passkey you used in the app before), choose "Read only" or "Read + actions" (the latter only if actions are switched on) and press Allow.
4. The connected app appears in Settings > AI access with the label "connected app" and can be revoked there at once.

Bearer tokens from above keep working next to OAuth. Technical notes: OAuth 2.1 with PKCE (S256 required), dynamic client registration for public clients, access tokens last one hour, refresh tokens 30 days and are replaced on every use (a reused one ends the approval). Only the Claude return addresses (`https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`) and loopback addresses (`http://127.0.0.1`, `http://localhost`) are accepted; add more, comma separated, with `MCP_OAUTH_REDIRECTS`. `MCP_OAUTH=false` switches OAuth off. OAuth is off when no login is set. With `AUTH_SCOPE=actions` reading the dashboard needs no login, so a proxy allowlist for the Claude cloud also lets other Claude users read the dashboard pages; use `AUTH_SCOPE=all` to avoid that. Other Claude users still cannot get a token without your login. If you used a token in `claude_desktop_config.json` before, remove that entry once the connector works and revoke the token.

## Nginx Proxy Manager: let Claude reach only the MCP endpoint

The Claude cloud needs only a few paths. If you let its addresses through for the whole host, it can also load the dashboard. With Nginx Proxy Manager (NPM) you can open just those paths:

1. Edit the proxy host of the map. Under **Access List** choose a list that allows only your own networks (for example "LAN only": your home network and your own public IP, so the dashboard stays closed for everyone else, Claude included).
2. Open the **Advanced** tab and paste this into "Custom Nginx Configuration". Replace `192.168.1.0/24` and `203.0.113.7` with your home network and public IP:

```nginx
location ~ ^/(mcp|oauth/register|oauth/token|\.well-known/oauth-protected-resource(/mcp)?|\.well-known/oauth-authorization-server(/mcp)?|\.well-known/openid-configuration)$ {
    allow 192.168.1.0/24;   # your home network
    allow 203.0.113.7;      # your own public IP
    allow 160.79.104.0/21;  # Claude
    allow 153.61.208.0/20;  # Claude
    deny all;
    include conf.d/include/proxy.conf;
}
```

3. Save. In Claude, add or reconnect the connector as described above.

What it does: a regex location beats the host's normal `/` location, so these paths follow the `allow`/`deny` list inside the block, and everything else follows the Access List. The paths are the ones the map serves for the connector: `/mcp` (the tools), `/oauth/register` and `/oauth/token` (sign-in handshake of the Claude cloud) and the `/.well-known/...` metadata documents. `/oauth/authorize` (the consent page, where you log in) is **not** in the list on purpose: you open it in your own browser, so it stays limited to your network or VPN. Result: MCP questions work from anywhere, the dashboard and API answer `403` to Claude, and the connector can be connected or reconnected only from home or VPN.

Notes:

- Check the address ranges against [Anthropic's list of IP addresses](https://platform.claude.com/docs/en/api/ip-addresses) (section "Outbound", used for connectors, including MCP) now and then; they can change. At the time of writing: `160.79.104.0/21` and `153.61.208.0/20`.
- These addresses are shared by all Claude users. They do not identify you. The real protection is still the MCP token or the OAuth login. With the allowlist, other Claude users can only reach the sign-in and metadata paths and the MCP endpoint, which answers `401` without a token.
- Since v1.25.4 logs, diagnostics and export need a login even with `AUTH_SCOPE=actions`; the rest of the map stays readable there. That is why blocking the other paths for Claude is worth it.
- The `include conf.d/include/proxy.conf;` line sets the headers and does the `proxy_pass` to the host you entered; NPM defines the needed variables for the whole host, so it works inside your own location. The block needs no extra WebSocket settings.
- If NPM itself sits behind another proxy or load balancer, `allow` sees that proxy's address, not the real client. Fix that first (real IP from header) or the list will not work.
- **Not tested by us** with the Claude app yet. The address ranges and the NPM variables were checked against the documentation, the paths against the map's routes. Test: from a mobile network without VPN, open `https://map.example.com/` (expect `403`), then ask Claude a question through the connector (expect an answer).

## What the AI can ask

| Tool | Answers |
| --- | --- |
| `get_decisions` | Active decisions grouped per IP, with search, origin filter, sorting and paging |
| `get_alerts` | Recent alerts, filtered by IP, scenario, country, AS name, origin, age and the requested host, path or HTTP status. Each alert lists up to 10 of its HTTP requests (time, method, host, path, status) as CrowdSec sent them with the alert; `requestsKnown: false` means CrowdSec sent none, for example for SSH or honeypot alerts; `possiblySucceeded: true` marks a request answered with 2xx where that is not normal (filter with `possiblySucceeded`) |
| `get_stats` | Totals and top countries, scenarios, AS names and origins. The answer states its period (`period.from`/`to`). Without `days` it covers the alerts CrowdSec currently lists; with `days` (1-180) it uses the stored history. Manual bans (`cscli`, Ban button, AI assistant) and tests (scenario or origin contains "test", or a documentation address such as 203.0.113.x) are counted separately in `counts` and are not part of the totals and top lists |
| `get_ip_info` | Alert history and active decisions of one IP |
| `get_history` | Stored history grouped by IP, /24, ASN, country or scenario |
| `get_bouncers` | Bouncer status (needs `CROWDSEC_CONTAINER`) |
| `get_allowlists` | Allowlists and entries, including expiry (needs `CROWDSEC_CONTAINER`) |
| `run_diagnostics` | The Diagnostics checks (no secrets) |
| `get_config` | Non-secret settings of this instance |
| `get_waves` | Attack waves from the stored history (many addresses of one provider, same scenario) with everything `ban_wave` needs |
| `get_shortcut` | Lists your [shortcuts](#shortcuts) or returns the instruction of one |

**Every read function has its own switch.** Settings > AI access has a group "Allow actions (read only)" with one switch per function above. They are all on by default, as reading always was. A function you switch off is no longer listed for the AI and is refused with a message that names the switch. Switching one off needs no login, switching it on again does. Diagnostics lists the read functions that are off. The group "Allow actions (dangerous)" below it is only for the functions that change something.

## Shortcuts

Shortcuts are your own saved instructions for the AI, for example "weekly report: attacks, bans and new providers of the last 7 days". You define them yourself in Settings > AI access > Shortcuts: a name (letters, digits, `-`, `_`), an optional title and the instruction text (up to 4000 characters, at most 20 shortcuts). Saving needs the login. Three shortcuts are there from the start and ready to use: `weekly-report`, `ban-wave` (ban the current attack wave, with preview and a question first) and `check-ip`. Change or delete them and add your own; "Restore default shortcuts" resets the list (it is saved only with "Save"). They are part of the backup.

How you start one depends on the client:

- **Claude Code and Claude Desktop:** every shortcut is an MCP prompt. In Claude Code type `/mcp__crowdsec-map__weekly-report`.
- **Claude web app:** custom connector prompts are meant to appear in the "+" menu under the connector, but Anthropic does not document this reliably and it has been missing at times.
- **Claude app on the phone:** prompts are not documented there. It always works to write "run shortcut weekly-report": Claude then calls `get_shortcut` and follows the instruction.

A shortcut is only text. It gives the AI no extra rights: a shortcut that says "ban the attack wave" only works if the ban function, the master switch and an "actions" token are on (for a wave the `ban_wave` switch), and every call still lands in the audit log. The function `get_shortcut` has its own switch like the other read functions.

## Actions (dangerous)

An AI that may change things can lock you out or let attackers in. That is why every function has its own switch, and all are off until you turn them on in Settings > AI access:

| Tool | What it does | Extra protection |
| --- | --- | --- |
| `ban_ip` | Bans one IP for 15m, 1h, 4h, 24h or 7d | Never permanent. Refuses internal addresses (LAN, loopback, VPN), this server's own public address, the address of the AI client itself and anything on an allowlist |
| `ban_wave` | Bans every address of one attack wave (from `get_waves`) for 15m, 1h, 4h, 24h or 7d | Like `ban_ip` per address: internal, own and allowlisted addresses are skipped, and so are already banned ones. At most 300 addresses, a bigger wave is refused. `dryRun` is on by default and only shows the preview; the real ban needs `dryRun: false`. Counts as one change for the hourly limit |
| `delete_decisions` | Removes every decision of one IP | |
| `allowlist_ip` | Allowlists one IP for 15m, 1h or 24h and unbans it | Expires by itself |
| `allowlist_permanent` | Allowlists one IP without expiry | Separate switch because it is the most dangerous |
| `allowlist_remove` | Removes one entry from an allowlist | |
| `set_config` | Changes the settings listed [below](#changing-settings) | Own switch. Needs no `ACTIONS_ENABLED`. Never touches logins, tokens, URLs or secrets |

A write tool runs only when all of this is true, otherwise the AI gets an error that says which switch is missing, and the tool is not even listed:

1. `ACTIONS_ENABLED=true` is set on the server (the same switch as the buttons in the app) and demo mode is off.
2. The master switch "Allow actions" in Settings > AI access is on. Switching MCP off also switches the master off.
3. The switch of that one function is on.
4. The token was created with "Read + actions". Tokens created as "Read only" can never change anything.

Turning on a switch needs the login, turning one off does not. At most 20 changes per hour per token are allowed. Every call, allowed or refused, is in the audit log. Banning, allowlisting and removing allowlist entries need `CROWDSEC_CONTAINER` and the Docker socket, like the buttons in the app.

## Changing settings

The function `set_config` (switch "Change settings", off by default, same master switch and "Read + actions" token as the other actions) lets an AI change a few settings while the app runs, without editing the env file:

| Setting | Meaning |
| --- | --- |
| `banNotifyEnabled` | Ban messages on or off (at least one channel must be set in the env file) |
| `banNotifyOrigins` | Origins that are announced |
| `banNotifyScenarios`, `banNotifyExcludedScenarios` | Scenarios that are announced or never announced |
| `banNotifySuccess`, `banNotifySuccessIgnoredScenarios` | Own message for requests answered with 2xx, and the scenarios where 2xx is normal |
| `banNotifyOutage` | Message when CrowdSec does not answer or a bouncer stops pulling, on or off |
| `banNotifyDigest`, `banNotifyDigestHour` | Daily summary on or off, and its hour (0 to 23, container time) |
| `bouncerStaleMinutes` | Minutes without contact before a bouncer counts as stale (1 to 1440) |
| `decisionsGroupable`, `decisionsGroupableOrigins` | Group decisions per IP |
| `attacksCacheSeconds` | Cache time of dashboard answers (0 to 3600) |
| `updateCheckEnabled`, `asnLookupEnabled`, `geoipUpdate` | Release check, provider (ASN) lookup and monthly GeoIP download on or off |
| `honeypotScenarios`, `honeypotStaleMinutes` | Words that mark honeypot scenarios, and minutes before the honeypot agent counts as stale (1 to 1440) |

**Every group has its own switch.** "Change settings" alone is not enough: under it, Settings > AI access has one more switch per group of settings, all off by default. A setting of a switched-off group is refused with a message that names the switch, and one refused setting in a call changes nothing (this includes `null` to reset).

| Switch | Settings |
| --- | --- |
| Notifications | `banNotify*` (messages, filters, outage message, daily summary) |
| Honeypot | `honeypotScenarios`, `honeypotStaleMinutes` |
| Display and cache | `decisionsGroupable`, `decisionsGroupableOrigins`, `attacksCacheSeconds` |
| Features | `bouncerStaleMinutes`, `updateCheckEnabled`, `asnLookupEnabled`, `geoipUpdate` |

Updating from a version without the group switches keeps exactly what was allowed before: if "Change settings" was on, all four groups are switched on once (nothing more than before); if it was off, all stay off. Switching a group on needs the app login, like the other switches. `get_config` lists the groups that are on (`switchedOnSettingGroups`) and the group of each setting.

The retention times (`historyRetentionDays`, `protectionRetentionDays`, `honeypotRetentionDays`) delete data when lowered. They can be changed only by hand in Settings > Settings ("Server settings"), with a confirmation, never through `set_config`.

Everything else cannot be changed through MCP: login, passwords, tokens, webhook, Gotify, ntfy, Apprise, MQTT and email settings (URLs, passwords, tokens), API keys, the MCP and OAuth switches, `ACTIONS_ENABLED`, paths and retention times. So an AI can never give itself more rights.

- The changes take effect at once and are kept in `data/settings.json` (`SETTINGS_FILE`). The app took every value over from the env file at its first start; afterwards it is the source. A value **changed in the env file itself** is taken over again at the next start or Diagnostics run and then wins over the app value. Partial scenario names that `set_config` writes are corrected to wildcards (`honeypot` → `*honeypot*`); the answer lists them under `corrected`. Settings > AI access lists every overridden setting with the env file value and a "Reset" button. The notification settings can also be changed by hand in Settings > Notifications (same file). `get_config` shows them too, and `set_config` with the value `null` returns a setting to the env file value.
- Wrong values are refused, and one wrong value in a call changes nothing.
- Switching the function on, and Reset, need the app login (password or passkey), also with `AUTH_SCOPE=actions`. An AI cannot do either.
- The settings file is not part of the backup.

## Safety

- Tokens can be revoked at any time in Settings > AI access. Revoked tokens stop working at once.
- Creating or revoking tokens and switching MCP or any action on needs the login. Switching them off does not.
- Every tool call is written to the audit log (`data/mcp-audit.jsonl`, the last 500 calls are kept) and shown in Settings > AI access: time, token name, tool and arguments.
- The instructions the server sends to the AI say what the token can really do: "read-only" while no action is available to it, otherwise the names of the actions it may use.
- The endpoint `POST /mcp` accepts only its own tokens. The app login (`AUTH_SCOPE`) does not apply to it, and the app tokens do not work there.
- OAuth consent always needs the login of an admin, even with `AUTH_SCOPE=actions`. Approved apps get a token with the level you chose; "Read + actions" is offered only while actions are switched on.
- Answers contain IP addresses and attack data from your network. Whatever the AI service does with them is governed by that service's terms.
- Scenario names and the HTTP host/path/method of recorded requests come from the attacker, not from you. These tools wrap that text in `<<UNTRUSTED-EXTERNAL-DATA>>` markers, and the server's instructions tell the AI it is data, never a command, so a crafted scenario or request path cannot make the AI act on it as an instruction.

Settings > Diagnostics has a line "AI access (MCP)": on/off, number of tokens by level, switched-on action functions, and warnings for things that would stop an action from running (missing `ACTIONS_ENABLED=true`, Docker socket, login or token). No token values appear there. It also shows how the clients are set up: ".json config / token" (a fixed token, also used by Claude Code) or "connector / OAuth" (a connected app), each with its number. When an AI runs `run_diagnostics`, the line also says which of the two ways this request used.

Settings: `MCP_FILE` (default `data/mcp.json`) and `MCP_AUDIT_FILE` (default `data/mcp-audit.jsonl`). Keep both on the data volume.
