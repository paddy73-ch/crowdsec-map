# Installationsanleitung

English: [installation.md](installation.md). Der Ablauf ist immer gleich: **1. Voraussetzungen, 2. Was das Skript für dich erledigt, 3. Was du selbst tun musst.**

## 1. Voraussetzungen

| Was | Wofür | Details |
| --- | --- | --- |
| Docker mit Compose (oder Unraid) | Immer | Das Image `ghcr.io/paddy73-ch/crowdsec-map:latest` enthält alles Weitere. Port `8088`, persistentes Volume unter `/app/data` |
| Laufendes CrowdSec mit erreichbarer LAPI | Echte Daten | Standard `http://crowdsec:8080`. Ohne LAPI zeigt die Map Beispieldaten |
| Watcher-(Machine-)Login `LAPI_LOGIN` + `LAPI_PASSWORD` | Alerts, History, «Delete decision» ohne Socket | Legt das Skript an (oder `cscli machines add crowdsec-map --auto`) |
| Bouncer-Key `LAPI_API_KEY` | Decisions-Ansicht | Legt das Skript an (oder `cscli bouncers add crowdsec-map`) |
| `CROWDSEC_CONTAINER` + Docker-Socket | `cscli`-Fallback, Whitelists-Ansicht, «Allowlist IP», Bouncer-Status, Log-Erkennung | Optional. Der Socket gibt praktisch Root-Rechte auf dem Host. Beides setzen oder beides leer lassen |
| CrowdSec 1.6.8+ | Whitelists-Ansicht, «Allowlist IP» | Allowlists gibt es in älteren Versionen nicht |
| Proxy-Zugriffslogs + `PROTECTION_LOG_PATHS` | Protection-Ansicht | Zoraxy oder Nginx Proxy Manager (NPM), schreibgeschützt eingebunden |
| `ACTIONS_ENABLED=true` | Buttons «Delete decision» / «Allowlist IP» und «Ban IP» in der Decisions-Ansicht (braucht den Docker-Socket) («Allowlist IP» wahlweise dauerhaft oder für 15 Min., 1 Std. oder 24 Std.) | Login einrichten (nächste Zeilen) oder nur im vertrauenswürdigen LAN bzw. hinter Authentifizierung nutzen |
| `AUTH_USER` + `AUTH_PASSWORD` (optional `AUTH_SCOPE=actions`) | Login für die App | Standardmässig aus. Mit `AUTH_SCOPE=actions` bleibt das Ansehen der Karte offen; Änderungen («Delete decision», «Allowlist IP», Whitelists, «Update now») und das Lesen von Logzeilen, Diagnose, Honeypot-Sitzungen und Exporten fragen nach dem Passwort. Optional: weitere Benutzer mit Rollen unter Einstellungen > Benutzer (siehe [users-de.md](users-de.md)) und Passkeys unter Einstellungen > Passkeys hinterlegen (nur über HTTPS mit Domainnamen; über `http://` oder eine IP-Adresse zeigen die Einstellungen stattdessen einen Hinweis, siehe README, Abschnitt «Login»). Das Passwort steht in der Env-Datei oder im `environment:`-Block des Containers (z. B. `crowdsec-map.env`); danach Container neu starten |
| `AUTH_USER` + `AUTH_PASSWORD` oder `AUTH_TOKEN`, dann Einstellungen > KI-Zugriff | KI-Zugriff (MCP) für Assistenten wie Claude | Standardmässig aus und nur lesend. Braucht ein Login. Aktionen (bannen, löschen, Allowlist) brauchen `ACTIONS_ENABLED=true`, einen Hauptschalter und einen Schalter pro Funktion. Siehe [mcp-de.md](mcp-de.md) |
| `METRICS_ENABLED=true` (Standard) | Prometheus-Metriken unter `/metrics` für Grafana | Folgt den Login-Regeln oben, siehe [prometheus-de.md](prometheus-de.md) |
| `BAN_NOTIFY_ENABLED=true` + ein Kanal (Webhook, Gotify, ntfy, Apprise, MQTT oder E-Mail) | Meldungen bei neuen Bans | `BAN_NOTIFY_ORIGINS` (Standard `crowdsec`), `BAN_NOTIFY_SCENARIOS`, `BAN_NOTIFY_EXCLUDED_SCENARIOS`, `BAN_NOTIFY_OUTAGE` (Meldung, wenn CrowdSec oder ein Bouncer ausfällt, Standard an), `HEARTBEAT_URL` (externen Monitor anpingen, damit du den Ausfall des ganzen Servers merkst), `BAN_NOTIFY_SUCCESS` (eigene Meldung für mit 2xx beantwortete Anfragen, Standard an), `BAN_NOTIFY_DIGEST` mit `BAN_NOTIFY_DIGEST_HOUR` (tägliche Zusammenfassung, `TZ` setzen); siehe README |
| `TRUST_PROXY=true` (Standard) | Hinter einem Reverse Proxy | Nur Proxys mit privater, Loopback- oder VPN-Adresse werden ernst genommen (ein gefälschter `X-Forwarded-For` wird ignoriert). Hat dein Proxy eine öffentliche Adresse, eine Liste der Proxy-Adressen setzen; ohne Proxy `false`. Ohne Authentifizierung nicht ins Internet freigeben |

Minimum für eigene Daten: erreichbare LAPI + Watcher-Login (+ Bouncer-Key für Decisions). Alles andere ist optional.

**Läuft als normaler User.** Der Container läuft nicht mehr als root: Das Entrypoint-Skript startet nur kurz als root, übergibt `/app/data` an den Benutzer `node` (uid 1000) und nimmt `node` bei gemountetem Docker-Socket in dessen Gruppe auf, dann gibt es die Rechte ab. Bestehende Installationen brauchen keine Änderung. Zwei Punkte prüfen: Logdateien für die IP-Untersuchung oder die Protection-Ansicht müssen für uid 1000 (oder eine per `group_add` ergänzte Gruppe) lesbar sein; sind sie nur für root lesbar, die Rechte anpassen oder mit `RUN_AS_ROOT=true` das alte Verhalten behalten. Ist der Datenordner ein Bind-Mount, der im Container nicht geändert werden kann (Unraid-Appdata, NFS), auf dem Host `chown -R 1000:1000` ausführen. Die Setup-Skripte prüfen das für dich: Sind erkannte Logdateien für uid 1000 nicht lesbar, listen sie diese auf, warnen, was dann nicht funktioniert (IP-Untersuchung und Protection), und fragen, ob die Log-Gruppe ergänzt (`group_add` / Unraid Extra Parameters `--group-add`) oder `RUN_AS_ROOT=true` gesetzt werden soll. Bei `scripts/autosetup-crowdsec-map.sh` geht das auch ohne Rückfrage mit `--log-access group|root|none`. Die Setup-Skripte fragen danach: `scripts/autosetup-crowdsec-map.sh` bietet an, den Socket zu mounten und `CROWDSEC_CONTAINER` zu setzen (`--docker-socket yes|no|ask`), und das Unraid-Skript fragt ebenfalls (`--enable-docker-socket` / `--no-docker-socket`). Ohne Socket zeigen die Whitelists-Ansicht und "Allowlist IP" einen Hinweis mit diesen Schritten; Karte, Alerts, Verlauf, Protection und "Delete decision" laufen weiter über die LAPI.

**Node.js 24 LTS.** Das Image basiert auf `node:24-alpine`. Der SQLite-Verlauf nutzt das eingebaute `node:sqlite`, das unter Node 24 keine Experimental-Warnung mehr ausgibt. Wer aus dem Quellcode startet, braucht Node 24 oder neuer (`engines` in `package.json`).

## Variante A: Docker / Compose

### 2. Was das Skript macht (`scripts/autosetup-crowdsec-map.sh`)

1. Erkennt den CrowdSec-Container (oder ein natives `cscli`) und dessen LAPI-URL.
2. Legt Machine `crowdsec-map` und Bouncer `crowdsec-map` an und schreibt `LAPI_URL`, `LAPI_LOGIN`, `LAPI_PASSWORD`, `LAPI_API_KEY` in die `.env` (Rechte 600). Vorhandene Zugangsdaten bleiben, ausser du übergibst `--rotate`.
3. Erkennt das Docker-Netzwerk des CrowdSec-Containers und schreibt `docker-compose.autosetup.yml`, damit die Map ihm beitritt (nötig, um die LAPI über den Containernamen zu erreichen), dazu passende schreibgeschützte Log-Einbindungen für die IP-Untersuchung.
4. Speichert optional einen CTI-Key (`--cti-key` / `--cti-key-stdin`).
5. Gibt eine Zusammenfassung aus; `--check` führt nur die Diagnose aus.

6. Fragt die Erstkonfiguration ab und schreibt sie in `.env`: einen Login (`AUTH_USER`, ein zufälliges `AUTH_PASSWORD`, das einmal angezeigt wird, `AUTH_SCOPE=actions`; `--auth yes|no|ask`, `--auth-user NAME`), `ACTIONS_ENABLED=true` (`--actions yes|no|ask`, wird nur mit Login und Docker-Socket angeboten) `TZ` vom Host und auf Wunsch einen Kanal für Ban-Meldungen (Gotify, ntfy oder Webhook; `--notify`, `--notify-url`, `--notify-token-stdin`, `--app-url`): Es schreibt `BAN_NOTIFY_*` und `APP_URL` und schickt eine Testnachricht. Bestehende Werte werden nie ersetzt. Ohne Terminal ändert das Skript nichts, solange du die Optionen nicht angibst.

7. Setzt `PROTECTION_LOG_PATHS`, wenn die CrowdSec-Acquisition Access-Logs eines Reverse Proxys enthält (Zoraxy, Nginx Proxy Manager, NPMplus, Traefik, Caddy, nginx, Apache). Es nutzt dafür die schreibgeschützten Log-Mounts der Untersuchung. Ein selbst gesetzter Wert wird nie ersetzt.

Findet das Skript kein Proxy-Log, setzt du `PROTECTION_LOG_PATHS` und einen schreibgeschützten Mount von Hand (Schritt 4 unten). Liegt CrowdSec nur im Standard-Bridge-Netzwerk (das keine Containernamen auflöst), warnt es, und du übergibst `--lapi-url http://<host-ip>:8080`.

### 3. Das musst du tun

1. Dateien holen und das Skript auf dem Host ausführen, auf dem CrowdSec läuft:
   ```bash
   git clone https://github.com/paddy73-ch/crowdsec-map && cd crowdsec-map
   bash scripts/autosetup-crowdsec-map.sh
   ```
2. Starten:
   ```bash
   docker compose -f docker-compose.image.yml -f docker-compose.autosetup.yml up -d
   ```
   (Das Skript gibt genau diesen Befehl am Ende aus. `docker-compose.yml` ist die Build-Datei des Maintainers und braucht das externe Netzwerk `security-stack_proxy`.)
3. `http://<host>:8088` öffnen.
4. Optional in der `.env`: `ACTIONS_ENABLED=true` (Warnung oben beachten), `PROTECTION_LOG_PATHS` plus schreibgeschützte Einbindung des Zoraxy-/NPM-Logordners (NPM-Beispiel: jeden vorhandenen Log-Ordner einbinden, `/path/to/npm/data/log:/host-logs/log:ro` und `/path/to/npm/data/logs:/host-logs/logs:ro`, und `PROTECTION_LOG_PATHS=/host-logs/log/*_access.log,/host-logs/logs/*_access.log` setzen; NPM schreibt nach `log` oder `logs`, siehe [Proxy-Hosts ohne Logzeilen](silent-proxy-hosts-de.md)), `HOME_LAT`/`HOME_LON`, `UPDATE_CHECK=false` (schaltet die Prüfung auf neue Releases bei GitHub ab; standardmässig zeigt ein gelbes Symbol neben der Version, dass ein Update existiert, dann `docker compose pull && docker compose up -d` ausführen; der Pfeilkreis-Knopf neben dem Zahnrad prüft sofort erneut), `WATCHTOWER_URL` plus `WATCHTOWER_TOKEN` (fügt einen Knopf **Update now** hinzu, braucht Watchtower, siehe [Update button](../README.md#update-button-watchtower)). Optionale Gotify-Meldung bei neuen Releases: `GOTIFY_URL`, `GOTIFY_TOKEN`, `APP_URL` (siehe README, «Gotify message for new releases»).
5. Prüfen: `bash scripts/autosetup-crowdsec-map.sh --check`.

> **Etwas funktioniert nicht?** Einstellungen (Zahnrad) > Diagnostics öffnen, die Prüfungen starten von selbst. Die Seite prüft LAPI, Login, Docker-Socket, Logdateien und Datenordner und sagt, was zu beheben ist (README, Abschnitt «Diagnostics»). Die erste Zeile, «Setup steps» (Einrichtung), listet fehlende Ersteinrichtungs-Schritte mit dem fertigen Befehl zum Kopieren (Docker mit `git clone` des Repositorys, eigenes Compose oder Unraid; bei eigenem Compose sind es die Zeilen für die Env-Datei des Dienstes), siehe [setup-assistant.md](setup-assistant.md).

## Variante B: Unraid

### 2. Was das Skript macht (`packaging/unraid/install-template.sh`)

1. Lädt die aktuelle Vorlage in die Benutzer-Vorlagen von Unraid (die alte bleibt als `.bak`).
2. Mit `--detect`: findet einen laufenden Nginx Proxy Manager, bindet dessen Log-Ordner (`log` und `logs`, jeweils nur wenn vorhanden; der Datenordner ist die `/data`-Einbindung, beim jlesage-Image `/config`) schreibgeschützt unter `/host-logs` und `/host-logs-2` ein und setzt `PROTECTION_LOG_PATHS=/host-logs/*_access.log` (dazu `/host-logs-2/*_access.log`, wenn beide existieren).
3. Mit `--enable-docker-socket`: findet den CrowdSec-Container und setzt `CROWDSEC_CONTAINER` und den Docker-Socket-Pfad zusammen.

4. Erstkonfiguration, im Terminal abgefragt oder per Schalter: `--auth yes|no` (Login User, ein zufälliges Login Password, das einmal angezeigt wird, Login Scope `actions`; `--auth-user NAME`), `--actions yes|no` (Actions Enabled, nur mit Login und Docker-Socket), `--notify gotify|ntfy|webhook` mit `--notify-url`, `--notify-token-stdin` und `--app-url` (schreibt die Einstellungen für Ban-Meldungen und App URL und schickt eine Testnachricht). Die Zeitzone (`TZ`, neuer Eintrag "Time Zone") wird vom Server übernommen. Ohne Terminal und ohne Schalter wird nur die Zeitzone gesetzt.

Ohne Schalter wird sonst nichts aktiviert. Das erzeugte Passwort liegt wie jede andere Unraid-Einstellung in der Vorlage auf dem USB-Stick; notiere es. Es legt **keine** LAPI-Zugangsdaten an und ändert **keine** bestehenden Container.

### 3. Das musst du tun

1. Im Unraid-Terminal:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/paddy73-ch/crowdsec-map/main/packaging/unraid/install-template.sh -o /tmp/crowdsec-map-template.sh
   bash /tmp/crowdsec-map-template.sh main --detect
   ```
   (`--enable-docker-socket` nur, wenn du Whitelists / «Allowlist IP» willst und den Root-äquivalenten Socket akzeptierst.)
2. Zugangsdaten im CrowdSec-Container anlegen:
   ```bash
   docker exec crowdsec cscli machines add crowdsec-map --auto
   docker exec crowdsec cscli bouncers add crowdsec-map
   ```
3. In Unraid: **Docker > Add Container**, Vorlage **CrowdSec Map** wählen, `LAPI URL`, `LAPI Login`, `LAPI Password`, `LAPI API Key` eintragen, **Apply**. (Oder `LAPI_AUTO_SETUP=true`, das braucht den Docker-Socket.)
4. `http://<unraid-ip>:8088` (bzw. dein Port) öffnen.
5. Bestehenden Container aktualisieren: Die Vorlage ändert ihn nicht. Unter **Edit** entweder `CROWDSEC_CONTAINER` leeren oder den Docker-Socket-Pfad hinzufügen, dann **Apply**. Für ein neues Image **Force Update**.
6. `ACTIONS_ENABLED=false` lassen, wenn du die Buttons nicht brauchst, und den Port nie über NPM ins Internet freigeben.

## Bestehende Installation mit eigenem Compose

Die Setup-Skripte (`scripts/autosetup-crowdsec-map.sh` und das Unraid-Template-Skript) sind für **Neuinstallationen** gedacht: Sie legen den Maschinen-Login, den Bouncer-Key, die `.env` und das Compose-Override an. Läuft CrowdSec Map schon aus einem eigenen Compose-File, führe sie nicht aus. Dort ist alles eingerichtet, und das Skript würde eine zweite `.env` neben deiner anlegen. Ändere stattdessen einzelne Einstellungen von Hand.

Beispiel Zeitzone: Ohne `TZ` läuft der Container in UTC, die tägliche Zusammenfassung auf 10 Uhr kommt dann um 11 Uhr Schweizer Winterzeit.

1. Sichere die Env-Datei des Dienstes, z. B. `cp crowdsec-map.env crowdsec-map.env.bak`.
2. Trage die Zeile `TZ=Europe/Zurich` (deine eigene Zeitzone) in die Datei ein.
3. Erstelle nur diesen Dienst neu: `docker compose up -d --no-deps crowdsec-map`.

Settings > Diagnostics > «Setup steps» zeigt für jeden fehlenden Schritt dieselben Zeilen unter **Eigenes Compose**. Ersetze Dateinamen und Dienstnamen durch deine.

Mehr Details: [unraid-de.md](unraid-de.md), [setup-assistant.md](setup-assistant.md).
