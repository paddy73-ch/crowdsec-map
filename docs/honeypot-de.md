# Herkunft «Honeypot»

CrowdSec Map kann Treffer deines eigenen Honeypots als eigene Herkunft **Honeypot** zeigen. So lassen sie sich getrennt von normalen Angriffen filtern, einfärben und zählen.

Die Map betreibt keinen Honeypot. Betreibe ihn isoliert auf einer eigenen VM oder einem eigenen LXC (zum Beispiel Cowrie für SSH und eine statische Webseite mit Fake-Logins) mit einem CrowdSec-Agent, der an deine LAPI meldet. Nie neben der Map, nie mit Zugriff auf den Docker-Socket oder dein LAN.

## Woran ein Treffer erkannt wird

CrowdSec meldet Honeypot-Alerts und -Bans mit der Herkunft `crowdsec`. Die Map unterscheidet sie am **Szenario-Namen**: Enthält er eines der Wörter aus `HONEYPOT_SCENARIOS` (Standard `honeypot`, Gross-/Kleinschreibung egal), bekommt der Alert oder die Decision die Herkunft `honeypot`. Nenne dein eigenes Szenario entsprechend, zum Beispiel `deinname/honeypot-contact`.

Überschrieben werden nur die Herkünfte `crowdsec` und leer. Decisions von `CAPI`, `lists` oder manuelle Bans behalten ihre Herkunft.

## Was sich in der Oberfläche ändert

- **Live:** «honeypot» erscheint im Filter «Origin» und in der Spalte Origin, als violette Markierung.
- **Live, Karte:** Honeypot-Kugeln, Bögen und Signale sind immer violett, egal wie alt der Treffer ist (die Alters-Legende zeigt einen violetten Eintrag «honeypot»).
- **Live, Filter «Show honeypot»** (neben Origin, nur sichtbar, wenn es Honeypot-Treffer gibt, wird im Browser gespeichert): *All* zeigt alles. *List only* zeigt sie in Tabelle, Kacheln und Grafik, zeichnet aber keine Kugeln auf der Karte. *Map only* blendet Honeypot-Treffer in Tabelle, Kacheln, Ranglisten und Aktivitätsgrafik aus, lässt aber die violetten Kugeln auf der Karte. *None* blendet sie überall aus, auch auf der Karte. Der Tab Honeypot bleibt unberührt.
- **Honeypot-Tab, Export:** Der Knopf **Export** neben dem Aktualisieren-Knopf lädt **alle** Sitzungen des gewählten Zeitraums (1, 7, 30 oder 90 Tage) als JSON-Datei herunter, mit allen Logins und Befehlen der Angreifer. Die Tabelle im Tab zeigt nur die neuesten Sitzungen; der Export ist nicht begrenzt. Die Datei enthält nur Eingaben der Angreifer, als reiner Text.
- **Decisions:** eine Kachel «Honeypot» neben CrowdSec, CAPI und Lists. Ein Klick zeigt nur Honeypot-Bans.
- **Verlauf, MCP und Prometheus:** Der Wert `honeypot` wird wie jede andere Herkunft verwendet (zum Beispiel `crowdsec_map_active_bans_by_origin{origin="honeypot"}`).

## Einstellung

| Variable | Standard | Bedeutung |
|---|---|---|
| `HONEYPOT_SCENARIOS` | `honeypot` | Kommaseparierte Wörter; ein Szenario, dessen Name eines davon enthält, bekommt die Herkunft `honeypot`. Leer schaltet die Funktion ab. Beispiel: `honeypot,cowrie` |
| `HONEYPOT_MACHINE` | leer | Name oder IP-Adresse des CrowdSec-Agents des Honeypots an der LAPI (`cscli machines list`), mehrere kommasepariert. Damit erscheint in Einstellungen > Diagnose der Check «Honeypot agent reporting». Leer: kein Check |
| `HONEYPOT_STALE_MINUTES` | `30` | Der Check warnt, wenn der Agent länger als so viele Minuten nicht bei der LAPI war |

## Diagnose-Check

Mit gesetztem `HONEYPOT_MACHINE` zeigt Einstellungen > Diagnose den Check «Honeypot agent reporting». Er liest `cscli machines list` (braucht `CROWDSEC_CONTAINER` und den Docker-Socket) und warnt, wenn der Agent nicht registriert, nicht validiert, noch nie bei der LAPI war oder länger als `HONEYPOT_STALE_MINUTES` still ist. Es zählt der jüngere Wert aus Heartbeat und letztem Alert-Push.

## Honeypot-Sitzungen (Passwörter und Befehle)

Der Tab **Honeypot** zeigt, was Angreifer in einen Cowrie-Köder getippt haben: Top-Passwörter, -Benutzernamen und -Befehle, SSH-Clients und die letzten Sitzungen (IP, Land, Logins, Befehle, Dauer). Ein Klick auf eine Sitzung zeigt ihre Logins und Befehle.

Die Map liest das JSON-Log von Cowrie (`cowrie.json`, auch rotierte Kopien wie `cowrie.json.1` oder das datierte `cowrie.json.2026-12-21`; komprimierte `.gz`-Dateien werden übersprungen) und speichert die Ereignisse in einer eigenen SQLite-Datenbank, `data/honeypot.sqlite`. So bleiben Passwörter und Befehle nach der Log-Rotation erhalten. Aufbewahrung: 90 Tage. Ohne `HONEYPOT_LOG_DIR` ist die Funktion aus.

1. Der Cowrie-Log-Ordner muss im Map-Container lesbar sein, **nur lesend**. Der Köder braucht dafür keinen Netzwerkzugang zur Map: Läuft der Honeypot in einem Proxmox-LXC, hängst du den Ordner vom Proxmox-Host per Bind-Mount in den Container der Map (`pct set <Map-CTID> -mp0 /Pfad/auf/dem/Host,mp=/honeypot-logs,ro=1`) und von dort in den Map-Container (`/honeypot-logs:/honeypot-logs:ro`). Öffne dafür nicht die Firewall des Köders.
2. Setze `HONEYPOT_LOG_DIR=/honeypot-logs`. Die Dateien müssen für den Benutzer des Map-Containers lesbar sein (uid 1000, ausser bei `RUN_AS_ROOT=true`).
3. Öffne den Tab Honeypot. Ist der Ordner nicht lesbar, zeigt der Tab eine Warnung.

Alles in diesen Logs haben Angreifer getippt. Die Map zeigt es als reinen Text, kürzt jeden Wert auf 300 Zeichen und führt nichts aus und lädt nichts herunter (Download-URLs werden nur aufgelistet).

| Variable | Standard | Bedeutung |
|---|---|---|
| `HONEYPOT_LOG_DIR` | leer (aus) | Ordner mit `cowrie.json` |
| `HONEYPOT_DATABASE_FILE` | `data/honeypot.sqlite` | SQLite-Datei für die Sitzungen |
| `HONEYPOT_RETENTION_DAYS` | `90` | Wie lange Ereignisse bleiben |

API: `GET /api/honeypot?days=7&limit=50`.

## Ban-Benachrichtigungen

Ban-Benachrichtigungen melden nur Herkünfte aus `BAN_NOTIFY_ORIGINS` (Standard `crowdsec`). Honeypot-Bans haben jetzt die Herkunft `honeypot`. Um weiterhin Meldungen dafür zu erhalten, setze `BAN_NOTIFY_ORIGINS=crowdsec,honeypot`. Honeypot-Treffer sind häufig, du lässt sie vielleicht besser weg.

Den Köder auf Unraid statt Proxmox betreiben: [honeypot-unraid-de.md](honeypot-unraid-de.md) (zuerst den Risikoabschnitt lesen).
