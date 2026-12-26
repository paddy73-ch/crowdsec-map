# CrowdSec auf Unraid installieren

> **Status: noch nicht auf einem echten Unraid-Server getestet.** Die Schritte folgen der offiziellen [CrowdSec-Docker-Dokumentation](https://docs.crowdsec.net/docs/getting_started/install_crowdsec/) und sind für Unraid angepasst. Wo etwas eine Vermutung ist, steht es dabei. Prüfe Namen und Pfade auf deinem eigenen Server.

CrowdSec Map zeigt nur, was CrowdSec erkennt. CrowdSec muss also zuerst laufen. Diese Anleitung installiert es als Docker-Container auf Unraid und verbindet es mit den Logs deines Reverse Proxys. Danach geht es weiter mit [unraid-de.md](unraid-de.md) (CrowdSec Map installieren). Für eine Web Application Firewall siehe [appsec-npm-de.md](appsec-npm-de.md).

## Was du bekommst und was nicht

CrowdSec besteht aus zwei Teilen. Die **Engine** liest Logs und entscheidet, wer böse ist (die „Alerts“ und „Decisions“, die die Karte zeigt). Ein **Bouncer** setzt die Decisions durch (sperrt die IP in einer Firewall oder im Proxy). Diese Anleitung richtet die Engine ein. Ohne Bouncer wird nichts gesperrt; die Karte zeigt dann, was gesperrt *würde*. Bouncer stehen im letzten Abschnitt.

## 1. Ordner anlegen

Im Unraid-Terminal:

```bash
mkdir -p /mnt/user/appdata/crowdsec/config /mnt/user/appdata/crowdsec/data
```

## 2. Gemeinsames Docker-Netzwerk

CrowdSec, dein Proxy und CrowdSec Map erreichen sich über den Containernamen in einem eigenen Netzwerk. Lege es einmal an (überspringen, wenn du schon eines hast, zum Beispiel `proxynet`):

```bash
docker network create proxynet
```

## 3. CrowdSec-Container hinzufügen

Docker-Tab > **Container hinzufügen** (wenn der Apps-Tab eine CrowdSec-Vorlage anbietet, vergleiche sie mit den Werten unten). **Erweiterte Ansicht** einschalten.

| Feld | Wert |
| --- | --- |
| Name | `crowdsec` (diesen Namen nutzt CrowdSec Map) |
| Repository | `crowdsecurity/crowdsec:latest` |
| Netzwerktyp | Benutzerdefiniert: `proxynet` |
| Pfad `/etc/crowdsec` | `/mnt/user/appdata/crowdsec/config` |
| Pfad `/var/lib/crowdsec/data` | `/mnt/user/appdata/crowdsec/data` |
| Variable `COLLECTIONS` | `crowdsecurity/linux crowdsecurity/nginx-proxy-manager` (mit Leerzeichen getrennt; für die Proxy-Logs reicht die zweite) |
| Variable `TZ` | deine Zeitzone, zum Beispiel `Europe/Zurich` |

Veröffentliche Port 8080 (die lokale API, „LAPI“) **nicht** auf dem Host, außer eine andere Maschine braucht ihn: Container in `proxynet` erreichen ihn als `http://crowdsec:8080`. Auch 7422 (AppSec) nicht veröffentlichen.

Füge den Log-Ordner deines Reverse Proxys im nächsten Schritt als schreibgeschützten Pfad hinzu, bevor du den Container startest, oder starte jetzt und bearbeite danach. Beim ersten Start mit leerem Konfigurationsordner füllt das Image ihn mit der Standardkonfiguration.

## 4. CrowdSec die Proxy-Logs lesen lassen

1. Füge einen Pfad hinzu (**Weiteren Pfad hinzufügen**, Zugriffsmodus **Nur Lesen**): Host = Log-Ordner deines Proxys, Container = `/var/log/proxy`. Beim üblichen Nginx-Proxy-Manager liegen die Logs im Datenordner, zum Beispiel `/mnt/user/appdata/nginx-proxy-manager/data/logs` (den Pfad findest du auf der Bearbeiten-Seite des Containers). NPM schreibt je nach Image in den Ordner `log` oder `logs`; gibt es in diesem Datenordner beide, füge für den anderen einen zweiten Pfad hinzu (zum Beispiel Container `/var/log/proxy2`) und einen zweiten Eintrag in der Acquisition, sonst werden einzelne Hosts nicht gelesen. Einen Ordner, den es nicht gibt, darfst du nicht hinzufügen: Docker würde ihn leer anlegen.
2. Erstelle `/mnt/user/appdata/crowdsec/config/acquis.d/proxy.yaml` (den Ordner `acquis.d` anlegen, falls er fehlt):

   ```yaml
   filenames:
     - /var/log/proxy/*.log
   labels:
     type: nginx-proxy-manager
   ```

   Der Parser `crowdsecurity/nginx-proxy-manager-logs` im [CrowdSec Hub](https://github.com/crowdsecurity/hub) akzeptiert nur Ereignisse, deren Programmname mit `nginx-proxy-manager` beginnt, und bei Logdateien übernimmt CrowdSec diesen Namen aus dem Label `type`; `type: nginx-proxy-manager` ist also der passende Wert. Der Hub-Parser wurde geprüft; dass CrowdSec das Programm aus `type` ableitet, stammt aus der CrowdSec-Dokumentation und wurde hier nicht getestet. Werden keine Zeilen geparst (Schritt 5), vergleiche das Label mit der `filter`-Zeile des Parsers.
3. Starte den CrowdSec-Container neu.

Weitere Quellen (zum Beispiel das Unraid-Syslog, SSH-Logs aus `/var/log`) kommen als weitere Dateien in `acquis.d`. Fang mit dem Proxy an.

## 5. Prüfen, ob es funktioniert

In der Konsole des CrowdSec-Containers (Docker-Tab, Container-Symbol, **Konsole**) oder mit `docker exec crowdsec ...` im Terminal:

```bash
cscli lapi status          # "You can successfully interact with Local API"
cscli collections list     # deine Collections, Status "enabled"
cscli metrics show acquisition   # "Lines parsed" wächst nach etwas Web-Verkehr
```

Bleibt „Lines read“ bei 0, stimmt der Log-Pfad nicht oder er ist nicht eingebunden. Wächst „Lines read“, aber „Lines parsed“ bleibt 0, passt das Label `type` nicht zum Parser.

## 6. Optional: die CrowdSec Console

Ein kostenloses Konto auf [app.crowdsec.net](https://app.crowdsec.net) bringt Blocklisten-Abos der Community und eine Web-Übersicht. Lege in der Console eine „Engine“ an, kopiere den Enrol-Key und führe `cscli console enroll <key>` aus, bestätige die Engine in der Console und starte CrowdSec neu. Für CrowdSec Map nicht nötig.

### Optional: SQLite-WAL-Modus

CrowdSec warnt beim Start, dass die SQLite-Datenbank ohne WAL (Write-Ahead-Logging) läuft und die API bei Schreibvorgängen hängen kann. Zum Einschalten bearbeitest du `config/config.yaml` (auf Unraid `/mnt/user/appdata/crowdsec/config/config.yaml`) und setzt `use_wal: true` im vorhandenen Block `db_config:`:

```yaml
db_config:
  type: sqlite
  db_path: /var/lib/crowdsec/data/crowdsec.db
  use_wal: true
```

Starte danach den CrowdSec-Container neu. Mache vorher eine Kopie der Datei. WAL verringert nur Sperrkonflikte; aufwendige Abfragen (zum Beispiel sehr viele Alerts auflisten) werden dadurch nicht billiger.

## 7. CrowdSec Map verbinden

Installiere CrowdSec Map wie in [unraid-de.md](unraid-de.md) beschrieben: im selben Netzwerk (`proxynet`), `LAPI_URL=http://crowdsec:8080`, `DATA_SOURCE=lapi-alerts` und `LAPI_AUTO_SETUP` (siehe „Automatische LAPI-Einrichtung“ dort). Die Allowlist-Funktionen brauchen CrowdSec 1.6.8 oder neuer; `latest` erfüllt das.

## Sperren: Bouncer

Die Engine entscheidet nur. Wähle die Durchsetzung, die zu deinem Aufbau passt (von diesem Projekt auf Unraid nicht getestet):

- **Web Application Firewall und Sperren im Proxy:** folge [appsec-npm-de.md](appsec-npm-de.md). Sie wechselt vom Nginx Proxy Manager zu NPMplus, das Bouncer und AppSec eingebaut hat.
- **Andere Bouncer:** der [CrowdSec Hub](https://app.crowdsec.net/hub/bouncers) listet sie (Firewall, Nginx, Traefik, Cloudflare und weitere). Unraid hat keine Paketverwaltung für den Host, deshalb ist der Firewall-Bouncer für den Unraid-Host selbst hier nicht abgedeckt; praktikabel sind Bouncer, die als Container oder im Proxy laufen. Ein Bouncer braucht einen Schlüssel aus `cscli bouncers add <name>` und die CrowdSec-URL `http://crowdsec:8080`.

CrowdSec Map zeigt unter Einstellungen > Diagnose, ob Bouncer Decisions abholen, sobald der Docker-Socket wie in [unraid-de.md](unraid-de.md) eingerichtet ist.
