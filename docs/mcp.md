# AI access (MCP)

CrowdSec Map can act as an [MCP](https://modelcontextprotocol.io) server, so an AI assistant such as Claude can answer questions like "why is 203.0.113.7 banned?" or "which scenarios hit me most this week?" from your live data.

By default it is **read only** and **off**. Actions (ban, delete, allowlist) exist only when you switch them on, each one separately, see [Actions](#actions-dangerous).

## Switch it on

1. Set a login (`AUTH_USER` + `AUTH_PASSWORD`, or `AUTH_TOKEN`). AI access refuses to start without one, because tokens give read access to the whole dashboard.
2. Open Settings > AI access, tick "Enable MCP server".
3. Enter a name (for example "Claude Desktop") and press "Create token". The token is shown **once**; copy it. Only a hash is stored in `data/mcp.json`.
4. Copy the matching snippet from the same page.

Claude Code:

```bash
claude mcp add --transport http crowdsec-map https://map.example.com/mcp --header "Authorization: Bearer csm_..."
```

Claude Desktop (`claude_desktop_config.json`, needs Node.js for `npx`):

```json
{ "mcpServers": { "crowdsec-map": { "command": "npx", "args": ["-y", "mcp-remote", "https://map.example.com/mcp", "--header", "Authorization: Bearer csm_..."] } } }
```

Use an `https://` address when the map is reachable from outside your LAN, because the token travels in the `Authorization` header.

## What the AI can ask

| Tool | Answers |
| --- | --- |
| `get_decisions` | Active decisions grouped per IP, with search, origin filter, sorting and paging |
| `get_alerts` | Recent alerts, filtered by IP, scenario, country, AS name, origin and age |
| `get_stats` | Totals and top countries, scenarios, AS names and origins |
| `get_ip_info` | Alert history and active decisions of one IP |
| `get_history` | Stored history grouped by IP, /24, ASN, country or scenario |
| `get_bouncers` | Bouncer status (needs `CROWDSEC_CONTAINER`) |
| `get_allowlists` | Allowlists and entries, including expiry (needs `CROWDSEC_CONTAINER`) |
| `run_diagnostics` | The Diagnostics checks (no secrets) |
| `get_config` | Non-secret settings of this instance |

## Actions (dangerous)

An AI that may change things can lock you out or let attackers in. That is why every function has its own switch, and all are off until you turn them on in Settings > AI access:

| Tool | What it does | Extra protection |
| --- | --- | --- |
| `ban_ip` | Bans one IP for 15m, 1h, 4h, 24h or 7d | Never permanent. Refuses internal addresses (LAN, loopback, VPN), this server's own public address, the address of the AI client itself and anything on an allowlist |
| `delete_decisions` | Removes every decision of one IP | |
| `allowlist_ip` | Allowlists one IP for 15m, 1h or 24h and unbans it | Expires by itself |
| `allowlist_permanent` | Allowlists one IP without expiry | Separate switch because it is the most dangerous |
| `allowlist_remove` | Removes one entry from an allowlist | |

A write tool runs only when all of this is true, otherwise the AI gets an error that says which switch is missing, and the tool is not even listed:

1. `ACTIONS_ENABLED=true` is set on the server (the same switch as the buttons in the app) and demo mode is off.
2. The master switch "Allow actions" in Settings > AI access is on. Switching MCP off also switches the master off.
3. The switch of that one function is on.
4. The token was created with "Read + actions". Tokens created as "Read only" can never change anything.

Turning on a switch needs the login, turning one off does not. At most 20 changes per hour per token are allowed. Every call, allowed or refused, is in the audit log. Banning, allowlisting and removing allowlist entries need `CROWDSEC_CONTAINER` and the Docker socket, like the buttons in the app.

Changing the configuration (for example `BAN_NOTIFY_ORIGINS`) is not available through MCP.

## Safety

- Tokens can be revoked at any time in Settings > AI access. Revoked tokens stop working at once.
- Creating or revoking tokens and switching MCP or any action on needs the login. Switching them off does not.
- Every tool call is written to the audit log (`data/mcp-audit.jsonl`, the last 500 calls are kept) and shown in Settings > AI access: time, token name, tool and arguments.
- The endpoint `POST /mcp` accepts only its own tokens. The app login (`AUTH_SCOPE`) does not apply to it, and the app tokens do not work there.
- Answers contain IP addresses and attack data from your network. Whatever the AI service does with them is governed by that service's terms.

Settings > Diagnostics has a line "AI access (MCP)": on/off, number of tokens by level, switched-on action functions, and warnings for things that would stop an action from running (missing `ACTIONS_ENABLED=true`, Docker socket, login or token). No token values appear there.

Settings: `MCP_FILE` (default `data/mcp.json`) and `MCP_AUDIT_FILE` (default `data/mcp-audit.jsonl`). Keep both on the data volume.
