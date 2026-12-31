# CrowdSec Map mit KI: Spickzettel

Kurzbefehle und Tipps, um deine CrowdSec Map über [MCP](mcp-de.md) anzusprechen. Die Einrichtung steht in [mcp-de.md](mcp-de.md), diese Seite ist für den Alltag. Englisch: [CrowdsecMap.md](CrowdsecMap.md).

## In einer Minute

1. Einstellungen > AI access: MCP einschalten, dann entweder einen Token erstellen (Claude Code, Claude Desktop am Rechner) oder den Connector in der Claude-App hinzufügen (Handy, claude.ai).
2. Schreib Claude in normalen Worten. Claude wählt das passende Werkzeug selbst. Werkzeugnamen musst du nicht kennen.
3. Kontrolliere das Ergebnis im Protokoll unter Einstellungen > AI access (jeder Aufruf steht dort).

## Fragen zum Kopieren

Lesen ist immer ungefährlich. Ersetze die Werte in Klammern.

| Du willst | Sag |
| --- | --- |
| Überblick | «Gib mir einen kurzen Status von CrowdSec Map.» |
| Häufigste Szenarien | «Welche Szenarien treffen mich in den letzten 7 Tagen am häufigsten?» |
| Länder oder Provider | «Top 10 Länder und AS-Namen der aktuellen Bans.» |
| Eine IP | «Warum ist [IP] gebannt? Zeig Alerts und Decisions.» |
| Suchen | «Suche in den Decisions nach [Land, Szenario oder Text].» |
| Neue Angreifer | «Welche Alerts kamen in den letzten 2 Stunden?» |
| Nur ein Origin | «Zeig nur Bans vom Origin [crowdsec / cscli / CAPI / lists].» |
| Verlauf | «Vergleiche die Angriffe der letzten 7 Tage nach Land.» |
| Ganzes Netz | «Gibt es /24-Bereiche mit vielen verschiedenen IPs?» |
| Allowlists | «Was steht auf meinen Allowlists und wann läuft es ab?» |
| Zustand | «Führe die Diagnose aus und erkläre jede Warnung.» |
| Einstellungen | «Zeig die nicht geheimen Einstellungen dieser Instanz.» |
| Bouncer | «Sind alle Bouncer aktuell?» |

## Fragen hinter den Werkzeugen

Du musst sie nie tippen, sie zeigen aber, was Claude sehen kann.

| Werkzeug | Nützliche Filter |
| --- | --- |
| `get_decisions` | `search`, `origin`, `sort`, `limit` (max. 200), `offset` |
| `get_alerts` | `ip`, `scenario`, `country` (Code, zum Beispiel `CH`), `asn`, `origin`, `hours` (max. 4320), `limit` |
| `get_stats` | `days` (optional, 1-180): Summen und Top-Listen; manuelle Sperren und Tests getrennt gezählt |
| `get_ip_info` | `ip`, `days` |
| `get_history` | `days`, `groupBy`: `ip`, `cidr24` (IPv4 pro /24, IPv6 pro /64), `asn`, `country` oder `scenario` |
| `get_bouncers`, `get_allowlists`, `run_diagnostics`, `get_config` | keine |

## Aktionen (nur wenn eingeschaltet)

Bannen, Löschen und Allowlist gibt es nur mit `ACTIONS_ENABLED=true`, dem Hauptschalter, dem Schalter der jeweiligen Funktion und einem Token «Read + actions». Siehe [Aktionen](mcp-de.md#aktionen-gefährlich).

| Du willst | Sag |
| --- | --- |
| Bannen | «Banne [IP] für 24h wegen [Grund].» (15m, 1h, 4h, 24h oder 7d, nie dauerhaft) |
| Entbannen | «Entferne alle Decisions von [IP].» |
| Zeitweise erlauben | «Setze [IP] für 1h auf die Allowlist.» (15m, 1h oder 24h, läuft von selbst ab) |
| Dauerhaft erlauben | «Setze [IP] dauerhaft auf die Allowlist.» (eigener Schalter) |
| Eintrag entfernen | «Entferne [IP] von der Allowlist [Name].» |
| Einstellung ändern | «Melde nur Bans vom Origin crowdsec und CAPI.» oder «Setze die Bouncer-Stale-Zeit auf 20 Minuten.» (eigener Schalter «Change settings», siehe [Einstellungen ändern](mcp-de.md#einstellungen-ändern)) |

Gute Gewohnheiten:

- Frag zuerst, was du wissen willst («Zeig mir»), und erst dann, was geändert werden soll.
- Lass Claude die IPs auflisten und dich fragen, bevor er mehrere auf einmal bannt.
- Lass deine normalen Tokens auf «Read only» und mach einen eigenen Token «Read + actions» nur für Sitzungen, in denen du etwas ändern willst.
- Schalte die Funktionen danach wieder aus. Ausschalten braucht keinen Login.
- Grenze: 20 Änderungen pro Stunde und Token.
- Geänderte Einstellungen überlagern die env-Datei. Einstellungen > AI access listet sie mit einem Reset-Knopf, oder sag «setze die Einstellung auf den Wert der env-Datei zurück».

## Tipps

- **Zeit genau angeben.** «Letzte 24 Stunden» gibt Claude einen klaren `hours`-Wert. Ohne Angabe rät er.
- **Tabelle oder Kurzliste verlangen.** «Als Tabelle: IP, Land, Szenario, Ablauf».
- **Kombinieren.** «Nimm die 3 häufigsten Szenarien und nenne je 3 Beispiel-IPs und den Provider.»
- **Nach dem Warum fragen.** Claude kann den Szenarionamen lesen und erklären, welcher Angriff dahintersteckt (zum Beispiel `http-bad-user-agent`) und ob Handeln sinnvoll ist.
- **Muster suchen lassen.** «Welche AS-Namen kommen in mehreren Ländern vor?» passt gut zu `get_history` mit `groupBy`.
- **Grosse Antworten werden gekürzt.** Antworten über 60 000 Zeichen werden abgeschnitten. Frag enger oder nutze die Filter.
- **Die eigene IP lässt sich nicht bannen.** Interne Adressen, die öffentliche Adresse des Servers, die Adresse des KI-Clients und alles auf einer Allowlist werden abgelehnt.
- **Handy.** Nimm den Connector (OAuth), siehe [mcp-de.md](mcp-de.md#claude-app-am-handy-oder-im-web-oauth). Tokens funktionieren in der Handy-App nicht.
- **Datenschutz.** Antworten enthalten IP-Adressen und Angriffsdaten aus deinem Netz. Sie gehen an den KI-Dienst, den du nutzt.

## Feste Anweisungen für Claude

Das kannst du in ein Claude-Projekt (Anweisungen) oder in eine `CLAUDE.md` einfügen, damit jeder Chat mit den richtigen Gewohnheiten beginnt:

```text
Du kannst meine CrowdSec Map über den MCP-Connector abfragen.
- Antworte in kurzen Sätzen und nimm Tabellen für IP-Listen.
- Nenne immer den verwendeten Zeitraum.
- Vor jedem Bann, Löschen oder Allowlist-Eintrag: zeig die IPs und den Grund und warte auf mein OK.
- Banne nie dauerhaft. Nimm 24h, ausser ich sage etwas anderes.
- Rate nicht: Wenn ein Werkzeug einen Fehler oder einen Hinweis auf einen fehlenden Schalter liefert, sag mir, welchen Schalter ich einschalten muss.
```

## Wenn etwas nicht klappt

| Anzeichen | Wahrscheinlicher Grund |
| --- | --- |
| `/mcp` im Browser zeigt `A valid MCP token is required` | Das ist richtig. Der Endpunkt ist nur für KI-Clients. |
| 404 auf `/mcp` | MCP ist ausgeschaltet. Einstellungen > AI access. |
| 401 | Token falsch oder widerrufen. Neuen erstellen. |
| Claude bietet keine Bann-Werkzeuge an | Werkzeuge ausgeschalteter Funktionen sind absichtlich versteckt. Schalter und Token-Stufe prüfen. |
| Fehler mit Hinweis auf einen fehlenden Schalter | Diesen Schalter einschalten, siehe [Aktionen](mcp-de.md#aktionen-gefährlich). |
| Handy: Connector verbindet nicht | `APP_URL` muss die öffentliche `https://`-Adresse sein, und der Proxy muss die Claude-Cloud durchlassen. Siehe [mcp-de.md](mcp-de.md#claude-app-am-handy-oder-im-web-oauth). |
| Unklar, was falsch ist | Einstellungen > Diagnostics hat die Zeile «AI access (MCP)», oder Claude die Diagnose ausführen lassen. |
