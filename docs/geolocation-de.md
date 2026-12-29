# Geolokalisierung und Heimatstandort

English: [geolocation.md](geolocation.md)

Diese Seite erklärt, woher die Punkte auf der Karte kommen und wie die Heimat-Nadel gesetzt wird. Die Herkunft der Angreiferpositionen (CrowdSec-Daten, lokale GeoIP-Datenbank DB-IP Lite mit `geoip-lite` als Reserve, monatliches Update mit `GEOIP_UPDATE=false` abschaltbar) und die Provider-Abfrage (`ASN_LOOKUP=false` schaltet sie ab) sind in der [englischen Fassung](geolocation.md) ausführlich beschrieben.

## Heimat-Nadel

Die Heimat-Nadel ist das Ziel der Angriffslinien auf der Karte. Sie markiert deinen eigenen Server oder Standort. Es gibt vier Stufen, die höchste gewinnt:

| Rang | Quelle | Gilt für |
| --- | --- | --- |
| 1 | **Einstellungen > Heimatstandort > In diesem Browser verwenden** | nur diesen Browser |
| 2 | **Einstellungen > Heimatstandort > Für alle Geräte speichern** (in `data/settings.json`) | alle Browser und Geräte |
| 3 | Umgebungsvariablen `HOME_LAT` / `HOME_LON` | alle Browser (Server-Standard) |
| 4 | Eingebaute Standardposition | wenn nichts davon gesetzt ist |

`HOME_LAT` / `HOME_LON` und der für alle Geräte gespeicherte Wert sind beides Serverwerte. Der erste Start dieser Version übernimmt `HOME_LAT` / `HOME_LON` in die gespeicherten Einstellungen (wie die anderen änderbaren Einstellungen), und ein später geänderter Wert in der Env-Datei wird wieder übernommen. **Serverwert entfernen** geht zurück auf den Wert der Env-Datei.

> **Datenschutz:** Die Heimatposition gehört zu den Kartendaten und wird genau so gespeichert, wie du sie setzt, ohne Runden. Jeder, der die Karte ohne Anmeldung öffnen kann, sieht sie, und sie steht auf Screenshots. Wenn das stört, setze eine grobe Position (zwei oder drei Nachkommastellen sind etwa 1 km oder 100 m) oder schütze die Karte mit einer Anmeldung (`AUTH_SCOPE=all`).

### In der App setzen: Einstellungen > Heimatstandort

- **Karte:** Zoome mit dem Mausrad, mit zwei Fingern oder mit den Knöpfen **+** / **-**, und verschiebe die Karte durch Ziehen. Klicke oder tippe auf den Ort, um die Nadel dorthin zu setzen, und ziehe die Nadel, um sie zu korrigieren. Das **Fadenkreuz** zoomt auf die Nadel, die **Weltkugel** zeigt wieder die ganze Welt. Im höchsten Zoom sind es etwa 15 m pro Pixel.
- **Koordinaten:** Gib Breiten- und Längengrad (Dezimalgrad, Breite -90..90, Länge -180..180) in die beiden Felder ein. Die Nadel folgt.
- **Mein Standort:** Fragt den Browser nach der Position des Geräts (GPS am Handy, sonst WLAN und Mobilfunknetz). Der Browser fragt vorher um Erlaubnis und gibt die Position nur auf **https**-Seiten (oder `localhost`) weiter. Über reines `http://` mit einer LAN-Adresse zeigt der Knopf einen Hinweis; öffne die Karte dann über ihre https-Adresse oder gib die Koordinaten ein. Wird die Erlaubnis verweigert, sagt der Knopf das, und es ändert sich nichts. Die Genauigkeit, die das Gerät meldet («auf etwa 12 m genau»), wird angezeigt und als Kreis auf der Karte gezeichnet.
- **Erst ein Knopf übernimmt den Wert.** Nadel verschieben oder Position finden ändert nur die Felder.
- **In diesem Browser verwenden** speichert die Position im `localStorage` des Browsers (`crowdsec-map-home-location`). Sie verlässt den Browser nie. **Browserwert entfernen** löscht sie.
- **Für alle Geräte speichern** schreibt die Position auf den Server, sodass jeder Browser und jedes Gerät sie zeigt. Dafür braucht es einen Administrator (oder die eingebaute Anmeldung `AUTH_USER` / `AUTH_TOKEN`), wie bei jeder Servereinstellung; im Demo-Modus und ohne eingerichtete Anmeldung geht es nicht. Dabei wird auch der eigene Wert dieses Browsers entfernt, damit er dem Server folgt. **Serverwert entfernen** geht zurück auf `HOME_LAT` / `HOME_LON` oder den Standard.
- Bestehende Browserwerte und die beiden Umgebungsvariablen bleiben erhalten; nichts wird umgestellt oder geht verloren.
- Der Serverwert gehört zur Sicherung (Einstellungen > Backup). Eine KI (MCP) kann ihn nicht ändern.

### Wie genau kann die Karte sein?

Die eingebaute Karte zeigt nur Landesgrenzen (Natural Earth, 1:110 Mio.). Keine Städte, Strassen oder Küstendetails, und die Grenzen können einige Kilometer daneben liegen. Beim Hineinzoomen wird der Klick genauer (im höchsten Zoom etwa 15 m pro Pixel), aber innerhalb eines Landes gibt es auf der Karte nichts zur Orientierung. Für eine genaue Heimatposition nimm deshalb **Mein Standort** (Genauigkeit, wie das Gerät sie meldet) oder gib Koordinaten ein, die du aus irgendeiner Karte kopiert hast. Eine Strassenkarte bräuchte Kacheln von einem fremden Dienst. Der würde mitbekommen, welchen Ausschnitt du ansiehst, und deine IP-Adresse; das macht die App nicht.
