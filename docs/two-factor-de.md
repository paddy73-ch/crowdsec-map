# Zwei-Faktor-Anmeldung (TOTP)

English version: [two-factor.md](two-factor.md)

Jedes Konto kann beim Anmelden mit dem Login-Formular einen zweiten Schritt verlangen: einen 6-stelligen Code aus einer Authenticator-App (Google Authenticator, Aegis, 1Password, Bitwarden, Microsoft Authenticator und andere, Standard-TOTP). Sie ist **standardmässig aus** und wird pro Konto gewählt. Für eine bestehende Installation ändert sich also nichts, bis jemand sie einschaltet.

## Einschalten

1. Melde dich mit Benutzername und Passwort unter `Einstellungen > Einstellungen > Konto` an (`AUTH_SCOPE=actions`, siehe unten).
2. Öffne `Zwei-Faktor-Anmeldung`, drücke `Einschalten` und gib dein Passwort ein.
3. Scanne den QR-Code mit der App (oder tippe den Schlüssel ein), gib den 6-stelligen Code ein, den sie anzeigt, und drücke `Einschalten`.
4. Speichere die **zehn Wiederherstellungscodes** (Passwortmanager oder Papier). Jeder gilt einmal, falls das Handy verloren geht. Sie werden nur dieses eine Mal angezeigt.

Den QR-Code zeichnet die App selbst, das Geheimnis geht an keinen anderen Dienst. Jedes Konto schaltet sie für sich ein, auch der eingebaute Login aus der Env-Datei (er braucht `AUTH_USER` + `AUTH_PASSWORD`; ein Login nur mit `AUTH_TOKEN` hat kein Passwort, das man schützen könnte).

Das Ein- oder Ausschalten beendet die übrigen Sitzungen des Kontos; der Browser, in dem du gerade bist, bleibt angemeldet.

## Anmelden

Nach dem richtigen Passwort fragt das Formular nach dem Code. Ein Wiederherstellungscode funktioniert im selben Feld. Ein Code gilt nur einmal, auch innerhalb seiner 30 Sekunden, und die App nimmt auch den Code des Schritts davor und danach an (Uhr des Handys geht etwas falsch).

Falsche Codes werden gezählt: Nach jedem fünften falschen Code in Folge ist der Code-Schritt des Kontos 30 Minuten gesperrt, jedes Mal doppelt so lang, bis höchstens einen Tag (ein richtiger Code beendet die Serie). Falsche Codes zählen ausserdem für die übliche Sperre pro Adresse und Benutzername, siehe [users-de.md](users-de.md). Wer das Passwort kennt, kann dich damit für eine Weile vom Code-Schritt aussperren; die Sperre liegt im Speicher, ein Neustart des Containers hebt sie auf, oder ein Admin setzt das Konto zurück.

## Was die Zwei-Faktor-Anmeldung abdeckt und was nicht

| Zugang | Mit Zwei-Faktor |
|---|---|
| Login-Formular (Einstellungen > Konto) | Passwort **und** Code |
| Passwortabfrage des Browsers, HTTP Basic Auth | Für dieses Konto **abgelehnt**: Eine Abfrage kann keinen Code entgegennehmen |
| Passkey | Nur angenommen, wenn der Passkey die Person bestätigt hat (PIN, Fingerabdruck, Gesicht). Das ist ein eigener zweiter Faktor. Sonst mit Passwort und Code anmelden |
| `AUTH_TOKEN` (Skripte, Home Assistant) | Unverändert. Es ist ein eigener Schlüssel, behandle es wie ein Passwort; für Skripte das Token oder einen Betrachter ohne Zwei-Faktor verwenden |
| KI-Zugang (MCP-Tokens, OAuth-Connector) | Unverändert, sie haben eigene Tokens. Eine App per OAuth zu verbinden braucht einen Admin, der über das Formular angemeldet ist |
| Einrichten, Ausschalten, neue Wiederherstellungscodes | Fragen erneut nach dem Passwort; Ausschalten und neue Codes auch nach einem aktuellen Code |

### `AUTH_SCOPE=all`

Mit `AUTH_SCOPE=all` erscheint die Passwortabfrage des Browsers, bevor die Seite lädt, und sie kann keinen Code abfragen. Darum wird die Zwei-Faktor-Anmeldung dort **nicht angeboten** (die Einstellungen sagen, warum) und braucht `AUTH_SCOPE=actions` (Ansehen bleibt offen, Änderungen fragen nach dem Login). Hat ein Konto Zwei-Faktor und der Scope wird auf `all` gestellt, kommt dieses Konto nicht mehr durch die Browserabfrage, und das Log warnt beim Start davor. Abhilfe: wieder `AUTH_SCOPE=actions` setzen oder Zwei-Faktor wie unten beschrieben ausschalten. Hinter einem Reverse Proxy mit eigenem Login (Authelia und so weiter) brauchst du diese Funktion nicht.

## Handy und Wiederherstellungscodes sind weg

- Ein anderer Admin: `Einstellungen > Benutzer`, `2FA zurücksetzen` beim Konto (auch für den eingebauten Login). Die Sitzungen des Kontos enden; es meldet sich mit dem Passwort allein an und kann Zwei-Faktor neu einrichten.
- Sonst niemand: Auf dem Server für ein Konto ausschalten und den Container neu starten (die App hält die Benutzer im Speicher):

  ```sh
  docker exec crowdsec-map node server/resetTotp.js <Benutzername>
  docker exec crowdsec-map node server/resetTotp.js --builtin    # der Login aus der Env-Datei
  docker restart crowdsec-map
  ```

  Beim Compose-Setup den Containernamen deines Dienstes verwenden. Du kannst auch `data/users.json` von Hand bearbeiten: den Block `totp` des Benutzers löschen (beim eingebauten Login `builtin.totp`), während der Container gestoppt ist.
- `AUTH_TOKEN` funktioniert in jedem Fall weiter und erreicht `Einstellungen > Benutzer` für einen Admin-Reset.

## Gut zu wissen

- Das Geheimnis und die Hashes der unbenutzten Wiederherstellungscodes liegen in `data/users.json` (`USERS_FILE`, Dateirechte 600), neben den Passwort-Hashes. Wiederherstellungscodes werden als SHA-256-Hash gespeichert; das TOTP-Geheimnis muss für die App lesbar sein, schütze die Datei also wie die Env-Datei. Sie ist **nicht** Teil des [Backups](backup-de.md).
- Halte die Serveruhr richtig (NTP), die Codes hängen davon ab.
- Konten, die sich über einen Identity Provider anmelden ([oidc-de.md](oidc-de.md)), nutzen dessen zweiten Schritt; dieser hier wird ihnen nicht angeboten.
