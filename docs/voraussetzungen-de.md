# Voraussetzungen (Deutsch)

| Was | Wofür | Details |
| --- | --- | --- |
| Docker mit Compose (oder Unraid) | Immer | Das Image `ghcr.io/paddy73-ch/crowdsec-map:latest` enthält alles Weitere. Port `8088` (über `PORT` bzw. Port-Zuordnung änderbar), persistentes Volume unter `/app/data` für History, Protection und Caches |
| Laufendes CrowdSec mit erreichbarer LAPI | Echte Daten | Standard `http://crowdsec:8080` (`LAPI_URL`). Der Map-Container muss sie über das Docker-Netzwerk oder die Host-IP erreichen. Ohne LAPI zeigt die Map Beispieldaten |
| Watcher-(Machine-)Login: `LAPI_LOGIN` + `LAPI_PASSWORD` | Alerts, History, «Delete decision» ohne Socket | Anlegen mit `cscli machines add crowdsec-map --auto` oder `scripts/autosetup-crowdsec-map.sh` |
| Bouncer-Key: `LAPI_API_KEY` | Decisions-Ansicht | Anlegen mit `cscli bouncers add crowdsec-map` |
| `CROWDSEC_CONTAINER` + Docker-Socket (`/var/run/docker.sock`) | `cscli`-Fallback, Whitelists-Ansicht, «Allowlist IP», Log-Erkennung | Optional. Der Socket gibt der App praktisch Root-Rechte auf dem Host. Beides setzen oder beides leer lassen |
| CrowdSec 1.6.8 oder neuer | Whitelists-Ansicht, «Allowlist IP» | Allowlists gibt es in älteren Versionen nicht |
| Zugriffs-Logs schreibgeschützt eingebunden + `PROTECTION_LOG_PATHS` | Protection-Ansicht | Zoraxy oder Nginx Proxy Manager, siehe README |
| `ACTIONS_ENABLED=true` | Buttons «Delete decision» und «Allowlist IP» | Die App hat kein Login: nur im vertrauenswürdigen LAN oder hinter einer Authentifizierung aktivieren |
| `TRUST_PROXY=true` (Standard) | Hinter einem Reverse Proxy | Nutzt `X-Forwarded-For` für Besucher-IPs. Ohne Authentifizierung nicht ins Internet freigeben |
| `CTI_API_KEY` | CrowdSec-CTI-Reputation | Optional |

Minimum für ein Dashboard mit eigenen Daten: erreichbare LAPI plus Watcher-Login (und der Bouncer-Key für die Decisions-Ansicht). Alles andere ist optional. Das Setup-Skript `scripts/autosetup-crowdsec-map.sh` legt beide Zugangsdaten an; für Unraid siehe [unraid-de.md](unraid-de.md).
