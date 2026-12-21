# KI-Zugriff (MCP)

CrowdSec Map kann als [MCP](https://modelcontextprotocol.io)-Server dienen. Damit kann ein KI-Assistent wie Claude Fragen wie «Warum ist 203.0.113.7 gebannt?» oder «Welche Szenarien treffen mich diese Woche am häufigsten?» mit deinen Live-Daten beantworten.

Dieser erste Schritt ist **nur lesend**. Kein Tool kann etwas bannen, löschen oder auf die Whitelist setzen. Der Zugriff ist **standardmässig aus**.

## Einschalten

1. Login einrichten (`AUTH_USER` + `AUTH_PASSWORD` oder `AUTH_TOKEN`). Ohne Login lässt sich der KI-Zugriff nicht einschalten, weil Tokens Lesezugriff auf das ganze Dashboard geben.
2. Einstellungen > KI-Zugriff («AI access») öffnen und «Enable MCP server» anhaken.
3. Einen Namen eingeben (z. B. «Claude Desktop») und «Create token» drücken. Das Token wird **nur einmal** angezeigt, also kopieren. In `data/mcp.json` wird nur ein Hash gespeichert.
4. Das passende Snippet auf derselben Seite kopieren.

Claude Code:

```bash
claude mcp add --transport http crowdsec-map https://map.example.com/mcp --header "Authorization: Bearer csm_..."
```

Claude Desktop (`claude_desktop_config.json`, braucht Node.js für `npx`):

```json
{ "mcpServers": { "crowdsec-map": { "command": "npx", "args": ["-y", "mcp-remote", "https://map.example.com/mcp", "--header", "Authorization: Bearer csm_..."] } } }
```

Verwende eine `https://`-Adresse, sobald die Map von ausserhalb deines LANs erreichbar ist, denn das Token wandert im `Authorization`-Header.

## Was die KI fragen kann

| Tool | Antwort |
| --- | --- |
| `get_decisions` | Aktive Decisions pro IP gruppiert, mit Suche, Origin-Filter, Sortierung und Seiten |
| `get_alerts` | Aktuelle Alerts, gefiltert nach IP, Szenario, Land, AS-Name, Origin und Alter |
| `get_stats` | Summen sowie Top-Länder, -Szenarien, -AS-Namen und -Origins |
| `get_ip_info` | Alert-Verlauf und aktive Decisions einer IP |
| `get_history` | Gespeicherter Verlauf nach IP, /24, ASN, Land oder Szenario |
| `get_bouncers` | Bouncer-Status (braucht `CROWDSEC_CONTAINER`) |
| `get_allowlists` | Allowlists und Einträge samt Ablauf (braucht `CROWDSEC_CONTAINER`) |
| `run_diagnostics` | Die Checks aus der Diagnose (ohne Geheimnisse) |
| `get_config` | Nicht geheime Einstellungen dieser Instanz |

## Sicherheit

- Tokens lassen sich jederzeit unter Einstellungen > KI-Zugriff widerrufen und sind sofort ungültig.
- Token erstellen, widerrufen und MCP einschalten braucht das Login. Ausschalten nicht.
- Jeder Tool-Aufruf landet im Audit-Log (`data/mcp-audit.jsonl`, die letzten 500 Aufrufe) und wird unter Einstellungen > KI-Zugriff angezeigt: Zeit, Token-Name, Tool und Argumente.
- `POST /mcp` akzeptiert nur eigene MCP-Tokens. Das App-Login (`AUTH_SCOPE`) gilt dort nicht, und die App-Tokens funktionieren dort nicht.
- Die Antworten enthalten IP-Adressen und Angriffsdaten aus deinem Netz. Was der KI-Dienst damit macht, regeln dessen Bedingungen.

Einstellungen: `MCP_FILE` (Standard `data/mcp.json`) und `MCP_AUDIT_FILE` (Standard `data/mcp-audit.jsonl`). Beide gehören auf das Daten-Volume.
