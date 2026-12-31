# Herkunft «Honeypot»

CrowdSec Map kann Treffer deines eigenen Honeypots als eigene Herkunft **Honeypot** zeigen. So lassen sie sich getrennt von normalen Angriffen filtern, einfärben und zählen.

Die Map betreibt keinen Honeypot. Betreibe ihn isoliert auf einer eigenen VM oder einem eigenen LXC (zum Beispiel Cowrie für SSH und eine statische Webseite mit Fake-Logins) mit einem CrowdSec-Agent, der an deine LAPI meldet. Nie neben der Map, nie mit Zugriff auf den Docker-Socket oder dein LAN.

## Den Honeypot mit Firewall-Regeln schützen

Ein Honeypot soll geknackt werden, rechne also damit. Die Firewall-Regeln entscheiden, was ein übernommener Honeypot als Nächstes tun kann. Richte sie ein **bevor** du am Router einen Port weiterleitest, und teste sie (siehe unten). Die Faustregel: nur die Köder-Ports hinein, nur den Weg zur LAPI hinaus, alles andere in beide Richtungen sperren.

| Richtung | Erlaubt | Warum |
|---|---|---|
| Ein | TCP 22, 23, 8080, 8888 (die Köder-Ports, die du nutzt) | der Köder |
| Ein | dein Verwaltungszugang, nur während der Einrichtung | danach entfernen |
| Aus | TCP `<LAPI-IP>:8080` | der Agent meldet seine Alerts |
| Aus | sonst nichts | kein Internet, kein DNS, kein LAN, keine anderen Geräte |

Antworten auf erlaubte Verbindungen kommen automatisch durch (Connection-Tracking). Für Updates öffnest du den Ausgang kurz und bewusst (oder erlaubst gezielt einen Paket-Cache), schliesst ihn danach wieder und wiederholst den Test.

**Wo die Firewall sitzen muss:** wenn möglich ausserhalb des Gastes. Eine Firewall im Honeypot kann abschalten, wer ihn übernimmt. Eine Firewall auf dem Hypervisor nicht.

### Proxmox (empfohlen)

Schalte die Firewall für den Gast ein (Datacenter, Node und Gast, dazu «Firewall» am Netzwerkgerät des Gastes) und gib dem Gast eine eigene Regeldatei `/etc/pve/firewall/<VMID>.fw`:

```ini
[OPTIONS]
enable: 1
policy_in: DROP
policy_out: DROP

[RULES]
IN ACCEPT -p tcp -dport 22
IN ACCEPT -p tcp -dport 23
IN ACCEPT -p tcp -dport 8080
IN ACCEPT -p tcp -dport 8888
OUT ACCEPT -dest 192.168.1.10 -p tcp -dport 8080   # deine LAPI, anpassen
```

Lies die Proxmox-Firewall-Dokumentation, bevor du die Datacenter-Firewall zum ersten Mal einschaltest: Ihre Standardregeln bestimmen, was den Proxmox-Host selbst noch erreicht. Stelle sicher, dass dein eigener Zugang offen bleibt.

### Zweite Schicht: den Honeypot auf dem Host und den anderen Gästen sperren

Die Regeln oben sitzen in der Firewall des Honeypots selbst. Fehlt diese Regeldatei, ist die Gast-Firewall ausgeschaltet oder stimmt ein Schalter nicht, hält den Honeypot nichts mehr auf. Baue deshalb eine zweite Schicht: Der Proxmox-Host und jeder andere Gast verwerfen ebenfalls alles, was von der Adresse des Honeypots kommt. Dafür braucht der Honeypot eine **feste IP-Adresse**.

Auf dem Host (`/etc/pve/nodes/<Nodename>/host.fw`) verwirfst du, was vom Honeypot kommt (`192.168.1.50` ist ein Beispiel):

```ini
[RULES]
IN DROP -source 192.168.1.50
```

**Das allein reicht auf dem Host nicht.** Proxmox hat eingebaute Regeln, die dem IP-Set `management` den Zugriff auf den Host erlauben (SSH 22, SPICE 3128, VNC 5900-5999, Web-Oberfläche 8006) und die vor deinen Regeln greifen. Ohne eigene Definition ist dieses Set das ganze lokale Netz. Der Honeypot sitzt in diesem Netz und erreicht deshalb Port 22 und 8006 trotz `IN DROP`. Beobachtet wurde das mit der nftables-basierten Firewall (`proxmox-firewall`); die ältere iptables-basierte ordnet die Regeln eventuell anders. Prüfe das in der [Proxmox-Firewall-Dokumentation](https://pve.proxmox.com/pve-docs/chapter-pve-firewall.html) für die Variante, die du einsetzt. Die Lösung: Definiere das Set `management` selbst in `/etc/pve/firewall/cluster.fw`, mit deinem LAN, aber ohne den Honeypot (ein `!` vor einem Eintrag schliesst die Adresse aus):

```ini
[IPSET management]
192.168.1.0/24
!192.168.1.50
```

**Nicht verifiziert:** Dieser Aufbau folgt der Proxmox-Dokumentation, wurde aber auf einem laufenden System nicht bestätigt. Proxmox fügt dem Set `management` ausserdem das lokale Cluster-Netz automatisch hinzu; ob der Eintrag mit `!` den Honeypot herausnimmt, belegt erst der Test unten, bevor du dich darauf verlässt. Behalte deine eigene Verwaltungsadresse im Set, sonst sperrst du dich aus der Web-Oberfläche aus.

Das Standard-IP-Set `blacklist` in `cluster.fw` passt hier nicht: Es sperrt eine Adresse auf allen Host- und Gast-Firewalls und würde den Honeypot auch von CrowdSec und vom Paketcache trennen.

Auf jedem anderen Gast (`/etc/pve/firewall/<VMID>.fw`) machst du dasselbe, mit eingeschalteter Gast-Firewall. Wo ein Gast vom Honeypot erreichbar bleiben muss, setzt du die Ausnahme **vor** die Drop-Regel, denn die Regeln werden der Reihe nach abgearbeitet:

```ini
[OPTIONS]
enable: 1

[RULES]
# der Gast mit der LAPI: hier meldet der Agent
IN ACCEPT -source 192.168.1.50 -p tcp -dport 8080
# Paket-Cache, falls du einen nutzt (3142 ist der Standard von apt-cacher-ng)
# IN ACCEPT -source 192.168.1.50 -p tcp -dport 3142
IN DROP -source 192.168.1.50
```

Ohne die LAPI-Ausnahme meldet der Agent nichts mehr. Gäste ohne Ausnahme bekommen nur die Zeile `IN DROP`. Denke auch an den Firewall-Schalter am Netzwerkgerät jedes Gastes. Die genaue Syntax steht in der [Proxmox-Firewall-Dokumentation](https://pve.proxmox.com/pve-docs/chapter-pve-firewall.html). Ich habe diese Zeilen nicht auf einem laufenden System ausprobiert.

### Unraid und andere Hosts

Unraid hat keine Firewall pro Gast. Nimm `nftables` in einer VM und `iptables`-Regeln auf dem Host, wie in [honeypot-unraid-de.md](honeypot-unraid-de.md) beschrieben. Andere Hypervisoren oder ein Router mit VLAN-Unterstützung funktionieren gleich: alles vom Honeypot sperren ausser der LAPI.

### Regeln testen

Aus dem Honeypot heraus muss jeder dieser Aufrufe scheitern, ausser dem zur LAPI:

```bash
curl -m 3 https://example.com        # muss scheitern (kein Internet)
ping -c1 -W2 <anderes-LAN-Geraet>    # muss scheitern (kein LAN)
curl -m 3 https://<Proxmox-Host>:8006   # muss scheitern (keine Web-Oberfläche des Hypervisors)
curl -m 3 http://<andere-Gast-IP>        # muss scheitern (keine anderen Gäste)
curl -m 3 http://<LAPI-IP>:8080/health   # muss antworten
```

Von einem anderen Gerät im LAN müssen die vier Köder-Ports antworten und jeder andere Port nicht. Wiederhole den Test nach jedem Neustart, Update und jeder Änderung der Regeln.

Ohne VLANs hängt der Honeypot weiter im selben Layer-2-Netz wie dein LAN: IP-Verkehr ist gesperrt, Broadcasts bleiben sichtbar. Ein managed Switch mit VLAN ist die stärkere Lösung.

### Die zweite Schicht testen

Die eigenen Ausgangsregeln des Honeypots verdecken eine Lücke in der zweiten Schicht: Solange sie alles sperren, werden die anderen Regeln nie geprüft. Öffne sie deshalb **kurz** für je ein Kontrollziel. Füge in der Regeldatei des Honeypots zum Beispiel `OUT ACCEPT -dest <Proxmox-Host-IP> -p tcp -dport 22` ein, wende sie an und führe aus:

```bash
nc -zv -w3 <Proxmox-Host-IP> 22     # muss scheitern (Drop auf dem Host)
nc -zv -w3 <Proxmox-Host-IP> 8006   # muss scheitern
nc -zv -w3 <andere-Gast-IP> <Port>  # muss scheitern (ein Port, der auf diesem Gast offen ist)
```

Nimm einen Port, der auf dem Ziel wirklich offen ist, damit ein Fehlschlag heisst, die Regel hat blockiert, und nicht, dass nichts lauscht. Teste dasselbe zuerst von einem normalen LAN-Gerät: Dort muss die Verbindung klappen. Entferne danach die vorübergehende `OUT ACCEPT`-Zeile wieder und führe die Tests oben noch einmal aus.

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

Der Tab **Honeypot** zeigt, was Angreifer in einen Cowrie-Köder getippt haben: Top-Passwörter, -Benutzernamen und -Befehle, SSH-Clients und die letzten Sitzungen (IP, Land, Logins, Befehle, Dauer). Ein Klick auf eine Sitzung zeigt ihre Logins und Befehle. Als Land gilt das, was CrowdSec für die IP gemeldet hat (wie in den anderen Ansichten); nur wenn noch kein Alert gespeichert ist, kommt es aus der lokalen GeoIP-Datenbank.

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
