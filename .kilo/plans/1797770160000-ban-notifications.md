# Plan: Ban-Benachrichtigungen per Webhook (Home Assistant) und Gotify

## Ziel
Bei **neuen eigenen Bans** (Entscheidungs-Origin `crowdsec`, nicht `CAPI`/`lists`) eine Benachrichtigung senden über:
- Webhook (Home Assistant): POST mit JSON-Payload an konfigurierte URL
- Gotify: POST Nachricht (getrennte Env-Vars von den Update-Benachrichtigungen)

Optional einschränkbar auf bestimmte Szenarien. Ausgelöst bei jedem Live-Daten-Refresh (`/api/attacks`), niemals blockierend, nie im Demo-Modus und nie bei Sample-/Demo-Daten.

## Gewählte Entscheidungen (Option A, bestätigt)

- Master-Switch `BAN_NOTIFY_ENABLED` (default `false`). Ohne ihn wird nichts gesendet.
- Eigene Gotify-Vars für Bans: `BAN_NOTIFY_GOTIFY_URL`, `BAN_NOTIFY_GOTIFY_TOKEN` (Update-Notify behält `GOTIFY_URL`/`GOTIFY_TOKEN`).
- Webhook: `BAN_NOTIFY_WEBHOOK_URL` (Home Assistant Webhook-URL, Trailing Slash wird entfernt).
- Szenario-Filter: `BAN_NOTIFY_SCENARIOS` (kommasepariert, leer = alle Szenarien). Einträge werden wie gespeicherte Szenarien normalisiert (`crowdsecurity/`-Prefix entfernt, Vergleich kleingeschrieben).
- Herkunfts-Filter: nur `canonicalDecisionOrigin(origin).key === "crowdsec"` (CrowdSec/LOWER), also keine CAPI- und keine Listen-Bans.
- Startup-Seeding: beim ersten `trackBans`-Aufruf (leerer vorheriger Zustand) werden aktive Bans **nicht** als neu gemeldet, sondern nur als bekannt vorgemerkt. Erst danach hinzukommende Bans lösen Benachrichtigungen aus.
- Benachrichtigungstexte auf Englisch (UI-Sprache der App).
- Nicht blockierend: Fehler werden geloggt (`console.error`), das Dashboard-Antwort-Objekt wird nicht verzögert oder fehlerhaft.
- Ausgenommen: `config.demoMode` sowie `data.source === "sample"` / `"demo-snapshot"`.

## Geänderte / neue Stellen

1. `server/config.js`
   - `banNotifyEnabled: parseBoolean(process.env.BAN_NOTIFY_ENABLED, false)`
   - `banNotifyWebhookUrl: trimTrailingSlash(process.env.BAN_NOTIFY_WEBHOOK_URL || "")`
   - `banNotifyGotifyUrl: trimTrailingSlash(process.env.BAN_NOTIFY_GOTIFY_URL || "")`
   - `banNotifyGotifyToken: process.env.BAN_NOTIFY_GOTIFY_TOKEN || ""`
   - `banNotifyScenarios: parseList(process.env.BAN_NOTIFY_SCENARIOS || "")`

2. `server/banTracker.js`
   - `trackBans(activeBans, now)` liefert künftig `{ ended: {ip: status}, added: [ban-Objekte] }` statt nur des ended-Objekts.
   - `added` = aktive Bans, deren IP nicht im vorherigen `state.active` stand (bisheriger Stand, aus `data/ban-tracker.json` geladen).
   - Modulinterne `seeded`-Markierung: bei erstem Aufruf mit leerem vorherigen Zustand `added = []`, danach normale Ermittlung.

3. `server/banNotify.js` (neu)
   - `banNotificationsEnabled()`: `config.banNotifyEnabled && !config.demoMode`.
   - `notifyNewBans(bans, source)`: früh return bei disabled / sample / demo-snapshot / ohne konfigurierten Kanal; filtert Origin `crowdsec` plus Szenario-Filter; sendet pro Ban parallel Webhook (JSON) und Gotify (Message, Priority 5, Click-Link auf `config.appUrl` falls gesetzt); Fehler pro Kanal fangen und loggen.
   - Webhook-Payload: `{ event: "ban", ip, scenario, origin, country, duration, createdAt, notifiedAt: ISO, url?: string }`.
   - Gotify: Title `New CrowdSec ban: <ip>`, Message mit IP/Szenario/Origin/Land/Duration, `client::notification.click.url` auf App-URL.

4. `server/index.js`
   - In `buildAttacksResponse`: `const { ended: endedBans, added: newBans } = ...trackBans(...)` (wenn nicht demo und keine Warnung).
   - `notifyNewBans(newBans, data.source).catch(...)` fire-and-forget nach dem Response-Build (hält die Antwort nicht auf).

5. `.env.example`: neue Zeilen für `BAN_NOTIFY_ENABLED`, `BAN_NOTIFY_WEBHOOK_URL`, `BAN_NOTIFY_GOTIFY_URL`, `BAN_NOTIFY_GOTIFY_TOKEN`, `BAN_NOTIFY_SCENARIOS` mit Kommentaren.

6. `README.md`: ENV-Tabelle-Zeilen für die fünf neuen Variablen; Feature-Bullet unter Dashboard Features (Neue Bans -> Benachrichtigung). Keine Änderung an `CHANGELOG.md` oder `package.json`-Version (release-please).

7. Tests
   - `test/banTracker.test.js`: Fälle für `added` (neuer Ban wird gelistet, bekannter nicht, Seeding beim ersten Aufruf, entfernte und wiederkehrende Bans).
   - `test/banNotify.test.js`: Origin-Filter (CAPI ausgeschlossen), Szenario-Filter (leer = alle, Liste restrikt, `crowdsecurity/`-Prefix in Config-Einträgen), Demo-/disabled-/sample-Shortcircuits (kein Fetch), Payload-Struktur (Fetch-Mock).

## Ausstehende/implizite Entscheidungen
- Keine. Paket `node-fetch` nicht nötig (globaler `fetch` wie in `updateNotify.js`/`lapiAuth.js`).

## Validierung
- `node --test "test/**/*.test.js"` (bestehende ~75 Tests plus neue müssen grün sein)
- `npm run lint` (eslint)
- `npm run build` (Vite build betrifft nur Client; Server-Änderungen sind reiner Node-Code, dennoch Teil des CI)
- Manuell: Webhook-URL auf einen Test-Endpoint zeigen, neuen crowdsec-Ban erzeugen, Gotify/Webhook-Nachricht prüfen; CAPI-Ban darf nicht melden; Szenario-Filter wirkt.

## Dokumentation
- `README.md` (Englisch). Es gibt kein `README-de.md`; weitere German-Docs (`docs/home-assistant.md`) nur bei Bedarf ergänzen.
