# Interface language

German version: [languages-de.md](languages-de.md)

CrowdSec Map is available in English and German. Open `Settings > Settings > Language` and choose `Automatic (browser language)`, `English` or `Deutsch`. The page reloads once when you change it.

- Automatic follows the language of your browser: German if it is German, English otherwise.
- The choice is stored in the browser (`crowdsec-map-language`) and is part of the browser settings in [Settings > Backup](backup.md).
- Scenario names, CrowdSec origins and texts that come from CrowdSec or from log files stay as they are. A few messages from the server (diagnostics results, notifications to your channels) are still English.
- German texts use Swiss spelling (`ss` instead of `ß`).

## Adding a language

The English text in the code is the key. `t("Live attacks")` shows the text as it is in English and looks it up in `src/i18n/<code>.json` for every other language.

1. Copy `src/i18n/de.json` to `src/i18n/<code>.json` and translate the values. Keep the `{placeholders}` exactly as they are.
2. Register the file in `src/i18n/index.js` (`LANGUAGES` and `loaders`).
3. Run `pnpm test`. `test/i18n.test.js` fails if a text is missing, unused or has different placeholders.

New texts in the interface go through `t()` (or `tp()` for singular and plural). Add the German text to `de.json` in the same pull request.
