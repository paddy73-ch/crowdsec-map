# Unraid Template

> Verified on Unraid 7.4 with v1.4.3: the container runs as a normal user and reaches the Docker socket (group 281) and the Nginx Proxy Manager logs without `RUN_AS_ROOT` or `--group-add`. Login (`AUTH_SCOPE=actions`) and the allowlist work too.

> **CrowdSec not installed yet?** See [Install CrowdSec on Unraid](crowdsec-unraid.md) first. For a web application firewall (AppSec) in front of your sites, see [CrowdSec AppSec for Nginx Proxy Manager on Unraid](appsec-npm.md).

The Unraid template in `packaging/unraid/crowdsec-map.xml` runs the published Docker image:

```text
ghcr.io/paddy73-ch/crowdsec-map:latest
```

## Install manually

1. Copy `packaging/unraid/crowdsec-map.xml` into the Unraid templates directory.
2. In Unraid, add a new container from the template.
3. Review the environment variables.
4. Start the container.

## Install or update the template automatically

Run this from the Unraid terminal to download the current template into the user templates directory. The existing template is saved as `crowdsec-map.xml.bak`.

```bash
curl -fsSL https://raw.githubusercontent.com/paddy73-ch/crowdsec-map/main/packaging/unraid/install-template.sh -o /tmp/crowdsec-map-template.sh
bash /tmp/crowdsec-map-template.sh main
```

Optional flags pre-fill the template from what runs on your server:

```bash
bash /tmp/crowdsec-map-template.sh main --detect                 # Nginx Proxy Manager: sets PROTECTION_LOG_PATHS and the read-only /host-logs mount
bash /tmp/crowdsec-map-template.sh main --enable-docker-socket   # sets CROWDSEC_CONTAINER and the Docker Socket path together (root-equivalent access)
```

The script also offers the first-run settings (login with a generated password, Actions Enabled, one ban message channel with a test message, time zone): `--auth yes --actions yes --notify gotify --notify-url URL --notify-token-stdin --app-url URL`; in a terminal it asks. `--no-detect` skips the Nginx Proxy Manager question. See [installation.md](installation.md). Nothing else is enabled without its flag. LAPI login/password or key are not created by the script; use `LAPI_AUTO_SETUP` (needs the socket) or create them with `cscli`. Updating the template does not update an already-created container; use **Force Update** in Unraid to pull a new Docker image.

## Updating on Unraid

The yellow update badge (`UPDATE_CHECK`) works on Unraid as it does everywhere: it only asks GitHub for the latest release and ghcr.io whether its image is ready, so it needs no Watchtower and no Docker socket. While the image is still being built, the badge is a grey hourglass; wait for the yellow arrow before using Force Update.

The **Update now** button is different. It is shown only when `WATCHTOWER_URL` and `WATCHTOWER_TOKEN` are set, because it asks [Watchtower](../README.md#update-button-watchtower) (with its HTTP API enabled) to do the update. Without them the changelog shows the manual instructions instead (for Unraid: Force Update); no broken button appears.

Unraid normally updates containers itself, so you do not need Watchtower:

1. Open the **Docker** tab in Unraid.
2. Use **Force Update** on the CrowdSec Map container (or **Check for Updates**, then **apply update**). Unraid pulls the new image and recreates the container with your settings.

If you run Watchtower anyway, Unraid did not restart the container itself, so its Docker tab may keep showing an outdated update status for CrowdSec Map. **Check for Updates** in the Docker tab refreshes it. Also see the notes in [Update button](../README.md#update-button-watchtower), for example that Watchtower updates every container using this image.

## Important settings

- `WebUI`: `http://[IP]:[PORT:8088]`
- `Appdata`: `/mnt/user/appdata/crowdsec-map` is mounted to `/app/data` for the History view.
- `HISTORY_FILE`: `/app/data/history.jsonl` (one-time migration source)
- `HISTORY_DATABASE_FILE`: `/app/data/history.sqlite`
- `HISTORY_RETENTION_DAYS`: `90`
- `PUBLIC_TARGET_IP`: optional manual public IP shown in the dashboard header.
- `PUBLIC_TARGET_IP_AUTO`: auto-detect the public IP when `PUBLIC_TARGET_IP` is empty, default `true`.
- `PUBLIC_TARGET_IP_REFRESH_MINUTES`: public IP auto-detect refresh interval, default `60`.
- `UPDATE_CHECK`: default `true`. Checks GitHub every hour for a newer release and shows a yellow arrow badge next to the version in the sidebar (tooltip "Update available: vX.Y.Z"). The circular-arrows button next to the settings gear (in Settings on phones) checks right away instead of waiting for the next hourly check. To update, use **Force Update** on the container. Set `false` to disable the check.
- `WATCHTOWER_URL` / `WATCHTOWER_TOKEN`: optional, empty by default. Adds an **Update now** button to the changelog. Needs [nickfedor/watchtower](https://github.com/nicholas-fedor/watchtower) with its HTTP API, see [Update button](../README.md#update-button-watchtower). Put both containers on the same custom network, or publish Watchtower's port on the LAN and use `http://<unraid-ip>:<port>`.
- `GOTIFY_URL` / `GOTIFY_TOKEN` / `APP_URL`: optional, empty by default. Sends one Gotify message when a new release exists; a tap opens the app at `APP_URL`. Update with Force Update.
- `CTI_API_KEY`: optional CrowdSec CTI API key for on-demand IP reputation checks.
- `CTI_CACHE_FILE`: `/app/data/cti-cache.json`
- `CTI_CACHE_HOURS`: `72`
- `LAPI_AUTO_SETUP`: set to `true` to create the LAPI watcher credentials through `cscli` on the next start and save them in Appdata. Set `DATA_SOURCE` to `lapi-alerts` and configure a reachable `LAPI_URL`.
- `LAPI_AUTO_SETUP_DECISIONS`: additionally create a persistent Decisions bouncer key, default `false`.
- `LAPI_CREDENTIALS_FILE`: `/app/data/lapi-credentials.json`, mode `600`.
- `ACCESS_LOG_ENABLED`: optional demo visit logging, default `false`.
- `ACCESS_LOG_FILE`: `/app/data/access-log.jsonl`
- `ACCESS_LOG_RETENTION_DAYS`: `30`
- `INVESTIGATION_LOG_PATHS`: optional log paths or globs for the IP Investigation panel.
- `PROTECTION_LOG_PATHS`: access logs for the Protection view, Zoraxy or Nginx Proxy Manager, several paths allowed (default `/opt/security-stack/zoraxy/config/log/*.log`). For NPM mount its log folder read-only. NPM writes to `log` or `logs` depending on the image and on when a host was saved, so mount every one that exists: `log` at `/host-logs` and `logs` at `/host-logs-2` (template entries **Investigation Logs** and **Investigation Logs 2**) and set `/host-logs/*_access.log,/host-logs-2/*_access.log`. Never mount a folder that does not exist: Docker creates it empty. A file reachable through both folders is counted once, and Settings > Diagnostics (**Nginx Proxy Manager log folders**) warns when CrowdSec does not read a log that NPM is writing to. `--detect` finds the folder from the NPM container's `/data` mount (jlesage image: `/config`). `scripts/autosetup-crowdsec-map.sh` also mounts the other one of `log` and `logs` read-only into CrowdSec Map when CrowdSec reads only one and the other holds access logs, and prints what CrowdSec itself still needs (its acquisition and mount are not changed). See [Proxy hosts without log lines](silent-proxy-hosts.md). HTTP 403/429 (NPM also 444) count as blocked. NPMplus (a fork of NPM) writes `access.log` in the same data folder (`nginx/logs`); mount that folder and set `/host-logs/access.log`; its format is read too.
- `INVESTIGATION_AUTO_DETECT`: automatically read file acquisitions from the configured CrowdSec container, default `true`. Requires `CROWDSEC_CONTAINER` and the Docker socket mount.
- `INVESTIGATION_MAX_LINES`: default sampled lines per log source, default `50`, UI limit `1-200`.
- `INVESTIGATION_TIMEOUT_MS`: maximum scan time, default `8000`.
- `ACTIONS_ENABLED`: default `false`. Enables the Delete decision / Allowlist IP buttons and the optional AI actions. Without a login anyone who can reach the port can use them, so set a login first and do not expose the port to the internet via a reverse proxy such as NPM.
- `AUTH_USER` + `AUTH_PASSWORD` (or `AUTH_TOKEN`), `AUTH_SCOPE` (`all` default, or `actions`): optional login, see the README. A login is required for AI access (MCP): after setting it, switch MCP on in Settings > AI access ([mcp.md](mcp.md)). Passwords and tokens are masked in the template.
- `OIDC_*` (optional single sign-on through Pocket ID, Authentik, Authelia ...): fill `SSO Issuer`, `SSO Client ID`, `SSO Client Secret` and at least one `SSO ... Groups` field; it also needs `Login Scope` = `actions`, an `App URL` with the HTTPS address and the login above as the way back in. See [oidc.md](oidc.md).
- `METRICS_ENABLED`: default `true`. Prometheus metrics at `/metrics` for Grafana ([prometheus.md](prometheus.md)); `false` turns them off.
- `BAN_NOTIFY_ENABLED` (default `false`), `BAN_NOTIFY_WEBHOOK_URL`, `BAN_NOTIFY_GOTIFY_URL`, `BAN_NOTIFY_GOTIFY_TOKEN`, `BAN_NOTIFY_NTFY_URL`/`_NTFY_TOKEN`, `BAN_NOTIFY_APPRISE_URL`, `BAN_NOTIFY_MQTT_*`, `BAN_NOTIFY_SMTP_*`, `BAN_NOTIFY_EMAIL_FROM`/`_TO` (more channels, see [notifications](notifications.md)), `BAN_NOTIFY_ORIGINS` (default `crowdsec`), `BAN_NOTIFY_SCENARIOS`, `BAN_NOTIFY_EXCLUDED_SCENARIOS`, `BAN_NOTIFY_SUCCESS` (default `true`), `BAN_NOTIFY_SUCCESS_IGNORED_SCENARIOS`, `BAN_NOTIFY_OUTAGE` (default `true`), `BAN_NOTIFY_DIGEST` (default `false`), `BAN_NOTIFY_DIGEST_HOUR` (default `7`, container time zone `TZ`): messages for new bans, see the README.
- `HONEYPOT_SCENARIOS`: default `honeypot`. Alerts and bans whose scenario name contains one of these words get the origin `honeypot` ([honeypot.md](honeypot.md)).
- Docker socket mount and `CROWDSEC_CONTAINER` are both optional and empty in the template. Option A (recommended): leave both empty. "Delete decision" then works through the LAPI with the watcher login; the Whitelists view and "Allowlist IP" are not available, so manage allowlists in the Unraid terminal: `docker exec crowdsec cscli allowlists create my_ips -d "My IPs"` and `docker exec crowdsec cscli allowlists add my_ips <IP>`. Option B: under **Edit** add a Path (Name `Docker Socket`, Container Path and Host Path `/var/run/docker.sock`, Read Only) and set `CROWDSEC_CONTAINER` to the exact name of your CrowdSec container. This enables the Whitelists view, "Allowlist IP" and log auto-detect. Warning: whoever takes over the app then has practically root access to the host; Read Only does not prevent that. If `CROWDSEC_CONTAINER` is set but Docker is not reachable, "Delete decision" falls back to the LAPI and the Whitelists view shows a hint.
- `BOUNCER_STALE_MINUTES` (optional): default `10`. Minutes without an API pull after which a bouncer is shown as not pulling (red banner). `0` disables the warning. The bouncer status needs `CROWDSEC_CONTAINER` and the Docker socket.
- `BOUNCER_IGNORE` (optional): default `appsec`. Comma list of name parts. A bouncer with such a name that has never pulled decisions (for example a key that only talks to the AppSec component) is shown as `i` (tooltip) and raises no warning. Its dot shows whether AppSec gets requests, from `cscli metrics show appsec-engine`: green = requests processed since CrowdSec started, orange = none yet (not loaded, or the proxy does not ask it), red = the metrics cannot be read (Prometheus endpoint of CrowdSec off). One that pulled before and stopped is still flagged. Empty turns this off.
- `GEOIP_UPDATE` (optional): default `true`. Downloads the free DB-IP "IP to City Lite" GeoIP database (about 60 MB) into `/app/data/geoip` once a month; `geoip-lite` stays the fallback. Set `false` to keep the app offline. Details: [geolocation.md](geolocation.md).
- Old bouncer entries: the app's own entries (`crowdsec-map` and `crowdsec-map@<ip>`) show as a green dot with an info icon ("on demand") in the bouncer list (hover, keyboard focus or tap shows an explanation with a link to Diagnostics) and never raise the warning, because the app only reads decisions and does not enforce bans. The app uses its key once after every start, so the current entry shows the running version right after an update. A container with a changing IP (Watchtower, Force Update, dynamic Docker addresses) makes CrowdSec add another `crowdsec-map@<ip>` entry, and CrowdSec cannot delete such an entry on its own. So after each start the app removes its own old entries itself: it registers the bouncer `crowdsec-map` with its own key, deletes it together with its `crowdsec-map@…` entries and registers it again with the same key (needs `CROWDSEC_CONTAINER` and the Docker socket). Only entries named `crowdsec-map…` are touched, every other bouncer, including keys that never pull such as an AppSec key, stays. The key is passed on stdin, not as an argument. Until then the sidebar shows only the entry that pulled last and says how many old ones are hidden. `BOUNCER_CLEANUP=false` turns the automatic cleanup off; Settings > Diagnostics then lists the old entries and has a "Remove old entries" button (needs `ACTIONS_ENABLED=true`) that does the same after you confirm the list.
- Upgrading from an older template: an already-created container keeps its old values. If `CROWDSEC_CONTAINER` is set (e.g. `crowdsec`) but no Docker Socket path is mounted, the Whitelists view and "Allowlist IP" show Docker errors. Under **Edit**, either clear `CROWDSEC_CONTAINER` (option A) or add the Docker Socket path (option B), then **Apply**.
- LAPI mode avoids Docker socket access and is preferred when you have watcher or bouncer credentials.

For Investigation, CrowdSec Map automatically reads file acquisitions from `acquis.yaml` and `acquis.d` when `CROWDSEC_CONTAINER` and the Docker socket are configured. It reads those files from the CrowdSec container directly, so no additional log mount is needed. For extra logs that CrowdSec does not acquire, mount the relevant host log directories or files read-only and point `INVESTIGATION_LOG_PATHS` to the paths visible inside the container.

## Automatic LAPI setup

1. Put CrowdSec Map and CrowdSec in the same custom Docker network, so that the CrowdSec container name resolves from CrowdSec Map.
2. Set `LAPI_URL` to `http://<CrowdSec-container-name>:8080`, `DATA_SOURCE` to `lapi-alerts`, and `LAPI_AUTO_SETUP` to `true`.
3. Apply the template and restart CrowdSec Map. It creates a `crowdsec-map` watcher machine and saves its credentials in Appdata with mode `600`.
4. Confirm `LAPI automatic setup completed` in the CrowdSec Map container log, then set `LAPI_AUTO_SETUP` back to `false`.

Set `LAPI_AUTO_SETUP_DECISIONS` to `true` as well if the Decisions view should use LAPI instead of `cscli`.

## Diagnostics

If nothing shows up, open Settings (gear icon) > Diagnostics; the checks run automatically (the round arrows at the top re-run them). Red lines tell you what to fix: LAPI address or login wrong, Docker socket not mounted, container name wrong, log folder not readable, or `/app/data` (the appdata path) not writable.

## Source modes

- `auto`: try LAPI alerts, LAPI decisions, cscli, then sample data.
- `lapi-alerts`: use watcher credentials. The watcher token is renewed automatically (re-login on HTTP 401, e.g. after the CrowdSec container restarted). If the LAPI cannot be reached the map shows a red error banner and never falls back to sample data.
- `lapi-decisions`: use bouncer API key.
- `cscli`: execute `cscli` in the configured CrowdSec container.
- `sample`: demo data.

**Runs as a normal user.** The container no longer runs as root: the entrypoint starts as root only to hand `/app/data` to the `node` user (uid 1000) and, if the Docker socket is mounted, to add `node` to the socket's group, then drops privileges. Existing installs need no change. Two cases to check: log files mounted for the IP Investigation or Protection view must be readable by uid 1000 (or by a group you add with `group_add`); if they are root-only, adjust the permissions or set `RUN_AS_ROOT=true` to keep the old behaviour. If the data folder is a bind mount that cannot be changed from inside the container (Unraid appdata, NFS), run `chown -R 1000:1000` on it on the host. The setup scripts check this for you: when detected log files are not readable for uid 1000 they list them, warn what stops working (IP Investigation and Protection), and ask whether to add the log group (`group_add` / Unraid Extra Parameters `--group-add`) or to set `RUN_AS_ROOT=true`. For `scripts/autosetup-crowdsec-map.sh` you can answer non-interactively with `--log-access group|root|none`. The setup scripts ask about this: `scripts/autosetup-crowdsec-map.sh` offers to mount the socket and set `CROWDSEC_CONTAINER` (`--docker-socket yes|no|ask`), and the Unraid script asks too (`--enable-docker-socket` / `--no-docker-socket`). Without the socket the Whitelists view and "Allowlist IP" show a hint with these steps; the map, alerts, history, Protection and "Delete decision" keep working through the LAPI.
