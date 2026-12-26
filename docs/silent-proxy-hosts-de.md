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

Der Nginx Proxy Manager schreibt die Host-Logs je nach Image und je nachdem, wann ein Host zuletzt gespeichert wurde, nach `data/log` oder `data/logs` (das jlesage-Image verknüpft `logs` bei jedem Start mit `log`; ist `logs` stattdessen ein echter Ordner, unterscheiden sich die beiden, und ein Host kann von einem in den anderen wechseln). Ist nur ein Ordner eingebunden, wirken die Hosts im anderen plötzlich still, und CrowdSec sieht sie gar nicht.

- Binde jeden vorhandenen Ordner schreibgeschützt ein, zum Beispiel unter `/host-logs/log` und `/host-logs/logs`, und trage beide in `PROTECTION_LOG_PATHS` ein. Binde keinen Ordner ein, den es nicht gibt: Docker würde ihn als leeren echten Ordner anlegen, und dann laufen die beiden wirklich auseinander.
- Führen beide Pfade in denselben Ordner, zählt die Map jede Datei nur einmal.
- Die Diagnose-Zeile **Nginx Proxy Manager log folders** zeigt, welche Ordner die Map liest, und bei zwei echten Ordnern, in welchen jeder Host zuletzt geschrieben hat.
- Sie warnt, wenn CrowdSec ein Access-Log (`*_access.log`) nicht liest, das innerhalb von `PROXY_SILENT_HOURS` (Standard 48) beschrieben wurde. Die Map zeigt nur an; Angriffe erkennt CrowdSec, das deshalb ebenfalls beide Ordner braucht. Die Prüfung vergleicht Dateinamen mit den Quellen aus `cscli metrics show acquisition` und braucht daher `CROWDSEC_CONTAINER` und den Docker-Socket. Unter der Warnung steht ein Vorschlag für eine Acquisition-Datei, zum Beispiel `filenames: - /var/log/proxy/logs/*_access.log` mit `labels: type: nginx-proxy-manager`. Binde den fehlenden NPM-Ordner schreibgeschützt unter diesem Pfad in den CrowdSec-Container ein, speichere den Vorschlag als zweite Datei in `acquis.d` und starte CrowdSec neu. Der Pfad wird aus dem Ordner abgeleitet, den CrowdSec schon liest; passe ihn an deine Einbindung an.

## Grenzen

- Die Map kennt Hostnamen nur aus Logzeilen. Ein Host, der **nie** geloggt hat, wird nicht gefunden. Vergleichen Sie nach der Einrichtung einmal die Hostliste der Ansicht «Schutz» mit den Hosts Ihres Proxys.
- 48 Stunden still kann auch heissen, dass niemand die Seite besucht hat. Erhöhen Sie `PROXY_SILENT_HOURS` für selten genutzte Hosts oder setzen Sie `0`, um die Zeile abzuschalten.
- Die Zeit kann nicht länger sein als die Aufbewahrung; mit `PROTECTION_RETENTION_DAYS=1` gelten effektiv 23 Stunden.
- Braucht `PROTECTION_LOG_PATHS` mit lesbaren Logs.

## Einstellung

| Variable | Bedeutung |
| --- | --- |
| `PROXY_SILENT_HOURS` | Stunden ohne Anfrage, bis ein Host gemeldet wird; Standard `48`, `0` = aus |
| `PROXY_SILENT_IGNORE` | Kommagetrennte Hostnamen, die nie gemeldet werden, `*.example.com` passt auf alle Subdomains; Standard leer |
