# Two-factor sign-in (TOTP)

German version: [two-factor-de.md](two-factor-de.md)

Each account can ask for a second step when it signs in with the login form: a 6-digit code from an authenticator app (Google Authenticator, Aegis, 1Password, Bitwarden, Microsoft Authenticator and so on, standard TOTP). It is **off by default** and chosen per account, so nothing changes for an existing installation until someone turns it on.

## Turn it on

1. Sign in with user name and password under `Settings > Settings > Account` (`AUTH_SCOPE=actions`, see below).
2. Open `Two-factor sign-in`, press `Turn on` and enter your password.
3. Scan the QR code with the app (or type the key in), enter the 6-digit code it shows, press `Turn on`.
4. Save the **ten recovery codes** (password manager or paper). Each works once if the phone is lost. They are shown only this once.

The QR code is drawn by the app itself; the secret goes to no other service. Every account turns it on for itself, the built-in login from the env file included (it needs `AUTH_USER` + `AUTH_PASSWORD`; a login with `AUTH_TOKEN` only has no password to protect).

Turning two-factor on or off ends the account's other sessions; the browser you are using stays signed in.

## Signing in

After the right password the form asks for the code. A recovery code works in the same field. A code works once, even inside its 30-second window, and the app accepts the code of the step before and after (clock drift of the phone).

Wrong codes are counted: after every fifth wrong code in a row the account's code step is locked for 30 minutes, doubling each time up to a day (a right code ends the streak). Wrong codes also count towards the usual lock per address and user name, see [users.md](users.md). Someone who knows the password can use this to lock you out of the code step for a while; the lock lives in memory, so restarting the container clears it, or an admin resets the account.

## What two-factor covers, and what it does not

| Way in | With two-factor on |
|---|---|
| Login form (Settings > Account) | Password **and** code |
| Browser password prompt, HTTP Basic Auth | **Refused** for that account: a prompt cannot take a code |
| Passkey | Accepted only when the passkey confirmed the person (PIN, fingerprint, face), which is a second factor of its own. Otherwise sign in with password and code |
| `AUTH_TOKEN` (scripts, Home Assistant) | Unchanged. It is a separate key, treat it like a password; use a viewer user without two-factor or the token for scripts |
| AI access (MCP tokens, OAuth connector) | Unchanged. They have their own tokens. Connecting an app through OAuth needs an admin who is signed in through the form |
| Setting up, turning off, new recovery codes | Ask for the password again; turning off and new codes also for a current code |

### `AUTH_SCOPE=all`

With `AUTH_SCOPE=all` the browser's own password prompt appears before the page loads, and it cannot ask for a code. So two-factor is **not offered** there (Settings shows why) and needs `AUTH_SCOPE=actions` (reading stays open, changes ask for the login). If an account has two-factor and the scope is changed to `all`, that account can no longer pass the browser prompt, and the log warns about it at startup. Fix: set `AUTH_SCOPE=actions` again, or switch two-factor off as described below. Behind a reverse proxy with its own login (Authelia and so on) you do not need this feature.

## If the phone and the recovery codes are lost

- Another admin: `Settings > Users`, `Reset 2FA` next to the account (also for the built-in login). The account's sessions end; it signs in with the password alone and can set two-factor up again.
- Nobody else: on the server, switch it off for one account and restart the container (the app keeps the users in memory):

  ```sh
  docker exec crowdsec-map node server/resetTotp.js <user name>
  docker exec crowdsec-map node server/resetTotp.js --builtin    # the login from the env file
  docker restart crowdsec-map
  ```

  With the Compose setup use the container name of your service. You can also edit `data/users.json` by hand: delete the `totp` block of the user (for the built-in login: `builtin.totp`) while the container is stopped.
- `AUTH_TOKEN` keeps working in any case and can reach `Settings > Users` for an admin reset.

## Good to know

- The secret and the hashes of the unused recovery codes live in `data/users.json` (`USERS_FILE`, file mode 600), next to the password hashes. Recovery codes are stored as SHA-256 hashes; the TOTP secret has to be readable by the app, so protect the file like the env file. It is **not** part of the [backup](backup.md).
- Keep the server clock right (NTP), codes depend on it.
- Accounts that sign in through an identity provider ([oidc.md](oidc.md)) use the provider's second step; this one is not offered to them.
