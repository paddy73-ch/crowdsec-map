# Sicherung und Wiederherstellung

Unter Einstellungen > Backup speichert CrowdSec Map die Einrichtung in einer JSON-Datei und stellt sie später wieder her, zum Beispiel nach einem Serverumzug oder in einem neuen Browser.

## Was in der Datei steht

| Teil | Inhalt |
| --- | --- |
| Browser-Einstellungen | Alles, was CrowdSec Map im Browser merkt: Design, Aktualisierungsintervall, Heimat-Pin, interne IPs ausblenden, Filter, gespeicherte Suchen, Sortierung der Tabellen, Reihenfolge und Sichtbarkeit der Tabellenspalten, Zeitleisten-Zeilen |
| KI-Zugang (MCP) | Ein/Aus-Schalter, Schalter für Aktionen und die Tokens (Name, Zugriffsstufe, Erstelldatum, SHA-256-Hash) |. Über OAuth verbundene Apps sind nicht enthalten; nach einer Wiederherstellung neu verbinden. Benutzer, Passwörter und Passkeys (`data/users.json`, `data/passkeys.json`) sind ebenfalls nicht enthalten
| App-Einstellungen | Die unter Einstellungen > Notifications oder von einer KI per `set_config` geänderten Einstellungen (`data/settings.json`), nicht die Werte der env-Datei |
| Allowlists | Jede CrowdSec-Allowlist mit Einträgen, Notizen (Beschreibungen) und Ablaufzeiten. Nur enthalten, wenn der Docker-Socket eingerichtet ist |

Nicht enthalten: Passkeys, `AUTH_*`-Passwörter, LAPI-Zugangsdaten, Umgebungsvariablen, Verlauf, das Audit-Log und die Decisions von CrowdSec selbst. Die Umgebung (Compose-Datei oder Unraid-Template) bitte separat sichern.

## Tokens nur als Hash

Die App speichert nie ein Token, nur dessen Hash. Darum kann auch die Sicherung kein Token enthalten. Jeder Token-Eintrag und die KI-Zugang-Schalter sind außerdem mit einem Geheimnis signiert, das diese Installation für sich behält und nie exportiert. Wird eine Sicherung auf derselben Installation wiederhergestellt, auf der sie erstellt wurde, werden die Schalter genau wie gesichert zurückgesetzt und dieselben Tokens funktionieren wieder, weil Hash und Signatur beide passen. Eine Sicherung von einer anderen Installation, oder eine, die vor dieser Signatur erstellt wurde, stellt alles andere wie gewohnt wieder her, lässt aber die KI-Zugang-Schalter und Tokens unangetastet, statt ihnen blind zu vertrauen. Aus der Datei kann niemand ein Token lesen. Die Datei trotzdem privat halten: sie zeigt deine freigegebenen Adressen und welche KI-Zugänge es gibt.

Ein widerrufenes Token bleibt auch nach einer Wiederherstellung widerrufen: In den ersten 5 Minuten nach dem Widerruf kann eine ältere Sicherung einen versehentlichen Widerruf noch rückgängig machen, danach bleibt ein widerrufenes Token widerrufen, selbst mit einer signierten Sicherung von davor.

## Sicherung erstellen

1. Einstellungen > Backup > **Download backup**.
2. Bei Bedarf anmelden. Die Datei `crowdsec-map-backup-JJJJ-MM-TT.json` wird gespeichert.

## Wiederherstellen

1. Einstellungen > Backup > **Choose backup file…** und die Datei wählen. Eine Zusammenfassung erscheint.
2. **Also restore allowlist entries** an- oder abwählen.
3. **Restore now**. Danach lädt die Seite neu.

Was die Wiederherstellung macht:

- Browser-Einstellungen werden in diesen Browser geschrieben.
- KI-Zugang: Die Schalter und Tokens werden nur übernommen, wenn die Sicherung von derselben Installation signiert wurde; sonst bleiben sie genau, wie sie sind. Werden sie übernommen, kommen Tokens per ID dazu, vorhandene bleiben und es gibt höchstens 10, und Aktionen bleiben aus, wenn MCP in der Sicherung aus war.
- App-Einstellungen: Die gespeicherten Werte werden wieder gesetzt; Werte, die diese Version nicht annimmt, werden übersprungen.
- Allowlists: Fehlende Einträge werden mit ihrer Notiz ergänzt. Vorhandene und abgelaufene Einträge werden übersprungen. Ein befristeter Eintrag behält seine Restzeit. Dafür braucht es `ACTIONS_ENABLED=true` und `CROWDSEC_CONTAINER` (Docker-Socket); sonst ohne die Allowlist-Option wiederherstellen.

## Anmeldung nötig

Sicherung und Wiederherstellung sind POST-Anfragen und brauchen eine Anmeldung (`AUTH_USER`/`AUTH_PASSWORD` oder `AUTH_TOKEN`), auch mit `AUTH_SCOPE=actions`. Ohne eingerichtete Anmeldung werden sie abgelehnt. Im Demo-Modus sind sie nicht verfügbar.

## API

- `POST /api/backup/export` mit Header `X-CrowdSec-Map-Action: 1` und optionalem Body `{"settings": {"crowdsec-map-theme": "light"}}`: liefert die Sicherung als JSON.
- `POST /api/backup/import` mit demselben Header und Body `{"file": <Sicherung>, "allowlists": true}`: stellt sie wieder her und meldet, was gemacht wurde.
