# Installation guide

Deutsch: [installation-de.md](installation-de.md). The flow is always the same: **1. Requirements, 2. What the script does for you, 3. What you still do yourself.**

## 1. Requirements

| What | Needed for | Details |
| --- | --- | --- |
| Docker with Compose (or Unraid) | Always | The image `ghcr.io/paddy73-ch/crowdsec-map:latest` contains everything else. Port `8088`, persistent volume at `/app/data` |
| Running CrowdSec with a reachable LAPI | Real data | Default `http://crowdsec:8080`. Without it the Map shows sample data |
| Watcher (machine) login `LAPI_LOGIN` + `LAPI_PASSWORD` | Alerts, History, "Delete decision" without socket | Created by the script (or `cscli machines add crowdsec-map --auto`) |
| Bouncer key `LAPI_API_KEY` | Decisions view | Created by the script (or `cscli bouncers add crowdsec-map`) |
| `CROWDSEC_CONTAINER` + Docker socket | `cscli` fallback, Whitelists view, "Allowlist IP", bouncer status, log auto-detect | Optional. The socket gives practically root access to the host. Set both or neither |
| CrowdSec 1.6.8+ | Whitelists view, "Allowlist IP" | Allowlists do not exist in older versions |
| Proxy access logs + `PROTECTION_LOG_PATHS` | Protection view | Zoraxy or Nginx Proxy Manager (NPM), mounted read-only |
| `ACTIONS_ENABLED=true` | "Delete decision" / "Allowlist IP" buttons and "Ban IP" in the Decisions view (needs the Docker socket) ("Allowlist IP" can be permanent or limited to 15 min, 1 h or 24 h) | Set a login (next row) or use it only on a trusted LAN or behind authentication |
| `AUTH_USER` + `AUTH_PASSWORD` (optional `AUTH_SCOPE=actions`) | Login for the app | Off by default. With `AUTH_SCOPE=actions` viewing the map stays open; changes (Delete decision, Allowlist IP, Whitelists, Update now) and reads of log lines, diagnostics, honeypot sessions and exports ask for the password. Optional: more users with roles in Settings > Users (see [users.md](users.md)) and passkeys in Settings > Passkeys (HTTPS with a domain name only; over `http://` or an IP address Settings shows a notice instead, see the README section "Login"). Store the password in the env file or `environment:` block of the container (for example `crowdsec-map.env`) and restart the container |
| `AUTH_USER` + `AUTH_PASSWORD` or `AUTH_TOKEN`, then Settings > AI access | AI access (MCP) for assistants such as Claude | Off by default and read only. It needs a login. Actions (ban, delete, allowlist) need `ACTIONS_ENABLED=true`, a master switch and one switch per function. See [mcp.md](mcp.md) |
| `METRICS_ENABLED=true` (default) | Prometheus metrics at `/metrics` for Grafana | Follows the login rules above, see [prometheus.md](prometheus.md) |
| `BAN_NOTIFY_ENABLED=true` + a channel (webhook, Gotify, ntfy, Apprise, MQTT or email) | Messages for new bans | `BAN_NOTIFY_ORIGINS` (default `crowdsec`), `BAN_NOTIFY_SCENARIOS`, `BAN_NOTIFY_EXCLUDED_SCENARIOS`, `BAN_NOTIFY_OUTAGE` (message when CrowdSec or a bouncer stops, default on), `HEARTBEAT_URL` (ping an external monitor, so you notice when the whole server is down), `BAN_NOTIFY_SUCCESS` (own message for requests answered with 2xx, default on), `BAN_NOTIFY_DIGEST` with `BAN_NOTIFY_DIGEST_HOUR` (daily summary, set `TZ`); see the README |
| `TRUST_PROXY=true` (default) | Behind a reverse proxy | Only proxies on a private, loopback or VPN address are believed (a forged `X-Forwarded-For` is ignored). Set a list of proxy addresses if yours is public, or `false` without a proxy. Do not expose the app to the internet without authentication |

Minimum for your own data: reachable LAPI + watcher login (+ bouncer key for Decisions). Everything else is optional.

**Runs as a normal user.** The container no longer runs as root: the entrypoint starts as root only to hand `/app/data` to the `node` user (uid 1000) and, if the Docker socket is mounted, to add `node` to the socket's group, then drops privileges. Existing installs need no change. Two cases to check: log files mounted for the IP Investigation or Protection view must be readable by uid 1000 (or by a group you add with `group_add`); if they are root-only, adjust the permissions or set `RUN_AS_ROOT=true` to keep the old behaviour. If the data folder is a bind mount that cannot be changed from inside the container (Unraid appdata, NFS), run `chown -R 1000:1000` on it on the host. The setup scripts check this for you: when detected log files are not readable for uid 1000 they list them, warn what stops working (IP Investigation and Protection), and ask whether to add the log group (`group_add` / Unraid Extra Parameters `--group-add`) or to set `RUN_AS_ROOT=true`. For `scripts/autosetup-crowdsec-map.sh` you can answer non-interactively with `--log-access group|root|none`. The setup scripts ask about this: `scripts/autosetup-crowdsec-map.sh` offers to mount the socket and set `CROWDSEC_CONTAINER` (`--docker-socket yes|no|ask`), and the Unraid script asks too (`--enable-docker-socket` / `--no-docker-socket`). Without the socket the Whitelists view and "Allowlist IP" show a hint with these steps; the map, alerts, history, Protection and "Delete decision" keep working through the LAPI.

**Node.js 24 LTS.** The image is based on `node:24-alpine`. The SQLite history uses the built-in `node:sqlite`, which no longer prints an experimental warning on Node 24. Running from source needs Node 24 or newer (`engines` in `package.json`).

## Option A: Docker / Compose

### 2. What the script does (`scripts/autosetup-crowdsec-map.sh`)

1. Detects the CrowdSec container (or a native `cscli`) and its LAPI URL.
2. Creates the machine `crowdsec-map` and the bouncer `crowdsec-map` and writes `LAPI_URL`, `LAPI_LOGIN`, `LAPI_PASSWORD`, `LAPI_API_KEY` into `.env` (mode 600). Existing credentials are kept unless you pass `--rotate`.
3. Detects the Docker network of the CrowdSec container and writes `docker-compose.autosetup.yml` so the Map joins it (needed to reach the LAPI by container name), plus matching read-only log mounts for the IP Investigation panel.
4. Optionally stores a CTI key (`--cti-key` / `--cti-key-stdin`).
5. Prints a summary; `--check` re-runs only the diagnosis.

6. Asks for the first-run settings and writes them to `.env`: a login (`AUTH_USER`, a random `AUTH_PASSWORD` shown once, `AUTH_SCOPE=actions`; `--auth yes|no|ask`, `--auth-user NAME`), `ACTIONS_ENABLED=true` (`--actions yes|no|ask`, only offered with a login and the Docker socket) `TZ` from the host and, if you want, a ban message channel (Gotify, ntfy or webhook; `--notify`, `--notify-url`, `--notify-token-stdin`, `--app-url`): it writes `BAN_NOTIFY_*` and `APP_URL`, then sends a test message. Existing values are never replaced. Non-interactive runs change nothing unless you pass the flags.

7. Sets `PROTECTION_LOG_PATHS` when the CrowdSec acquisition contains reverse proxy access logs (Zoraxy, Nginx Proxy Manager, NPMplus, Traefik, Caddy, nginx, Apache). It reuses the read-only log mounts of the Investigation. A value you set yourself is never replaced.

If no proxy log is found, set `PROTECTION_LOG_PATHS` and a read-only mount by hand (step 4 below). If CrowdSec only sits on the default bridge network (which cannot resolve container names), it warns and you pass `--lapi-url http://<host-ip>:8080`.

### 3. Steps for you

1. Get the files and run the script on the host that runs CrowdSec:
   ```bash
   git clone https://github.com/paddy73-ch/crowdsec-map && cd crowdsec-map
   bash scripts/autosetup-crowdsec-map.sh
   ```
2. Start it:
   ```bash
   docker compose -f docker-compose.image.yml -f docker-compose.autosetup.yml up -d
   ```
   (The script prints this exact command at the end. `docker-compose.yml` is the maintainer's build-based file and needs the external network `security-stack_proxy`.)
3. Open `http://<host>:8088`.
4. Optional, in `.env`: `ACTIONS_ENABLED=true` (see the warning above), `PROTECTION_LOG_PATHS` plus a read-only mount of the Zoraxy/NPM log folder (NPM example: mount every log folder that exists, `/path/to/npm/data/log:/host-logs/log:ro` and `/path/to/npm/data/logs:/host-logs/logs:ro`, and set `PROTECTION_LOG_PATHS=/host-logs/log/*_access.log,/host-logs/logs/*_access.log`; NPM writes to `log` or `logs`, see [Proxy hosts without log lines](silent-proxy-hosts.md)), `HOME_LAT`/`HOME_LON`, `UPDATE_CHECK=false` (disables the GitHub check for new releases; by default a yellow badge next to the version shows when an update exists, then run `docker compose pull && docker compose up -d`; the circular-arrows button next to the settings gear checks again immediately), `WATCHTOWER_URL` plus `WATCHTOWER_TOKEN` (adds an **Update now** button, needs Watchtower, see [Update button](../README.md#update-button-watchtower)). Optional Gotify message for new releases: `GOTIFY_URL`, `GOTIFY_TOKEN`, `APP_URL` (see the README, "Gotify message for new releases").
5. Verify: `bash scripts/autosetup-crowdsec-map.sh --check`.

> **Something not working?** Open Settings (gear icon) > Diagnostics; the checks start by themselves. It tests the LAPI, login, Docker socket, log files and data folder and says what to fix, see the README section "Diagnostics". The first line, "Setup steps", lists the missing first-run settings with the finished command to copy (Docker or Unraid), see [setup-assistant.md](setup-assistant.md).

## Option B: Unraid

### 2. What the script does (`packaging/unraid/install-template.sh`)

1. Downloads the current template into Unraid's user templates (the old one is kept as `.bak`).
2. With `--detect`: finds a running Nginx Proxy Manager, mounts its log folders (`log` and `logs`, each only if it exists; the data folder is the `/data` mount, or `/config` for the jlesage image) read-only at `/host-logs` and `/host-logs-2` and sets `PROTECTION_LOG_PATHS=/host-logs/*_access.log` (plus `/host-logs-2/*_access.log` when both exist).
3. With `--enable-docker-socket`: finds the CrowdSec container and sets `CROWDSEC_CONTAINER` and the Docker Socket path together.

4. First-run settings, asked in a terminal or set by flags: `--auth yes|no` (Login User, a random Login Password shown once, Login Scope `actions`; `--auth-user NAME`), `--actions yes|no` (Actions Enabled, only with a login and the Docker socket), `--notify gotify|ntfy|webhook` with `--notify-url`, `--notify-token-stdin` and `--app-url` (writes the ban message settings and App URL, then sends a test message). The time zone (`TZ`, new entry "Time Zone") is taken from the server. Without a terminal and without flags only the time zone is set.

Without flags nothing else is enabled. The generated password is stored in the template on the flash drive like every other Unraid setting; write it down. It does **not** create LAPI credentials and does not change containers that already exist.

### 3. Steps for you

1. In the Unraid terminal:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/paddy73-ch/crowdsec-map/main/packaging/unraid/install-template.sh -o /tmp/crowdsec-map-template.sh
   bash /tmp/crowdsec-map-template.sh main --detect
   ```
   (add `--enable-docker-socket` only if you want Whitelists / "Allowlist IP" and accept the root-equivalent socket.)
2. Create the credentials in the CrowdSec container:
   ```bash
   docker exec crowdsec cscli machines add crowdsec-map --auto
   docker exec crowdsec cscli bouncers add crowdsec-map
   ```
3. In Unraid: **Docker > Add Container**, choose the template **CrowdSec Map**, enter `LAPI URL`, `LAPI Login`, `LAPI Password`, `LAPI API Key`, then **Apply**. (Or set `LAPI_AUTO_SETUP=true`, which needs the Docker socket.)
4. Open `http://<unraid-ip>:8088` (or your mapped port).
5. Updating an existing container: the template does not change it. In **Edit** either clear `CROWDSEC_CONTAINER` or add the Docker Socket path, then **Apply**. Use **Force Update** for a new image.
6. Set `ACTIONS_ENABLED=false` unless you need the buttons, and never expose the port via NPM to the internet.

## Existing installation with your own Compose file

The setup scripts (`scripts/autosetup-crowdsec-map.sh` and the Unraid template script) are for **new installations**: they create the machine login, the bouncer key, `.env` and the Compose override. If CrowdSec Map already runs from your own Compose file, do not run them. Everything is already set up there, and the script would create a second `.env` next to your own. Change single settings by hand instead.

Example, set the time zone. Without `TZ` the container runs in UTC, so the daily summary set to 10:00 arrives at 11:00 Swiss winter time:

1. Copy the env file of the service as a backup, e.g. `cp crowdsec-map.env crowdsec-map.env.bak`.
2. Add the line `TZ=Europe/Zurich` (your own time zone) to that file.
3. Recreate only this service: `docker compose up -d --no-deps crowdsec-map`.

Settings > Diagnostics > "Setup steps" shows the same lines under **Own Compose** for every missing step. Replace the file name and the service name with yours.

More details: [unraid.md](unraid.md), [setup-assistant.md](setup-assistant.md).
