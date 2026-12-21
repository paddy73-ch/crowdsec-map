# Herkunft «Honeypot»

CrowdSec Map kann Treffer deines eigenen Honeypots als eigene Herkunft **Honeypot** zeigen. So lassen sie sich getrennt von normalen Angriffen filtern, einfärben und zählen.

Die Map betreibt keinen Honeypot. Betreibe ihn isoliert auf einer eigenen VM oder einem eigenen LXC (zum Beispiel Cowrie für SSH und eine statische Webseite mit Fake-Logins) mit einem CrowdSec-Agent, der an deine LAPI meldet. Nie neben der Map, nie mit Zugriff auf den Docker-Socket oder dein LAN.

## Woran ein Treffer erkannt wird

CrowdSec meldet Honeypot-Alerts und -Bans mit der Herkunft `crowdsec`. Die Map unterscheidet sie am **Szenario-Namen**: Enthält er eines der Wörter aus `HONEYPOT_SCENARIOS` (Standard `honeypot`, Gross-/Kleinschreibung egal), bekommt der Alert oder die Decision die Herkunft `honeypot`. Nenne dein eigenes Szenario entsprechend, zum Beispiel `deinname/honeypot-contact`.

Überschrieben werden nur die Herkünfte `crowdsec` und leer. Decisions von `CAPI`, `lists` oder manuelle Bans behalten ihre Herkunft.

## Was sich in der Oberfläche ändert

- **Live:** «honeypot» erscheint im Filter «Origin» und in der Spalte Origin, als violette Markierung.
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

## Ban-Benachrichtigungen

Ban-Benachrichtigungen melden nur Herkünfte aus `BAN_NOTIFY_ORIGINS` (Standard `crowdsec`). Honeypot-Bans haben jetzt die Herkunft `honeypot`. Um weiterhin Meldungen dafür zu erhalten, setze `BAN_NOTIFY_ORIGINS=crowdsec,honeypot`. Honeypot-Treffer sind häufig, du lässt sie vielleicht besser weg.

Den Köder auf Unraid statt Proxmox betreiben: [honeypot-unraid-de.md](honeypot-unraid-de.md) (zuerst den Risikoabschnitt lesen).
