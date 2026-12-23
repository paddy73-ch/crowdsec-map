# Verlauf: Wiederholungstäter und Trends

Die History-Ansicht hat zwei Modi, oben umschaltbar.

## Recurring

Gruppiert die gespeicherten Alerts nach IP, /24, ASN, Land oder Szenario und zeigt, an wie vielen Tagen eine Gruppe vorkam. Ein Klick auf eine Zeile zeigt die IPs und die Details einer IP.

## Trends

Zeigt die Entwicklung im gewählten Zeitraum (7, 30 oder 90 Tage):

- **Log-Ereignisse pro Tag oder Woche.** Ein Balken pro Tag oder pro Kalenderwoche (Montag bis Sonntag, UTC). Leere Tage bleiben als Lücke sichtbar. Beim Überfahren eines Balkens erscheinen die genauen Zahlen. Die Wahl «Per day / Per week» merkt sich der Browser.
- **Summen.** Log-Ereignisse und verschiedene IPs im Zeitraum, dazu die Veränderung gegenüber dem vorherigen Zeitraum gleicher Länge.
- **Neue Länder und neue ASNs.** Länder und ASNs, deren erste gespeicherte Beobachtung im Zeitraum liegt, mit Log-Ereignissen, IPs und dem Zeitpunkt des ersten Auftretens. Alerts ohne Land oder AS-Namen bleiben aussen vor. Provider werden nach AS-Nummer zusammengefasst: Ein Provider, den CrowdSec unter zwei Namen meldet (z. B. `GOOGLE-CLOUD-PLATFORM` und `Google LLC`), zählt einmal, und ein bekannter Provider erscheint nicht als neu. Ältere Einträge zählen nach Name, bis sie aus dem Verlauf herausfallen.

Alles wird aus der lokalen Verlaufsdatenbank (`HISTORY_DATABASE_FILE`) berechnet. Sie kennt nur, was CrowdSec Map aufgezeichnet hat und noch aufbewahrt (`HISTORY_RETENTION_DAYS`, Standard 90). Ein Land oder ASN, das früher als dieser Bereich auftrat, gilt wieder als neu. Wurde weniger als ein Zeitraum lang aufgezeichnet, heisst «neu» «erstmals nach dem ersten aufgezeichneten Tag gesehen». Die Ansicht weist darauf hin.

API: `GET /api/history/trends?days=30&bucket=day|week`, mit denselben Login-Regeln und demselben Cache wie die anderen Lese-Endpunkte.
