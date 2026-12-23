# Gespeicherte Suchen und JSON-Export

English version: [saved-searches-export.md](saved-searches-export.md)

## Gespeicherte Suchen (Decisions)

Eine Suche in der Decisions-Ansicht besteht aus dem Suchtext und dem Filter der Origin-Kacheln (`CrowdSec`, `CAPI`, `Lists`, ...). Suchen, die du oft brauchst, kannst du speichern.

1. Suche wie gewohnt oder klicke eine Origin-Kachel an.
2. Öffne **Saved** neben dem Suchfeld, gib einen Namen ein und klicke **Save search**. Wer einen vorhandenen Namen verwendet, ersetzt diese Suche.
3. Später öffnest du **Saved** und klickst den Namen an: Suchtext und Origin-Filter sind wieder gesetzt. Das Kreuz neben dem Namen löscht die Suche.

Unter den gespeicherten Suchen zeigt **Recent** die letzten fünf Suchen, die du ausgeführt hast. So wiederholst du eine Suche, ohne sie zu speichern.

Gespeicherte und letzte Suchen liegen im Browser (`crowdsec-map-saved-searches`), bis zu 30 gespeicherte. Sie gehören zu den Browser-Einstellungen unter [Einstellungen > Backup](backup-de.md) und kommen nach einer Wiederherstellung zurück.

## JSON-Export

- **Decisions:** `Export` neben dem Suchfeld lädt **alle** Decisions herunter, die zur aktuellen Suche und zum Origin-Filter passen, nicht nur die Seite auf dem Bildschirm. Das geht auch bei Blocklisten mit zehntausenden Einträgen. Die Datei `crowdsec-decisions-JJJJ-MM-TT.json` enthält `exportedAt`, `cachedAt`, `filter` (Suche und Origin), `total` (alle Decisions), `count` (exportierte Decisions) und `decisions`. In der Datei sind die Decisions nicht pro IP gruppiert: ein Eintrag pro Decision. Hast du die Tabelle sortiert, gilt dieselbe Reihenfolge.
- **Alerts:** `Export JSON` in der Kopfzeile der Live-Tabelle (Recent security events) lädt die Ereignisse, die zu den aktuellen Live-Filtern passen, als `crowdsec-alerts-JJJJ-MM-TT.json` herunter (`exportedAt`, `count`, `alerts`). Das sind die Alerts, die die Live-Ansicht gerade hält, nicht der ganze Verlauf.

Der Export liest nur. Er braucht die Anmeldung immer, wenn eine eingerichtet ist, auch mit `AUTH_SCOPE=actions` (der Export listet alle Entscheidungen auf einmal und gehört darum nicht zur offenen Karte). Zum Skripten dient ein `AUTH_TOKEN` als Bearer-Token. Für Skripte gibt es dieselben Daten unter `GET /api/export/decisions?search=...&origin=...&sort=...&direction=asc|desc`. Im [Demo-Modus](demo-de.md) enthält der Export den Demo-Snapshot ohne die IPs, die du in der Simulation gelöscht oder auf die Allowlist gesetzt hast.
