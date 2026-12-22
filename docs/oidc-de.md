# Single Sign-on (OIDC)

English version: [oidc.md](oidc.md)

Statt ein Passwort einzutippen, melden sich Leute über einen Identity Provider an, den du schon betreibst: **Pocket ID**, Authentik, Authelia, Keycloak oder jeden anderen OpenID-Connect-Anbieter. Der Anbieter weiss, wer jemand ist und in welchen Gruppen die Person steckt; CrowdSec Map macht aus den Gruppen eine Rolle (Betrachter, Bediener, Admin, siehe [users-de.md](users-de.md)). Die Funktion ist **standardmässig aus**; für eine bestehende Installation ändert sich nichts.

## So funktioniert es

- Unter Einstellungen > Einstellungen > Konto erscheint ein Knopf `Mit <Name> anmelden`. Er schickt den Browser zum Anbieter und zurück (Authorization-Code-Ablauf mit PKCE, State und Nonce; das ID-Token prüft die Bibliothek `openid-client`).
- Die **Rolle kommt aus den Gruppen**, die der Anbieter schickt, bei jeder Anmeldung. Die höchste passende Rolle gilt. Wer in **keiner** der aufgeführten Gruppen ist, kommt nicht hinein, auch wenn der Anbieter die Person kennt.
- Ein Konto beim Anbieter wird an der Adresse des Anbieters und seiner dauerhaften Subject-ID erkannt, **nie an Name oder E-Mail**. Ein Konto beim Anbieter kann also keinen lokalen Benutzer und nicht den Login aus der Env-Datei übernehmen, auch wenn der Name gleich ist; es heisst dann `Name (SSO)`.
- Wird jemand in eine andere Gruppe verschoben, gilt die neue Rolle bei der nächsten Anmeldung, und offene Sitzungen enden. Wer aus allen Gruppen entfernt wird, ist beim nächsten Anmeldeversuch abgemeldet (eine offene Sitzung endet, sobald die Person sich wieder anmelden will, spätestens nach 12 Stunden).
- Der Login aus der Env-Datei (`AUTH_USER` + `AUTH_PASSWORD` oder `AUTH_TOKEN`) bleibt als Notausgang, falls der Anbieter ausfällt oder falsch eingestellt ist. Single Sign-on setzt ihn voraus.
- Konten vom Anbieter erscheinen unter Einstellungen > Benutzer mit dem Hinweis «Single Sign-on». Sie haben hier kein Passwort, keine Passkeys und keinen eigenen zweiten Schritt (nimm den des Anbieters); die Rolle lässt sich nicht von Hand setzen. `Löschen` meldet nur ab, bis sich die Person wieder anmeldet.
- Sitzungen sind wie bei den anderen Logins: 12 Stunden, `Abmelden` beendet sie nur in CrowdSec Map, nicht beim Anbieter.

## Voraussetzungen

- `AUTH_SCOPE=actions` und ein lokaler Login. Mit `AUTH_SCOPE=all` erscheint die Passwortabfrage des Browsers vor dem Laden der Seite, dort hat der Knopf keinen Platz; die App warnt dann im Log und lässt Single Sign-on aus.
- `APP_URL`, die Adresse, unter der man die App öffnet (`https://map.example.com`). Der Anbieter schickt den Browser zurück an `APP_URL/api/auth/oidc/callback`; weicht diese Adresse ab, setze `OIDC_REDIRECT_URL`. Die meisten Anbieter und auch Passkeys verlangen **HTTPS**, also stelle die App hinter deinen Reverse Proxy.
- Mindestens eine der drei Gruppenlisten.

## Einstellungen (Umgebungsvariablen)

| Variable | Bedeutung |
|---|---|
| `OIDC_ISSUER` | Adresse des Anbieters, z. B. `https://id.example.com`. Solange sie leer ist, ist Single Sign-on aus. |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Der Client, den du beim Anbieter anlegst (unten). |
| `OIDC_ADMIN_GROUPS`, `OIDC_OPERATOR_GROUPS`, `OIDC_VIEWER_GROUPS` | Gruppennamen, durch Komma getrennt, Gross- und Kleinschreibung zählt. Mitglieder werden Admin, Bediener oder Betrachter. Mindestens eine Liste muss gefüllt sein; wer in keiner steht, wird abgewiesen. |
| `OIDC_BUTTON_LABEL` | Text auf dem Knopf: `Mit <Text> anmelden`. Leer: «Mit Single Sign-on anmelden». |
| `OIDC_GROUPS_CLAIM` | Name des Claims mit den Gruppen. Standard `groups`. |
| `OIDC_SCOPES` | Anzufragende Scopes. Standard `openid profile email groups`. |
| `OIDC_REDIRECT_URL` | Rückkehradresse, falls sie nicht `APP_URL/api/auth/oidc/callback` ist. |
| `OIDC_ALLOW_HTTP` | `true` erlaubt einen Anbieter über reines `http://` (nur für einen Test in einem vertrauenswürdigen Netz). Standard aus. |

Wenn `OIDC_ISSUER` gesetzt ist und Single Sign-on trotzdem aus bleibt, nennen das Startlog und Einstellungen > Diagnose, was fehlt.

## Pocket ID

[Pocket ID](https://pocket-id.org) ist ein kleiner Anbieter mit Weboberfläche; die Anmeldung läuft nur mit Passkeys.

1. In Pocket ID die Gruppen anlegen, zum Beispiel `crowdsec-map-admins` und `crowdsec-map-viewers` (`User Groups`), und die Leute hinzufügen.
2. `OIDC Clients` > `Add OIDC Client`: Name `CrowdSec Map`, Callback-URL `https://map.example.com/api/auth/oidc/callback`, **PKCE** eingeschaltet lassen (es ist ein vertraulicher Client, kein öffentlicher). Unter `Allowed User Groups` kannst du schon beim Anbieter einschränken, wer die App überhaupt sieht.
3. **Client-ID** und **Client-Secret** in die Env-Datei übernehmen.
4. In der Env-Datei (oder im `environment:`-Block von Compose):

```env
APP_URL=https://map.example.com
AUTH_USER=patrick
AUTH_PASSWORD=...            # bleibt als Notausgang
AUTH_SCOPE=actions
OIDC_ISSUER=https://id.example.com
OIDC_CLIENT_ID=...
OIDC_CLIENT_SECRET=...
OIDC_ADMIN_GROUPS=crowdsec-map-admins
OIDC_VIEWER_GROUPS=crowdsec-map-viewers
OIDC_BUTTON_LABEL=Pocket ID
```

Pocket ID schreibt die **Namen** der Gruppen (`name`, nicht den Anzeigenamen) in den Claim `groups`, im ID-Token wie in Userinfo, sobald der Scope `groups` angefragt wird; das ist hier der Standard.

## Authentik

1. `Applications` > `Providers` > einen **OAuth2/OpenID Provider** anlegen: Client-Typ *Confidential*, Redirect-URI `https://map.example.com/api/auth/oidc/callback` (strikt), Signaturschlüssel nach Wahl, Scopes `openid`, `profile`, `email`. Dazu eine Application anlegen, die ihn nutzt.
2. Der Standard-Scope `profile` von Authentik enthält schon einen Claim `groups` mit den **Gruppennamen**; einen Scope `groups` gibt es dort nicht, setze also `OIDC_SCOPES=openid profile email`.
3. Issuer: `https://authentik.example.com/application/o/<application-slug>/` (mit dem Schrägstrich am Ende, genau wie beim «OpenID Configuration Issuer» des Providers).
4. Gruppen anlegen, Leute hineinsetzen und die Gruppen an die Application binden (Policy Binding), damit nur sie sie nutzen können.

## Authelia

In der Authelia-Konfiguration unter `identity_providers.oidc.clients` einen Client ergänzen:

```yaml
- client_id: 'crowdsec-map'
  client_name: 'CrowdSec Map'
  client_secret: '$pbkdf2-sha512$...'   # Hash mit: authelia crypto hash generate pbkdf2
  public: false
  authorization_policy: 'two_factor'
  require_pkce: true
  pkce_challenge_method: 'S256'
  redirect_uris:
    - 'https://map.example.com/api/auth/oidc/callback'
  scopes: ['openid', 'profile', 'email', 'groups']
  token_endpoint_auth_method: 'client_secret_basic'
```

`OIDC_CLIENT_SECRET` ist das Klartext-Secret, nicht der Hash. Issuer: deine Authelia-Adresse, z. B. `https://auth.example.com`. Je nach Version liefert Authelia `groups` im ID-Token oder nur über Userinfo; CrowdSec Map liest beides. Die Gruppen sind die Gruppennamen aus deiner Benutzerdatenbank (`groups:` eines Benutzers).

## Keycloak und andere

Jeder Anbieter mit Discovery (`/.well-known/openid-configuration`), Authorization-Code-Ablauf, PKCE S256 und einem Gruppen-Claim funktioniert. In Keycloak dem Client einen Mapper *Group Membership* hinzufügen (Claim-Name `groups`, «Full group path» **aus**).

## Gut zu wissen

- Teste mit einem zweiten Browser oder einem privaten Fenster und halte den lokalen Login bereit.
- Die Antwort des Anbieters wird vollständig geprüft: State und Nonce, PKCE, Signatur, Issuer, Audience und Ablauf des ID-Tokens sowie der Parameter `iss`, wenn der Anbieter ihn schickt. Ein Rücksprung gilt nur einmal und nur im Browser, der die Anmeldung gestartet hat. Zu viele Fehlversuche von einer Adresse sperren sie fünf Minuten (dieselbe Sperre wie bei falschen Passwörtern).
- Die Konten stehen wie die anderen Benutzer in `data/users.json` (nicht im [Backup](backup-de.md)). Das Client-Secret liegt nur in deiner Env-Datei.
- Eine App per OAuth für den KI-Zugang zu verbinden (Claude-App, siehe [mcp-de.md](mcp-de.md)) klappt auch für Admins, die sich über den Anbieter angemeldet haben.
- Der eigene Abmelden-Vorgang des Anbieters wird nicht aufgerufen, wenn du hier `Abmelden` drückst.
- KI-Verbindungen (Claude-App, Tokens), die jemand eingerichtet hat, laufen weiter, auch wenn die Person später ihre Rolle verliert, bis du sie unter Einstellungen > KI-Zugang widerrufst.
