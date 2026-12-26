# Unraid-Vorlage

> Auf Unraid 7.4 mit v1.4.3 bestätigt: Der Container läuft als normaler User und erreicht den Docker-Socket (Gruppe 281) und die Nginx-Proxy-Manager-Logs ohne `RUN_AS_ROOT` oder `--group-add`. Login (`AUTH_SCOPE=actions`) und Allowlist funktionieren ebenfalls.

> **CrowdSec noch nicht installiert?** Siehe zuerst [CrowdSec auf Unraid installieren](crowdsec-unraid-de.md). Für eine Web Application Firewall (AppSec) vor deinen Seiten siehe [CrowdSec AppSec für Nginx Proxy Manager auf Unraid](appsec-npm-de.md).

Die Unraid-Vorlage in `packaging/unraid/crowdsec-map.xml` verwendet das veröffentlichte Docker-Image:

```text
ghcr.io/paddy73-ch/crowdsec-map:latest
```

## Manuell installieren

1. Kopiere `packaging/unraid/crowdsec-map.xml` in das Vorlagenverzeichnis von Unraid.
2. Erstelle in Unraid anhand der Vorlage einen neuen Container.
3. Prüfe die Umgebungsvariablen.
4. Starte den Container.

## Vorlage automatisch installieren oder aktualisieren

Führe dies im Unraid-Terminal aus, um die aktuelle Vorlage in das Verzeichnis der Benutzer-Vorlagen herunterzuladen. Die bisherige Vorlage wird als `crowdsec-map.xml.bak` gesichert.

```bash
curl -fsSL https://raw.githubusercontent.com/paddy73-ch/crowdsec-map/main/packaging/unraid/install-template.sh -o /tmp/crowdsec-map-template.sh
bash /tmp/crowdsec-map-template.sh main
```

Optionale Schalter füllen die Vorlage anhand deines Servers vor:

```bash
bash /tmp/crowdsec-map-template.sh main --detect                 # Nginx Proxy Manager: setzt PROTECTION_LOG_PATHS und die schreibgeschützte /host-logs-Einbindung
bash /tmp/crowdsec-map-template.sh main --enable-docker-socket   # setzt CROWDSEC_CONTAINER und den Docker-Socket-Pfad zusammen (Root-Äquivalent)
```

Das Skript bietet außerdem die Erstkonfiguration an (Login mit erzeugtem Passwort, Actions Enabled, ein Kanal für Ban-Meldungen mit Testnachricht, Zeitzone): `--auth yes --actions yes --notify gotify --notify-url URL --notify-token-stdin --app-url URL`; im Terminal fragt es nach. `--no-detect` überspringt die Frage nach dem Nginx Proxy Manager. Siehe [installation-de.md](installation-de.md). Sonst wird ohne Schalter nichts aktiviert. LAPI-Login/-Passwort oder -Key legt das Skript nicht an; dafür `LAPI_AUTO_SETUP` (braucht den Socket) oder `cscli` verwenden. Das Aktualisieren der Vorlage ändert keinen bereits erstellten Container; zum Laden eines neuen Docker-Images in Unraid **Force Update** verwenden.

## Aktualisieren unter Unraid

Das gelbe Update-Symbol (`UPDATE_CHECK`) funktioniert unter Unraid wie überall: Es fragt nur bei GitHub nach dem neuesten Release und bei ghcr.io, ob das Image dazu bereit ist, und braucht weder Watchtower noch den Docker-Socket. Solange das Image noch gebaut wird, ist das Symbol eine graue Sanduhr; Force Update erst beim gelben Pfeil verwenden.

Anders ist der Knopf **Update now**. Er erscheint nur, wenn `WATCHTOWER_URL` und `WATCHTOWER_TOKEN` gesetzt sind, weil er [Watchtower](../README.md#update-button-watchtower) (mit aktivierter HTTP-API) bittet, das Update auszuführen. Ohne diese Werte zeigt der Changelog stattdessen die manuelle Anleitung (für Unraid: Force Update); es erscheint kein wirkungsloser Knopf.

Unraid aktualisiert Container normalerweise selbst, Watchtower ist also nicht nötig:

1. In Unraid den Tab **Docker** öffnen.
2. Beim Container CrowdSec Map **Force Update** wählen (oder **Check for Updates** und danach **apply update**). Unraid lädt das neue Image und erstellt den Container mit deinen Einstellungen neu.

Setzt du trotzdem Watchtower ein, hat Unraid den Container nicht selbst neu gestartet. Im Docker-Tab kann dann für CrowdSec Map weiterhin ein veralteter Update-Status stehen. **Check for Updates** im Docker-Tab aktualisiert die Anzeige. Weitere Hinweise stehen unter [Update button](../README.md#update-button-watchtower), zum Beispiel dass Watchtower alle Container aktualisiert, die dieses Image nutzen.

## Wichtige Einstellungen

- `WebUI`: `http://[IP]:[PORT:8088]`
- `Appdata`: `/mnt/user/appdata/crowdsec-map` wird für die Verlaufsansicht nach `/app/data` eingebunden.
- `HISTORY_FILE`: `/app/data/history.jsonl` (Quelle für eine einmalige Migration)
- `HISTORY_DATABASE_FILE`: `/app/data/history.sqlite`
- `HISTORY_RETENTION_DAYS`: `90`
- `PUBLIC_TARGET_IP`: optionale manuell festgelegte öffentliche IP-Adresse, die in der Kopfzeile des Dashboards angezeigt wird.
- `PUBLIC_TARGET_IP_AUTO`: erkennt die öffentliche IP-Adresse automatisch, wenn `PUBLIC_TARGET_IP` leer ist; Standard: `true`.
- `PUBLIC_TARGET_IP_REFRESH_MINUTES`: Aktualisierungsintervall für die automatische Erkennung der öffentlichen IP-Adresse; Standard: `60`.
- `UPDATE_CHECK`: Standard: `true`. Prüft stündlich bei GitHub, ob ein neueres Release existiert, und zeigt neben der Version in der Seitenleiste ein gelbes Pfeil-Symbol (Tooltip «Update available: vX.Y.Z»). Der Pfeilkreis-Knopf neben dem Einstellungs-Zahnrad (auf dem Handy in den Einstellungen) prüft sofort, ohne die nächste stündliche Prüfung abzuwarten. Zum Aktualisieren beim Container **Force Update** wählen. Mit `false` wird die Prüfung abgeschaltet.
- `WATCHTOWER_URL` / `WATCHTOWER_TOKEN`: optional, standardmässig leer. Fügt im Changelog den Knopf **Update now** hinzu. Braucht [nickfedor/watchtower](https://github.com/nicholas-fedor/watchtower) mit aktivierter HTTP-API, siehe [Update button](../README.md#update-button-watchtower). Beide Container ins selbe eigene Netzwerk legen, oder den Watchtower-Port im LAN veröffentlichen und `http://<unraid-ip>:<port>` eintragen.
- `GOTIFY_URL` / `GOTIFY_TOKEN` / `APP_URL`: optional, standardmässig leer. Sendet eine Gotify-Meldung, wenn ein neues Release existiert; ein Tipp öffnet die App unter `APP_URL`. Aktualisieren mit Force Update.
- `CTI_API_KEY`: optionaler CrowdSec-CTI-API-Schlüssel für bedarfsgesteuerte IP-Reputationsabfragen.
- `CTI_CACHE_FILE`: `/app/data/cti-cache.json`
- `CTI_CACHE_HOURS`: `72`
- `LAPI_AUTO_SETUP`: auf `true` setzen, um beim nächsten Start die LAPI-Watcher-Zugangsdaten über `cscli` zu erstellen und im Appdata-Verzeichnis zu speichern. Dazu `DATA_SOURCE` auf `lapi-alerts` stellen und eine erreichbare `LAPI_URL` konfigurieren.
- `LAPI_AUTO_SETUP_DECISIONS`: erstellt zusätzlich einen persistenten Bouncer-Key für Entscheidungen; Standard: `false`.
- `LAPI_CREDENTIALS_FILE`: `/app/data/lapi-credentials.json`, Berechtigungen `600`.
- `ACCESS_LOG_ENABLED`: optionales Protokollieren von Demo-Besuchen; Standard: `false`.
- `ACCESS_LOG_FILE`: `/app/data/access-log.jsonl`
- `ACCESS_LOG_RETENTION_DAYS`: `30`
- `INVESTIGATION_LOG_PATHS`: optionale Logpfade oder Platzhalter-Ausdrücke für das Panel zur IP-Untersuchung.
- `PROTECTION_LOG_PATHS`: Access-Logs für die Protection-Ansicht, Zoraxy oder Nginx Proxy Manager, mehrere Pfade möglich (Standard: `/opt/security-stack/zoraxy/config/log/*.log`). Für NPM dessen Log-Ordner schreibgeschützt einbinden. NPM schreibt je nach Image und Zeitpunkt des Speicherns eines Hosts nach `log` oder `logs`; binde deshalb jeden vorhandenen Ordner ein: `log` unter `/host-logs` und `logs` unter `/host-logs-2` (Vorlage-Einträge **Investigation Logs** und **Investigation Logs 2**) und trage `/host-logs/*_access.log,/host-logs-2/*_access.log` ein. Binde nie einen Ordner ein, den es nicht gibt: Docker legt ihn leer an. Eine Datei, die über beide Ordner erreichbar ist, wird einmal gezählt, und Einstellungen > Diagnose (**Nginx Proxy Manager log folders**) warnt, wenn CrowdSec ein Log nicht liest, in das NPM gerade schreibt. `--detect` findet den Ordner über die `/data`-Einbindung des NPM-Containers (jlesage-Image: `/config`). `scripts/autosetup-crowdsec-map.sh` bindet zusätzlich den anderen Ordner von `log` und `logs` schreibgeschützt in CrowdSec Map ein, wenn CrowdSec nur einen liest und der andere Access-Logs enthält, und gibt aus, was CrowdSec selbst noch braucht (dessen Acquisition und Einbindung ändert es nicht). Siehe [Proxy-Hosts ohne Logzeilen](silent-proxy-hosts-de.md). HTTP 403/429 (bei NPM auch 444) gelten als blockiert. NPMplus (ein NPM-Fork) schreibt `access.log` in `nginx/logs` seines Datenordners; diesen Ordner einhängen und `/host-logs/access.log` eintragen; auch dieses Format wird gelesen.
- `INVESTIGATION_AUTO_DETECT`: liest Datei-Akquisitionen automatisch aus dem konfigurierten CrowdSec-Container; Standard: `true`. Erfordert `CROWDSEC_CONTAINER` und die Einbindung des Docker-Sockets.
- `INVESTIGATION_MAX_LINES`: Standardanzahl der pro Logquelle gelesenen Zeilen; Standard: `50`, UI-Limit: `1–200`.
- `INVESTIGATION_TIMEOUT_MS`: maximale Dauer eines Scans; Standard: `8000`.
- `ACTIONS_ENABLED`: Standard: `false`. Schaltet die Buttons «Delete decision» / «Allowlist IP» und die optionalen KI-Aktionen frei. Ohne Login kann sie jeder nutzen, der den Port erreicht. Darum zuerst ein Login setzen und den Port nicht über einen Reverse Proxy wie NPM ins Internet freigeben.
- `AUTH_USER` + `AUTH_PASSWORD` (oder `AUTH_TOKEN`), `AUTH_SCOPE` (`all` Standard, oder `actions`): optionales Login, siehe README. Für den KI-Zugriff (MCP) ist ein Login nötig: nach dem Setzen MCP unter Einstellungen > KI-Zugriff einschalten ([mcp-de.md](mcp-de.md)). Passwörter und Tokens sind im Template maskiert.
- `OIDC_*` (optional Single Sign-on über Pocket ID, Authentik, Authelia ...): `SSO Issuer`, `SSO Client ID`, `SSO Client Secret` und mindestens ein Feld `SSO ... Groups` ausfüllen; ausserdem `Login Scope` = `actions`, eine `App URL` mit der HTTPS-Adresse und der Login oben als Notausgang. Siehe [oidc-de.md](oidc-de.md).
- `METRICS_ENABLED`: Standard `true`. Prometheus-Metriken unter `/metrics` für Grafana ([prometheus-de.md](prometheus-de.md)); `false` schaltet sie ab.
- `BAN_NOTIFY_ENABLED` (Standard `false`), `BAN_NOTIFY_WEBHOOK_URL`, `BAN_NOTIFY_GOTIFY_URL`, `BAN_NOTIFY_GOTIFY_TOKEN`, `BAN_NOTIFY_NTFY_URL`/`_NTFY_TOKEN`, `BAN_NOTIFY_APPRISE_URL`, `BAN_NOTIFY_MQTT_*`, `BAN_NOTIFY_SMTP_*`, `BAN_NOTIFY_EMAIL_FROM`/`_TO` (weitere Kanäle, siehe [Benachrichtigungen](notifications-de.md)), `BAN_NOTIFY_ORIGINS` (Standard `crowdsec`), `BAN_NOTIFY_SCENARIOS`, `BAN_NOTIFY_EXCLUDED_SCENARIOS`, `BAN_NOTIFY_SUCCESS` (Standard `true`), `BAN_NOTIFY_SUCCESS_IGNORED_SCENARIOS`, `BAN_NOTIFY_OUTAGE` (Standard `true`), `BAN_NOTIFY_DIGEST` (Standard `false`), `BAN_NOTIFY_DIGEST_HOUR` (Standard `7`, Zeitzone des Containers `TZ`): Meldungen bei neuen Bans, siehe README.
- `HONEYPOT_SCENARIOS`: Standard `honeypot`. Alerts und Bans, deren Szenario-Name eines dieser Wörter enthält, bekommen die Herkunft `honeypot` ([honeypot-de.md](honeypot-de.md)).
- Docker-Socket und `CROWDSEC_CONTAINER` sind beide optional und im Template leer. Weg A (empfohlen): beides leer lassen. «Delete decision» läuft dann über die LAPI mit dem Watcher-Login; die Whitelists-Ansicht und «Allowlist IP» stehen nicht zur Verfügung, die Allowlist pflegst du im Unraid-Terminal: `docker exec crowdsec cscli allowlists create meine_ips -d "Eigene IPs"` und `docker exec crowdsec cscli allowlists add meine_ips <IP>`. Weg B: Unter **Edit** einen Path hinzufügen (Name `Docker Socket`, Container- und Host-Pfad `/var/run/docker.sock`, Read Only) und `CROWDSEC_CONTAINER` auf den genauen Namen des CrowdSec-Containers setzen. Das aktiviert die Whitelists-Ansicht, «Allowlist IP» und die automatische Log-Erkennung. Achtung: Wer die App übernimmt, hat damit praktisch Root-Rechte auf dem Host; Read Only schützt davor nicht. Ist `CROWDSEC_CONTAINER` gesetzt, Docker aber nicht erreichbar, fällt «Delete decision» auf die LAPI zurück und die Whitelists-Ansicht zeigt einen Hinweis.
- `BOUNCER_STALE_MINUTES` (optional): Standard `10`. Minuten ohne API-Abfrage, nach denen ein Bouncer als «holt nichts mehr ab» angezeigt wird (roter Hinweis). `0` schaltet die Warnung aus. Der Bouncer-Status braucht `CROWDSEC_CONTAINER` und den Docker-Socket.
- `BOUNCER_IGNORE` (optional): Standard `appsec`. Kommaliste von Namensteilen. Ein Bouncer mit so einem Namen, der noch nie Decisions abgeholt hat (zum Beispiel ein Schlüssel, der nur mit der AppSec-Komponente spricht), wird als `i` (Tooltip) angezeigt und löst keine Warnung aus. Der Punkt zeigt, ob AppSec Anfragen bekommt (aus `cscli metrics show appsec-engine`): grün = seit dem Start von CrowdSec Anfragen verarbeitet, orange = noch keine (nicht geladen oder der Proxy fragt es nicht ab), rot = Metriken nicht lesbar (Prometheus-Endpunkt von CrowdSec aus). Einer, der früher abgeholt hat und aufgehört hat, wird weiterhin gemeldet. Leer schaltet das ab.
- `GEOIP_UPDATE` (optional): Standard `true`. Lädt die kostenlose GeoIP-Datenbank DB-IP "IP to City Lite" (ca. 60 MB) einmal im Monat nach `/app/data/geoip`; `geoip-lite` bleibt der Rückfall. Mit `false` bleibt die App offline. Details: [geolocation.md](geolocation.md) (nur Englisch).
- Alte Bouncer-Einträge: Die eigenen Einträge der App (`crowdsec-map` und `crowdsec-map@<ip>`) erscheinen in der Bouncer-Liste als grüner Punkt mit Info-Symbol («Auf Abruf», Hover, Tastaturfokus oder Antippen zeigt eine Erklärung mit Link zu Diagnostics) und lösen keine Warnung aus, weil die App Entscheidungen nur liest und keine Sperren durchsetzt. Die App nutzt ihren Schlüssel nach jedem Start einmal, darum zeigt der aktuelle Eintrag direkt nach einem Update die laufende Version. Ändert sich die IP des Containers (Watchtower, Force Update, dynamische Docker-Adressen), legt CrowdSec einen weiteren Eintrag `crowdsec-map@<ip>` an und kann ihn nicht von sich aus löschen. Darum entfernt die App ihre eigenen alten Einträge nach jedem Start selbst: Sie legt den Bouncer `crowdsec-map` mit ihrem Schlüssel an, löscht ihn samt seinen `crowdsec-map@…`-Einträgen und legt ihn mit demselben Schlüssel neu an (braucht `CROWDSEC_CONTAINER` und den Docker-Socket). Angefasst werden nur Einträge mit dem Namen `crowdsec-map…`, jeder andere Bouncer bleibt, auch Schlüssel, die nie abrufen, wie ein AppSec-Schlüssel. Der Schlüssel wird über stdin übergeben, nicht als Argument. Bis dahin zeigt die Seitenleiste nur den Eintrag, der zuletzt abgerufen hat, und nennt die Zahl der ausgeblendeten. `BOUNCER_CLEANUP=false` schaltet die automatische Bereinigung aus; Einstellungen > Diagnostics listet die alten Einträge dann und hat einen Knopf «Remove old entries» (braucht `ACTIONS_ENABLED=true`), der nach Bestätigung der Liste dasselbe tut.
- Update von einer älteren Vorlage: Ein bereits erstellter Container behält seine alten Werte. Ist `CROWDSEC_CONTAINER` gesetzt (z. B. `crowdsec`), aber kein Docker-Socket-Pfad eingebunden, zeigen die Whitelists-Ansicht und «Allowlist IP» Docker-Fehler. Unter **Edit** entweder `CROWDSEC_CONTAINER` leeren (Weg A) oder den Docker-Socket-Pfad hinzufügen (Weg B), dann **Apply**.
- Der LAPI-Modus kommt ohne Docker-Socket-Zugriff aus und wird empfohlen, wenn Watcher- oder Bouncer-Zugangsdaten vorhanden sind.

Für die IP-Untersuchung liest CrowdSec Map Datei-Akquisitionen automatisch aus `acquis.yaml` und `acquis.d`, wenn `CROWDSEC_CONTAINER` und der Docker-Socket konfiguriert sind. Die Logdateien werden dabei direkt aus dem CrowdSec-Container gelesen; eine zusätzliche Log-Einbindung ist nicht nötig. Für weitere Logs, die CrowdSec nicht erfasst, können Host-Logverzeichnisse oder -dateien schreibgeschützt eingebunden und die im Container sichtbaren Pfade in `INVESTIGATION_LOG_PATHS` eingetragen werden.

## Automatische LAPI-Einrichtung

1. CrowdSec Map und CrowdSec in dasselbe eigene Docker-Netzwerk legen, damit CrowdSec Map den Namen des CrowdSec-Containers auflösen kann.
2. `LAPI_URL` auf `http://<Name-des-CrowdSec-Containers>:8080`, `DATA_SOURCE` auf `lapi-alerts` und `LAPI_AUTO_SETUP` auf `true` setzen.
3. Die Vorlage anwenden und CrowdSec Map neu starten. Die App erstellt eine Watcher-Maschine `crowdsec-map` und speichert die Zugangsdaten mit Berechtigung `600` im Appdata-Verzeichnis.
4. Im Container-Log die Meldung `LAPI automatic setup completed` prüfen und danach `LAPI_AUTO_SETUP` wieder auf `false` setzen.

Wenn die Decisions-Ansicht ebenfalls LAPI statt `cscli` verwenden soll, zusätzlich `LAPI_AUTO_SETUP_DECISIONS` auf `true` setzen.

## Diagnose

Wenn nichts erscheint: Einstellungen (Zahnrad) > Diagnostics öffnen, die Prüfungen laufen automatisch (die runden Pfeile oben starten sie neu). Rote Zeilen sagen, was zu beheben ist: LAPI-Adresse oder Login falsch, Docker-Socket nicht eingebunden, Containername falsch, Log-Ordner nicht lesbar oder `/app/data` (der Appdata-Pfad) nicht beschreibbar.

## Quellmodi

- `auto`: versucht nacheinander LAPI-Warnungen, LAPI-Entscheidungen, cscli und anschließend Beispieldaten.
- `lapi-alerts`: verwendet Watcher-Zugangsdaten. Das Watcher-Token wird automatisch erneuert (neuer Login bei HTTP 401, z. B. nach einem Neustart des CrowdSec-Containers). Ist die LAPI nicht erreichbar, zeigt die Karte einen roten Fehlerhinweis und fällt nie auf Beispieldaten zurück.
- `lapi-decisions`: verwendet einen Bouncer-API-Schlüssel.
- `cscli`: führt `cscli` im konfigurierten CrowdSec-Container aus.
- `sample`: Beispieldaten für eine Demo.

**Läuft als normaler User.** Der Container läuft nicht mehr als root: Das Entrypoint-Skript startet nur kurz als root, übergibt `/app/data` an den Benutzer `node` (uid 1000) und nimmt `node` bei gemountetem Docker-Socket in dessen Gruppe auf, dann gibt es die Rechte ab. Bestehende Installationen brauchen keine Änderung. Zwei Punkte prüfen: Logdateien für die IP-Untersuchung oder die Protection-Ansicht müssen für uid 1000 (oder eine per `group_add` ergänzte Gruppe) lesbar sein; sind sie nur für root lesbar, die Rechte anpassen oder mit `RUN_AS_ROOT=true` das alte Verhalten behalten. Ist der Datenordner ein Bind-Mount, der im Container nicht geändert werden kann (Unraid-Appdata, NFS), auf dem Host `chown -R 1000:1000` ausführen. Die Setup-Skripte prüfen das für dich: Sind erkannte Logdateien für uid 1000 nicht lesbar, listen sie diese auf, warnen, was dann nicht funktioniert (IP-Untersuchung und Protection), und fragen, ob die Log-Gruppe ergänzt (`group_add` / Unraid Extra Parameters `--group-add`) oder `RUN_AS_ROOT=true` gesetzt werden soll. Bei `scripts/autosetup-crowdsec-map.sh` geht das auch ohne Rückfrage mit `--log-access group|root|none`. Die Setup-Skripte fragen danach: `scripts/autosetup-crowdsec-map.sh` bietet an, den Socket zu mounten und `CROWDSEC_CONTAINER` zu setzen (`--docker-socket yes|no|ask`), und das Unraid-Skript fragt ebenfalls (`--enable-docker-socket` / `--no-docker-socket`). Ohne Socket zeigen die Whitelists-Ansicht und "Allowlist IP" einen Hinweis mit diesen Schritten; Karte, Alerts, Verlauf, Protection und "Delete decision" laufen weiter über die LAPI.
