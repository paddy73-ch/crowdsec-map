# Home-Assistant-Fehlanmeldungen mit CrowdSec sperren (v2, ohne SSH)

> Die ältere Variante per SSH (v1) ist in [ha-login-ban-ssh-de.md](ha-login-ban-ssh-de.md) dokumentiert.

Nach **5 falschen Logins in 5 Minuten** sperrt CrowdSec eine öffentliche IP für **24 Stunden**. LAN-Adressen werden ignoriert.

**Stand:** 08.12.2026. Getestet mit Home Assistant OS (Core 2026.12.1), CrowdSec 1.8.2 in Docker auf Unraid, Firewall-Bouncer 0.0.36 (iptables) und NginxProxyManager. Ebenfalls erfolgreich getestet mit Home Assistant in Docker (Container statt HA OS) und Zoraxy als Reverse Proxy mit Bouncer: Nach der Sperre liefert der Proxy "Forbidden".

Läuft bei Ihnen schon die ältere SSH-Variante? Siehe [Von v1 auf v2 umsteigen](#von-v1-auf-v2-umsteigen).

## So funktioniert es

Ein falsches Passwort am HA-Login antwortet mit HTTP 200. Aus den Proxy-Logs erkennt CrowdSec das nicht. HA meldet die Versuche deshalb selbst:

```text
Falsches Passwort
  -> HA-Log-Warnung (homeassistant.components.http.ban)
  -> Event system_log_event
  -> Automation in HA
  -> Python-Skript in HA (zählt pro IP)
  -> CrowdSec-API (LAPI), Port 8080
  -> Bouncer sperrt die IP
```

### Was ist anders als in v1?

| Thema | v1 | v2 | Grund |
|---|---|---|---|
| Verbindung | SSH + Skript auf dem CrowdSec-Host | Skript in HA spricht direkt mit der CrowdSec-API | HA braucht keine Docker-Rechte (praktisch Root). Läuft auch auf Unraid, wo Benutzer und Skripte nach einem Neustart weg wären. |
| Was zählt | Jeder ungültige Zugriff | Nur `/auth/login_flow/` | Die HA-App löste mit einem abgelaufenen Kamera-Link einen Fehlversuch aus. So sperrt man sich selbst aus. |
| HA-eigene IP-Sperre | Nicht erwähnt | Muss über 5 liegen | Stand bei uns auf 3. HA sperrte dauerhaft, bevor CrowdSec auf 5 zählen konnte. |
| `http:`-Block | In `configuration.yaml` | Ab HA 2026.8 in der Oberfläche | HA hat die Einstellung verschoben. |
| CrowdSec nicht erreichbar | Zähler wird trotzdem zurückgesetzt | Zähler bleibt stehen | Der nächste Fehlversuch probiert die Sperre erneut. |

## Regeln, falls eine KI das umsetzt

1. Zuerst die Platzhalter erfragen und die Voraussetzungen prüfen, nur lesend.
2. Vor jeder Änderung den Befehl zeigen und auf ein OK warten.
3. Jede bestehende Datei vor dem Ändern sichern. Vorhandene YAML-Schlüssel ergänzen, nie doppelt anlegen.
4. Passwörter nie ausgeben. **Achtung:** Auch Prozesslisten, Add-on-Details und Container-Variablen können Passwörter im Klartext enthalten.
5. Jeden Schritt prüfen, bevor es weitergeht. Weicht das System ab, sagen statt raten.
6. Die Reihenfolge einhalten: Die HA-eigene Sperre wird **erst zuletzt** gelockert.

## Platzhalter

| Platzhalter | Bedeutung | Beispiel |
|---|---|---|
| `CROWDSEC_HOST` | LAN-IP des CrowdSec-Hosts | `192.168.1.10` |
| `CONTAINER` | Name des CrowdSec-Containers | `crowdsec` |
| `HA_DOMAIN` | Externe Adresse von HA | `ha.example.com` |

## Schritt 1: Voraussetzungen prüfen

**Auf dem CrowdSec-Host:**

```bash
ss -ltn | grep ':8080'
docker exec CONTAINER cscli version
docker exec CONTAINER cscli bouncers list
```

- **Port 8080** muss von HA aus erreichbar sein, also nicht nur auf `127.0.0.1` lauschen. Läuft CrowdSec im Bridge-Netz, den Port nur an die LAN-IP binden, z. B. `192.168.1.10:8080:8080`. Nutzt CrowdSec einen anderen Port, diesen später im Skript eintragen.
- **Ein Bouncer** muss aktiv sein.
- **Firewall-Bouncer und Proxy in Docker:** In der Bouncer-Konfiguration muss unter `iptables_chains` auch `DOCKER-USER` stehen. Sonst geht Docker-Verkehr an der Sperre vorbei.
- **Cloudflare-Proxy oder Tunnel davor:** Ein Firewall-Bouncer sieht dann nur die Cloudflare-IPs. In diesem Fall braucht es einen Bouncer im Proxy oder bei Cloudflare.

**In Home Assistant:** Einstellungen → System → Netzwerk → HTTP-Server

- **Reverse-Proxy:** `X-Forwarded-For` ist aktiv, und die IP des Proxys ist als vertrauenswürdig eingetragen. Sonst sieht HA nur die Proxy-IP.
- **IP-Sperre:** aktueller Wert notieren, **noch nicht ändern**.

Vor HA 2026.8 steht das im `http:`-Block der `configuration.yaml`.

## Schritt 2: CrowdSec-Zugang für HA anlegen

Auf dem CrowdSec-Host, als root:

```bash
docker exec CONTAINER cscli machines add home-assistant --auto -f /etc/crowdsec/ha-credentials.yaml
docker cp CONTAINER:/etc/crowdsec/ha-credentials.yaml /root/ha-credentials.yaml
chmod 600 /root/ha-credentials.yaml
docker exec CONTAINER cscli machines list
```

In der Liste muss `home-assistant` stehen. **`-f` nicht weglassen**, sonst schreibt `cscli` an den Standardort der eigenen Zugangsdaten von CrowdSec.

## Schritt 3: Zugangsdaten nach HA kopieren

Im HA-Terminal (Add-on "Terminal & SSH"). Beim ersten Verbinden den Fingerprint mit dem des Hosts vergleichen:

```bash
mkdir -p /config/crowdsec
chmod 700 /config/crowdsec
scp root@CROWDSEC_HOST:/root/ha-credentials.yaml /config/crowdsec/credentials.yaml
chmod 600 /config/crowdsec/credentials.yaml
ls -l /config/crowdsec
```

Ist SSH als root gesperrt, die Datei auf einem anderen sicheren Weg übertragen. Nicht per Chat oder Mail.

**Läuft Home Assistant als Docker-Container** (nicht HA OS), gibt es das Add-on-Terminal nicht. Dann den Ordner `/config/crowdsec` direkt auf dem Host von HA anlegen (dort, wo das `/config`-Verzeichnis des Containers liegt) und die Rechte wie oben setzen. Ein Connector oder Dienst, der nur in HA läuft, darf dort oft nicht schreiben. Die Dateien dann über den Host ablegen.

**Ohne SSH auf dem CrowdSec-Host:** Die Zugangsdaten lassen sich auch direkt aus dem Container lesen und an der Zielstelle speichern, ohne `scp`. Läuft CrowdSec in einem Proxmox-Container, geht das z. B. vom Proxmox-Host aus (`CT_ID` ist die Nummer des Containers):

```bash
pct exec CT_ID -- docker exec CONTAINER cat /etc/crowdsec/ha-credentials.yaml > /pfad/zu/config/crowdsec/credentials.yaml
chmod 600 /pfad/zu/config/crowdsec/credentials.yaml
```

Die Datei enthält ein Passwort. Den Inhalt nie in den Chat oder ins Terminal-Log ausgeben, nur in die Zieldatei umleiten.

Danach die Kopien auf dem CrowdSec-Host löschen:

```bash
rm /root/ha-credentials.yaml
docker exec CONTAINER rm /etc/crowdsec/ha-credentials.yaml
```

## Schritt 4: Skript ablegen

Als `/config/crowdsec/ha_login_ban.py` speichern. **`CROWDSEC_HOST` in der Zeile `LAPI` ersetzen.**

```python
#!/usr/bin/env python3
"""Meldet Home-Assistant-Fehlanmeldungen an CrowdSec (LAPI, ohne SSH).

Aufruf: python3 ha_login_ban.py <IP>
Exit: 0 = ok, 1 = CrowdSec-Fehler, 2 = ungueltige IP
"""
import fcntl
import ipaddress
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

LAPI = "http://CROWDSEC_HOST:8080"
WINDOW_SECONDS = 300
THRESHOLD = 5
BAN_DURATION = "24h"
SCENARIO = "home-assistant-login-bruteforce"

BASE = Path(__file__).resolve().parent
CREDENTIALS = BASE / "credentials.yaml"
STATE = BASE / "attempts.json"


def credentials():
    values = {}
    for line in CREDENTIALS.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition(":")
        if sep:
            values[key.strip()] = value.strip().strip("\"'")
    return values["login"], values["password"]


def post(path, body, token=None):
    headers = {"Content-Type": "application/json", "User-Agent": "ha-login-ban/v1.0"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = urllib.request.Request(
        LAPI + path, data=json.dumps(body).encode(), headers=headers, method="POST"
    )
    with urllib.request.urlopen(request, timeout=10) as response:
        return json.load(response)


def ban(ip, hits):
    login, password = credentials()
    token = post(
        "/v1/watchers/login",
        {"machine_id": login, "password": password, "scenarios": []},
    )["token"]
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    post(
        "/v1/alerts",
        [{
            "scenario": SCENARIO,
            "scenario_hash": "",
            "scenario_version": "",
            "message": f"{hits} Home-Assistant-Fehlanmeldungen von {ip}",
            "events_count": hits,
            "events": [],
            "capacity": 0,
            "leakspeed": "0",
            "simulated": False,
            "start_at": now,
            "stop_at": now,
            "source": {"scope": "Ip", "value": ip, "ip": ip},
            "decisions": [{
                "duration": BAN_DURATION,
                "origin": "home-assistant",
                "scenario": SCENARIO,
                "scope": "Ip",
                "type": "ban",
                "value": ip,
            }],
        }],
        token,
    )


def save(handle, attempts):
    handle.seek(0)
    handle.truncate()
    json.dump(attempts, handle)
    handle.flush()


def main():
    if len(sys.argv) != 2:
        return 2

    # Testet nur den CrowdSec-Login, sperrt nichts.
    if sys.argv[1] == "--check":
        try:
            login, password = credentials()
            post("/v1/watchers/login",
                 {"machine_id": login, "password": password, "scenarios": []})
        except Exception as error:
            print(f"CrowdSec-Login fehlgeschlagen: {error!r}", file=sys.stderr)
            return 1
        print("CrowdSec-Login OK")
        return 0

    try:
        address = ipaddress.ip_address(sys.argv[1])
    except ValueError:
        return 2
    address = getattr(address, "ipv4_mapped", None) or address

    # LAN und reservierte Adressen nie sperren.
    if not address.is_global:
        return 0
    ip = str(address)

    os.umask(0o077)
    with STATE.open("a+", encoding="utf-8") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        handle.seek(0)
        try:
            attempts = json.load(handle)
        except ValueError:
            attempts = {}

        now = time.time()
        attempts = {
            key: recent
            for key, times in attempts.items()
            if (recent := [t for t in times if t >= now - WINDOW_SECONDS])
        }
        hits = attempts.setdefault(ip, [])
        hits.append(now)
        save(handle, attempts)

        if len(hits) < THRESHOLD:
            return 0

        try:
            ban(ip, len(hits))
        except Exception as error:
            # Zaehler bleibt stehen: naechster Versuch probiert es erneut.
            print(f"CrowdSec-Sperre fehlgeschlagen: {error!r}", file=sys.stderr)
            return 1

        attempts.pop(ip, None)
        save(handle, attempts)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
```

## Schritt 5: Home Assistant konfigurieren

Mit Packages: neue Datei `/config/packages/crowdsec.yaml`. Ohne Packages: in `configuration.yaml` ergänzen. Gibt es `system_log:` oder `shell_command:` schon, nur die Unterpunkte einfügen.

```yaml
system_log:
  fire_event: true

shell_command:
  crowdsec_login_test: python3 /config/crowdsec/ha_login_ban.py --check
  crowdsec_record_failed_login: python3 /config/crowdsec/ha_login_ban.py {{ ip }}
```

Falls es einen `logger:`-Block gibt: Für `homeassistant.components.http.ban` muss mindestens `warning` gelten.

Konfiguration prüfen, HA **neu starten**. Dann die Aktion `shell_command.crowdsec_login_test` in den Entwicklerwerkzeugen ausführen (in neueren Versionen "Werkzeuge"). Erwartet:

```yaml
stdout: CrowdSec-Login OK
returncode: 0
```

## Schritt 6: Automation anlegen

Neue Automation, im YAML-Modus einfügen:

```yaml
alias: "CrowdSec: externe HA-Fehlanmeldungen"
description: Meldet fehlgeschlagene HA-Logins an CrowdSec.
triggers:
  - trigger: event
    event_type: system_log_event
    event_data:
      name: homeassistant.components.http.ban
      level: WARNING
conditions:
  - condition: template
    value_template: >-
      {{ 'Login attempt or request with invalid authentication from' in trigger.event.data.message[0]
         and "Requested URL: '/auth/login_flow/" in trigger.event.data.message[0] }}
actions:
  - variables:
      ip: >-
        {{ (trigger.event.data.message[0]
            | regex_findall('\\(([0-9A-Fa-f:.]+)\\)')
            | first) | default('') }}
  - action: shell_command.crowdsec_record_failed_login
    data:
      ip: "{{ ip }}"
mode: queued
max: 20
```

## Schritt 7: Testen

**A) Echte Fehlanmeldung erkennen.** Von aussen (Handy ohne WLAN) **genau einmal** mit falschem Passwort anmelden. Im Trace der Automation muss die öffentliche IP des Handys stehen.

**B) Sperre auslösen.** In den Entwicklerwerkzeugen unter "Ereignisse" das Ereignis `system_log_event` **5× innert 5 Minuten** auslösen. `TEST_IP` durch die öffentliche IP des Handys ersetzen. **Nicht die eigene Heim-IP und keine DNS-Server verwenden**, die IP wird wirklich gesperrt:

```yaml
name: homeassistant.components.http.ban
level: WARNING
message:
  - "Login attempt or request with invalid authentication from test (TEST_IP). Requested URL: '/auth/login_flow/test'. (Test)"
```

Auf dem CrowdSec-Host prüfen und wieder entsperren:

```bash
docker exec CONTAINER cscli decisions list --ip TEST_IP
docker exec CONTAINER cscli decisions delete --ip TEST_IP
```

**C) Wirkt der Bouncer?** Während der Sperre darf `https://HA_DOMAIN` am Handy im Inkognito-Tab nicht laden. Der Inkognito-Tab ist wichtig, damit keine gespeicherte Sitzung oder Cache-Seite das Ergebnis verfälscht. Je nach Proxy zeigt die Sperre "Forbidden" (z. B. Zoraxy) oder eine leere Seite.

Lädt die Seite trotzdem, zuerst im Proxy-Log nachsehen, mit welcher IP das Handy ankommt. Mobilfunkanbieter wechseln die IP teils laufend. Dann für 3 Minuten den kleinen Bereich sperren, aus dem das Handy kommt (Beispiel anpassen). Das hebt sich von selbst auf:

```bash
docker exec CONTAINER cscli decisions add --range 203.0.113.128/27 --duration 3m --reason test
```

## Schritt 8: HA-eigene Sperre anpassen

Erst wenn Schritt 7 funktioniert: Einstellungen → System → Netzwerk → HTTP-Server → IP-Sperre → **Anmeldeversuche bis Sperre: 10**.

Beim Speichern startet HA neu. Danach die Änderung **innert weniger Minuten bestätigen**, sonst macht HA sie rückgängig.

Die IP-Sperre eingeschaltet lassen: Sie ist das zweite Netz, falls CrowdSec ausfällt. Sie sperrt dauerhaft. Zum Aufheben den Eintrag in `/config/ip_bans.yaml` löschen und HA neu starten.

## Von v1 auf v2 umsteigen

Läuft schon die [SSH-Variante (v1)](ha-login-ban-ssh-de.md), diese Reihenfolge einhalten, damit es nie eine Lücke ohne Schutz gibt:

1. v2 komplett einrichten und testen (Schritte 1 bis 7). In Schritt 5 und 6 darauf achten, dass `shell_command.crowdsec_record_failed_login` und die Automation **nicht doppelt** vorkommen: Die v1-Einträge mit gleichem Namen ersetzen, nicht ergänzen.
2. Erst wenn der Test bestanden ist, v1 aufräumen.

**In Home Assistant:**

- Den alten SSH-Schlüssel löschen: `rm -r /config/ssh` (nur, wenn dort nichts anderes liegt, sonst nur `ha_crowdsec_ed25519*` und den `known_hosts`-Eintrag des CrowdSec-Hosts).
- Die alte `shell_command`-Definition mit dem `ssh`-Aufruf entfernen bzw. durch die v2-Version ersetzen.
- Die alte Automation löschen, falls die v2-Automation daneben besteht.

**Auf dem CrowdSec-Host:**

```bash
rm /usr/local/sbin/ha-crowdsec-ban
rm -r /var/lib/ha-crowdsec-login-ban
userdel -r ha-crowdsec
```

- Die Gruppenzugehörigkeit `docker` verschwindet mit dem Benutzer.
- Wird SSH auf dem Host sonst nicht gebraucht, den Dienst wieder abschalten (`systemctl disable --now ssh`). Prüfen, dass nichts anderes darauf angewiesen ist, z. B. Backups oder andere Automationen.

## Betrieb

| Aufgabe | Befehl oder Ort |
|---|---|
| Sperren anzeigen | `docker exec CONTAINER cscli decisions list` |
| IP entsperren | `docker exec CONTAINER cscli decisions delete --ip IP` |
| Verbindung testen | HA-Aktion `shell_command.crowdsec_login_test` |
| Grenzwerte ändern | `THRESHOLD`, `WINDOW_SECONDS`, `BAN_DURATION` im Skript (kein Neustart nötig) |

## Fehlersuche

Der Trace der Automation zeigt auch dann "finished", wenn das Skript scheitert. Immer ins HA-Log schauen.

| Symptom | Ursache |
|---|---|
| `returncode: 1`, "Connection refused" oder Timeout | Port 8080 von HA aus nicht erreichbar |
| `returncode: 1`, "HTTP Error 401" oder "403" | Zugangsdaten falsch oder Machine `home-assistant` gelöscht |
| `returncode: 1`, "FileNotFoundError" | `credentials.yaml` fehlt neben dem Skript |
| `returncode: 2` | Keine gültige IP übergeben |
| Automation löst nie aus | `fire_event: true` fehlt, HA nicht neu gestartet oder Log-Level zu streng |
| Alles `0`, keine Sperre | Private IP, oder weniger als 5 Versuche in 5 Minuten |
| Nach wenigen Versuchen "403 Forbidden" von HA | HA-eigene Sperre greift zuerst (Schritt 8) |
| Im Trace steht die Proxy-IP | Reverse-Proxy-Einstellung in HA (Schritt 1) |
| Gesperrt, aber die Seite lädt | Andere Handy-IP, `DOCKER-USER` fehlt oder Cloudflare davor |

## Sicherheit und Grenzen

- **Port 8080 nie ins Internet freigeben.** Die Verbindung ist unverschlüsselt und nur fürs LAN gedacht.
- `credentials.yaml` landet auch in HA-Backups. Wer sie hat, kann CrowdSec-Sperren setzen und löschen, aber nicht auf Docker oder den Host zugreifen.
- Gezählt wird **pro IP**. Wer laufend die IP wechselt, wird spät oder gar nicht gesperrt. Darum zusätzlich starke Passwörter und Zwei-Faktor-Anmeldung in HA nutzen.
- Teilen sich mehrere Personen eine IP (Mobilfunk, Firma), sperrt man alle gleichzeitig.
- Nicht getestet: IPv6, CrowdSec ohne Docker, CrowdSec-Allowlists, andere Bouncer.

## Rückgängig machen

**Zuerst** die Anmeldeversuche in HA wieder auf den alten Wert aus Schritt 1 stellen. Danach:

1. Automation löschen.
2. `/config/packages/crowdsec.yaml` (bzw. die Einträge in `configuration.yaml`) entfernen, HA neu starten.
3. Im HA-Terminal: `rm -r /config/crowdsec`
4. Auf dem CrowdSec-Host: `docker exec CONTAINER cscli machines delete home-assistant`

## Vorlage für die eigene Doku

Beim Einrichten ausfüllen, **ohne Passwörter**:

| Punkt | Wert |
|---|---|
| Eingerichtet am | |
| HA-Version / CrowdSec-Version | |
| CrowdSec-Host und Port | |
| Containername | |
| Bouncer (Typ, Version) | |
| Reverse Proxy (Typ, IP) | |
| HA-Sperre vorher / nachher | |
| Abweichungen von dieser Anleitung | |

- [ ] Schritt 1: Voraussetzungen geprüft
- [ ] Schritt 2: Machine `home-assistant` angelegt
- [ ] Schritt 3: Zugangsdaten in HA, Rechte 600, Kopien gelöscht
- [ ] Schritt 4: Skript abgelegt, `LAPI` angepasst
- [ ] Schritt 5: Login-Test meldet "CrowdSec-Login OK"
- [ ] Schritt 6: Automation aktiv
- [ ] Schritt 7: A, B und C bestanden, Test-IP entsperrt
- [ ] Schritt 8: HA-Sperre auf 10, bestätigt
