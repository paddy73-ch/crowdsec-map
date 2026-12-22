# Sprache der Oberfläche

English version: [languages.md](languages.md)

CrowdSec Map gibt es auf Englisch und Deutsch. Öffne `Einstellungen > Einstellungen > Sprache` und wähle `Automatisch (Browsersprache)`, `English` oder `Deutsch`. Die Seite lädt einmal neu, wenn du die Sprache änderst.

- Automatisch folgt der Sprache deines Browsers: Deutsch, wenn er auf Deutsch steht, sonst Englisch.
- Die Wahl liegt im Browser (`crowdsec-map-language`) und gehört zu den Browser-Einstellungen unter [Einstellungen > Backup](backup-de.md).
- Szenarionamen, CrowdSec-Herkünfte und Texte aus CrowdSec oder aus Logdateien bleiben unverändert. Einige Meldungen des Servers (Ergebnisse der Diagnose, Meldungen an deine Kanäle) sind weiterhin englisch.
- Die deutschen Texte verwenden die Schweizer Schreibweise (`ss` statt `ß`).

## Sprache hinzufügen

Der englische Text im Code ist der Schlüssel. `t("Live attacks")` zeigt den englischen Text und schlägt ihn für jede andere Sprache in `src/i18n/<Code>.json` nach.

1. Kopiere `src/i18n/de.json` nach `src/i18n/<Code>.json` und übersetze die Werte. Die `{Platzhalter}` bleiben genau gleich.
2. Trage die Datei in `src/i18n/index.js` ein (`LANGUAGES` und `loaders`).
3. Starte `pnpm test`. `test/i18n.test.js` schlägt fehl, wenn ein Text fehlt, nicht mehr gebraucht wird oder andere Platzhalter hat.

Neue Texte der Oberfläche laufen über `t()` (für Einzahl und Mehrzahl über `tp()`). Den deutschen Text trägst du im selben Pull Request in `de.json` ein.
