# Verlauf: Wiederholungstäter und Trends

Die History-Ansicht hat drei Modi, oben umschaltbar.

## Recurring

Gruppiert die gespeicherten Alerts nach IP, /24 (IPv6: /64), ASN, Land oder Szenario und zeigt, an wie vielen Tagen eine Gruppe vorkam. Ein Klick auf eine Zeile zeigt die IPs und die Details einer IP.

## Waves

Fasst Angriffswellen zusammen: viele verschiedene IPs eines Anbieters (gruppiert nach AS-Nummer) mit demselben Szenario in kurzer Zeit. Eine Welle braucht mindestens 5 verschiedene IPs, und eine Pause von mehr als 6 Stunden beginnt eine neue Welle. Jede Zeile zeigt Anbieter, Szenario, Anzahl IPs und Log-Ereignisse, das Hauptland, erste und letzte Sichtung und «aktiv», solange die letzte Sichtung weniger als 6 Stunden zurückliegt. Beim Überfahren einer Zeile erscheinen Beispiel-IPs. Der Zeitraum folgt der Auswahl 7/30/90 Tage. Alerts ohne AS-Nummer werden nicht berücksichtigt.

Die Wellen werden nur aus der lokalen History-Datenbank berechnet; CrowdSec wird nichts gefragt, und das Ergebnis wird wie die anderen History-Antworten zwischengespeichert. Die Ansicht verarbeitet also nicht jede Minute alle Alerts neu.

API: `GET /api/history/waves?days=7&minIps=5` (`minIps` 3 bis 100).

### Eine Welle mit einem Knopf sperren

Mit `ACTIONS_ENABLED=true`, einem CrowdSec-Container und einem Operator-Login hat jede Wellenzeile einen Knopf **Welle sperren**. Er sperrt die IP-Adressen, die in dieser Welle gesehen wurden, nicht den ganzen Adressraum des Anbieters (eine Welle kann von einem grossen Anbieter wie Google kommen). Der Klick fragt zuerst den Server, was passieren würde, und zeigt es an: «23 IPs von AS15169 für 24 Stunden sperren?» mit der Dauer (15 Minuten bis 7 Tage, nie dauerhaft) und der Zahl der übersprungenen Adressen. Erst nach «Bestätigen» wird gesperrt.

Übersprungen werden (Grund beim Überfahren): schon gesperrte Adressen, interne Adressen (LAN, Loopback, VPN), die Adresse dieses Servers, deine eigenen Geräte (Einstellungen > Meine Geräte), die Adresse, von der du arbeitest, und alles auf einer Allowlist. Der Server findet die Adressen selbst in der gespeicherten History; der Browser nennt nur die Welle. Eine Welle mit mehr als 300 Adressen wird abgelehnt statt abgeschnitten. Die Sperren tragen in CrowdSec den Grund «Attack wave: Anbieter / Szenario».

API: `POST /api/actions/ban-wave` mit `asNumber`, `scenario`, `firstSeen` (wie in der Wellenliste), `duration` und optional `dryRun: true` (zählt nur). Braucht wie die anderen Sperr-Aktionen die Operator-Rolle. Im Demo-Modus nur simuliert.

## Trends

Zeigt die Entwicklung im gewählten Zeitraum (7, 30 oder 90 Tage):

- **Log-Ereignisse pro Tag oder Woche.** Ein Balken pro Tag oder pro Kalenderwoche (Montag bis Sonntag, UTC). Leere Tage bleiben als Lücke sichtbar. Beim Überfahren eines Balkens erscheinen die genauen Zahlen. Die Wahl «Per day / Per week» merkt sich der Browser.
- **Summen.** Log-Ereignisse und verschiedene IPs im Zeitraum, dazu die Veränderung gegenüber dem vorherigen Zeitraum gleicher Länge.
- **Neue Länder und neue ASNs.** Länder und ASNs, deren erste gespeicherte Beobachtung im Zeitraum liegt, mit Log-Ereignissen, IPs und dem Zeitpunkt des ersten Auftretens. Alerts ohne Land oder AS-Namen bleiben aussen vor. Provider werden nach AS-Nummer zusammengefasst: Ein Provider, den CrowdSec unter zwei Namen meldet (z. B. `GOOGLE-CLOUD-PLATFORM` und `Google LLC`), zählt einmal, und ein bekannter Provider erscheint nicht als neu. Ältere Einträge zählen nach Name, bis sie aus dem Verlauf herausfallen.

Alles wird aus der lokalen Verlaufsdatenbank (`HISTORY_DATABASE_FILE`) berechnet. Sie kennt nur, was CrowdSec Map aufgezeichnet hat und noch aufbewahrt (`HISTORY_RETENTION_DAYS`, Standard 90). Ein Land oder ASN, das früher als dieser Bereich auftrat, gilt wieder als neu. Wurde weniger als ein Zeitraum lang aufgezeichnet, heisst «neu» «erstmals nach dem ersten aufgezeichneten Tag gesehen». Die Ansicht weist darauf hin.

API: `GET /api/history/trends?days=30&bucket=day|week`, mit denselben Login-Regeln und demselben Cache wie die anderen Lese-Endpunkte.

**Aufzeichnung ohne offene Karte.** Der Verlauf füllt sich auch, wenn niemand die Karte offen hat: Der Server fragt jede Minute CrowdSec nur nach den Alerts der letzten 15 Minuten (nie nach der ganzen Alert-Liste) und speichert sie; diese Abfrage teilt er mit den Meldungen «möglicher Erfolg». War die Karte gestoppt oder CrowdSec eine Weile nicht erreichbar, holt der nächste erfolgreiche Lauf die verpasste Zeit einmal nach (höchstens 24 Stunden zurück). Alerts werden unter ihrer ID gespeichert, Überschneidungen zählen nichts doppelt. Im Demo-Modus und wenn `DATA_SOURCE` nicht `auto` oder `lapi-alerts` ist, ist die Aufzeichnung aus; sie braucht wie das übrige Alert-Lesen den Watcher-Login (`LAPI_LOGIN`/`LAPI_PASSWORD`). Ein Fehler wird pro Fehlerart einmal ins Log geschrieben.
