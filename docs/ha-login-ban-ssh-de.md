# Home-Assistant-Fehlanmeldungen mit CrowdSec sperren (v1, per SSH)

> **Ältere Variante (v1).** Für neue Einrichtungen empfehlen wir die [Anleitung v2 ohne SSH](ha-login-ban-de.md). Die Unterschiede und Gründe stehen dort in der Tabelle "Was ist anders als in v1?". Diese v1-Anleitung bleibt dokumentiert für Setups, die bereits per SSH laufen oder bei denen HA die CrowdSec-API (Port 8080) nicht erreichen kann.
> **Bekannte Schwächen von v1:** Der SSH-Benutzer braucht Docker-Rechte (praktisch Root), die Lösung überlebt auf Unraid keinen Neustart, jeder ungültige Zugriff zählt (auch abgelaufene App-Links), und die HA-eigene IP-Sperre wird nicht erwähnt. Fällt SSH aus, wird nichts mehr gesperrt.

## Auftrag an die KI

Du installierst diese Lösung auf meinem System. Regeln:

1. Frage mich zuerst nach den Werten aus der Tabelle unten und prüfe die Voraussetzungen.
2. Zeige mir vor jeder Änderung den Befehl und warte auf mein OK.
3. Sichere jede Datei, bevor du sie änderst. Ergänze bestehende YAML-Schlüssel, statt sie doppelt anzulegen.
4. Gib private Schlüssel und Passwörter nie aus.
5. Prüfe jeden Schritt, bevor du weitermachst. Weicht mein System ab, sag es, statt zu raten.

## Wozu

Ein falsches Passwort am HA-Login antwortet mit HTTP 200. CrowdSec erkennt das aus den Proxy-Logs deshalb nicht. Diese Lösung meldet jede Fehlanmeldung direkt an CrowdSec:

HA-Log-Warnung → Automation → `shell_command` (SSH) → Skript auf dem CrowdSec-Host → `cscli decisions add`

Nach **5 Fehlversuchen in 5 Minuten** wird eine öffentliche IP für **24 Stunden** gesperrt. LAN-Adressen werden ignoriert.

## Voraussetzungen

- Home Assistant mit Zugriff auf `/config` (z. B. Add-on "Terminal & SSH").
- CrowdSec als Docker-Container auf einem Linux-Host mit SSH-Server und Python 3.
- Ein Bouncer, der CrowdSec-Entscheidungen vor HA durchsetzt (Reverse Proxy oder Firewall).
- Hinter einem Reverse Proxy muss HA die echte Client-IP sehen (Schritt 3).

| Platzhalter | Bedeutung | Beispiel |
|---|---|---|
| `CROWDSEC_HOST` | IP des CrowdSec-Hosts im LAN | `192.168.1.10` |
| `PROXY_IP` | IP des Reverse Proxys, wie HA sie sieht | `192.168.1.10` |
| `CONTAINER` | Name des CrowdSec-Containers | `crowdsec` |

Läuft CrowdSec ohne Docker, muss der `docker exec`-Aufruf im Skript angepasst werden. Dann braucht der Benutzer eine eng begrenzte `sudo`-Regel statt der Docker-Gruppe.

## Schritt 1: SSH-Schlüssel in Home Assistant

```bash
mkdir -p /config/ssh && chmod 700 /config/ssh
ssh-keygen -t ed25519 -N "" -C ha-crowdsec -f /config/ssh/ha_crowdsec_ed25519
cat /config/ssh/ha_crowdsec_ed25519.pub
```

## Schritt 2: CrowdSec-Host einrichten (als root)

Benutzer und Statusordner anlegen:

```bash
useradd --system --create-home --shell /bin/sh ha-crowdsec
usermod -aG docker ha-crowdsec
install -d -m 700 -o ha-crowdsec -g ha-crowdsec /var/lib/ha-crowdsec-login-ban /home/ha-crowdsec/.ssh
```

Skript als `/usr/local/sbin/ha-crowdsec-ban` speichern (Containername anpassen, falls er nicht `crowdsec` heisst):

```python
#!/usr/bin/env python3
"""Record public Home Assistant login failures and ban repeated offenders."""

from __future__ import annotations

import fcntl
import ipaddress
import json
import subprocess
import sys
import time
from pathlib import Path

WINDOW_SECONDS = 300
THRESHOLD = 5
BAN_DURATION = "24h"
STATE_PATH = Path("/var/lib/ha-crowdsec-login-ban/attempts.json")


def main() -> int:
    if len(sys.argv) != 2:
        return 2

    try:
        address = ipaddress.ip_address(sys.argv[1])
    except ValueError:
        return 2

    # LAN, loopback, link-local, documentation and reserved ranges must never
    # produce a proxy-wide CrowdSec ban.
    if not address.is_global:
        return 0

    STATE_PATH.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with STATE_PATH.open("a+", encoding="utf-8") as state_file:
        fcntl.flock(state_file, fcntl.LOCK_EX)
        state_file.seek(0)
        try:
            attempts = json.load(state_file)
        except (json.JSONDecodeError, ValueError):
            attempts = {}

        now = time.time()
        cutoff = now - WINDOW_SECONDS
        attempts = {
            ip: [timestamp for timestamp in timestamps if timestamp >= cutoff]
            for ip, timestamps in attempts.items()
        }
        hits = attempts.setdefault(str(address), [])
        hits.append(now)

        state_file.seek(0)
        state_file.truncate()
        json.dump(attempts, state_file)
        state_file.flush()

        if len(hits) < THRESHOLD:
            return 0

        # Reset the local window before adding the ban, preventing repeated
        # decisions for every subsequent failed request.
        attempts.pop(str(address), None)
        state_file.seek(0)
        state_file.truncate()
        json.dump(attempts, state_file)
        state_file.flush()

    result = subprocess.run(
        [
            "/usr/bin/docker",
            "exec",
            "crowdsec",
            "cscli",
            "decisions",
            "add",
            "--ip",
            str(address),
            "--duration",
            BAN_DURATION,
            "--reason",
            "home-assistant-login-bruteforce",
        ],
        check=False,
    )
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
```

```bash
chown root:root /usr/local/sbin/ha-crowdsec-ban
chmod 755 /usr/local/sbin/ha-crowdsec-ban
```

`/home/ha-crowdsec/.ssh/authorized_keys` anlegen, **eine einzige Zeile**. `AAAA...` durch den öffentlichen Schlüssel aus Schritt 1 ersetzen:

```text
command="/usr/local/sbin/ha-crowdsec-ban \"$SSH_ORIGINAL_COMMAND\"",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty,no-user-rc ssh-ed25519 AAAA... ha-crowdsec
```

```bash
chown ha-crowdsec:ha-crowdsec /home/ha-crowdsec/.ssh/authorized_keys
chmod 600 /home/ha-crowdsec/.ssh/authorized_keys
```

SSH dauerhaft aktivieren (Debian/Ubuntu; bei Socket-Aktivierung `ssh.socket`):

```bash
systemctl enable --now ssh
```

**Sicherheit:** Die Docker-Gruppe ist praktisch Root-Zugriff. Die `command=`-Zeile beschränkt den Schlüssel auf dieses eine Skript, sie darf nie fehlen. SSH nur im LAN erreichbar machen.

## Schritt 3: Home Assistant konfigurieren

Host-Schlüssel hinterlegen (in HA):

```bash
ssh-keyscan -t ed25519 CROWDSEC_HOST > /config/ssh/known_hosts
ssh-keygen -lf /config/ssh/known_hosts
```

Den Fingerprint mit dem auf dem CrowdSec-Host vergleichen:

```bash
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

In `configuration.yaml`:

```yaml
http:
  use_x_forwarded_for: true
  trusted_proxies:
    - PROXY_IP

system_log:
  fire_event: true
```

Das `shell_command` (in `configuration.yaml`):

```yaml
shell_command:
  crowdsec_record_failed_login: >-
    /usr/bin/ssh -i /config/ssh/ha_crowdsec_ed25519 -o BatchMode=yes
    -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/config/ssh/known_hosts
    ha-crowdsec@CROWDSEC_HOST {{ ip }}
```

Konfiguration prüfen und Home Assistant **neu starten**.

## Schritt 4: Automation anlegen

Neue Automation, im YAML-Modus einfügen:

```yaml
alias: "CrowdSec: externe HA-Fehlanmeldungen"
description: Meldet fehlgeschlagene Logins an den CrowdSec-Helfer.
triggers:
  - trigger: event
    event_type: system_log_event
conditions:
  - condition: template
    value_template: >-
      {{ trigger.event.data.level == 'WARNING'
         and trigger.event.data.name == 'homeassistant.components.http.ban'
         and 'Login attempt or request with invalid authentication from'
           in trigger.event.data.message[0] }}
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

## Schritt 5: Testen

1. **SSH-Strecke:** In den Entwicklerwerkzeugen die Aktion `shell_command.crowdsec_record_failed_login` mit `ip: 192.168.0.1` ausführen. Erwartet: `returncode: 0`. Eine LAN-IP wird nicht gesperrt.
2. **Echte Sperre:** Von aussen (z. B. Handy ohne WLAN) 5× innert 5 Minuten falsch anmelden. Achtung: Diese IP ist danach 24 Stunden gesperrt.
3. Auf dem CrowdSec-Host prüfen:

```bash
docker exec CONTAINER cscli decisions list
```

Wieder entsperren (`DEINE_TEST_IP` ersetzen):

```bash
docker exec CONTAINER cscli decisions delete --ip DEINE_TEST_IP
```

## Wenn nicht gesperrt wird

Die Automation zeigt in den Traces auch dann "finished", wenn der SSH-Aufruf scheitert. Immer ins HA-Log schauen.

| Symptom | Ursache und Prüfung |
|---|---|
| `return code: 255` | SSH scheitert: Läuft der Dienst (`systemctl is-active ssh ssh.socket`)? Stimmen Schlüssel und `known_hosts`? |
| `return code: 1` | Skriptfehler: Rechte auf `/var/lib/ha-crowdsec-login-ban`, Docker-Gruppe, Containername. Bei Allowlist-IPs lehnt `cscli` die Sperre ab. |
| `return code: 2` | Keine gültige IP übergeben. |
| Alles `0`, keine Sperre | IP ist privat, weniger als 5 Versuche in 5 Minuten, oder IP auf Allowlist (`cscli allowlists check <IP>`). |
| Falsche IP gemeldet | `trusted_proxies` / `X-Forwarded-For` prüfen. |
| Gesperrt, aber Zugriff geht noch | Bouncer prüfen (`cscli bouncers list`). |
