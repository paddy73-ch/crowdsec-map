# KI-Zugriff (MCP)

CrowdSec Map kann als [MCP](https://modelcontextprotocol.io)-Server dienen. Damit kann ein KI-Assistent wie Claude Fragen wie «Warum ist 203.0.113.7 gebannt?» oder «Welche Szenarien treffen mich diese Woche am häufigsten?» mit deinen Live-Daten beantworten.

Standardmässig ist der Zugriff **aus** und **nur lesend**. Aktionen (bannen, löschen, Allowlist) gibt es nur, wenn du sie einzeln einschaltest, siehe [Aktionen](#aktionen-gefährlich).

Alltag, Beispielfragen und Tipps: [CrowdsecMap-de.md](CrowdsecMap-de.md).

## Beispiele

Du schreibst normale Sätze, die KI wählt die passende Abfrage selbst. Die Antworten unten sind Beispiele mit erfundenen Daten. Der Wortlaut ist in jedem Chat anders, die Fakten kommen aus deiner Map.

Du musst nicht tippen. **Diktieren** (Mikrofon-Symbol im Chatfeld) ist ein ganz normaler Weg: Du sprichst, die App macht daraus eine Textnachricht, und alles auf dieser Seite geht genauso. Der Sprachmodus (Claude antwortet laut) ist ebenfalls möglich, ob ein eigener Connector wie dieser dort verfügbar ist, hängt aber von App und Version ab, und einige Nutzer melden, dass er im Sprachmodus fehlt, obwohl er im Textchat funktioniert. Fehlt er, nimm das Diktieren.

**1. «Welche Angriffe treffen mich in den letzten 7 Tagen am häufigsten?»**

> In den letzten 7 Tagen hat CrowdSec Map 412 Alerts gesehen. Die drei häufigsten Szenarien:
> 1. `ssh-bf` (188 Alerts), meist aus den Niederlanden und Russland
> 2. `http-probing` (121 Alerts)
> 3. `http-bad-user-agent` (54 Alerts)
>
> Der aktivste Provider ist «Example Hosting Ltd» mit 63 Alerts von 9 verschiedenen Adressen.

**2. «Warum ist 203.0.113.7 gebannt?»**

> 203.0.113.7 (Example Hosting Ltd, Niederlande) hat noch einen aktiven Bann für 3 h 41 min. Grund: Szenario `ssh-bf`, 6 fehlgeschlagene Logins innerhalb einer Minute, Origin `crowdsec`. In den letzten 7 Tagen wurde sie 14 Mal gesehen, immer auf SSH. Es gibt keinen Hinweis auf einen Fehlalarm.

**3. «Ist alles in Ordnung? Erkläre mir Warnungen.»** (Diagnose)

> 11 Prüfungen sind in Ordnung, eine Warnung: Der Bouncer «firewall-bouncer» hat sich vor 25 Minuten zuletzt bei CrowdSec gemeldet, die Grenze liegt bei 10 Minuten. Wahrscheinlich ist der Bouncer gestoppt oder erreicht CrowdSec nicht. Prüfe den Dienst auf diesem Rechner. Alles andere, auch der KI-Zugriff, ist in Ordnung.

**4. «Zeig mir die tägliche Statistik von CrowdSec Map an. Trenne im Diagramm die Honeypot-Statistik und färbe Honeypot violett.»**

> Hier sind die Alerts pro Tag der letzten 7 Tage. An den ersten drei Tagen 204, 112 und 36 Alerts, danach 295 und 213, am 21.12. 422. Am 22.12. sind es bisher 917: 482 normale Alerts und, in Violett, 435 vom Honeypot. Davor gab es vom Honeypot nichts, der Sprung kommt also vom Start des Honeypots und ist keine plötzliche Angriffswelle auf deine Dienste.

![Balkendiagramm der Alerts pro Tag, der Honeypot-Anteil am 22.12. in Violett](images/mcp-daily-stats-de.svg)

In der Claude-App kann die Antwort als Diagramm kommen, über das du mit der Maus fahren und das du filtern kannst. [daily-stats.html](examples/daily-stats.html) ist ein solches Diagramm als einzelne Datei ohne externe Skripte. GitHub zeigt davon nur den Quelltext. Lade die Datei darum herunter (Datei öffnen, dann «Download raw file») und öffne sie im Browser: Maus über einen Balken zeigt die Zahlen, ein Klick auf «Honeypot» in der Legende blendet ihn aus. Mit `?lang=de` hinten in der Adresse erscheint sie deutsch.

**5. «Vergleiche die Angriffe der letzten 7 Tage nach Land und mach mir eine Statistik daraus.»**

> In den letzten 7 Tagen gab es 412 Alerts. Nach Land:
>
> | Land | Alerts | Anteil |
> | --- | --- | --- |
> | Niederlande | 131 | 32 % |
> | Russland | 96 | 23 % |
> | China | 74 | 18 % |
> | USA | 48 | 12 % |
> | Deutschland | 27 | 7 % |
> | Übrige | 36 | 9 % |
>
> Die Niederlande liegen vorne, meist von wenigen Hosting-Anbietern. Zusammen mit Russland und China sind es fast drei Viertel aller Alerts.

![Balkendiagramm der Alerts nach Land, letzte 7 Tage](images/mcp-countries-de.svg)

Wenn Aktionen eingeschaltet sind (siehe [Aktionen](#aktionen-gefährlich)), geht das gleiche auch für Änderungen:

**«Banne 203.0.113.7 für 24 Stunden wegen des SSH-Angriffs.»**

> Erledigt: 203.0.113.7 ist für 24 Stunden gebannt (Grund «MCP: SSH-Angriff»). Sie steht auf keiner Allowlist und ist keine deiner eigenen Adressen.

**«Melde nur Bans vom Origin crowdsec.»** (braucht «Change settings», siehe [Einstellungen ändern](#einstellungen-ändern))

> `banNotifyOrigins` wurde von `crowdsec, CAPI` auf `crowdsec` geändert. Die Einstellung überlagert die env-Datei, bis du in Einstellungen > AI access «Reset» drückst.

Weitere Sätze zum Kopieren: [CrowdsecMap-de.md](CrowdsecMap-de.md).

## Welcher Weg: Token oder Connector?

| | Token (Claude Code, `claude_desktop_config.json`) | Connector (OAuth, Claude-App) |
| --- | --- | --- |
| Funktioniert in | Claude Code und Claude Desktop auf deinem Rechner | Claude am Handy, claude.ai und Claude Desktop (sobald im Konto hinzugefügt) |
| Verbindung | Direkt von deinem Rechner zur Map, LAN oder VPN genügt | Von der Claude-Cloud zur Map |
| Voraussetzung | Token aus Einstellungen > AI access (und Node.js für Claude Desktop) | Öffentliche `https://`-Adresse, `APP_URL` darauf gesetzt, Proxy lässt die Claude-Cloud durch |
| Anmeldung | Token einmal eingefügt | Map-Login und Zustimmung im Browser, kein Token |

Nimm den Token-Weg, wenn die Map nur in deinem Netz erreichbar ist und du am Rechner arbeitest. Nimm den Connector, wenn du sie am Handy oder im Browser willst oder kein langlebiges Token auf dem Rechner haben möchtest. Beides gleichzeitig geht; ein Connector im Claude-Konto erscheint auch in Claude Desktop, der Eintrag in `claude_desktop_config.json` ist dann überflüssig.

## Geführte Einrichtung in der App

Einstellungen > KI-Zugriff beginnt mit **Tokens und verbundene Apps**, danach folgt das Feld **App-Adresse (APP_URL)** und darunter **KI-Assistent verbinden**. Der Assistent fragt, welchen Weg du willst (Claude-App am Handy oder im Web, oder Claude Desktop / Claude Code), prüft, was fehlt (Login, `MCP_OAUTH`, öffentliche `https://`-Adresse) und zeigt die einzelnen Schritte. Beim Token-Weg erstellt er das Token und setzt es direkt in den Befehl oder den Eintrag für `claude_desktop_config.json` ein.

Das Feld App-Adresse ändert `APP_URL`, während die App läuft (gespeichert in `data/settings.json`, Teil des Backups). Es überschreibt die Env-Datei bis du «Use env file value» drückst, braucht den Login und lässt sich nur in der App ändern, nie durch eine KI.

## Einschalten

1. Login einrichten (`AUTH_USER` + `AUTH_PASSWORD` oder `AUTH_TOKEN`). Ohne Login lässt sich der KI-Zugriff nicht einschalten, weil Tokens Lesezugriff auf das ganze Dashboard geben.
2. Einstellungen > KI-Zugriff («AI access») öffnen und «Enable MCP server» anhaken.
3. «KI-Assistent verbinden» öffnen, «Claude Desktop oder Claude Code» wählen, einen Namen eingeben (z. B. «Claude Desktop») und «Token erstellen» drücken. Das Token wird **nur einmal** angezeigt, also kopieren. In `data/mcp.json` wird nur ein Hash gespeichert.
4. Das darunter erscheinende Snippet kopieren, das Token ist schon eingesetzt.

Claude Code:

```bash
claude mcp add --transport http crowdsec-map https://map.example.com/mcp --header "Authorization: Bearer csm_..."
```

Claude Desktop (`claude_desktop_config.json`, braucht Node.js für `npx`):

```json
{ "mcpServers": { "crowdsec-map": { "command": "npx", "args": ["-y", "mcp-remote", "https://map.example.com/mcp", "--header", "Authorization: Bearer csm_..."] } } }
```

Verwende eine `https://`-Adresse, sobald die Map von ausserhalb deines LANs erreichbar ist, denn das Token wandert im `Authorization`-Header.

## Claude-App am Handy oder im Web (OAuth)

Claude am Handy und auf claude.ai fügt MCP-Server als eigenen Connector hinzu und meldet sich per OAuth an, ohne eingefügtes Token. Das klappt ohne weitere Einstellung, sobald MCP an und ein Login gesetzt ist:

1. Die Map muss aus dem Internet per `https://` erreichbar sein (Reverse Proxy; die Claude-Cloud verbindet sich, nicht dein Handy). Setze `APP_URL` auf diese öffentliche Adresse (z. B. `APP_URL=https://map.example.com`, oder trage sie im Feld App-Adresse unter Einstellungen > KI-Zugriff ein). Steht in `APP_URL` noch eine LAN-Adresse (für Links in Meldungen), nennen die Anmeldedaten diese Adresse, und Claude kann sich nicht verbinden. Hat der Proxy eine IP- oder Länder-Freigabe, lass die Claude-Cloud durch: Die ausgehenden Adressen von Anthropic stehen in deren Dokumentation (`160.79.104.0/21`, Stand heute). Besser nur für die Connector-Pfade: mit dem Nginx Proxy Manager siehe [Claude nur an den MCP-Endpunkt lassen](#nginx-proxy-manager-claude-nur-an-den-mcp-endpunkt-lassen).
2. In Claude: Einstellungen > Connectors > Eigenen Connector hinzufügen, URL `https://map.example.com/mcp`. Unter den erweiterten Einstellungen als Anmeldemethode «OAuth» und als OAuth-Client «Automatische Registrierung (DCR)» wählen. Client-ID-Metadaten-Dokumente (CIMD) und eine eigene Client-ID werden nicht unterstützt, und es braucht weder Client-ID noch Secret.
3. Claude öffnet die Zustimmungsseite der Map in deinem Browser. Lässt dein Proxy nur LAN oder VPN zur Map, mache diesen Schritt von dort. Einloggen (Passwort oder ein Passkey, den du in der App schon benutzt hast), «Read only» oder «Read + actions» wählen (Letzteres nur, wenn Aktionen eingeschaltet sind) und «Allow» drücken.
4. Die verbundene App erscheint unter Einstellungen > KI-Zugriff mit dem Hinweis «connected app» und lässt sich dort sofort widerrufen.

Die Bearer-Tokens von oben funktionieren weiterhin neben OAuth. Technisches: OAuth 2.1 mit PKCE (S256 Pflicht), dynamische Client-Registrierung für öffentliche Clients, Access-Tokens gelten eine Stunde, Refresh-Tokens 30 Tage und werden bei jeder Nutzung ersetzt (ein wiederverwendetes beendet die Freigabe). Erlaubt sind nur die Rücksprung-Adressen von Claude (`https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`) und Loopback-Adressen (`http://127.0.0.1`, `http://localhost`); weitere, kommagetrennt, mit `MCP_OAUTH_REDIRECTS`. `MCP_OAUTH=false` schaltet OAuth ab. Ohne Login ist OAuth aus. Mit `AUTH_SCOPE=actions` ist das Lesen des Dashboards ohne Login offen, eine Proxy-Freigabe für die Claude-Cloud lässt also auch andere Claude-Nutzer die Dashboard-Seiten lesen; mit `AUTH_SCOPE=all` vermeidest du das. Ein Token bekommen andere ohne dein Login trotzdem nicht. Hast du bisher ein Token in `claude_desktop_config.json` benutzt, entferne den Eintrag, sobald der Connector läuft, und widerrufe das Token.

## Nginx Proxy Manager: Claude nur an den MCP-Endpunkt lassen

Die Claude-Cloud braucht nur wenige Pfade. Lässt du ihre Adressen für den ganzen Host durch, kann sie auch das Dashboard laden. Mit dem Nginx Proxy Manager (NPM) öffnest du nur diese Pfade:

1. Bearbeite den Proxy Host der Map. Wähle bei **Access List** eine Liste, die nur deine eigenen Netze erlaubt (z. B. «LAN only»: Heimnetz und eigene öffentliche IP; das Dashboard bleibt damit für alle anderen zu, auch für Claude).
2. Öffne den Tab **Advanced** und füge dies unter «Custom Nginx Configuration» ein. Ersetze `192.168.1.0/24` und `203.0.113.7` durch dein Heimnetz und deine öffentliche IP:

```nginx
location ~ ^/(mcp|oauth/register|oauth/token|\.well-known/oauth-protected-resource(/mcp)?|\.well-known/oauth-authorization-server(/mcp)?|\.well-known/openid-configuration)$ {
    allow 192.168.1.0/24;   # dein Heimnetz
    allow 203.0.113.7;      # deine öffentliche IP
    allow 160.79.104.0/21;  # Claude
    allow 153.61.208.0/20;  # Claude
    deny all;
    include conf.d/include/proxy.conf;
}
```

3. Speichern. In Claude den Connector wie oben beschrieben hinzufügen oder neu verbinden.

So funktioniert es: Eine Regex-Location hat Vorrang vor der normalen `/`-Location des Hosts. Diese Pfade folgen deshalb der `allow`/`deny`-Liste im Block, alles andere der Access List. Die Pfade sind die, welche die Map für den Connector ausliefert: `/mcp` (die Werkzeuge), `/oauth/register` und `/oauth/token` (Anmelde-Ablauf der Claude-Cloud) und die Metadaten unter `/.well-known/...`. `/oauth/authorize` (die Zustimmungsseite, auf der du dich anmeldest) steht **absichtlich nicht** drin: Du öffnest sie im eigenen Browser, deshalb bleibt sie auf dein Netz oder VPN beschränkt. Ergebnis: MCP-Fragen funktionieren von überall, Dashboard und API antworten Claude mit `403`, und der Connector lässt sich nur von zu Hause oder per VPN verbinden oder neu verbinden.

Hinweise:

- Prüfe die Adressbereiche ab und zu gegen die [IP-Adressen-Liste von Anthropic](https://platform.claude.com/docs/en/api/ip-addresses) (Abschnitt «Outbound», gilt für Connectors inkl. MCP); sie können sich ändern. Stand heute: `160.79.104.0/21` und `153.61.208.0/20`.
- Diese Adressen teilen sich alle Claude-Nutzer. Sie identifizieren dich nicht. Der eigentliche Schutz bleibt das MCP-Token oder die OAuth-Anmeldung. Mit dieser Freigabe erreichen andere Claude-Nutzer nur die Anmelde- und Metadaten-Pfade und den MCP-Endpunkt, der ohne Token `401` antwortet.
- Seit v1.25.4 brauchen Logs, Diagnose und Export ein Login, auch mit `AUTH_SCOPE=actions`; der Rest der Map bleibt dort lesbar. Darum lohnt es sich, die übrigen Pfade für Claude zu sperren.
- Die Zeile `include conf.d/include/proxy.conf;` setzt die Header und macht das `proxy_pass` zum eingetragenen Host; NPM definiert die nötigen Variablen für den ganzen Host, darum geht das auch in einer eigenen Location. Zusätzliche WebSocket-Einstellungen braucht der Block nicht.
- Steht NPM selbst hinter einem weiteren Proxy oder Load Balancer, sieht `allow` dessen Adresse statt der des Clients. Das zuerst beheben (echte IP aus dem Header), sonst greift die Liste nicht.
- **Von uns noch nicht getestet** mit der Claude-App. Adressbereiche und NPM-Variablen wurden gegen die Dokumentation geprüft, die Pfade gegen die Routen der Map. Test: aus dem Mobilnetz ohne VPN `https://map.example.com/` öffnen (erwartet `403`), dann Claude über den Connector etwas fragen (erwartet eine Antwort).

## Was die KI fragen kann

| Tool | Antwort |
| --- | --- |
| `get_decisions` | Aktive Decisions pro IP gruppiert, mit Suche, Origin-Filter, Sortierung und Seiten |
| `get_alerts` | Aktuelle Alerts, gefiltert nach IP, Szenario, Land, AS-Name, Origin, Alter sowie angefragtem Host, Pfad oder HTTP-Status. Jeder Alert listet bis zu 10 seiner HTTP-Anfragen (Zeit, Methode, Host, Pfad, Status), so wie CrowdSec sie mit dem Alert schickt; `requestsKnown: false` heisst, CrowdSec hat keine mitgeschickt, etwa bei SSH- oder Honeypot-Alerts; `possiblySucceeded: true` markiert eine mit 2xx beantwortete Anfrage, wo das nicht normal ist (Filter `possiblySucceeded`) |
| `get_stats` | Summen sowie Top-Länder, -Szenarien, -AS-Namen und -Origins. Die Antwort nennt ihren Zeitraum (`period.from`/`to`). Ohne `days` gilt sie für die Alerts, die CrowdSec gerade listet; mit `days` (1-180) kommt sie aus dem gespeicherten Verlauf. Manuelle Sperren (`cscli`, Ban-Button, KI-Assistent) und Tests (Szenario oder Origin enthält "test", oder eine Dokumentationsadresse wie 203.0.113.x) werden getrennt in `counts` gezählt und nicht in Summen und Top-Listen mitgerechnet |
| `get_ip_info` | Alert-Verlauf und aktive Decisions einer IP |
| `get_history` | Gespeicherter Verlauf nach IP, /24, ASN, Land oder Szenario |
| `get_bouncers` | Bouncer-Status (braucht `CROWDSEC_CONTAINER`) |
| `get_allowlists` | Allowlists und Einträge samt Ablauf (braucht `CROWDSEC_CONTAINER`) |
| `run_diagnostics` | Die Checks aus der Diagnose (ohne Geheimnisse) |
| `get_config` | Nicht geheime Einstellungen dieser Instanz |
| `get_waves` | Angriffswellen aus dem Verlauf (viele Adressen eines Anbieters, gleiches Szenario) mit allem, was `ban_wave` braucht |
| `get_shortcut` | Listet deine [Kurzbefehle](#kurzbefehle) oder liefert die Anweisung eines Kurzbefehls |

**Jede Lese-Funktion hat einen eigenen Schalter.** Einstellungen > AI access hat eine Gruppe «Allow actions (read only)» mit einem Schalter pro Funktion der Tabelle. Alle sind standardmässig an, wie das Lesen schon immer war. Eine ausgeschaltete Funktion wird der KI nicht mehr angeboten und mit einer Meldung abgelehnt, die den Schalter nennt. Ausschalten braucht keinen Login, wieder Einschalten schon. Diagnostics nennt die ausgeschalteten Lese-Funktionen. Die Gruppe «Allow actions (dangerous)» darunter ist nur für die Funktionen, die etwas ändern.

## Kurzbefehle

Kurzbefehle sind deine eigenen gespeicherten Anweisungen an die KI, zum Beispiel «Wochenbericht: Angriffe, Sperren und neue Anbieter der letzten 7 Tage». Du definierst sie selbst unter Einstellungen > AI access > Shortcuts: ein Name (Buchstaben, Ziffern, `-`, `_`), ein optionaler Titel und der Anweisungstext (bis 4000 Zeichen, höchstens 20 Kurzbefehle). Speichern braucht den Login. Von Anfang an sind drei Kurzbefehle drin und sofort nutzbar: `weekly-report` (Wochenbericht), `ban-wave` (aktuelle Angriffswelle sperren, mit Vorschau und Rückfrage) und `check-ip` (IP prüfen). Du kannst sie ändern, löschen und eigene hinzufügen; «Standard-Kurzbefehle wiederherstellen» setzt die Liste zurück (gespeichert wird erst mit «Speichern»). Sie gehören zum Backup.

Wie du einen startest, hängt vom Client ab:

- **Claude Code und Claude Desktop:** jeder Kurzbefehl ist ein MCP-Prompt. In Claude Code tippst du `/mcp__crowdsec-map__weekly-report`.
- **Claude-Web-App:** Prompts von eigenen Connectoren sollen im «+»-Menü unter dem Connector erscheinen, Anthropic dokumentiert das aber nicht verlässlich und sie fehlten zeitweise.
- **Claude-App auf dem Handy:** Prompts sind dort nicht dokumentiert. Es funktioniert immer, wenn du schreibst «Führe Kurzbefehl weekly-report aus»: Claude ruft dann `get_shortcut` auf und folgt der Anweisung.

Ein Kurzbefehl ist nur Text. Er gibt der KI keine zusätzlichen Rechte: Ein Kurzbefehl «Sperre die Angriffswelle» wirkt nur, wenn die Sperr-Funktion, der Hauptschalter und ein «actions»-Token an sind (für eine Welle der Schalter `ban_wave`), und jeder Aufruf landet weiter im Audit-Log. Die Funktion `get_shortcut` hat wie die anderen Lese-Funktionen einen eigenen Schalter.

## Aktionen (gefährlich)

Eine KI, die etwas ändern darf, kann dich aussperren oder Angreifer durchlassen. Darum hat jede Funktion einen eigenen Schalter, und alle sind aus, bis du sie unter Einstellungen > KI-Zugriff einschaltest:

| Tool | Was es tut | Zusätzlicher Schutz |
| --- | --- | --- |
| `ban_ip` | Bannt eine IP für 15m, 1h, 4h, 24h oder 7d | Nie dauerhaft. Verweigert interne Adressen (LAN, Loopback, VPN), die eigene öffentliche Adresse des Servers, die Adresse des KI-Clients selbst und alles, was auf einer Allowlist steht |
| `ban_wave` | Bannt alle Adressen einer Angriffswelle (aus `get_waves`) für 15m, 1h, 4h, 24h oder 7d | Wie `ban_ip` pro Adresse: interne, eigene und auf einer Allowlist stehende Adressen werden übersprungen, ebenso bereits gesperrte. Höchstens 300 Adressen, grössere Wellen werden abgelehnt. `dryRun` ist standardmässig an und zeigt nur die Vorschau; echt gesperrt wird erst mit `dryRun: false`. Zählt für das Limit als eine Änderung |
| `delete_decisions` | Entfernt alle Decisions einer IP | |
| `allowlist_ip` | Setzt eine IP für 15m, 1h oder 24h auf die Allowlist und hebt den Bann auf | Läuft von selbst ab |
| `allowlist_permanent` | Setzt eine IP ohne Ablauf auf die Allowlist | Eigener Schalter, weil am gefährlichsten |
| `allowlist_remove` | Entfernt einen Eintrag aus einer Allowlist | |
| `set_config` | Ändert die [unten](#einstellungen-ändern) genannten Einstellungen | Eigener Schalter. Braucht kein `ACTIONS_ENABLED`. Fasst nie Logins, Tokens, URLs oder Geheimnisse an |

Ein Schreib-Tool läuft nur, wenn alles zutrifft. Sonst bekommt die KI einen Fehler, der sagt, welcher Schalter fehlt, und das Tool wird gar nicht erst aufgelistet:

1. `ACTIONS_ENABLED=true` ist auf dem Server gesetzt (derselbe Schalter wie bei den Buttons in der App) und der Demo-Modus ist aus.
2. Der Hauptschalter «Allow actions» unter Einstellungen > KI-Zugriff ist an. Wird MCP ausgeschaltet, geht auch der Hauptschalter aus.
3. Der Schalter dieser einen Funktion ist an.
4. Das Token wurde mit «Read + actions» erstellt. Tokens mit «Read only» können nie etwas ändern.

Einen Schalter einschalten braucht das Login, ausschalten nicht. Pro Token sind höchstens 20 Änderungen pro Stunde erlaubt. Jeder Aufruf, erlaubt oder abgelehnt, steht im Audit-Log. Bannen, Allowlist-Einträge setzen und entfernen brauchen `CROWDSEC_CONTAINER` und den Docker-Socket, wie die Buttons in der App.

## Einstellungen ändern

Die Funktion `set_config` (Schalter «Change settings», standardmässig aus, gleicher Hauptschalter und gleiches «Read + actions»-Token wie die anderen Aktionen) lässt eine KI einige Einstellungen ändern, während die App läuft, ohne die env-Datei zu bearbeiten:

| Einstellung | Bedeutung |
| --- | --- |
| `banNotifyEnabled` | Ban-Meldungen an oder aus (mindestens ein Kanal muss in der env-Datei stehen) |
| `banNotifyOrigins` | Origins, die gemeldet werden |
| `banNotifyScenarios`, `banNotifyExcludedScenarios` | Szenarien, die gemeldet oder nie gemeldet werden |
| `banNotifySuccess`, `banNotifySuccessIgnoredScenarios` | Eigene Meldung für mit 2xx beantwortete Anfragen und die Szenarien, bei denen 2xx normal ist |
| `banNotifyOutage` | Meldung, wenn CrowdSec nicht antwortet oder ein Bouncer nichts mehr abholt, an oder aus |
| `banNotifyDigest`, `banNotifyDigestHour` | Tägliche Zusammenfassung an oder aus und ihre Stunde (0 bis 23, Zeit des Containers) |
| `bouncerStaleMinutes` | Minuten ohne Kontakt, bis ein Bouncer als veraltet gilt (1 bis 1440) |
| `decisionsGroupable`, `decisionsGroupableOrigins` | Decisions pro IP gruppieren |
| `attacksCacheSeconds` | Cache-Zeit der Dashboard-Antworten (0 bis 3600) |
| `updateCheckEnabled`, `asnLookupEnabled`, `geoipUpdate` | Release-Prüfung, Anbieter-Abfrage (ASN) und monatlicher GeoIP-Download an oder aus |
| `honeypotScenarios`, `honeypotStaleMinutes` | Wörter, die Honeypot-Szenarien kennzeichnen, und Minuten, bis der Honeypot-Agent als veraltet gilt (1 bis 1440) |

**Jede Gruppe hat einen eigenen Schalter.** «Change settings» allein genügt nicht: Darunter hat Einstellungen > AI access pro Gruppe von Einstellungen einen weiteren Schalter, alle standardmässig aus. Eine Einstellung einer ausgeschalteten Gruppe wird abgelehnt, mit einer Meldung, die den Schalter nennt. Wird in einem Aufruf eine Einstellung abgelehnt, ändert sich gar nichts (auch `null` zum Zurücksetzen).

| Schalter | Einstellungen |
| --- | --- |
| Notifications | `banNotify*` (Meldungen, Filter, Ausfall-Meldung, Tageszusammenfassung) |
| Honeypot | `honeypotScenarios`, `honeypotStaleMinutes` |
| Display and cache | `decisionsGroupable`, `decisionsGroupableOrigins`, `attacksCacheSeconds` |
| Features | `bouncerStaleMinutes`, `updateCheckEnabled`, `asnLookupEnabled`, `geoipUpdate` |

Beim Update von einer Version ohne Gruppenschalter bleibt genau erhalten, was vorher erlaubt war: War «Change settings» an, werden einmalig alle vier Gruppen eingeschaltet (nicht mehr als vorher), war es aus, bleiben alle aus. Eine Gruppe einzuschalten braucht den App-Login, wie die anderen Schalter. `get_config` nennt die eingeschalteten Gruppen (`switchedOnSettingGroups`) und die Gruppe jeder Einstellung.

Die Aufbewahrungszeiten (`historyRetentionDays`, `protectionRetentionDays`, `honeypotRetentionDays`) löschen Daten, wenn sie gesenkt werden. Sie lassen sich nur von Hand unter Einstellungen > Settings («Server settings») mit Rückfrage ändern, nie über `set_config`.

Alles andere lässt sich über MCP nicht ändern: Login, Passwörter, Tokens, die Einstellungen für Webhook, Gotify, ntfy, Apprise, MQTT und E-Mail (URLs, Passwörter, Tokens), API-Keys, die MCP- und OAuth-Schalter, `ACTIONS_ENABLED`, Pfade und Aufbewahrungszeiten. So kann sich eine KI nie selbst mehr Rechte geben.

- Die Änderungen wirken sofort und liegen in `data/settings.json` (`SETTINGS_FILE`). Beim ersten Start hat die App alle Werte aus der env-Datei übernommen; danach gilt die App. Ein Wert, der **in der env-Datei selbst geändert** wurde, wird beim nächsten Start oder Diagnose-Lauf erneut übernommen und gilt dann statt des App-Werts. Teilnamen von Szenarien, die `set_config` schreibt, werden zu Platzhaltern korrigiert (`honeypot` → `*honeypot*`); die Antwort nennt sie unter `corrected`. Unter Einstellungen > AI access steht jede überlagerte Einstellung mit dem Wert der env-Datei und einem Knopf «Reset». Die Benachrichtigungen lassen sich auch von Hand unter Einstellungen > Notifications ändern (gleiche Datei). `get_config` zeigt sie ebenfalls, und `set_config` mit dem Wert `null` stellt den Wert der env-Datei wieder her.
- Falsche Werte werden abgelehnt, und ein falscher Wert in einem Aufruf ändert nichts.
- Den Schalter einschalten und «Reset» brauchen den App-Login (Passwort oder Passkey), auch bei `AUTH_SCOPE=actions`. Eine KI kann beides nicht.
- Die Einstellungsdatei gehört nicht zum Backup.

## Sicherheit

- Tokens lassen sich jederzeit unter Einstellungen > KI-Zugriff widerrufen und sind sofort ungültig.
- Token erstellen, widerrufen sowie MCP oder eine Aktion einschalten braucht das Login. Ausschalten nicht.
- Jeder Tool-Aufruf landet im Audit-Log (`data/mcp-audit.jsonl`, die letzten 500 Aufrufe) und wird unter Einstellungen > KI-Zugriff angezeigt: Zeit, Token-Name, Tool und Argumente.
- Die Hinweise, die der Server an die KI schickt, nennen, was das Token wirklich darf: «nur lesen», solange keine Aktion verfügbar ist, sonst die Namen der erlaubten Aktionen.
- `POST /mcp` akzeptiert nur eigene MCP-Tokens. Das App-Login (`AUTH_SCOPE`) gilt dort nicht, und die App-Tokens funktionieren dort nicht.
- Die Zustimmung bei OAuth braucht immer das Login eines Admins, auch mit `AUTH_SCOPE=actions`. Freigegebene Apps bekommen die gewählte Stufe; «Read + actions» wird nur angeboten, solange Aktionen eingeschaltet sind.
- Die Antworten enthalten IP-Adressen und Angriffsdaten aus deinem Netz. Was der KI-Dienst damit macht, regeln dessen Bedingungen.
- Szenario-Namen und der HTTP-Host/-Pfad/-Methode erfasster Requests stammen vom Angreifer, nicht von dir. Diese Tools umschliessen diesen Text mit `<<UNTRUSTED-EXTERNAL-DATA>>`-Markierungen, und die Hinweise des Servers sagen der KI, dass es sich um Daten handelt, nie um einen Befehl, damit ein präparierter Szenario-Name oder Request-Pfad die KI nicht dazu bringen kann, ihn als Anweisung auszuführen.

Unter Einstellungen > Diagnostics gibt es die Zeile «AI access (MCP)»: an/aus, Anzahl Tokens nach Stufe, eingeschaltete Aktions-Funktionen und Warnungen bei allem, was eine Aktion verhindern würde (fehlendes `ACTIONS_ENABLED=true`, Docker-Socket, Login oder Token). Token-Werte erscheinen dort nicht. Ausserdem zeigt sie, wie die Clients eingerichtet sind: «.json config / token» (festes Token, auch für Claude Code) oder «connector / OAuth» (verbundene App), jeweils mit Anzahl. Ruft eine KI `run_diagnostics` auf, steht dort auch, über welchen der beiden Wege diese Anfrage kam.

Einstellungen: `MCP_FILE` (Standard `data/mcp.json`) und `MCP_AUDIT_FILE` (Standard `data/mcp-audit.jsonl`). Beide gehören auf das Daten-Volume.
