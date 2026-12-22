# Single sign-on (OIDC)

German version: [oidc-de.md](oidc-de.md)

Instead of typing a password, people can sign in through an identity provider you already run: **Pocket ID**, Authentik, Authelia, Keycloak or any other OpenID Connect provider. The provider decides who they are and which groups they are in; CrowdSec Map turns the groups into a role (viewer, operator, admin, see [users.md](users.md)). It is **off by default**; nothing changes for an existing installation.

## How it works

- Settings > Settings > Account gets a button `Sign in with <name>`. It sends the browser to the provider and back (authorization code flow with PKCE, state and nonce; the ID token is checked by the `openid-client` library).
- The **role comes from the groups** the provider sends, at every sign-in. The highest matching role wins. Someone who is in **none** of the listed groups is not let in, even though the provider knows them.
- A provider account is recognised by the provider's address and its permanent subject id, **never by name or e-mail**. An account at the provider can therefore not take over a local user or the login from the env file that happens to have the same name; it gets `name (SSO)` instead.
- Moving someone to another group changes the role at their next sign-in and ends their open sessions. Removing them from all groups signs them out at the next attempt (an open session ends once they try to sign in again, at the latest after 12 hours).
- The login from the env file (`AUTH_USER` + `AUTH_PASSWORD`, or `AUTH_TOKEN`) stays as the way back in if the provider is down or misconfigured. Single sign-on needs it.
- Accounts from the provider show up in Settings > Users with the label "Single sign-on". They have no password and no passkeys here, and no second step of their own (use the provider's); the role cannot be set by hand. `Delete` only signs them out until they sign in again.
- Sessions are the same as for the other logins: 12 hours, `Sign out` ends it in CrowdSec Map only, not at the provider.

## Needs

- `AUTH_SCOPE=actions` and a local login. With `AUTH_SCOPE=all` the browser's own password prompt appears before the page loads, so there is no place for the button; the app then logs a warning and keeps single sign-on off.
- `APP_URL`, the address people open the app with (`https://map.example.com`). The provider sends the browser back to `APP_URL/api/auth/oidc/callback`; set `OIDC_REDIRECT_URL` instead if that address differs. **HTTPS** is required by most providers and by passkeys, so put the app behind your reverse proxy.
- At least one of the three group lists.

## Settings (environment variables)

| Variable | Meaning |
|---|---|
| `OIDC_ISSUER` | Address of the provider, e.g. `https://id.example.com`. Single sign-on is off while this is empty. |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | The client you create at the provider (below). |
| `OIDC_ADMIN_GROUPS`, `OIDC_OPERATOR_GROUPS`, `OIDC_VIEWER_GROUPS` | Group names, comma separated, upper and lower case matter. Members become admin, operator or viewer. At least one list must be filled; someone in none of them is refused. |
| `OIDC_BUTTON_LABEL` | Text on the button: `Sign in with <label>`. Empty: "Sign in with single sign-on". |
| `OIDC_GROUPS_CLAIM` | Name of the claim with the groups. Default `groups`. |
| `OIDC_SCOPES` | Scopes to request. Default `openid profile email groups`. |
| `OIDC_REDIRECT_URL` | Return address if it is not `APP_URL/api/auth/oidc/callback`. |
| `OIDC_ALLOW_HTTP` | `true` allows a provider on plain `http://` (a test setup in a trusted network only). Default off. |

Settings > Diagnostics and the startup log say what is missing when `OIDC_ISSUER` is set but single sign-on stays off.

## Pocket ID

[Pocket ID](https://pocket-id.org) is a small provider with a web interface; people sign in with passkeys only.

1. In Pocket ID create the groups, for example `crowdsec-map-admins` and `crowdsec-map-viewers` (`User Groups`), and add the people to them.
2. `OIDC Clients` > `Add OIDC Client`: name `CrowdSec Map`, callback URL `https://map.example.com/api/auth/oidc/callback`, keep **PKCE** on (it is a confidential client, not a public one). Under `Allowed User Groups` you can restrict who may even see the app at the provider.
3. Copy the **client ID** and **client secret** into the env file.
4. In the env file (or the compose `environment:` block):

```env
APP_URL=https://map.example.com
AUTH_USER=patrick
AUTH_PASSWORD=...            # stays as the emergency exit
AUTH_SCOPE=actions
OIDC_ISSUER=https://id.example.com
OIDC_CLIENT_ID=...
OIDC_CLIENT_SECRET=...
OIDC_ADMIN_GROUPS=crowdsec-map-admins
OIDC_VIEWER_GROUPS=crowdsec-map-viewers
OIDC_BUTTON_LABEL=Pocket ID
```

Pocket ID puts the group **names** (`name`, not the display name) in the `groups` claim of the ID token and of userinfo as soon as the `groups` scope is requested, which is the default here.

## Authentik

1. `Applications` > `Providers` > create an **OAuth2/OpenID Provider**: client type *Confidential*, redirect URI `https://map.example.com/api/auth/oidc/callback` (strict), signing key of your choice, scopes `openid`, `profile`, `email`. Create an application that uses it.
2. Authentik's default `profile` scope already contains a `groups` claim with the **group names**; the scope `groups` itself does not exist there, so set `OIDC_SCOPES=openid profile email`.
3. Issuer: `https://authentik.example.com/application/o/<application-slug>/` (with the trailing slash, exactly as in the provider's `OpenID Configuration Issuer`).
4. Create groups, put people in them and bind the groups to the application (a policy binding), so only they can use it.

## Authelia

Add a client to `identity_providers.oidc.clients` in Authelia's configuration:

```yaml
- client_id: 'crowdsec-map'
  client_name: 'CrowdSec Map'
  client_secret: '$pbkdf2-sha512$...'   # hash made with: authelia crypto hash generate pbkdf2
  public: false
  authorization_policy: 'two_factor'
  require_pkce: true
  pkce_challenge_method: 'S256'
  redirect_uris:
    - 'https://map.example.com/api/auth/oidc/callback'
  scopes: ['openid', 'profile', 'email', 'groups']
  token_endpoint_auth_method: 'client_secret_basic'
```

`OIDC_CLIENT_SECRET` is the plain secret, not the hash. Issuer: your Authelia address, e.g. `https://auth.example.com`. Depending on the version Authelia delivers `groups` in the ID token or only through userinfo; CrowdSec Map reads both. Groups are the group names from your user database (`groups:` of a user).

## Keycloak and others

Any provider that offers discovery (`/.well-known/openid-configuration`), the authorization code flow, PKCE S256 and a groups claim works. In Keycloak add a *Group Membership* mapper (claim name `groups`, "Full group path" **off**) to the client.

## Good to know

- Test with a second browser or a private window, and keep the local login at hand.
- The provider's answer is checked completely: state and nonce, PKCE, signature, issuer, audience and expiry of the ID token, and the `iss` parameter when the provider sends it. A callback can be used once and only by the browser that started the sign-in. Too many failed attempts from one address lock that address for five minutes (the same lock as for wrong passwords).
- Accounts are stored in `data/users.json` like the other users (not part of the [backup](backup.md)). The client secret only lives in your env file.
- Connecting an app through OAuth for AI access (Claude app, see [mcp.md](mcp.md)) works for admins who signed in through the provider as well.
- The provider's own sign-out is not called when you press `Sign out` here.
- AI connectors (Claude app, tokens) that someone connected keep working when that person later loses their role, until you revoke them in Settings > AI access.
