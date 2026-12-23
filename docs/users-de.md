# Benutzer und Rollen

English version: [users.md](users.md)

CrowdSec Map kann mehrere Logins mit je einer Rolle haben. Sie werden unter `Einstellungen > Benutzer` angelegt (nur für Admins sichtbar). Für bestehende Installationen ändert sich nichts: Der Login aus der env-Datei (`AUTH_USER` + `AUTH_PASSWORD` oder `AUTH_TOKEN`) funktioniert weiter und ist der erste Admin. Die Benutzerliste kann ihn weder entfernen noch aussperren.

## Rollen

| Rolle | Darf | Typisch für |
|---|---|---|
| Betrachter | Alles ansehen | Familie, Kollegen, ein Wandbildschirm |
| Bediener | Zusätzlich IPs sperren und entsperren (Ban IP, Delete decision), Allowlist-Einträge hinzufügen und entfernen | Wer Vorfälle bearbeitet |
| Admin | Zusätzlich Einstellungen, Meldungen, KI-Zugang (Tokens, OAuth-Connectoren), Backups und Wiederherstellung, Bouncer-Aufräumen, App-Update und Benutzerverwaltung | Der Besitzer |

Eine Änderung, die nirgends aufgeführt ist, braucht einen Admin. So steht eine neue Funktion nie versehentlich einer niedrigeren Rolle offen. Ein Betrachter sieht die Knöpfe zum Sperren und für die Allowlist nicht, ein Bediener sieht den Tab «Benutzer» nicht.

## Einrichten

1. Ein Login muss gesetzt sein (`AUTH_USER` + `AUTH_PASSWORD` oder `AUTH_TOKEN`). Benutzer brauchen ihn.
2. `Einstellungen > Benutzer` öffnen, Benutzernamen (Buchstaben, Ziffern, `. _ @ -`), ein Passwort mit mindestens 10 Zeichen und eine Rolle eingeben und `Benutzer hinzufügen` drücken.
3. Benutzername und Passwort der Person weitergeben. Sie meldet sich unter `Einstellungen > Einstellungen > Konto` an und kann dort ihr eigenes Passwort ändern.

Admins können die Rolle jederzeit ändern (gilt sofort), ein neues Passwort setzen (der Benutzer wird dadurch überall abgemeldet) oder den Benutzer löschen (seine Passkeys gehen mit).

## Anmelden

- **Mit `AUTH_SCOPE=actions`** darf weiterhin jeder die Karte ohne Anmeldung ansehen (Logzeilen, Diagnose, Honeypot-Sitzungen und Exporte brauchen immer eine Anmeldung). Angemeldet wird mit dem Formular unter `Einstellungen > Einstellungen > Konto`, mit einem Passkey oder mit der Passwortabfrage des Browsers, die beim Drücken eines Änderungsknopfs erscheint. Eine Sitzung aus Formular oder Passkey dauert 12 Stunden und endet mit `Abmelden`.
- **Mit `AUTH_SCOPE=all`** (Standard) zeigt der Browser seine Passwortabfrage, bevor die Seite lädt. Dort lassen sich beliebige Benutzernamen und Passwörter eingeben, auch die der angelegten Benutzer. Dafür müssen `AUTH_USER` und `AUTH_PASSWORD` gesetzt sein. Aus dieser Abfrage kann sich ein Browser nicht abmelden; für einen anderen Benutzer ein privates Fenster nutzen.
- **Passkeys** gehören dem Benutzer, der sie hinzugefügt hat (`Einstellungen > Einstellungen > Passkeys`). Sie brauchen HTTPS mit Domainnamen, siehe [README](../README.md#login).
- **Skripte** nutzen weiterhin `AUTH_TOKEN` (immer Admin). Ein Benutzer funktioniert auch mit HTTP Basic Auth.
- Zu viele falsche Passwörter von einer Adresse sperren diese Adresse für fünf Minuten. Die Sperre gilt auch für das Passwort des eingebauten `AUTH_USER`: Eine gesperrte Adresse wird auch mit dem richtigen Passwort abgewiesen, bis die fünf Minuten vorbei sind. Hinter einem Reverse Proxy mit privater Adresse `TRUST_PROXY=true` (Standard) lassen: Als echte Adresse gilt die erste von rechts, die nicht dein Proxy ist, ein gefälschter `X-Forwarded-For`-Header hilft also nicht. Hat dein Proxy eine öffentliche Adresse, trage sie in `TRUST_PROXY` ein (zum Beispiel `203.0.113.10`). Ohne Proxy `false` setzen, sonst kann jeder in deinem LAN den Header fälschen. Die Sperre pro Benutzername (40 Fehlversuche) gilt in jedem Fall.

## Gut zu wissen

- Passwörter liegen als scrypt-Hash in `data/users.json` (änderbar mit `USERS_FILE`). Die Datei ist **nicht** Teil des [Backups](backup-de.md); auf dem Datenvolume behalten oder die Benutzer nach einer Wiederherstellung neu anlegen.
- Eine App über OAuth verbinden (Claude-App, siehe [mcp-de.md](mcp-de.md)) und Tokens verwalten braucht einen Admin.
- Einstellungen, die ein KI-Client ändert (`set_config`), und die MCP-Tokens hängen nicht von der Benutzerliste ab; es gelten die Schalter unter `Einstellungen > KI-Zugang`.
- Jedes Konto kann einen zweiten Schritt mit einer Authenticator-App einschalten, siehe [two-factor-de.md](two-factor-de.md).
- Anmeldung über einen Identity Provider (Pocket ID, Authentik, Authelia ...) mit Rollen aus dessen Gruppen: siehe [oidc-de.md](oidc-de.md).
