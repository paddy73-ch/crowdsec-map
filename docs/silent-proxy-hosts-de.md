# Proxy-Hosts ohne Logzeilen

English version: [silent-proxy-hosts.md](silent-proxy-hosts.md)

Unter Einstellungen > Diagnose gibt es die Zeile **Proxy hosts delivering logs**. Sie warnt, wenn ein Proxy-Host, der früher in Ihren Zugriffslogs vorkam, nichts mehr loggt, während andere Hosts weiter loggen.

Das ist wichtig, weil CrowdSec nur sieht, was in einem Log steht. Ein Host ohne Log kann angegriffen werden, ohne dass etwas erkannt, gesperrt oder angezeigt wird. Beim Nginx Proxy Manager passiert das leicht: ein Host mit eigenem `access_log` unter «Custom Nginx Configuration», ein neu angelegter Host mit neuer ID oder ein Log, das nicht mehr eingehängt ist.

## So funktioniert es

Die Ansicht «Schutz» zählt die Anfragen pro Hostname schon aus den Logs in `PROTECTION_LOG_PATHS` (Zoraxy, Nginx Proxy Manager, NPMplus, Traefik, Caddy). Die Zeile nutzt diese Zählung:

- Ein Host gilt als still, wenn er in der Aufbewahrungszeit (`PROTECTION_RETENTION_DAYS`, Standard 7 Tage) mindestens 10 Anfragen hatte und seit `PROXY_SILENT_HOURS` (Standard 48) nichts mehr geloggt hat.
- Sie warnt nur, solange andere Hosts in den letzten 6 Stunden geloggt haben. Hat gar kein Host geloggt, steht in der Meldung, dass die Logs als Ganzes stillstehen (prüfen, ob der Proxy noch schreibt und der Ordner noch eingehängt ist).
- Sehr ruhige Hosts (weniger als 10 Anfragen) werden übergangen, damit eine selten besuchte interne Seite keine Warnung auslöst.

## Zwei Log-Ordner (`log` und `logs`)

Der Nginx Proxy Manager schreibt die Host-Logs je nach Image und je nachdem, wann ein Host zuletzt gespeichert wurde, nach `data/log` oder `data/logs`. Ist nur ein Ordner eingebunden, wirken die Hosts im anderen plötzlich still, und CrowdSec sieht sie gar nicht.

**Empfohlene Lösung (jlesage-Image):** Das Image verknüpft `logs` bei jedem Start mit `log`, normalerweise ist es also ein Ordner unter zwei Namen. Ist `logs` stattdessen ein echter Ordner (zum Beispiel weil Docker für eine Einbindung einen leeren angelegt hat, deren Host-Ordner fehlte), unterscheiden sich die beiden. Stoppe den Nginx Proxy Manager, benenne den echten Ordner `logs` um und starte ihn wieder: Das Image legt die Verknüpfung an und stellt alle Hosts auf `log` um. Danach muss nur noch `log` in CrowdSec und CrowdSec Map eingebunden sein. Andere Images können sich anders verhalten; dort bindest du beide Ordner ein, wie unten.

Wenn du zwei echte Ordner behältst:

- Binde jeden vorhandenen Ordner schreibgeschützt ein, zum Beispiel unter `/host-logs/log` und `/host-logs/logs`, und trage beide in `PROTECTION_LOG_PATHS` ein. Binde keinen Ordner ein, den es nicht gibt: Docker würde ihn als leeren echten Ordner anlegen.
- Führen beide Pfade in denselben Ordner, zählt die Map jede Datei nur einmal.

Die Diagnose-Zeile **Nginx Proxy Manager log folders**:

- zeigt, welche Ordner die Map liest, bei zwei echten Ordnern, in welchen jeder Host zuletzt geschrieben hat, und verweist auf die Lösung oben;
- warnt, wenn CrowdSec ein Access-Log (`*_access.log`) nicht liest, das nach dem Start von CrowdSec und innerhalb von `PROXY_SILENT_HOURS` (Standard 48) beschrieben wurde. Ein Log, das vor dem Start von CrowdSec zuletzt beschrieben wurde, wird nicht gemeldet: CrowdSec führt eine Datei in seinen Metriken erst auf, nachdem es eine Zeile daraus gelesen hat, ruhige Logs fehlen dort also, obwohl CrowdSec sie beobachtet. Die Prüfung vergleicht Dateinamen mit `cscli metrics show acquisition` und braucht `CROWDSEC_CONTAINER` und den Docker-Socket;
- zeigt bei zwei echten Ordnern unter der Warnung einen Vorschlag für eine Acquisition-Datei, zum Beispiel `filenames: - /var/log/proxy/logs/*_access.log` mit `labels: type: nginx-proxy-manager`. Binde den fehlenden NPM-Ordner schreibgeschützt unter diesem Pfad in den CrowdSec-Container ein, speichere den Vorschlag als zweite Datei in `acquis.d` und starte CrowdSec neu. Der Pfad wird aus dem Ordner abgeleitet, den CrowdSec schon liest; passe ihn an deine Einbindung an;
- nennt die Default-Site-Logs (`fallback_access.log`, `fallback_http_access.log`, ...) getrennt und nur als Option: Sie enthalten Anfragen für Hostnamen, die kein Proxy-Host hat, oft Scanner, und CrowdSec liest sie nur, wenn du sie ergänzt.

Die Map zeigt nur an; Angriffe erkennt CrowdSec, das deshalb dieselben Ordner braucht.

## Grenzen

- Ohne die Host-Dateien des Proxys (nächster Abschnitt) kennt die Map Hostnamen nur aus Logzeilen. Ein Host, der **nie** geloggt hat, wird dann nicht gefunden. Vergleichen Sie nach der Einrichtung einmal die Hostliste der Ansicht «Schutz» mit den Hosts Ihres Proxys, oder binden Sie die Host-Dateien ein.
- 48 Stunden still kann auch heissen, dass niemand die Seite besucht hat. Erhöhen Sie `PROXY_SILENT_HOURS` für selten genutzte Hosts oder setzen Sie `0`, um die Zeile abzuschalten.
- Die Zeit kann nicht länger sein als die Aufbewahrung; mit `PROTECTION_RETENTION_DAYS=1` gelten effektiv 23 Stunden.
- Braucht `PROTECTION_LOG_PATHS` mit lesbaren Logs.

## Einstellung

| Variable | Bedeutung |
| --- | --- |
| `PROXY_SILENT_HOURS` | Stunden ohne Anfrage, bis ein Host gemeldet wird; Standard `48`, `0` = aus |
| `NPM_PROXY_HOST_DIR` | Container-Pfad des schreibgeschützten NPM-Ordners `nginx/proxy_host`; Standard `/npm-proxy-host`, die Zeile erscheint nur, wenn der Ordner eingebunden ist |
| `ZORAXY_PROXY_CONF_DIR` | Container-Pfad des schreibgeschützten Zoraxy-Ordners `conf/proxy`; Standard `/zoraxy-proxy-conf`, die Zeile erscheint nur, wenn der Ordner eingebunden ist |
| `PROXY_SILENT_IGNORE` | Kommagetrennte Hostnamen, die nie gemeldet werden, `*.example.com` passt auf alle Subdomains; Standard leer |
