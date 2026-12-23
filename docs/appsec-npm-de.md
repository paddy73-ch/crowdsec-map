# CrowdSec AppSec (WAF) für Nginx Proxy Manager unter Unraid

> **Stand: noch nicht auf einem echten Server getestet.** Die Schritte folgen dem [CrowdSec-AppSec-Quickstart für NPMplus](https://docs.crowdsec.net/docs/v1.7/appsec/quickstart/npmplus) und der [NPMplus](https://github.com/ZoeyVid/NPMplus)-Dokumentation, angepasst an Unraid. Wo etwas eine Annahme ist, steht es dabei. Zuerst das Backup machen.

Die Anleitung setzt voraus, dass CrowdSec und CrowdSec Map auf dem Unraid-Server schon laufen (siehe [crowdsec-unraid-de.md](crowdsec-unraid-de.md) für CrowdSec und [unraid-de.md](unraid-de.md) für die Karte). Sie ergänzt AppSec, die Web Application Firewall (WAF) von CrowdSec: Der Proxy fragt CrowdSec bei jeder Anfrage, und Anfragen, die zu einer Regel passen (zum Beispiel `/.env` oder bekannte Exploits für verbreitete Software), werden mit `403` beantwortet, bevor sie Ihre Dienste erreichen. Blockierte Versuche werden zu normalen CrowdSec-Alerts und erscheinen ohne Änderung in CrowdSec Map (Szenarien wie `crowdsecurity/vpatch-env-access`). Wiederholungstäter sperrt der übliche Bouncer.

## Welcher Nginx Proxy Manager?

AppSec braucht einen Proxy mit eingebautem CrowdSec-OpenResty-Bouncer.

| Image | AppSec | Urteil |
| --- | --- | --- |
| `jc21/nginx-proxy-manager` (die übliche App „Nginx-Proxy-Manager-Official“) | Kein Bouncer, kein AppSec | CrowdSec liest die Logs und sperrt über andere Bouncer, aber es gibt keine WAF. |
| `lepresidente/nginxproxymanager` (Fork mit Bouncer, im CrowdSec-Blog von 2022) | Kein AppSec; der Fork wird laut CrowdSec-Artikel nicht mehr gepflegt | Nicht verwenden. |
| **[NPMplus](https://github.com/ZoeyVid/NPMplus)** (`ghcr.io/zoeyvid/npmplus`) | Eingebaut, wird im CrowdSec-AppSec-Quickstart selbst verwendet | **Empfohlen.** Aktives Projekt, Unraid-Vorlage in den Community Apps, übernimmt eine bestehende NPM-Installation. |

AppSec mit NPM heißt also: auf NPMplus umsteigen. Es ist ein Fork von NPM mit gleicher Idee und ähnlicher Oberfläche, aber **der Umstieg ist nicht umkehrbar** (NPMplus exportiert nicht zurück nach NPM), und einige Formulare haben sich geändert, prüfen Sie danach jeden Proxy-Host. Rechnen Sie mit etwa einer Stunde; Ihre Seiten sind offline, solange der alte Container gestoppt ist.

## 1. Backup

1. Stoppen Sie den NPM-Container im Unraid-Tab **Docker**.
2. Kopieren Sie seine Ordner im Unraid-Terminal (Namen an Ihre Pfade anpassen, siehe **Edit** des Containers):

   ```bash
   cp -a /mnt/user/appdata/nginx-proxy-manager /mnt/user/appdata/nginx-proxy-manager.backup
   ```

3. Behalten Sie den alten Container und das Backup, bis alles läuft. Der Weg zurück: NPMplus stoppen, das Backup über den NPM-Datenordner zurückkopieren und den alten NPM-Container starten. NPMplus verschiebt beim Import den Zertifikatsordner in seine eigenen Daten, hängen Sie also nie die einzige Kopie Ihrer Zertifikate ein.

## 2. Gemeinsames Docker-Netzwerk

CrowdSec, Proxy und CrowdSec Map erreichen sich über Containernamen in einem eigenen Netzwerk. Prüfen Sie, ob Sie schon eines nutzen (**Network Type** in **Edit** der Container, zum Beispiel `proxynet`). Falls nicht, einmal im Terminal anlegen und für CrowdSec und NPMplus als Network Type wählen:

```bash
docker network create proxynet
```

## 3. AppSec in CrowdSec einschalten

Veröffentlichen Sie Port 7422 nicht; nur der Proxy soll ihn erreichen.

1. Legen Sie `acquis.d/appsec.yaml` im CrowdSec-Konfigurationsordner an (der Host-Ordner, der auf `/etc/crowdsec` zeigt, zum Beispiel `/mnt/user/appdata/crowdsec/config`):

   ```yaml
   appsec_configs:
     - crowdsecurity/appsec-default
   labels:
     type: appsec
   listen_addr: 0.0.0.0:7422
   source: appsec
   ```

2. Öffnen Sie die Konsole des CrowdSec-Containers (Tab Docker, Symbol anklicken, **Console**) und installieren Sie die Regeln:

   ```bash
   cscli collections install crowdsecurity/appsec-virtual-patching crowdsecurity/appsec-generic-rules
   ```

3. Starten Sie den CrowdSec-Container neu.

## 4. NPMplus installieren und Daten übernehmen

1. Suchen Sie in **Apps** nach `npmplus` und installieren Sie es. Network Type: `proxynet`. Behalten Sie die Ports 80, 443 (TCP und UDP) und 81 wie beim alten NPM (der alte Container muss gestoppt sein, sonst gibt es Konflikte). Setzen Sie `ACME_EMAIL` und `TZ` und lassen Sie `LOGROTATE=true`: Ohne das schreibt NPMplus kein Access-Log, und CrowdSec kann nichts lesen.
2. **Vor dem ersten Start** kopieren Sie die alten Daten in den NPMplus-Datenordner (Standard `/mnt/user/appdata/npmplus`):

   ```bash
   cp -a /mnt/user/appdata/nginx-proxy-manager/data/. /mnt/user/appdata/npmplus/
   ```

3. Fügen Sie der Vorlage vorübergehend einen Pfad hinzu (**Add another Path**): Container-Pfad `/etc/letsencrypt`, Host-Pfad = eine **Kopie** des alten NPM-Ordners `letsencrypt` (vorher mit `cp -a` kopieren). Starten Sie den Container. NPMplus übernimmt die Zertifikate in seinen Datenordner und verlangt im Log, den Pfad wieder zu entfernen.
4. Entfernen Sie den temporären Pfad `/etc/letsencrypt` und wenden Sie an.
5. Melden Sie sich auf Port 81 mit dem alten NPM-Login an (beim Umzug wird kein neues Passwort erzeugt). Prüfen Sie jeden Proxy-Host: Wo NPM selbst über den Proxy erreicht wurde, muss das Schema `https` sein.

Quelle für diese Schritte: README von NPMplus („Migration from upstream nginx-proxy-manager“).

## 5. CrowdSec die NPMplus-Logs lesen lassen

1. Geben Sie dem CrowdSec-Container einen schreibgeschützten Pfad: Host `/mnt/user/appdata/npmplus/nginx/logs`, Container `/opt/npmplus/nginx/logs`.
2. Installieren Sie in der CrowdSec-Konsole die Parser: `cscli collections install ZoeyVid/npmplus`.
3. Legen Sie `acquis.d/npmplus.yaml` an (ersetzt die alte NPM-Datei, damit nichts doppelt gelesen wird):

   ```yaml
   filenames:
     - /opt/npmplus/nginx/logs/*.log
   labels:
     type: npmplus
   ---
   filenames:
     - /opt/npmplus/nginx/logs/*.log
   labels:
     type: modsecurity
   ```

4. Starten Sie CrowdSec neu. Liest CrowdSec Map die Proxy-Logs (`PROTECTION_LOG_PATHS`), zeigen Sie den schreibgeschützten Mount auf den neuen Log-Ordner. Die Ansicht Protection liest das NPMplus-Logformat (`access.log`) ab der Version mit PR #270; das Format stammt aus dem NPMplus-Quellcode, nicht aus einem echten Log. Prüfen Sie nach dem Umstieg Settings > Diagnostics und die Ansicht Protection. Hängen Sie den Ordner schreibgeschützt ein und setzen Sie `PROTECTION_LOG_PATHS=/host-logs/access.log`.

## 6. Proxy mit CrowdSec verbinden

1. Erzeugen Sie in der CrowdSec-Konsole einen Schlüssel: `cscli bouncers add npmplus -o raw` und kopieren Sie ihn.
2. Bearbeiten Sie `/mnt/user/appdata/npmplus/crowdsec/crowdsec.conf` (die Datei entsteht nach dem ersten Start) und setzen Sie:

   ```ini
   ENABLED=true
   API_URL=http://crowdsec:8080
   API_KEY=<der Schlüssel>
   APPSEC_URL=http://crowdsec:7422
   ```

   `crowdsec` ist der Name Ihres CrowdSec-Containers. Die NPMplus-Doku nutzt Host-Netzwerk, dort steht `127.0.0.1`; die Unraid-Vorlage nutzt Bridge-Netzwerk, deshalb stehen hier die Containernamen.
3. Starten Sie NPMplus neu und lesen Sie sein Log (Tab Docker, **Logs**). `APPSEC_FAILURE_ACTION` bestimmt, was passiert, wenn AppSec nicht erreichbar ist: `deny` blockiert den ganzen Verkehr, `allow` lässt ihn durch. Beginnen Sie mit `allow`, bis der Test unten klappt, und entscheiden Sie dann.

Unraid-Hinweis: Das Access-Log muss die echten IPs der Besucher zeigen. Sehen Sie nur die Unraid- oder Docker-Gateway-Adresse, würden Sperren die falsche Adresse treffen; stellen Sie NPMplus dann auf Host-Netzwerk (Network Type `host`, die drei URLs auf `http://127.0.0.1:...` mit den auf dem Host veröffentlichten Ports von CrowdSec).

## 7. Test

Von einem Gerät außerhalb Ihres Netzes (Mobilfunk) oder einem Rechner ohne Allowlist-Eintrag eine Anfrage an einen Pfad senden, den AppSec kennt:

```bash
curl -I https://ihre-seite.example/.env
```

Erwartet: `403`. In der CrowdSec-Konsole zeigt `cscli metrics show appsec` die Regel `crowdsecurity/vpatch-env-access` mit einem Treffer, und `cscli alerts list` enthält den Alert. In CrowdSec Map erscheint er innerhalb eines Aktualisierungszyklus in Live attacks und History mit diesem Szenario. Testen Sie nicht von Ihrer eigenen Allowlist-Adresse: Allowlist-IPs überspringen die Regeln.

Ein Kommentar unter einer Community-Anleitung berichtet, dass die WAF still inaktiv blieb, bis eine Konfiguration korrigiert wurde. Machen Sie diesen Test deshalb immer; „keine Fehler im Log“ ist kein Beweis.

## Grenzen und Hinweise

- AppSec puffert Request-Bodies; Bodies über 10 MiB werden standardmäßig blockiert, das kann große Uploads (zum Beispiel zu Nextcloud) stören. Prüfen Sie Ihre Hosts.
- Bei ungewöhnlichen Web-Apps sind Fehlalarme möglich. Sehen Sie nach einem Tag `cscli alerts list` an; eine Regel lässt sich in der AppSec-Konfiguration abschalten.
- Der Bouncer schützt nur Hosts, die über NPMplus laufen.
- CrowdSec Map braucht für AppSec keine Einstellung. AppSec-Alerts sind normale Alerts und erscheinen mit der Herkunft `crowdsec`.
