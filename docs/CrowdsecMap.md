# CrowdSec Map with AI: cheat sheet

Short commands and tips for talking to your CrowdSec Map through [MCP](mcp.md). Setup is explained in [mcp.md](mcp.md); this page is for daily use. German: [CrowdsecMap-de.md](CrowdsecMap-de.md).

## In one minute

1. Settings > AI access: switch MCP on, then either create a token (Claude Code, Claude Desktop on your computer) or add the connector in the Claude app (phone, claude.ai).
2. Write to Claude in plain words. Claude picks the right tool by itself. You do not need tool names.
3. Check the result in Settings > AI access > audit log (every call is listed).

## Questions to copy

Reading is always safe. Replace the values in brackets.

| You want | Say |
| --- | --- |
| Overview | "Give me a short status of CrowdSec Map." |
| Top scenarios | "Which scenarios hit me most in the last 7 days?" |
| Top countries or providers | "Top 10 countries and AS names of the current bans." |
| One IP | "Why is [IP] banned? Show alerts and decisions." |
| Search | "Search the decisions for [country, scenario or text]." |
| New attackers | "Which alerts came in the last 2 hours?" |
| Only one origin | "Show only bans from origin [crowdsec / cscli / CAPI / lists]." |
| Trend | "Compare the attacks of the last 7 days by country." |
| Whole network | "Are there /24 ranges with many different IPs?" |
| Allowlists | "What is on my allowlists and when does it expire?" |
| Health | "Run the diagnostics and explain every warning." |
| Settings | "Show the non-secret settings of this instance." |
| Bouncers | "Are all bouncers up to date?" |

## Questions behind the tools

You never have to type these, but they explain what Claude can see.

| Tool | Useful filters |
| --- | --- |
| `get_decisions` | `search`, `origin`, `sort`, `limit` (max 200), `offset` |
| `get_alerts` | `ip`, `scenario`, `country` (code, for example `CH`), `asn`, `origin`, `hours` (max 4320), `limit` |
| `get_stats` | `days` (optional, 1-180): totals and tops; manual bans and tests counted apart |
| `get_ip_info` | `ip`, `days` |
| `get_history` | `days`, `groupBy`: `ip`, `cidr24` (IPv4 per /24, IPv6 per /64), `asn`, `country` or `scenario` |
| `get_bouncers`, `get_allowlists`, `run_diagnostics`, `get_config` | none |

## Actions (only if you switched them on)

Banning, deleting and allowlisting exist only with `ACTIONS_ENABLED=true`, the master switch, the switch of that function and a "Read + actions" token. See [Actions](mcp.md#actions-dangerous).

| You want | Say |
| --- | --- |
| Ban | "Ban [IP] for 24h because [reason]." (15m, 1h, 4h, 24h or 7d, never permanent) |
| Unban | "Remove all decisions of [IP]." |
| Allowlist for a while | "Allowlist [IP] for 1h." (15m, 1h or 24h, expires by itself) |
| Allowlist for good | "Allowlist [IP] permanently." (own switch) |
| Remove entry | "Remove [IP] from the allowlist [name]." |
| Change a setting | "Only announce bans from origin crowdsec and CAPI." or "Set the bouncer stale time to 20 minutes." (own switch "Change settings", see [Changing settings](mcp.md#changing-settings)) |

Good habits:

- Say first what you want to know ("Show me") and only then what to change.
- Ask Claude to list the IPs and ask you before it bans several at once.
- Keep your own tokens on "Read only" and make a separate "Read + actions" token only for sessions where you want to change things.
- Switch the functions off again when you are done. Switching off needs no login.
- Limit: 20 changes per hour per token.
- Changed settings override the env file. Settings > AI access lists them with a Reset button; or say "reset the setting to the env file value".

## Tips

- **Be specific with time.** "last 24 hours" gives Claude a clear `hours` value. Without it, it guesses.
- **Ask for a table or a short list.** "As a table: IP, country, scenario, expiry".
- **Combine.** "Take the top 3 scenarios, and for each name 3 example IPs and the ISP."
- **Ask why.** Claude can read the scenario name and explain what attack it means (for example `http-bad-user-agent`) and whether action is useful.
- **Let it find patterns.** "Which AS names appear in more than one country?" is a good use for `get_history` with `groupBy`.
- **Big answers are cut.** Answers longer than 60,000 characters are shortened. Narrow the question or use the filters.
- **Banning your own IP is blocked.** Internal addresses, the server's public address, the AI client's address and anything on an allowlist are refused.
- **Phone.** Use the connector (OAuth), see [mcp.md](mcp.md#claude-app-on-the-phone-or-web-oauth). Tokens do not work in the phone app.
- **Privacy.** Answers contain IP addresses and attack data from your network. They go to the AI service you use.

## Standing instructions for Claude

You can paste this into a Claude project (Instructions) or into `CLAUDE.md`, so every chat starts with the right habits:

```text
You can query my CrowdSec Map through its MCP connector.
- Answer in short sentences and use tables for lists of IPs.
- Always say which time range you used.
- Before any ban, delete or allowlist: show the IPs and the reason, then wait for my OK.
- Never ban permanently. Use 24h unless I say otherwise.
- Do not guess: if a tool returns an error or a missing-switch message, tell me which switch to turn on.
```

## When something does not work

| Symptom | Likely reason |
| --- | --- |
| `/mcp` in the browser shows `A valid MCP token is required` | That is correct. The endpoint is for AI clients only. |
| 404 on `/mcp` | MCP is switched off. Settings > AI access. |
| 401 | Token is wrong or revoked. Create a new one. |
| Claude does not offer ban tools | Tools of a switched-off function are hidden on purpose. Check the switches and the token level. |
| Error naming a missing switch | Turn on that switch, see [Actions](mcp.md#actions-dangerous). |
| Phone: connector cannot connect | `APP_URL` must be the public `https://` address, and the proxy must let the Claude cloud through. See [mcp.md](mcp.md#claude-app-on-the-phone-or-web-oauth). |
| Not sure what is wrong | Settings > Diagnostics has the line "AI access (MCP)", or ask Claude to run the diagnostics. |
