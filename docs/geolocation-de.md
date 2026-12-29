# Geolokalisierung und Heimatstandort

English: [geolocation.md](geolocation.md)

Diese Seite erklärt, woher die Punkte auf der Karte kommen und wie die Heimat-Nadel gesetzt wird. Die Herkunft der Angreiferpositionen (CrowdSec-Daten, lokale GeoIP-Datenbank DB-IP Lite mit `geoip-lite` als Reserve, monatliches Update mit `GEOIP_UPDATE=false` abschaltbar) und die Provider-Abfrage (`ASN_LOOKUP=false` schaltet sie ab) sind in der [englischen Fassung](geolocation.md) ausführlich beschrieben.

## Heimat-Nadel

Die Heimat-Nadel ist das Ziel der Angriffslinien auf der Karte. Sie markiert deinen eigenen Server oder Standort. Sie ist auf allen Geräten gleich. Die höchste Stufe gewinnt:

| Rang | Quelle |
| --- | --- |
| 1 | Die Position, die unter **Einstellungen > Heimatstandort** gespeichert wurde (auf dem Server in `data/settings.json`) |
| 2 | Umgebungsvariablen `HOME_LAT` / `HOME_LON` |
| 3 | Eingebaute Standardposition |

Der erste Start dieser Version übernimmt `HOME_LAT` / `HOME_LON` in die gespeicherten Einstellungen (wie die anderen änderbaren Einstellungen), und ein später geänderter Wert in der Env-Datei wird wieder übernommen. **Serverwert entfernen** geht zurück auf den Wert der Env-Datei. Eine Position, die eine ältere Version in einem Browser gemerkt hat, gilt dort noch, bis du einmal speicherst; Speichern entfernt sie.

> **Datenschutz:** Die Heimatposition gehört zu den Kartendaten und wird genau so gespeichert, wie du sie setzt, ohne Runden. Jeder, der die Karte ohne Anmeldung öffnen kann, sieht sie, und sie steht auf Screenshots. Wenn das stört, setze eine grobe Position (zwei oder drei Nachkommastellen sind etwa 1 km oder 100 m) oder schütze die Karte mit einer Anmeldung (`AUTH_SCOPE=all`).

### In der App setzen: Einstellungen > Heimatstandort

- **Karte:** Zoome mit dem Mausrad, mit zwei Fingern oder mit den Knöpfen **+** / **-**, und verschiebe die Karte durch Ziehen. Klicke oder tippe auf den Ort, um die Nadel dorthin zu setzen, und ziehe die Nadel, um sie zu korrigieren. Das **Fadenkreuz** zoomt auf die Nadel, die **Weltkugel** zeigt wieder die ganze Welt. Im höchsten Zoom sind es etwa 15 m pro Pixel.
- **Koordinaten:** Gib Breiten- und Längengrad (Dezimalgrad, Breite -90..90, Länge -180..180) in die beiden Felder ein. Die Nadel folgt.
- **Mein Standort:** Fragt den Browser nach der Position des Geräts (GPS am Handy, sonst WLAN und Mobilfunknetz). Der Browser fragt vorher um Erlaubnis und gibt die Position nur auf **https**-Seiten (oder `localhost`) weiter. Über reines `http://` mit einer LAN-Adresse zeigt der Knopf einen Hinweis; öffne die Karte dann über ihre https-Adresse oder gib die Koordinaten ein. Wird die Erlaubnis verweigert, sagt der Knopf das, und es ändert sich nichts. Die Genauigkeit, die das Gerät meldet («auf etwa 12 m genau»), wird angezeigt und als Kreis auf der Karte gezeichnet.
- **Erst «Speichern» übernimmt den Wert.** Nadel verschieben oder Position finden ändert nur die Felder.
- **Speichern** schreibt die Position auf den Server, sodass jeder Browser und jedes Gerät sie zeigt. Dafür braucht es einen Administrator (oder die eingebaute Anmeldung `AUTH_USER` / `AUTH_TOKEN`), wie bei jeder Servereinstellung; im Demo-Modus und ohne eingerichtete Anmeldung geht es nicht. Dabei wird auch ein alter Wert entfernt, den dieser Browser noch von einer früheren Version hat.
- Der Serverwert gehört zur Sicherung (Einstellungen > Backup). Eine KI (MCP) kann ihn nicht ändern.

### Wie genau kann die Karte sein?

Die eingebaute Karte zeigt nur Landesgrenzen (Natural Earth, 1:110 Mio.). Keine Städte, Strassen oder Küstendetails, und die Grenzen können einige Kilometer daneben liegen. Beim Hineinzoomen wird der Klick genauer (im höchsten Zoom etwa 15 m pro Pixel), aber innerhalb eines Landes gibt es auf der Karte nichts zur Orientierung. Für eine genaue Heimatposition nimm deshalb **Mein Standort** (Genauigkeit, wie das Gerät sie meldet) oder gib Koordinaten ein, die du aus irgendeiner Karte kopiert hast. Eine Strassenkarte bräuchte Kacheln von einem fremden Dienst. Der würde mitbekommen, welchen Ausschnitt du ansiehst, und deine IP-Adresse; das macht die App nicht.
