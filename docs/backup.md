# Backup and restore

Settings > Backup saves your setup as one JSON file and restores it later, for example after moving to a new server or a new browser.

## What is in the file

| Part | Content |
| --- | --- |
| Browser settings | Everything CrowdSec Map keeps in the browser: theme, refresh interval, home pin, hide internal IPs, filters, saved searches, table sort order, table column order and visibility, timeline rows |
| AI access (MCP) | On/off switch, the switches for actions, and the tokens (name, access level, creation date, SHA-256 hash) |. Apps connected through OAuth are not included; connect them again after a restore. Users, passwords and passkeys (`data/users.json`, `data/passkeys.json`) are not included either
| App settings | The settings changed in Settings > Notifications or by an AI through `set_config` (`data/settings.json`), not the env file values |
| Allowlists | Every CrowdSec allowlist with its entries, notes (descriptions) and expiry times. Only included when the Docker socket is set up |

Not included: passkeys, `AUTH_*` passwords, LAPI credentials, environment variables, history, the audit log and CrowdSec's own decisions. Keep the environment (compose file or Unraid template) in your own backup.

## Tokens are hashes only

The app never stores a token, only its hash, so the backup cannot contain one either. After a restore the same tokens work again, because the hash matches. Nobody can read a token out of the file. Still treat the file as private: it shows your allowlisted addresses and which AI access exists.

## Make a backup

1. Settings > Backup > **Download backup**.
2. Log in if asked. The file `crowdsec-map-backup-YYYY-MM-DD.json` is saved.

## Restore

1. Settings > Backup > **Choose backup file…** and pick the file. A summary is shown.
2. Tick or untick **Also restore allowlist entries**.
3. **Restore now**. The page reloads when it is done.

What a restore does:

- Browser settings are written to this browser.
- AI access: the switches are replaced by the saved ones. Tokens are added by id; existing tokens stay and at most 10 tokens exist. MCP actions stay off if MCP was off in the backup.
- App settings: the saved values are set again; values this version does not accept are skipped.
- Allowlists: missing entries are added with their note. Entries that already exist or have expired are skipped. A temporary entry keeps its remaining time. This needs `ACTIONS_ENABLED=true` and `CROWDSEC_CONTAINER` (Docker socket); without them restore without the allowlist option.

## Login required

Backup and restore are POST requests and need a login (`AUTH_USER`/`AUTH_PASSWORD` or `AUTH_TOKEN`), also with `AUTH_SCOPE=actions`. Without a configured login they are refused. They are not available in demo mode.

## API

- `POST /api/backup/export` with header `X-CrowdSec-Map-Action: 1` and optional body `{"settings": {"crowdsec-map-theme": "light"}}`: returns the backup JSON.
- `POST /api/backup/import` with the same header and body `{"file": <backup>, "allowlists": true}`: restores it and returns what was done.
