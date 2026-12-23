# Demo-Modus

`DEMO_MODE=true` (siehe `docker-compose.demo.yml`) startet CrowdSec Map ohne Verbindung zu CrowdSec, mit einem bereinigten Snapshot. Die öffentliche Demo unter https://crowdsec-map-demo.paddy73.ch nutzt ihn.

## Simulierte Aktionen

Besucher können die Schreibfunktionen ausprobieren, es wird aber nichts ausgeführt:

- **Delete decision** und **Add to allowlist** (dauerhaft, 15 Minuten, 1 Stunde, 24 Stunden) in der Detailansicht eines Ereignisses in Live.
- **Ban IP** in der Decisions-Ansicht (wird geprüft, der neue Ban erscheint aber nicht in der Liste). Netz-Sperren (`203.0.113.0/24`) werden genauso geprüft und simuliert.
- **Add** und **Remove** auf der Seite Whitelists.

Der Server startet kein `cscli`, nutzt den Docker-Socket nicht und spricht keine LAPI an. Er prüft nur die Eingabe und antwortet „ok, simuliert“. Die Änderung wird im Browser des Besuchers gespeichert (Local Storage, Schlüssel `crowdsec-map-demo-state`) und bei der nächsten Abfrage im Header `X-Demo-State` mitgeschickt. In der Liste Decisions fehlen dann die IPs, die dieser Besucher gelöscht oder auf die Allowlist gesetzt hat, und die Seite Whitelists zeigt ihre Einträge neben ein paar Beispieleinträgen aus den reservierten Dokumentationsbereichen (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`). Befristete Einträge laufen wie in CrowdSec ab.

Der Server speichert nichts, deshalb sehen Besucher die Änderungen der anderen nie, und ein Neustart ändert nichts. **Reset demo changes** auf der Seite Whitelists löscht den Zustand im Browser.

## Beispieldaten

Damit jede Seite etwas zeigt, erzeugt der Demo-Modus beim Start erfundene Daten. Der Generator ist vom Datum abhängig, ein Neustart liefert also dieselben Daten und doppelt nichts. Alle Adressen stammen aus reservierten Beispielbereichen (`198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `192.0.2.0/24`), die Namen sind erfunden.

- **Verlauf und Trends:** rund 60 Tage Alerts in der Verlaufsdatenbank der Demo mit leicht steigendem Trend, damit der Vergleich über 30 Tage funktioniert.
- **Honeypot:** zwei Wochen erfundene Cowrie-Sitzungen (Passwörter, Befehle, ein Download) in der Honeypot-Datenbank der Demo. Der Tab ist auch ohne `HONEYPOT_LOG_DIR` sichtbar.
- **Protection:** sieben Tage erfundene Proxy-Anfragezahlen für fünf Beispiel-Hostnamen (`*.example.net`), samt Client-IPs hinter blockierten Anfragen. Die Seite zeigt im Demo-Modus keine Warnung „keine lesbaren Logs“.
- **Aktive Bans:** Der Zähler in der Seitenleiste und die Liste Bans zeigen die Entscheidungen aus dem Snapshot mit Zeiten relativ zu jetzt. Deine simulierten Löschungen und Allowlist-Einträge nehmen sie im Browser aus Zähler und Liste.
- **Notifications:** Die Seite wird so gezeigt, wie sie aussähe, mit einem Hinweis; Speichern ist aus.
- **Bouncer:** vier Beispiel-Bouncer, einer davon absichtlich veraltet.
- **Diagnostics:** ein Beispielergebnis eines gesunden Setups, mit einer Beispieltabelle der Log-Quellen, Beispielzahlen der Bouncer, einem Beispiel-Hub-Status und einem Beispiel-Szenario in der Simulation; die Zeilen sagen, dass es Beispiele sind.
- **AI access (MCP):** zwei Beispiel-Tokens (eines davon eine verbundene App) und ein kurzes Audit-Log. Alles ist nur lesbar: Es lässt sich nichts einschalten oder anlegen, und `/mcp` selbst bleibt zu (HTTP 403).

Weiterhin gesperrt im Demo-Modus: Sicherung und Wiederherstellung, der Update-Knopf, Ban-Benachrichtigungen, die Schreibfunktionen von MCP und alles, was eine Anmeldung oder Zugangsdaten braucht.
