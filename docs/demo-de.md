# Demo-Modus

`DEMO_MODE=true` (siehe `docker-compose.demo.yml`) startet CrowdSec Map ohne Verbindung zu CrowdSec, mit einem bereinigten Snapshot. Die öffentliche Demo unter https://crowdsec-map-demo.paddy73.ch nutzt ihn.

## Simulierte Aktionen

Besucher können die Schreibfunktionen ausprobieren, es wird aber nichts ausgeführt:

- **Delete decision** und **Add to allowlist** (dauerhaft, 15 Minuten, 1 Stunde, 24 Stunden) in der Detailansicht eines Ereignisses in Live.
- **Add** und **Remove** auf der Seite Whitelists.

Der Server startet kein `cscli`, nutzt den Docker-Socket nicht und spricht keine LAPI an. Er prüft nur die Eingabe und antwortet „ok, simuliert“. Die Änderung wird im Browser des Besuchers gespeichert (Local Storage, Schlüssel `crowdsec-map-demo-state`) und bei der nächsten Abfrage im Header `X-Demo-State` mitgeschickt. In der Liste Decisions fehlen dann die IPs, die dieser Besucher gelöscht oder auf die Allowlist gesetzt hat, und die Seite Whitelists zeigt ihre Einträge neben ein paar Beispieleinträgen aus den reservierten Dokumentationsbereichen (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`). Befristete Einträge laufen wie in CrowdSec ab.

Der Server speichert nichts, deshalb sehen Besucher die Änderungen der anderen nie, und ein Neustart ändert nichts. **Reset demo changes** auf der Seite Whitelists löscht den Zustand im Browser.

Weiterhin gesperrt im Demo-Modus: Sicherung und Wiederherstellung, der Update-Knopf, Ban-Benachrichtigungen, die Schreibfunktionen von MCP und alles, was eine Anmeldung oder Zugangsdaten braucht.
