# Users and roles

German version: [users-de.md](users-de.md)

CrowdSec Map can have several logins with a role each. Add them in `Settings > Users` (visible to admins only). Nothing changes for an existing installation: the login from the env file (`AUTH_USER` + `AUTH_PASSWORD`, or `AUTH_TOKEN`) keeps working and is the first admin. It cannot be removed or locked out by the user list.

## Roles

| Role | May | Typical use |
|---|---|---|
| Viewer | Look at everything | Family, colleagues, a wall display |
| Operator | Also ban and unban IPs (Ban IP, Delete decision), add and remove allowlist entries | The person who handles incidents |
| Admin | Also change settings, notifications, AI access (tokens, OAuth connectors), backups and restores, run the bouncer cleanup, update the app, manage users | The owner |

A change that is not listed anywhere needs an admin, so a new function is never open to a lower role by accident. A viewer does not see the ban and allowlist buttons; an operator does not see the Users tab.

## Set up

1. Make sure a login is set (`AUTH_USER` + `AUTH_PASSWORD`, or `AUTH_TOKEN`). Users need it.
2. Open `Settings > Users`, enter a user name (letters, digits, `. _ @ -`), a password of at least 10 characters and a role, then press `Add user`.
3. Hand the user name and password to the person. They sign in under `Settings > Settings > Account` and can change their own password there.

Admins can change a role at any time (it applies at once), set a new password (this signs the user out everywhere) or delete the user (their passkeys go too).

## Signing in

- **With `AUTH_SCOPE=actions`** everyone can still look at the map without logging in (log lines, diagnostics, honeypot sessions and exports always need a login). Sign in with the form under `Settings > Settings > Account`, with a passkey, or with the browser's password prompt that appears when you press a change button. A session from the form or a passkey lasts 12 hours and can be ended with `Sign out`.
- **With `AUTH_SCOPE=all`** (default) the browser shows its password prompt before the page loads. Type any user name and password there, including those of the users you added, so `AUTH_USER` and `AUTH_PASSWORD` must be set. A browser cannot sign out of that prompt; use a private window to try another user.
- **Passkeys** belong to the user who added them (`Settings > Settings > Passkeys`). They need HTTPS with a domain name, see the [README](../README.md#login).
- **Scripts** keep using `AUTH_TOKEN` (always admin). A user can also be used with HTTP Basic Auth.
- Too many wrong passwords from one address lock that address for five minutes. The lock also applies to the built-in `AUTH_USER` password: a locked address is refused even with the right password until the five minutes are over. Behind a reverse proxy on a private address keep `TRUST_PROXY=true` (default): the real address is the first one from the right that is not your proxy, so a forged `X-Forwarded-For` header does not help. If your proxy has a public address, list it in `TRUST_PROXY` (for example `203.0.113.10`). Without a proxy set `false`, otherwise anyone on your LAN can forge the header. The lock per user name (40 failures) applies in every case.

## Good to know

- Passwords are stored as scrypt hashes in `data/users.json` (change with `USERS_FILE`). The file is **not** part of the [backup](backup.md); keep it on the data volume or add the users again after a restore.
- Connecting an app through OAuth (Claude app, see [mcp.md](mcp.md)) and managing tokens need an admin.
- Settings changed by an AI client (`set_config`) and the MCP tokens do not depend on the user list; they follow the switches in `Settings > AI access`.
- Each account can add a second step with an authenticator app, see [two-factor.md](two-factor.md).
- Sign-in through an identity provider (Pocket ID, Authentik, Authelia ...) with roles from its groups: see [oidc.md](oidc.md).
