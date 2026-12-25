# Setup assistant

The setup helper prepares CrowdSec Map for an existing Docker-based or native Linux CrowdSec installation:

```bash
sudo scripts/autosetup-crowdsec-map.sh
```

The helper is for **new installations**. For an existing install with your own Compose file, change single settings by hand, see [Existing installation with your own Compose file](installation.md#existing-installation-with-your-own-compose-file).

It creates a CrowdSec machine login for Alerts, a bouncer key for Decisions, and optionally a Compose override containing read-only Investigation log mounts. Secrets are written to `.env`; the file is restricted to mode `600`. Existing credentials are retained unless `--rotate` is explicitly supplied.

## First-run settings

After the credentials the script offers the settings most installs need. Existing values in `.env` are never replaced:

- **Login:** `AUTH_USER` (default `admin`, change with `--auth-user`), a random 24-character `AUTH_PASSWORD` that is printed once, and `AUTH_SCOPE=actions` (viewing the map stays open, changes need the login). Use `--auth yes|no|ask`.
- **Action buttons:** `ACTIONS_ENABLED=true` for Delete decision, Allowlist IP and Ban IP. Only offered when a login exists and the Docker socket is enabled. Use `--actions yes|no|ask`.
- **Time zone:** `TZ` is taken from the host (needed for the daily digest hour) and passed to the container by `docker-compose.image.yml`.

When the script runs without a terminal, nothing is changed unless you pass `--auth yes` or `--actions yes`. Proxy log paths (found in the acquisition) and one notification channel are covered below; MCP and OIDC are still set in `.env` or in Settings. Store the generated password in a password manager.

## Ban messages

The script can set up one channel (Gotify, ntfy or a webhook), enable `BAN_NOTIFY_ENABLED`, store `APP_URL` for the links in the messages and send a test message. Interactive: it asks for the channel, the URL and the token (hidden input). Non-interactive:

```bash
printf '%s\n' "$GOTIFY_APP_TOKEN" | sudo scripts/autosetup-crowdsec-map.sh \
  --notify gotify --notify-url http://gotify:80 --notify-token-stdin --app-url http://192.168.1.10:8088
```

The token never appears in the process arguments. Nothing is changed when notifications are already configured. If the test message fails, the settings stay saved and the script only warns. More channels and filters: [notifications.md](notifications.md).

## Protection view logs

Proxy access logs found in the acquisition (names containing `access`, `proxy-host`, `zoraxy`, `traefik`, `caddy`, `npm`, or paths under `nginx`, `apache2`, `httpd`; error logs are skipped) are written to `PROTECTION_LOG_PATHS` using the same read-only mounts as the Investigation. An existing `PROTECTION_LOG_PATHS` is kept. The format must be one the Protection view reads, see [reverse-proxies.md](reverse-proxies.md).

## Setup steps in Diagnostics

Settings > Diagnostics starts with the line **Setup steps**. It shows for login, action buttons, proxy logs, ban messages and time zone whether they are set up (✓) or missing (○). For every missing step there is the finished command to copy, with a switch between **Docker** (the setup script, run as root or with `sudo` in front; it needs a `git clone` of the repository, because the `scripts` folder is not part of the image), **Own Compose** (the lines for the env file of your own Compose service, e.g. `crowdsec-map.env`; then recreate only that service with `docker compose up -d --no-deps crowdsec-map`) and **Unraid** (the values for the container template). If CrowdSec Map runs from the image only or from your own Compose file (no `scripts` folder on the server), use **Own Compose**: the script is meant for a fresh install and would create its own `.env`. The commands contain placeholders such as `<choose a long password>`, never values of the running app.

The app does not start the scripts itself: they change the configuration on the server, and the container has no rights there. Run the command on the server, then press the refresh button in Diagnostics. A step counts as done when the login exists, `ACTIONS_ENABLED=true` with `CROWDSEC_CONTAINER` is set, `PROTECTION_LOG_PATHS` is set or readable proxy access logs are found at the default path, ban messages are enabled with a channel, and `TZ` is not `UTC`.

## Check an installation

```bash
sudo scripts/autosetup-crowdsec-map.sh --check
```

The command checks environment values and the corresponding CrowdSec registrations without printing secret values.

## Acquisition log detection

The helper automatically detects the running container that provides `cscli`, reads the active LAPI listen port, and builds the internal Docker URL. If detection is ambiguous, it asks for the correct value. `--container` and `--lapi-url` remain available as explicit overrides.

If no CrowdSec container is found but a working host `cscli` is available, native mode is selected automatically. It can also be forced with `--native`. In native mode:

- machine and bouncer credentials are created with the host `cscli`;
- Acquisition paths are read directly from the host configuration;
- host log files are mounted read-only into CrowdSec Map;
- `host.docker.internal:host-gateway` is added to the generated Compose file;
- the default Map URL becomes `http://host.docker.internal:<detected-port>`.

The native LAPI must listen on an address reachable from Docker. If CrowdSec is bound only to `127.0.0.1` or `::1`, the helper prints a warning. Adjust `api.server.listen_uri` in CrowdSec before starting the Map and restrict access with the host firewall.

File acquisition detection is enabled by default. It reads paths from the legacy `/etc/crowdsec/acquis.yaml` and the preferred `/etc/crowdsec/acquis.d/*.yaml` files inside the CrowdSec container. Use `--no-detect-logs` to skip it.

Only paths backed by Docker bind mounts can be mapped automatically. Journald, Docker, Loki, Kafka, CloudWatch and network datasources do not expose ordinary files to CrowdSec Map. Unmappable entries are reported and skipped.

Review the generated override before starting the stack:

```bash
docker compose -f docker-compose.image.yml -f docker-compose.autosetup.yml config
docker compose -f docker-compose.image.yml -f docker-compose.autosetup.yml up -d
```

## CrowdSec CTI API key

The CTI key is different from the local LAPI machine password and bouncer key. It cannot be generated with `cscli`.

1. Sign in to the [CrowdSec Console](https://app.crowdsec.net/).
2. Open **Settings → CTI API Keys**.
3. Select **New Key** and choose the available quota option.
4. Copy the generated key.
5. Store it without putting it in shell history or the process arguments:

   ```bash
   sudo scripts/autosetup-crowdsec-map.sh --cti-key-stdin
   ```

The Community plan currently includes a small free monthly quota, so CrowdSec Map caches successful lookups. See the official [CTI API key guide](https://docs.crowdsec.net/u/console/ip_reputation/api_keys_premium) and [Enrichment API documentation](https://docs.crowdsec.net/u/cti_api/enrichment_api/).

Test a key directly if required:

```bash
read -rsp "CTI API key: " CTI_KEY; echo
curl -fsS -H "x-api-key: $CTI_KEY" \
  https://cti.api.crowdsec.net/v2/smoke/1.1.1.1
unset CTI_KEY
```

## Options

```text
--container NAME       Override automatic CrowdSec container detection
--native               Force native host CrowdSec mode
--lapi-url URL         Override the detected internal LAPI URL
--env-file PATH        Environment file to update
--override-file PATH   Generated Compose override
--detect-logs          Discover file acquisitions (default)
--no-detect-logs       Skip Investigation log discovery
--docker-socket MODE   Mount the Docker socket and set CROWDSEC_CONTAINER: ask (default), yes or no
--log-access MODE      Unreadable logs for the non-root container: ask (default), group, root or none
--auth MODE            Create a login with a generated password: ask (default), yes or no
--auth-user NAME       User name for --auth (default: admin)
--actions MODE         Set ACTIONS_ENABLED (needs login and Docker socket): ask (default), yes or no
--notify MODE          Ban messages: ask (default), none, gotify, ntfy or webhook
--notify-url URL       URL for --notify
--notify-token-stdin   Read the Gotify / ntfy token from stdin
--app-url URL          Address of the map (APP_URL)
--cti-key KEY          Store an existing CTI API key
--cti-key-stdin        Prompt securely for an existing CTI API key
--rotate               Replace existing Map credentials
--check                Diagnose without creating credentials
```
