# Warum wurde diese IP gesperrt?

Öffne die Details einer IP (Klick in einer Tabelle oder Tipp auf den Link in einer Ban-Meldung). Der Block **Warum wurde diese IP gesperrt?** hat einen Knopf **Anzeigen**. Er listet die Alerts, die CrowdSec zu dieser IP hat, und zu jedem Alert die HTTP-Anfragen dahinter: Status, Methode, Host und Pfad. Das sind die Angaben, die CrowdSec mit dem Alert mitschickt; Logdateien werden nicht gelesen. Pro Alert erscheinen bis zu 10 Anfragen, manche Szenarien liefern keine.

- Geheimnisse in Pfaden sind maskiert (`/api/webhook/***`), wie im Log-Viewer: Webhook-IDs (auch n8n `/webhook-test/`, `/webhook-waiting/`), Freigabe-Links (`/share/<Schlüssel>`, `/s/<Token>`) und die Werte von Parametern wie `token`, `code`, `state`, `reset_token`, `authSig`, `password`, `api_key`. Das gilt auch, wenn die URL kodiert ist (`%3Ftoken%3D`).
- Es braucht ein Login, sobald eines eingerichtet ist, auch mit `AUTH_SCOPE=actions` (die Anfragen können private Pfade zeigen). Lesen dürfen alle Rollen.
- War es kein Angriff, erledigen die Knöpfe **Sperre aufheben** und **1 Stunde erlauben** oben im selben Fenster das (sie brauchen `ACTIONS_ENABLED` und ein Operator-Login, siehe [Benachrichtigungen](notifications-de.md)).
- IPs, die **nur** durch eine **Blockliste** gesperrt wurden (Community-Liste CAPI oder eine abonnierte Liste), haben auf deinem Server keinen Alert. Für sie gibt es keinen Knopf und keine Anmeldung: der Block zeigt direkt die Sperre aus der Entscheidungsliste (Fenster aus dem Tab Sperren), zum Beispiel *Gesperrt durch CAPI (Community-Blockliste) · Grund: http:scan · kein Vorfall auf diesem Server*. Bei einer abonnierten Liste steht *Gesperrt durch lists (abonnierte Sperrliste) · Grund: …*. Hat die IP auch eine eigene Sperre, bleibt der Knopf. Wird das Fenster von woanders geöffnet (z. B. Verlauf, Link in einer Meldung), fragt der Knopf nur diese eine IP bei CrowdSec ab, nie die ganze Entscheidungsliste und zeigt dann dieselbe Sperre.

Solange der Knopf **Warten…** zeigt, wartet die Karte auf deine Anmeldung (Passkey- oder Passwort-Abfrage des Browsers) oder auf CrowdSec; ein Hinweis unter dem Knopf sagt das.

API: `GET /api/ip/<ip>/why`.

## Von der App selbst gesperrt (Home Assistant)

Manche Apps sperren eine Adresse nach fehlgeschlagenen Logins selbst. Home Assistant trägt sie in `ip_bans.yaml` ein und hebt die Sperre nie auf; danach bekommt jede Anfrage dieses Geräts `403`. Eine Handy-App, die es weiter versucht, sieht dann wie ein Angriff aus, und CrowdSec sperrt die Adresse ebenfalls.

Wurde jede Anfrage hinter den Alerts einer IP mit `403` beantwortet (mindestens zwei), zeigt der Block den Hinweis **Möglicherweise von der App selbst gesperrt**. Das ist nur ein Hinweis aus dem 403-Muster: die Sperrliste der App kann die Map nicht lesen. Ist es dein eigenes Gerät, entferne die Adresse aus `ip_bans.yaml` (je nach Version auch unter Einstellungen > System > Reparaturen in Home Assistant), starte Home Assistant neu und erlaube die IP hier für eine Stunde. Honeypot-Alerts lösen den Hinweis nie aus.
