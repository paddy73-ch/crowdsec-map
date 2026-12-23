# CrowdSec-Hub-Status

Einstellungen > Diagnostics hat die Zeile **CrowdSec hub (collections, scenarios, parsers)**. Sie zeigt, welche Hub-Elemente dein CrowdSec installiert hat und ob es neuere Versionen gibt. Veraltete Szenarien und Parser erkennen neue Angriffe nicht, und das sah man bisher nur mit `cscli hub list`.

Die Map **liest nur**. Sie installiert, aktualisiert, entfernt oder lädt nichts in CrowdSec.

## Was du siehst

- Eine Zusammenfassung: Anzahl installierter Elemente (Collections, Szenarien, Parser) und wie viele in die Gruppen unten fallen.
- Eine Tabelle der Elemente, die einen Blick brauchen. Aktuelle Elemente stehen nicht drin, damit die Tabelle kurz bleibt.
- Wie alt der Hub-Index von CrowdSec ist.

| Status | Bedeutung |
| --- | --- |
| Update verfügbar | Der Hub-Index hat eine neuere Version als die installierte. Gelbe Zeile. |
| lokal geändert | Ein Hub-Element, das du bearbeitet hast (bei CrowdSec «tainted»). Ein Upgrade ersetzt es nicht. Graue Zeile. |
| selbst erstellt | Ein Element, das du selbst geschrieben hast, zum Beispiel ein Honeypot-Szenario oder ein Parser für eigene Logs. Normal, kein Fehler. |

## Zum Alter des Hub-Index

CrowdSec vergleicht die installierte Version mit seiner **lokalen Kopie** des Hub-Index, nicht mit dem Live-Hub. Diese Kopie ändert sich nur, wenn `cscli hub update` läuft: Das CrowdSec-Docker-Image macht das beim Start, Paketinstallationen meist per täglichem Cron-Job. Ist die Kopie alt, sind neuere Versionen schlicht nicht sichtbar.

Darum ist die Zeile nur grün, wenn der Index jünger als 7 Tage ist. Bei einem älteren Index, oder wenn sich sein Alter nicht lesen lässt, ist sie grau und sagt das. Dann zuerst `cscli hub update` ausführen.

## Aktualisieren

```
docker exec crowdsec cscli hub update
docker exec crowdsec cscli hub upgrade
docker restart crowdsec
```

`crowdsec` durch den Namen deines Containers ersetzen (`CROWDSEC_CONTAINER`).

## Voraussetzungen

`CROWDSEC_CONTAINER` und der Docker-Socket, wie beim Bouncer-Status und den Log-Quellen. Ohne sie sagt die Zeile, dass der Hub nicht gelesen wird. Gegen den CrowdSec-Quellcode v1.8.2 geprüft; ältere Versionen mit anderer `cscli hub list`-Ausgabe zeigen eventuell weniger Elementtypen.
