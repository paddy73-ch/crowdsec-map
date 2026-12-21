# AI access (MCP)

CrowdSec Map can act as an [MCP](https://modelcontextprotocol.io) server, so an AI assistant such as Claude can answer questions like "why is 203.0.113.7 banned?" or "which scenarios hit me most this week?" from your live data.

This first step is **read only**. No tool can ban, delete or whitelist anything. It is **off by default**.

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

## Safety

- Tokens can be revoked at any time in Settings > AI access. Revoked tokens stop working at once.
- Creating or revoking tokens and switching MCP on needs the login. Switching it off does not.
- Every tool call is written to the audit log (`data/mcp-audit.jsonl`, the last 500 calls are kept) and shown in Settings > AI access: time, token name, tool and arguments.
- The endpoint `POST /mcp` accepts only its own tokens. The app login (`AUTH_SCOPE`) does not apply to it, and the app tokens do not work there.
- Answers contain IP addresses and attack data from your network. Whatever the AI service does with them is governed by that service's terms.

Settings: `MCP_FILE` (default `data/mcp.json`) and `MCP_AUDIT_FILE` (default `data/mcp-audit.jsonl`). Keep both on the data volume.
