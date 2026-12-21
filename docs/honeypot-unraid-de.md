# Honeypot auf Unraid (Anleitung mit Risikohinweis)

Diese Anleitung beschreibt, wie du denselben Köder wie in der [Honeypot-Doku](honeypot-de.md) auf einem Unraid-Server betreibst statt auf Proxmox: Cowrie (SSH 22, Telnet 23), eine statische nginx-Fake-Login-Seite (8080/8888) und einen CrowdSec-Agent, der Treffer an eine bestehende LAPI meldet. Die Map selbst betreibt keinen Honeypot und braucht dafür nur `HONEYPOT_SCENARIOS` (siehe [honeypot-de.md](honeypot-de.md)).

> Die Anleitung ist ein Entwurf und wurde auf Unraid **nicht** praktisch getestet. Der Aufbau ist von einem laufenden Proxmox-Honeypot abgeleitet. Prüfe jeden Schritt, bevor du den Router öffnest.

## ⚠️ Risiken, bitte zuerst lesen

Ein Honeypot ist ein absichtlich angreifbarer Dienst, der aus dem Internet erreichbar ist. Auf einem Unraid-Server, der gleichzeitig dein Datengrab ist, ist das heikler als auf einem Wegwerf-Gast.

- **Unraid hat keine Firewall pro Gast.** Auf Proxmox sitzt die Firewall auf dem Host, ausserhalb des Gastes. Auf Unraid gibt es nur `iptables` auf dem Host, das du selbst pflegen musst. Eine Regel, die nach einem Neustart fehlt, bedeutet: kein Ausgangsfilter mehr.
- **Läuft der Köder als Docker-Container, teilt er den Kernel mit Unraid.** Ein Container-Ausbruch (Kernel- oder Runtime-Lücke) gibt Root auf dem Host und damit auf allen Shares, VMs und Containern. Eine VM ist deutlich besser getrennt, aber nicht unverwundbar.
- **Unraid läuft als root, ohne Benutzerrechte-Trennung.** Es gibt keine zweite Schutzschicht, wenn der Host einmal übernommen ist.
- **Keine VLANs, schwächere Isolation im LAN.** Ohne managed Switch hängt der Köder im selben Layer-2-Netz wie dein LAN. Auf IP-Ebene lässt sich alles ausser der LAPI sperren, Broadcasts und ARP bleiben sichtbar. Bei Docker-Netzen kommt dazu, dass die Filterregeln auf dem Host laufen, den du schützen willst.
- **Eingehende Weiterleitung öffnet Ports am Router.** Jeder weitergeleitete Port bringt Scans, Brute-Force und echte Exploits gegen Cowrie, nginx und die Docker-Runtime. Port 22 und 23 gehören im Router auf den Köder, nicht auf Unraid-SSH oder die Web-UI.
- **Der Ausgangsfilter ist das Wichtigste.** Fehlt er, kann ein übernommener Köder Spam senden, andere angreifen oder dein LAN scannen. Dein Anschluss wird dann zum Angreifer, mit Folgen für dich (Sperrung durch den Provider, Anzeigen).
- **Angreifer-Daten:** Cowrie speichert Passwörter, Befehle und heruntergeladene Malware-Dateien. Diese Dateien sind echte Schadsoftware. Nie ausführen, nie auf einen Share legen, auf den Windows/Mac-Clients zugreifen.
- **Datenschutz und Recht:** Die Logs enthalten fremde IP-Adressen. Prüfe, ob der Betrieb in deinem Umfeld (Provider-AGB, Arbeitgeber, Mietvertrag) erlaubt ist.
- **Verfügbarkeit:** Ein Köder, der abstürzt oder Speicher füllt, soll Unraid nicht mitnehmen. Setze Speicher-, CPU-, PID- und Log-Grenzen.

**Empfehlung:** Betreibe den Honeypot lieber auf einem eigenen kleinen Gerät oder dem Proxmox-Host. Willst du ihn trotzdem auf Unraid, nimm **Variante A (VM)**. **Variante B (Docker)** ist die schwächere Lösung und nur sinnvoll, wenn du die Risiken oben akzeptierst. Hast du viele wichtige Daten auf dem Server und kein aktuelles Backup, lass es.

## Überblick

```text
Internet --(Router: 22, 23, 8080, 8888)--> Honeypot (VM oder Docker-Netz auf Unraid)
                                           |- Cowrie (SSH 22, Telnet 23)
                                           |- nginx-Köder (8080, 8888)
                                           '- CrowdSec-Agent --> LAPI (nur dieser Weg, Port 8080)
                                                                   |
                                                Alert "paddy73/honeypot-*" --> Decision
                                                --> Bouncer sperrt die IP
                                                --> CrowdSec Map zeigt Origin "Honeypot"
```

Die Szenarien sind dieselben wie im Proxmox-Aufbau, je eines pro Dienst, jeder Kontakt ist ein Treffer: `paddy73/honeypot-ssh` (22), `paddy73/honeypot-telnet` (23), `paddy73/honeypot-http-8080`, `paddy73/honeypot-http-8888`. Dazu aus der Collection `PumbaLP/cowrie` das Szenario `PumbaLP/cowrie-precision` und die allgemeinen `crowdsecurity/ssh-bf`, `ssh-slow-bf`, `telnet-bf`. Der Name enthält `honeypot`, darum erkennt die Map die Treffer (`HONEYPOT_SCENARIOS`).

## Welche Variante?

| | A: VM mit eigener Firewall | B: Docker im eigenen Bridge-Netz |
|---|---|---|
| Trennung vom Unraid-Host | eigener Kernel (KVM) | gemeinsamer Kernel |
| Ausgangsfilter | in der VM und/oder im Router, plus Regeln auf dem Host | `iptables` auf dem Host (`DOCKER-USER`) |
| Aufwand | höher (VM pflegen, ca. 1 GB RAM) | gering |
| Schutz bei Ausbruch | Angreifer steht erst in der VM | Angreifer ist sofort root auf Unraid |
| Empfehlung | ja | nur mit bewusst akzeptiertem Risiko |

**Warum nicht macvlan/ipvlan?** Ein Container mit eigener LAN-IP (macvlan/ipvlan) wirkt wie die sauberere Lösung, ist es für den Ausgangsfilter aber nicht: Der Verkehr verlässt den Host direkt über die Netzwerkkarte und läuft nicht durch die `FORWARD`-/`DOCKER-USER`-Ketten. Host-`iptables` können ihn deshalb nicht zuverlässig sperren. Zusätzlich bringt macvlan auf manchen Unraid-Systemen Instabilität (Kernel-Meldungen, Host kann den Container nicht erreichen). Wer macvlan/ipvlan nutzen will, muss den Ausgang ausserhalb von Unraid filtern, zum Beispiel am Router oder an einem Switch, und das ist mit der Asus-Originalfirmware kaum möglich. Darum beschreibt diese Anleitung für Docker das Bridge-Netz.

## Gemeinsame Vorbereitung

1. **Backup.** Aktuelles Backup von Appdata und wichtigen Shares, bevor du etwas öffnest.
2. **Router.** Fernzugriff auf die Router-Oberfläche und SSH aus dem WAN ausschalten (Asus: Administration → System). Erst am Ende Weiterleitungen anlegen.
3. **LAPI.** Auf der CrowdSec-Instanz, die die Treffer sammelt, eine eigene Maschine für den Agent anlegen. Der Name `honeypot` ist ein Beispiel:

   ```bash
   cscli machines add honeypot --auto -f honeypot-lapi.yaml
   ```

   Die Datei enthält URL, Login und Passwort. Sie gehört nur auf den Köder und sonst nirgends hin. `url:` muss die LAN-Adresse der LAPI sein, zum Beispiel `http://192.168.1.10:8080`.
4. **Eigene Test-IP auf die Allowlist.** Deine LAN-Adressen stehen idealerweise ohnehin auf der Allowlist. Teste von aussen (Handy über Mobilfunk), und gib die Test-IP danach wieder frei (`cscli decisions delete --ip <IP>`).
5. **Unraid-eigene Ports nicht verwechseln.** Unraid belegt 22 (SSH), 80/443 (Web-UI) und je nach Setup 8080 und weitere. Darum lauscht der Köder auf dem Host auf anderen Ports (siehe Variante B), und der **Router übersetzt**: extern 22 → Unraid-IP:2222 usw.

## Variante A: VM mit eigener Firewall (empfohlen)

1. In Unraid unter **VMs** eine kleine Linux-VM anlegen (Debian 13, 1 vCPU, 1 GB RAM, 8 bis 16 GB Disk). Das Disk-Image liegt auf dem Cache oder einem eigenen Pool, nicht auf dem Array. Netzwerk-Quelle: eine Bridge (`br0`) mit fester LAN-IP.
2. **Keine** Passthrough-Geräte, **keine** 9p/virtiofs-Freigaben von Unraid in die VM, kein Zugriff auf `/mnt/user`.
3. In der VM SSH des Gastes auf einen anderen Port legen oder abschalten (Port 22 gehört dem Köder) und Docker plus Compose installieren.
4. **Firewall in der VM** (`nftables` oder `ufw`), Default **drop** in beide Richtungen:
   - eingehend: TCP 22, 23, 8080, 8888 (und kurz deinen Verwaltungs-Port, wenn du ihn brauchst)
   - ausgehend: nur TCP `<LAPI-IP>:8080` und Antworten auf bestehende Verbindungen
   - kein DNS, kein Internet im Dauerzustand (Updates siehe unten)

   Beispiel `nftables`:

   ```nft
   table inet honeypot {
     chain input {
       type filter hook input priority 0; policy drop;
       ct state established,related accept
       iif lo accept
       tcp dport { 22, 23, 8080, 8888 } accept
     }
     chain forward { type filter hook forward priority 0; policy drop; }
     chain output {
       type filter hook output priority 0; policy drop;
       ct state established,related accept
       oif lo accept
       ip daddr 192.168.1.10 tcp dport 8080 accept   # LAPI, anpassen
     }
   }
   ```

   Hinweis: Docker legt eigene Regeln an und kann Ports an `nftables` vorbeiführen. Prüfe das Ergebnis darum immer mit dem Test «Isolation testen», besonders den Ausgangsfilter. Einfacher ist es, Cowrie und nginx **direkt** in der VM ohne Docker zu betreiben.
5. **Zusätzlich auf dem Unraid-Host** (zweite Schicht, falls die VM-Firewall versagt): Verkehr der VM-MAC beziehungsweise -IP zum Unraid-Host (Web-UI, SSH, NFS/SMB) sperren. Eine feste VM-IP ist dafür Voraussetzung. Beispiel (Unraid-IP `192.168.1.5`, VM-IP `192.168.1.50`):

   ```bash
   iptables -I INPUT 1 -s 192.168.1.50 -d 192.168.1.5 -j DROP
   ```

   Der Verkehr der VM zu anderen LAN-Geräten läuft bei einer Bridge nicht über Unraid und lässt sich dort nicht filtern. Das gelingt nur in der VM-Firewall.
6. Danach in der VM den Aufbau aus «Köder-Dateien» unten einrichten.

## Variante B: Docker im eigenen Bridge-Netz

Der Köder teilt hier den Kernel mit Unraid. Lies die Risiken oben noch einmal.

### 1. Eigenes Netz und Ordner

```bash
docker network create --subnet 172.30.0.0/24 honeypot
mkdir -p /mnt/user/appdata/honeypot/{decoy,crowdsec/config,crowdsec/data,logs/cowrie,logs/nginx}
```

Lege den Appdata-Ordner auf einen Pool oder den Cache. Cowrie darf keinen Zugriff auf andere Shares haben.

### 2. Ausgangsfilter auf dem Host

Unraid verwendet `iptables`. Docker pflegt die Kette `DOCKER-USER`, die vor den Docker-Regeln greift. Prüfe zuerst, dass sie existiert: `iptables -S DOCKER-USER`.

```bash
SUBNET=172.30.0.0/24
LAPI=192.168.1.10            # anpassen

# Reihenfolge: das zuerst Eingefügte steht am Ende.
iptables -I DOCKER-USER 1 -s $SUBNET -j DROP
iptables -I DOCKER-USER 1 -s $SUBNET -d $LAPI -p tcp --dport 8080 -j ACCEPT
iptables -I DOCKER-USER 1 -s $SUBNET -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
# Der Köder darf nicht an den Unraid-Host selbst (Web-UI, SSH, SMB)
iptables -I INPUT 1 -s $SUBNET -j DROP
```

Läuft die LAPI auf demselben Unraid-Server, öffne in `INPUT` nur diesen einen Port (`-d <Unraid-IP> -p tcp --dport 8080 -j ACCEPT` vor der DROP-Regel) und nichts sonst.

**Diese Regeln überleben einen Neustart nicht.** Lege sie als Skript im Plugin «User Scripts» an, das **bei Start des Arrays** läuft und **vor** dem Start der Köder-Container (Docker-Autostart für diese Container ausschalten oder das Skript Docker erst nach den Regeln starten lassen). Das Skript soll bei jedem Lauf zuerst seine eigenen Regeln entfernen (`iptables -D …`), damit sie nicht doppelt stehen, und am Ende prüfen und melden, ob die Regeln aktiv sind. Fehlt eine, darf der Köder nicht laufen.

### 3. Köder-Dateien

Siehe Abschnitt «Köder-Dateien», danach `docker compose up -d` im Ordner `/mnt/user/appdata/honeypot`. Hast du das Compose-Manager-Plugin, kannst du die Datei dort als Stack anlegen.

Ports auf dem Host (Router übersetzt extern 22/23/8080/8888 auf diese):

| Dienst | Extern (Router) | Host-Port (Unraid) | Im Container |
|---|---|---|---|
| Cowrie SSH | 22 | 2222 | 2222 |
| Cowrie Telnet | 23 | 2223 | 2223 |
| nginx-Köder | 8080 | 18080 | 8080 |
| nginx-Köder | 8888 | 18888 | 8888 |

Prüfe vor dem Öffnen mit `ss -ltn`, dass die Host-Ports frei sind.

## Köder-Dateien

Das `docker-compose.yml` ist für beide Varianten gleich. In Variante A lässt du die `ports:` der VM-Ports 22/23/8080/8888 entsprechend an, in Variante B nimmst du die Host-Ports aus der Tabelle.

```yaml
services:
  cowrie:
    image: cowrie/cowrie:latest
    restart: unless-stopped
    read_only: true
    user: "1000:1000"
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: 512m
    pids_limit: 200
    networks: [honeypot]
    ports:
      - "2222:2222"      # Variante A: "22:2222"
      - "2223:2223"      # Variante A: "23:2223"
    volumes:
      - ./logs/cowrie:/cowrie/cowrie-git/var/log/cowrie
    tmpfs:
      - /tmp
      - /cowrie/cowrie-git/var/lib/cowrie/downloads:size=64m,noexec,nosuid
  decoy:
    image: nginx:stable-alpine
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    cap_add: [CHOWN, SETGID, SETUID, NET_BIND_SERVICE]
    security_opt: ["no-new-privileges:true"]
    mem_limit: 128m
    pids_limit: 100
    networks: [honeypot]
    ports:
      - "18080:8080"     # Variante A: "8080:8080"
      - "18888:8888"     # Variante A: "8888:8888"
    volumes:
      - ./decoy/nginx.conf:/etc/nginx/nginx.conf:ro
      - ./decoy/html:/usr/share/nginx/html:ro
      - ./logs/nginx:/var/log/nginx
    tmpfs:
      - /var/cache/nginx
      - /var/run
  agent:
    image: crowdsecurity/crowdsec:latest
    restart: unless-stopped
    # Kein Standard-Entrypoint: der würde beim Start Hub-Elemente laden
    entrypoint: ["crowdsec", "-c", "/etc/crowdsec/config.yaml", "-no-api"]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: 512m
    pids_limit: 200
    networks: [honeypot]
    volumes:
      - ./crowdsec/config:/etc/crowdsec
      - ./crowdsec/data:/var/lib/crowdsec/data
      - ./logs/cowrie:/var/log/cowrie:ro
      - ./logs/nginx:/var/log/nginx:ro
networks:
  honeypot:
    external: true     # Variante B; in Variante A das Netz normal von Compose anlegen lassen
```

Hinweise dazu:

- **Cowrie** lauscht ohne Root auf 2222/2223. Image-Tags und Pfade können sich ändern, prüfe sie gegen die Cowrie-Doku. Cowrie soll als JSON loggen (`cowrie.json`). Aus Sicherheitsgründen sind Downloads auf eine kleine, `noexec` gemountete tmpfs begrenzt und gehen beim Neustart verloren. Wer Malware-Proben behalten will, legt sie auf einen eigenen Datenträger ohne Zugriff von anderen Geräten.
- **nginx** liefert nur statische Fake-Login-Seiten (kein PHP, keine Formularverarbeitung). In `nginx.conf` zwei `server`-Blöcke (8080, 8888) mit je einem eigenen Access-Log (`access-8080.log`, `access-8888.log`), damit der Agent sie trennen kann.
- **Agent:** Er liest nur die Logs (`:ro`), hat keinen Docker-Socket und keine Verbindung zu anderen Shares.

### Agent einrichten, ohne dass er beim Start Hub-Elemente lädt

Der Agent muss mit gesperrtem Ausgang starten können. Das Standard-Entrypoint des Images versucht beim Start Hub-Collections zu installieren und landet bei gesperrtem Ausgang in einer Absturzschleife. Deshalb:

1. **Einmalig, mit offenem Ausgang** (Variante B: noch **ohne** die DROP-Regeln und ohne Router-Weiterleitung; Variante A: Firewall noch nicht aktiv): Konfiguration und Hub-Elemente vorbereiten.

   ```bash
   cd /mnt/user/appdata/honeypot
   docker run --rm -v $PWD/crowdsec/config:/etc/crowdsec -v $PWD/crowdsec/data:/var/lib/crowdsec/data \
     -e COLLECTIONS="PumbaLP/cowrie crowdsecurity/nginx crowdsecurity/sshd" \
     -e DISABLE_LOCAL_API=true --entrypoint /bin/sh crowdsecurity/crowdsec:latest \
     -c 'cp -an /staging/etc/crowdsec/. /etc/crowdsec/ 2>/dev/null; cscli hub update && cscli collections install PumbaLP/cowrie crowdsecurity/nginx crowdsecurity/sshd'
   ```

   Pfade und der genaue Befehl hängen von der Image-Version ab. Ziel ist, dass `crowdsec/config` danach Konfiguration, Parser und Collections enthält.
2. Die Datei `honeypot-lapi.yaml` aus Schritt «LAPI» als `crowdsec/config/local_api_credentials.yaml` ablegen und prüfen, dass `url:` auf die LAPI zeigt.
3. In `crowdsec/config/acquis.yaml` die Logs eintragen (Cowrie-JSON und die beiden nginx-Access-Logs) mit passendem `labels.type` (`cowrie`, `nginx`).
4. Die vier Szenarien `paddy73/honeypot-{ssh,telnet,http-8080,http-8888}` als Dateien unter `crowdsec/config/scenarios/` anlegen. Es sind `trigger`-Szenarien: Sie lösen beim ersten passenden Ereignis aus. Für HTTP trennst du die zwei Köder-Ports am Pfad des Access-Logs (`evt.Meta.datasource_path`), für SSH und Telnet an `evt.Meta.service`. Die genauen Filter hängen vom Parser ab, kopiere sie am einfachsten aus dem bestehenden Proxmox-Aufbau (`/opt/honeypot/crowdsec/config/scenarios/honeypot-*.yaml`) oder aus dem Hub-Eintrag `PumbaLP/cowrie`.
5. Mit gesperrtem Ausgang starten (`docker compose up -d`) und prüfen, dass der Agent nicht neu startet (`docker compose logs agent`).
6. **Hub-Updates** gibt es danach nur noch von Hand: Ausgang kurz öffnen, `cscli hub update && cscli hub upgrade` ausführen, Ausgang wieder schliessen und prüfen. Plane das höchstens einmal im Monat ein.

## Isolation testen

Mach das, bevor du den Router öffnest. Aus dem Container (Variante B) beziehungsweise der VM (Variante A):

```bash
docker exec honeypot-cowrie-1 sh -c 'wget -T 3 -qO- https://example.com || echo gesperrt'     # muss «gesperrt» liefern
docker exec honeypot-agent-1 sh -c 'wget -T 3 -qO- http://<LAPI-IP>:8080/health || echo gesperrt'  # LAPI muss antworten
docker exec honeypot-agent-1 sh -c 'wget -T 3 -qO- http://<Unraid-IP>/ || echo gesperrt'      # muss «gesperrt» liefern
docker exec honeypot-agent-1 sh -c 'ping -c1 -W2 <anderes-LAN-Gerät> || echo gesperrt'        # muss «gesperrt» liefern
```

(Container-Namen mit `docker ps` prüfen. Befehle, die im Image fehlen, lassen sich mit einem zweiten Wegwerf-Container im selben Netz ersetzen.) Mach den Test nach **jedem Neustart von Unraid** noch einmal, bis du dem Start-Skript traust.

## Router einrichten

Erst nach bestandenem Test. Alle Einträge mit Protokoll TCP, Ziel ist die IP der VM (Variante A) beziehungsweise von Unraid (Variante B):

| Extern | Ziel Variante A (VM) | Ziel Variante B (Unraid) |
|---|---|---|
| 22 | VM:22 | Unraid:2222 |
| 23 | VM:23 | Unraid:2223 |
| 8080 | VM:8080 | Unraid:18080 |
| 8888 | VM:8888 | Unraid:18888 |

Prüfe, dass Fernzugriff auf Router und Unraid aus dem WAN aus ist (kein Port 22, 80, 443 oder 8080 auf Unraid weitergeleitet ausser den Einträgen oben).

## Test von aussen

Mit dem Handy über Mobilfunk (WLAN aus), nicht aus dem LAN, weil LAN-Adressen auf der Allowlist stehen und keinen Alert auslösen:

```bash
ssh test@<WAN-IP>                      # falsches Passwort eingeben
curl -d 'u=a&p=b' http://<WAN-IP>:8080/wp-login.php
```

Auf der LAPI-Seite: `cscli alerts list` und `cscli decisions list`. Erwartet wird ein Alert `paddy73/honeypot-ssh` beziehungsweise `-http-8080` und in der Map die Herkunft «honeypot». Die Test-IP danach wieder freigeben.

## Betrieb

- **Updates:** nur von Hand und selten. Zuerst Ausgang öffnen, dann `docker compose pull && docker compose up -d` und Hub-Update, danach Ausgang wieder schliessen und den Isolationstest wiederholen.
- **Logs:** Cowrie- und nginx-Logs wachsen. Richte Logrotate oder eine Grössengrenze ein und schau mit `df -h` nach dem Pool.
- **Unraid-Updates:** Nach einem Update oder Neustart prüfen, dass die Ausgangsregeln wieder aktiv sind (`iptables -S DOCKER-USER`, `iptables -S INPUT`), **bevor** die Köder-Container laufen.
- **Map:** `HONEYPOT_SCENARIOS` ist standardmässig `honeypot`. Für `PumbaLP/cowrie`-Treffer setze `HONEYPOT_SCENARIOS=honeypot,cowrie`. Ban-Meldungen für Honeypot-Treffer gibt es nur mit `BAN_NOTIFY_ORIGINS=crowdsec,honeypot`.
- Eine Sperre schützt deine Webseiten am Reverse-Proxy, nicht den Köder selbst. Jeder GET auf die HTTP-Köder zählt als Treffer.

## Bekannte Grenzen

- Auf Unraid gibt es keine Firewall ausserhalb des Hosts. Die Isolation ist schwächer als auf Proxmox.
- Ohne VLAN ist der Köder im selben Layer-2-Netz wie dein LAN.
- Die Sperrdauer für Honeypot-Treffer richtet sich nach dem Profil der LAPI (Standard 4 Stunden).
- Gesperrte IPs erzeugen für die Dauer der Sperre keine weiteren Alerts.

## Rückbau

1. Weiterleitungen am Router löschen.
2. Variante B: `docker compose down`, `docker network rm honeypot`, die Regeln in `DOCKER-USER` und `INPUT` entfernen, das Start-Skript löschen und den Ordner `/mnt/user/appdata/honeypot` (Cowrie-Downloads enthalten Malware) löschen. Variante A: die VM samt Disk löschen und die Host-Regel entfernen.
3. Auf der LAPI die Maschine löschen: `cscli machines delete honeypot`.
