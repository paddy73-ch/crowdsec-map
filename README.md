# CrowdSec Map

**A self-hosted dashboard for CrowdSec: a live attack map, your own honeypot, and an AI assistant you can ask about your bans.**

CrowdSec Map visualizes CrowdSec alerts and decisions on a live world map. It shows attack origins, active bans, countries, source IPs, scenarios, and a compact timeline, and lets you investigate a suspicious IP without leaving the page. One Docker container, no extra database.

[**Try the live demo**](https://crowdsec-map-demo.paddy73.ch) · [Run it in minutes](#run-it-in-minutes) · [Unraid](docs/unraid.md) · [Deutsch](docs/installation-de.md)

![CrowdSec Map dashboard](docs/images/crowdsec-map-dashboard.png)

## Why CrowdSec Map

- **Live map and investigation:** alerts on a world map, filters, rankings, a timeline and an IP investigation against your own read-only logs.
- **Honeypot view:** hits on your own honeypot get their own origin and colour, and a Honeypot tab lists the passwords and commands attackers tried (from a Cowrie log). See [docs/honeypot.md](docs/honeypot.md).
- **Ask an AI about your bans (MCP):** optional, off by default and read-only until you allow more. Works with the Claude app through OAuth, with tokens, an audit log and per-function switches. See [AI access (MCP)](#ai-access-mcp).
- **Decisions kept apart from alerts:** blocklist entries do not inflate the picture of real attacks. Bans are grouped per IP, with temporary allowlisting.
- **Fits a homelab:** notifications (webhook, Gotify, ntfy, Apprise, MQTT, email), Prometheus metrics with a ready Grafana dashboard, passkey login, backup, and a Diagnostics page that tells you what is misconfigured. Guides for Docker, Proxmox/LXC, Unraid and Home Assistant.

### Other CrowdSec dashboards

CrowdSec Map is one of several community dashboards. [crowdsec-web-ui](https://github.com/TheDuffman85/crowdsec-web-ui) is a larger project with support for several CrowdSec instances, more notification channels and more interface languages. Pick it if you need those. Pick CrowdSec Map if the live map, the honeypot view or the AI access matter to you.

> **Security:** CrowdSec Map shows attacker IPs, your public IP and your hosts, and can delete decisions. Do not expose it to the internet as is. Run it only on a trusted LAN or behind a reverse proxy with authentication (for example Authelia), or enable the built-in login with `AUTH_USER` + `AUTH_PASSWORD` or `AUTH_TOKEN` (see [Login](#login)).

## Public demo

Try the [public CrowdSec Map demo](https://crowdsec-map-demo.paddy73.ch). It uses a static snapshot of real CrowdSec alerts; it has no connection to a live CrowdSec deployment and does not expose a target IP. Deleting decisions and the allowlist can be tried there, but only as a simulation; see [Demo mode](docs/demo.md) ([Deutsch](docs/demo-de.md)).

## Video demos

This recording uses live CrowdSec alert data. The protected target IP is masked.

- [60-second silent demo](docs/demo-assets/crowdsec-map-live-demo-masked.mov)

## Run it in minutes

Use the published image with Docker Compose:

```bash
curl -O https://raw.githubusercontent.com/paddy73-ch/crowdsec-map/main/docker-compose.image.yml
docker compose -f docker-compose.image.yml up -d
```

Then open `http://localhost:8088`. Configure LAPI credentials or the `cscli` fallback as described below to display your own CrowdSec data.

**Made for self-hosted CrowdSec deployments:** Docker, Proxmox/LXC, Unraid, and Home Assistant dashboards.

> [!IMPORTANT]
> **Unofficial community project:** CrowdSec Map is an independent project and is not an official CrowdSec product, service, or solution. It is not developed, maintained, endorsed, or supported by CrowdSec. CrowdSec and related names or marks belong to their respective owners.

## Requirements

| What | Needed for | Details |
| --- | --- | --- |
| Docker with Compose (or Unraid) | Always | The image `ghcr.io/paddy73-ch/crowdsec-map:latest` contains everything else. Port `8088` (change with `PORT` / the port mapping), a persistent volume at `/app/data` for History, Protection and caches |
| A running CrowdSec with reachable LAPI | Real data | Default `http://crowdsec:8080` (`LAPI_URL`). The Map container must reach it over the Docker network or the host IP. Without it the Map shows sample data |
| Watcher (machine) login: `LAPI_LOGIN` + `LAPI_PASSWORD` | Alerts, History, "Delete decision" without socket | Create with `cscli machines add crowdsec-map --auto`, or run `scripts/autosetup-crowdsec-map.sh` |
| Bouncer key: `LAPI_API_KEY` | Decisions view | Create with `cscli bouncers add crowdsec-map` |
| `CROWDSEC_CONTAINER` + Docker socket (`/var/run/docker.sock`) | `cscli` fallback, Whitelists view, "Allowlist IP", bouncer status, log auto-detect | Optional. The socket gives the app practically root access to the host. Set both or neither |
| CrowdSec 1.6.8 or newer | Whitelists view, "Allowlist IP" | Allowlists do not exist in older versions |
| Access logs mounted read-only + `PROTECTION_LOG_PATHS` | Protection view | Zoraxy or Nginx Proxy Manager, see below |
| `ACTIONS_ENABLED=true` | "Delete decision", "Allowlist IP" buttons and "Ban IP" in the Decisions view (the ban also needs `CROWDSEC_CONTAINER` + Docker socket) | Enable only on a trusted LAN, behind authentication, or together with `AUTH_USER` + `AUTH_PASSWORD` |
| `AUTH_USER` + `AUTH_PASSWORD` and/or `AUTH_TOKEN` | Optional login for the whole app | Off by default. See [Login](#login) |
| `TRUST_PROXY=true` (default) | Behind a reverse proxy | Uses `X-Forwarded-For` for visitor IPs, but only from proxies on a private, loopback or VPN address (see `TRUST_PROXY`). Do not expose the app to the internet without authentication |
| `CTI_API_KEY` | CrowdSec CTI reputation | Optional |

Minimum for a working dashboard with your own data: a reachable LAPI plus the watcher login (and the bouncer key for the Decisions view). Everything else is optional. The [Guided Setup](#guided-setup) script creates both credentials for you; for Unraid see [docs/unraid.md](docs/unraid.md) ([Deutsch](docs/unraid-de.md)); CrowdSec itself on Unraid: [docs/crowdsec-unraid.md](docs/crowdsec-unraid.md) ([Deutsch](docs/crowdsec-unraid-de.md)), AppSec firewall: [docs/appsec-npm.md](docs/appsec-npm.md). Step-by-step guide (requirements, what the script does, what you do): [docs/installation.md](docs/installation.md) ([Deutsch](docs/installation-de.md)).

## Quick Start

For local builds or the existing Proxmox/LXC deployment:

```bash
docker compose up -d --build
```

The Compose files do not mount the Docker socket by default (it is root-equivalent on the host). To use the `cscli` fallback, Whitelists view or "Allowlist IP", uncomment both `CROWDSEC_CONTAINER` and the `/var/run/docker.sock` volume in the Compose file you use. **Upgrading:** if you rely on these features, re-add both lines after updating your Compose file.

**Runs as a normal user.** The container no longer runs as root: the entrypoint starts as root only to hand `/app/data` to the `node` user (uid 1000) and, if the Docker socket is mounted, to add `node` to the socket's group, then drops privileges. Existing installs need no change. Two cases to check: log files mounted for the IP Investigation or Protection view must be readable by uid 1000 (or the group you add with `group_add`); if they are root-only, either `chmod`/`group_add` them or set `RUN_AS_ROOT=true` to keep the old behaviour. If the data folder is a bind mount that cannot be changed from inside the container, run `chown -R 1000:1000` on it on the host. The setup scripts check this for you: when detected log files are not readable for uid 1000 they list them, warn what stops working (IP Investigation and Protection), and ask whether to add the log group (`group_add` / Unraid Extra Parameters `--group-add`) or to set `RUN_AS_ROOT=true`. For `scripts/autosetup-crowdsec-map.sh` you can answer non-interactively with `--log-access group|root|none`. The setup scripts ask about this: `scripts/autosetup-crowdsec-map.sh` offers to mount the socket and set `CROWDSEC_CONTAINER` (`--docker-socket yes|no|ask`), and the Unraid script asks too (`--enable-docker-socket` / `--no-docker-socket`). Without the socket the Whitelists view and "Allowlist IP" show a hint with these steps; the map, alerts, history, Protection and "Delete decision" keep working through the LAPI.

`docker-compose.yml` joins the external Docker network `security-stack_proxy`. If it does not exist on your host, create it first with `docker network create security-stack_proxy` or use `docker-compose.image.yml` instead (no external network needed).

Open the dashboard:

```text
http://192.168.xxx.xxx:8088
```

### Deployment ports

The maintainer's setup on `.101` uses separate host ports:

| Environment | Source | URL |
| --- | --- | --- |
| Production | image `ghcr.io/paddy73-ch/crowdsec-map:latest` (newest release) | `http://192.168.xxx.xxx:8088` |
| Demo | `docker-compose.demo.yml` | `http://192.168.xxx.xxx:8090` |

The demo container runs as the unprivileged `node` user (uid 1000), so `demo-snapshot.json` must be readable by it (`chmod 644`). A root-owned file with mode `0600` fails with `EACCES: permission denied`.

Production pulls the published image; it is not built on the host. To update it:

```bash
docker compose pull crowdsec-map && docker compose up -d --no-deps crowdsec-map
```

## Data Sources

The Live map uses `LAPI alerts` as its primary source. In `Auto` mode it falls back to `cscli` and finally to `Sample` if LAPI is unavailable. Enforcement decisions are intentionally separated into the paginated `Decisions` view because blocklists are not detected attacks.

## Dashboard Features

- Toolbar source selection.
- Toolbar refresh interval selection: `30s`, `1min`, `5min`, `30min`.
- Browser-persisted interval, ranking panel selections, and timeline row count.
- Movable columns: the tables in Live (Recent security events), Decisions and History have a `Columns` menu to show or hide columns and reset them to the default. On desktop you can also drag a column header onto another one (or use the arrow buttons in the menu) to change the order; on phones only show/hide is offered. Details: [docs/table-columns.md](docs/table-columns.md) (German: [docs/table-columns-de.md](docs/table-columns-de.md)). The layout is stored per table in the browser, is part of the backup, and at least one column always stays visible.
- `Active Bans` metric in the top-left summary area.
- Ranking panels for `Countries`, `IPs`, `Scenarios`, and `Bans`.
- Search and live filters for source IP, ASN, country, scenario, decision origin (for example `crowdsec`, `cscli`, `CAPI`, `lists`; alerts without any decision, shown as `Observed`, were detected locally and count as `crowdsec`), and alert age. The time range opens with the last 24 hours the first time. Its menu holds the choices 15 minutes, 1 hour, 24 hours and all current alerts, plus an hour slider with − and + buttons (1 to 48 hours in one-hour steps); map, tiles, chart and list show exactly the chosen range. The choice is remembered in the browser (per device), so the page opens with what you set last; Clear goes back to 24 hours.
- Decisions tab: the `CrowdSec`, `CAPI` and `Lists` tiles under `Blocked IP addresses` are filters. Click a tile to show only decisions of that origin, click it again to clear the filter. It combines with the search field (same as `origin=capi`), and the tile counts keep following the search. The filter and search stay active (also after auto-refresh, tab switches and reloads, stored in the browser) until you clear them.
- Saved searches and JSON export: in the Decisions tab, `Saved` stores a search (text plus origin filter) under a name and lists your last five searches; `Export` downloads all decisions of the current search, not only the visible page. The Live table has an `Export JSON` button for the matching events. Saved searches are part of the browser settings in the backup. Details: [docs/saved-searches-export.md](docs/saved-searches-export.md) (German: [docs/saved-searches-export-de.md](docs/saved-searches-export-de.md)).
- Languages: the interface is available in English and German. `Settings > Settings > Language` switches it, `Automatic` follows the browser. Details and how to add a language: [docs/languages.md](docs/languages.md) (German: [docs/languages-de.md](docs/languages-de.md)).
- Mobile layout: the view tabs (Live, History, Protection, Decisions, Whitelists) sit in a bottom bar, the refresh, theme and settings buttons in the top right corner. The sidebar (counts, top countries, IPs and scenarios, bouncers) is a drawer on phones: tap the button at the top left or swipe to the right on the title line to open it; close it with a swipe to the left, a tap beside it or the Back gesture.
- Filter-aware attack activity chart and recent security event table (with an Origin column). The status column shows `Blocked` while the IP has an active ban and `Observed` for alerts without a ban. When a ban ends, the app (which checks the active bans on every refresh) tells the reason: `Deleted` if it was removed with the Delete or allowlist button of this app, `Expired` if it ran out, and `Ended` for anything else (for example `cscli decisions delete` on the host, or bans that ended before the app saw them). After Delete or allowlist the table refreshes right away (the dashboard cache is cleared). This is remembered in `data/ban-tracker.json` for 30 days (`BAN_TRACKER_FILE`).
- Ban notifications: newly added bans of the configured origins (default: only `crowdsec`, not `CAPI`/`lists`) can be reported through a JSON webhook (Home Assistant), Gotify, ntfy, Apprise, MQTT and/or email; several channels can run at once and every message type (bans, possible successes, daily summary, outages, test) goes to all of them. Enable with `BAN_NOTIFY_ENABLED=true` and set at least one channel (`BAN_NOTIFY_WEBHOOK_URL`, `BAN_NOTIFY_GOTIFY_URL` + `BAN_NOTIFY_GOTIFY_TOKEN`, `BAN_NOTIFY_NTFY_URL`, `BAN_NOTIFY_APPRISE_URL`, `BAN_NOTIFY_MQTT_URL`, `BAN_NOTIFY_SMTP_HOST` + `BAN_NOTIFY_EMAIL_TO`); setup of each channel is in [docs/notifications.md](docs/notifications.md) ([Deutsch](docs/notifications-de.md)). Optionally restrict to scenarios with `BAN_NOTIFY_SCENARIOS`, silence single scenarios with `BAN_NOTIFY_EXCLUDED_SCENARIOS` (report everything except these; the exclusion wins over `BAN_NOTIFY_SCENARIOS`) or restrict origins with `BAN_NOTIFY_ORIGINS`. An entry in either scenario list has to match the whole name (without the `crowdsecurity/` prefix, case does not matter); `*` is a wildcard, for example `*honeypot*`, `paddy73/*` or `CVE-*`. Possibly successful attacks: when one of the HTTP requests behind an alert was answered with 2xx (the path existed, for example `/.env` or an admin page), the app sends its own message (`BAN_NOTIFY_SUCCESS`, default on) and marks the alert with a red `2xx` chip in the Live table; the event drawer lists those requests. This works for every alert with HTTP data, also for scenarios excluded from ban messages, so silencing noisy scans does not hide a hit. Answers from a catch-all page are not counted: many apps (for example Immich or other single-page apps) answer every unknown path with their start page and status 200. When several different paths of one alert were answered with 2xx and the same size, or, if CrowdSec gives no size (most log parsers do not), when three or more different paths were all answered with 2xx and none was refused, the alert is not marked. A single 2xx, or 2xx answers of different sizes, are still reported. Scenarios where 2xx is normal (`BAN_NOTIFY_SUCCESS_IGNORED_SCENARIOS`, default crawling and bad user agents) and honeypot alerts are never reported. The requests come from CrowdSec (event meta of the alert); the app asks the LAPI for the alerts of the last 15 minutes once a minute, so it needs the watcher login. A weekly report (`BAN_NOTIFY_WEEKLY=true`, `BAN_NOTIFY_WEEKLY_DAY`, 1 = Monday, sent at the summary hour) gives attacks, banned IPs, top scenarios, countries, providers and new providers of the last 7 days from the stored history, see [docs/notifications.md](docs/notifications.md#weekly-report). A daily summary (`BAN_NOTIFY_DIGEST=true`, sent at `BAN_NOTIFY_DIGEST_HOUR` in the container time zone `TZ`) gives the counts of the last 24 hours per scenario, including the excluded ones, in one message. Outage messages (`BAN_NOTIFY_OUTAGE`, default on, needs a channel and `BAN_NOTIFY_ENABLED=true`): one message when the CrowdSec LAPI does not answer two checks in a row (checked every minute) or when a bouncer stops pulling decisions (stale for `BOUNCER_STALE_MINUTES`, or never pulled; the app's own entries never count), and one when it is back. Bouncer messages need `CROWDSEC_CONTAINER` like the bouncer status. What was reported is kept in `data/outage-state.json` (`OUTAGE_STATE_FILE`), so a restart repeats nothing; a message that no channel took is sent again at the next check. Webhook: `event: "outage"` with `kind` (`lapi` or `bouncer`), `state` (`down` or `recovered`), `title`, `message` and `bouncers`. If the whole server is down nothing can send these messages: set `HEARTBEAT_URL` (healthchecks.io, Uptime Kuma push monitor) and the app pings it every `HEARTBEAT_INTERVAL_SECONDS` (default 60, minimum 10), so the external service alarms when the pings stop; the URL is a secret and never logged in full, see [docs/notifications.md](docs/notifications.md#heartbeat-notice-when-the-whole-server-is-down). Settings > Diagnostics warns about entries that are only part of a stored scenario name (for example `honeypot`) and lists entries no stored alert has matched yet. Several scenarios that ban the same IP in one refresh cycle are collected into one notification per IP and origin (webhook fields `scenarios` and `scenarioCount`, `scenario` is the comma-separated list; Gotify lists them in the message). Already-active bans at startup are not reported; only bans that newly appear are. The check runs in the background (every `REFRESH_SECONDS`), so notifications are sent without an open dashboard or `/api/attacks` request. Disabled by default, never active in demo or sample mode.
- Inline event detail drawer with a direct path into full IP investigation. On touch screens swipe it to the right to dismiss it; it follows the finger and springs back or closes depending on your swipe speed. Escape and the close button animate it out too. Honors `prefers-reduced-motion`.
- Active banned IP list with remaining ban duration.
- Timeline grouped by source IP and minute, expandable up to three rows.
- Cached and server-paginated `Decisions` view for CrowdSec enforcement and blocklist data. With `DECISIONS_GROUPABLE=false` (environment variable) every decision is listed as its own row; by default (`true`) decisions of the same address are grouped into one expandable row. `DECISIONS_GROUPABLE_ORIGINS` limits the grouping to the listed origins; decisions of other origins are listed individually.
- IP Investigation panel inspired by `csfind`: on-demand log hit counts, 403 counts, sampled log lines, and a paginated `See all` log view with search, filter, and sorting.
- Optional Protection view: derives request volume, HTTP 403/429 blocks, hostname rankings (a selector next to the list shows the top 20, 50, 100 or all hostnames), and a time trend directly from Zoraxy or Nginx Proxy Manager (NPM) access logs. It does not require Grafana, Prometheus, or an exporter.
- Bouncer status: the sidebar lists the registered bouncers (name, type, version, last API pull, like `cscli bouncers list`; the bouncers that pull first, then AppSec-only keys, the map's own entry last). crowdsec-map's own entries (`crowdsec-map` and the `crowdsec-map@<ip>` leftovers that container recreates leave behind) are shown as "On demand" (as a green dot with an info icon, hover, keyboard focus or tap explains it and links to Settings > Diagnostics) and never raise the warning, because the app only asks for decisions when you open the Decisions view (it also uses its key once after every start, so the entry shows the running version right after an update); old leftovers are removed by the app itself after a start (`BOUNCER_CLEANUP`, only its own entries) and hidden in the list until then; A red banner appears on the live view when another bouncer has not pulled for `BOUNCER_STALE_MINUTES` (default 10) or never pulled, because a dead bouncer silently stops enforcing bans. AppSec-only keys (name contains `appsec`, never pulled, see `BOUNCER_IGNORE`) are shown as `*` and do not count. Read from `cscli bouncers list`, so it needs `CROWDSEC_CONTAINER` and Docker socket access; without them nothing is shown. API keys are never sent to the browser. Also available as `GET /api/bouncers`.
- IP details, **Why was this IP banned?**: lists the alerts of the IP with the HTTP requests behind them (status, method, host, path; tokens masked, needs a login whenever one is set up). When every request was answered with 403 it hints that an app such as Home Assistant may have banned the address itself (`ip_bans.yaml`). Details: [docs/why-banned.md](docs/why-banned.md) ([Deutsch](docs/why-banned-de.md)).
- Decisions view, **Ban IP**: bans one IP by hand for 15 minutes, 1 hour, 4 hours, 24 hours or 7 days, with an optional reason (shown in CrowdSec) and a confirmation step. Needs `ACTIONS_ENABLED=true`, `CROWDSEC_CONTAINER` and the Docker socket (`cscli decisions add`). Bans are never permanent. The app refuses internal addresses (LAN, loopback, VPN), this server's own public address, the address of your own browser and anything on an allowlist. The same field takes a whole network such as `203.0.113.0/24` (IPv4 /16 to /31, IPv6 /48 to /127, `cscli decisions add --range`): the app then also refuses any network that contains one of those protected addresses or overlaps an allowlist entry, and the confirmation says that every address in it is blocked. When three or more different addresses of one /24 (IPv4) or /64 (IPv6) are banned by CrowdSec itself (not community or list bans) and the network is not banned yet, the form suggests it as a button. Range rows in the table have a "Lift ban" button that removes exactly that network ban. In the Whitelists view the add field also takes a network for 15 minutes, 1 hour or 24 hours (never permanent), with the number of addresses in the confirmation; existing decisions inside it are removed. Details: [docs/network-bans.md](docs/network-bans.md) ([Deutsch](docs/network-bans-de.md)).
- **My devices** (Settings > Settings, or `OWN_DEVICES`): your own addresses are marked in the tables, a manual ban of one (or of a network containing one) warns first and needs "Ban anyway", and the AI `ban_ip` refuses it. CrowdSec's own automatic bans are not stopped; use an allowlist for that. Details: [docs/own-devices.md](docs/own-devices.md) ([Deutsch](docs/own-devices-de.md)).
- Whitelists view: lists all CrowdSec allowlists with their entries (read from `cscli allowlists`, needs CrowdSec 1.6.8+). With `ACTIONS_ENABLED=true` an IP can be added to the `cs_map_allow` list from there (permanently or for 15 minutes, 1 hour or 24 hours; the same Duration choice appears in the Allowlist IP confirmation of the Selected event panel; temporary entries use CrowdSec's own `--expiration`, so CrowdSec removes them when they run out and the Expires column shows when), and every entry has a Remove button (`cscli allowlists remove`, with confirmation). Requires `CROWDSEC_CONTAINER` and Docker socket access, see the configuration table.
- Diagnostics (Settings > Diagnostics): green/red checks of the CrowdSec connection, Docker, log files and login, see [Diagnostics](#diagnostics).
- Settings (gear icon in the sidebar header, or in the toolbar on narrow screens), in tabs: "Settings" (version, "Hide internal IPs", passkeys, "Home location"), "Diagnostics" (connection checks; see [Diagnostics](#diagnostics)), "Notifications", "AI access" and "Users" (admins only; see [Login](#login)) and "Backup". "Notifications" changes the ban messages, the messages for requests answered with 2xx and the daily summary while the app runs: switches, origins, the scenario lists (with `*` as wildcard) and a table of the scenarios of the last 30 days with a "Silence" checkbox each. The values are kept in `data/settings.json` and are part of the backup. The first start of this version takes every changeable value over from the env file into that file; after that the app is the source. A value changed in the env file itself is noticed at the next start and in every Diagnostics run and taken over again (it wins over a change made in the app). Entries of the scenario lists that are only part of a stored scenario name are corrected to a wildcard by themselves (`honeypot` becomes `*honeypot*`), at startup, after every save and in Diagnostics. Settings > Diagnostics, "App settings (env file)", shows the date of the take-over and the last values taken over or corrected; the container log names them too. Saving needs a login (AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN). Leaving a tab or closing the dialog with unsaved changes in "Settings" or "Notifications" asks whether to save them. Scenario lists hold up to 100 entries. "Notifications" also has a "Send test message" button that reports for each channel whether it answered. "Settings" has a "Server settings" section for `OWN_DEVICES`, `UPDATE_CHECK`, `ASN_LOOKUP`, `GEOIP_UPDATE`, `HONEYPOT_SCENARIOS`, `HONEYPOT_STALE_MINUTES` and the retention times `HISTORY_RETENTION_DAYS`, `PROTECTION_RETENTION_DAYS` and `HONEYPOT_RETENTION_DAYS`; lowering a retention time asks first, because older data is deleted at the next cleanup, and AI clients can never change these three. "Hide internal IPs" excludes private/local client addresses (RFC 1918, CGNAT, loopback, link-local, IPv6 ULA) from the Protection statistics and the Live attacks view. The choice is stored per browser. "Home location" sets the home pin on a zoomable map, with the "My location" button (the position of the device, https only) or by typing coordinates, saved for all devices (admin; kept in `data/settings.json`); the position is not rounded and everyone who can open the map sees it (see [docs/geolocation.md](docs/geolocation.md)). After the upgrade the Protection aggregate is rebuilt once from the access logs.

## Source Option A: LAPI Alerts (Primary)

Alerts are ideal for the map because CrowdSec often includes `source.latitude`, `source.longitude`, `source.cn`, and `source.as_name`.

1. Register a machine directly on the CrowdSec LAPI host.
2. Set `LAPI_URL`, `LAPI_LOGIN`, and `LAPI_PASSWORD`.

Example:

```yaml
environment:
  DATA_SOURCE: "lapi-alerts"
  LAPI_URL: "http://crowdsec:8080"
  LAPI_LOGIN: "crowdsec-map"
  LAPI_PASSWORD: "your-password"
```

## Source Option B: `cscli` Fallback

In `Auto` mode, CrowdSec Map uses `cscli` only when LAPI Alerts cannot be loaded. This requires access to the Docker socket and a CrowdSec container that can run `cscli alerts list -o json`:

```yaml
environment:
  DATA_SOURCE: "auto"
  CROWDSEC_CONTAINER: "crowdsec"
  CSCLI_COMMAND: "cscli alerts list -o json --limit 0"
volumes:
  - /var/run/docker.sock:/var/run/docker.sock:ro
```

Check the fallback command manually:

```bash
docker exec crowdsec cscli alerts list -o json --limit 5
```

## Decisions View

The dedicated Decisions view uses a bouncer key against `/v1/decisions`. Decisions can include tens of thousands of Community and third-party blocklist entries, so they are cached for 60 seconds and returned to the browser in pages of 50. They never enter the attack Timeline or Recorded History.

Decisions of the same address are shown as one row. When an IP has several decisions the Scenario column reads `4 scenarios` and the Duration column shows the longest duration of that address and the arrow behind the IP opens one line per scenario with its own origin and duration. The same arrow next to the Value header expands or collapses all addresses on the page at once. Decisions without a country take it from CrowdSec's alert for the same IP, otherwise from the local GeoIP database. Pages, sorting and the origin tiles count and work per IP. The search covers every scenario, collapsed ones included: if only a hidden scenario matches, the IP row appears (collapsed; expand it to see the scenarios) and the matching one is flagged.

Scenario names are links when they are hub scenarios: `author/name` (for example `Dominic-Wagner/vaultwarden-bf`) and the shortened `crowdsecurity` names such as `ssh-bf`. A click opens the scenario on the [CrowdSec Hub](https://app.crowdsec.net/hub) in a new tab. This works in the Decisions table, the Live events table and the event details. Blocklist names (`lists:...`) and `CAPI` are not hub scenarios and stay plain text.

The search box also accepts regular expressions, for example `scenario=/ssh/i`. A regex search is cancelled after one second and reports an error, so a pattern with catastrophic backtracking such as `(a+)+$` cannot freeze the server.

```yaml
environment:
  LAPI_URL: "http://crowdsec:8080"
  LAPI_API_KEY: "your-bouncer-key"
```

## Guided Setup

For an existing Docker-based or native Linux CrowdSec installation, the helper can create the Alerts machine login, create the Decisions bouncer key, and detect file-based Investigation logs from `acquis.yaml`/`acquis.d`:

```bash
sudo scripts/autosetup-crowdsec-map.sh
```

It automatically detects a Docker-based or native Linux CrowdSec installation, the internal LAPI URL, and file-based Acquisition logs. Ambiguous values are requested interactively and can also be overridden with command-line options. It keeps secrets in a mode-`600` `.env` and does not rotate existing credentials unless explicitly requested. It sets `PROTECTION_LOG_PATHS` when it finds a reverse proxy access log in the CrowdSec acquisition. It can also set up ban messages (Gotify, ntfy or webhook, with a test message) and offers a login (generated password, shown once), `ACTIONS_ENABLED` and the host time zone (`--auth`, `--actions`). See the [Setup assistant and CTI key guide](docs/setup-assistant.md).

## Environment Variables

| Variable | Purpose |
| --- | --- |
| `PORT` | Web/API port inside the container, default `8088` |
| `DATA_SOURCE` | Live detection source: `auto`, `cscli`, `lapi-alerts`, or `sample` |
| `REFRESH_SECONDS` | Default auto-refresh interval |
| `ATTACKS_CACHE_SECONDS` | In-memory cache duration for the live dashboard response and for the polled read endpoints (`/api/allowlists`, `/api/bouncers`, `/api/history`, `/api/history/trends`, `/api/history/group`, `/api/decisions`); the LAPI alert list is kept in memory: it is loaded in full in the background right after the start (the full load takes about 17 seconds on a history of 15,000 alerts) and then again every 6 hours, also in the background, so opening the map never waits for it; in between only the alerts of the last interval are requested (`since`) once per cache period, whether a page is open or not, and merged, and shared by the dashboard, the decision country lookup and MCP, and the list of active bans (read from the LAPI with the bouncer key, with `cscli decisions list` as fallback) is shared by the dashboard and the ban notification watcher; default `60`. The decision list of the Decisions view (all bans, including the community lists) is kept in memory only (nothing is written to disk): it is loaded once in the background after the start and then only when somebody opens the view after the cache period. The view shows the list at hand at once ("Cached …, updating…" at the bottom) and swaps in the new list as soon as it is loaded; with nobody watching, CrowdSec is not asked. A ban, unban or allowlist change made through the app clears the list, and the next request then waits for a fresh load, so the change shows up at once |
| `ALERT_LIST_FILE` | Default `data/alert-list.json`. The alert list is written to this file when the server shuts down (the app handles `SIGTERM`, so Docker stop and updates save it; nothing is written while it runs), and read back at the next start or update, so the map does not wait for the full load of about 17 seconds on a big history (measured on a real install): only the alerts that came in since are asked for. If the file comes from another version of the app, the list is used at once and reloaded in full in the background. The `data` folder has to be a volume, like for the other files in it. Empty turns the file off. Settings > Diagnostics, "Alert list kept in a file", shows whether it could be written, how old and big it is and whether the last start read it. After a crash or a hard stop the file is older or missing and the next start loads the list in full |
| `DECISIONS_GROUPABLE` | Group decisions of the same address into one expandable row (expand/collapse per address, scenario count, longest duration); set to `false` to list every decision as its own row (pre-grouping behavior); with `false` there are no group expand/collapse buttons and the pagination counts decisions instead of addresses; default `true` |
| `DECISIONS_GROUPABLE_ORIGINS` | Restrict decision grouping to these origins (comma-separated, e.g. `crowdsec`); decisions of other origins are listed individually even if they share an address. Default: all origins |
| `CROWDSEC_CONTAINER` | Name of your CrowdSec Docker container (not auto-detected; set it to the actual name, e.g. `crowdsec`). Used for `docker exec <name> cscli ...`: `cscli` source fallback, IP investigation, the Whitelists view and "Allowlist IP". Needs the Docker socket mount. Without it these features are disabled. "Delete decision" then falls back to the LAPI with the watcher login |
| `CSCLI_COMMAND` | Command executed inside the CrowdSec container |
| `ACTIONS_ENABLED` | Show "Delete decision" and "Allowlist IP" in the Selected event panel, default `false`. Enable it only behind authentication or together with the built-in login (`AUTH_USER` + `AUTH_PASSWORD`). Allowlisting (list `cs_map_allow`, created if missing) needs this flag plus `CROWDSEC_CONTAINER`, Docker socket access and CrowdSec 1.6.8+. Removing entries in the Whitelists view needs the same. The Whitelists view itself is read-only without the flag and only needs `CROWDSEC_CONTAINER` and the Docker socket |
| `LAPI_LIMIT` | Maximum number of LAPI records; default `0` loads all records |
| `LAPI_URL` | CrowdSec LAPI URL |
| `LAPI_LOGIN` / `LAPI_PASSWORD` | Watcher/machine credentials for alerts |
| `LAPI_API_KEY` | Bouncer key for decisions |
| `RUN_AS_ROOT` | Set to `true` to keep the container running as root (default `false`: runs as user `node`) |
| `LAPI_AUTO_SETUP` | Create and persist LAPI watcher credentials with `cscli` on startup, default `false` |
| `LAPI_AUTO_SETUP_DECISIONS` | Also create and persist a Decisions bouncer key, default `false` |
| `PUBLIC_TARGET_IP` | Optional manual public target IP shown in the dashboard header |
| `PUBLIC_TARGET_IP_AUTO` | Auto-detect public target IP when `PUBLIC_TARGET_IP` is empty, default `true` |
| `PUBLIC_TARGET_IP_REFRESH_MINUTES` | Public IP auto-detect refresh interval, default `60` |
| `UPDATE_CHECK` | Check GitHub every hour for a newer release and show a yellow update badge next to the version in the sidebar, default `true`. The badge is grey until the image of that release can be pulled from ghcr.io. Set `false` to disable; no request to GitHub or ghcr.io is made then. Offline installs just show no badge |
| `GOTIFY_URL` / `GOTIFY_TOKEN` / `APP_URL` | Optional Gotify message when a new release exists; `APP_URL` is the link in the message. See "Gotify message for new releases" |
| `WATCHTOWER_URL` / `WATCHTOWER_TOKEN` | Adds an **Update now** button to the changelog when a newer release exists, see [Update button](#update-button-watchtower). Both empty by default. The app has no login, so anyone who reaches it can trigger the update |
| `BOUNCER_STALE_MINUTES` | Default `10`. Minutes without an API pull after which a bouncer is flagged as not pulling (banner and red entry). `0` turns the warning off and only lists the bouncers. Raise it if a bouncer polls rarely. Needs `CROWDSEC_CONTAINER` and the Docker socket |
| `BOUNCER_CLEANUP` | Default `true`. After a start the app removes its own old `crowdsec-map@<ip>` bouncer entries (left behind when the container IP changes) by deleting the bouncer `crowdsec-map` with its entries and registering it again with the same key; no other bouncer is touched. Needs `CROWDSEC_CONTAINER` and the Docker socket. `false` turns it off (Settings > Diagnostics then offers a button) |
| `BOUNCER_IGNORE` | Default `appsec`. Comma list of name parts (case does not matter). A bouncer whose name contains one of them and that has **never** pulled decisions is shown as `i` (tooltip) without a warning; its dot shows whether AppSec gets requests, from `cscli metrics show appsec-engine`: green = requests processed since CrowdSec started, orange = none yet, red = metrics unreadable (banner, sidebar, outage messages, Diagnostics): such a key only authenticates against the CrowdSec AppSec component and never pulls. If it has pulled once and then stops, it is still flagged. Empty turns this off |
| `ASN_LOOKUP` | Default `true`. For alerts without an AS name (typically alerts injected through the LAPI, e.g. by the Home Assistant login-ban script) the app asks the free Team Cymru IP-to-ASN DNS service. Only the IP of such alerts is sent, internal IPs never, results are cached for 24 hours. DNS queries wait up to 3 seconds with one retry. A failed lookup is retried once and tried again after a minute; repeated failures are logged as `ASN lookup for … failed`. Set `false` to stay fully offline, see [docs/geolocation.md](docs/geolocation.md) |
| `GEOIP_UPDATE` | Default `true`. Once a month the app downloads the free DB-IP "IP to City Lite" database into `GEOIP_DIR` (default `data/geoip`, about 60 MB download) and uses it for IP locations; the bundled `geoip-lite` database stays the fallback. Set `false` to keep the app fully offline. See [docs/geolocation.md](docs/geolocation.md). |
| `FAKE_CRAWLER_CHECK` | Default `true`. The Protection view marks client IPs whose user agent claims to be Googlebot, Bingbot, GPTBot, OAI-SearchBot, ChatGPT-User or Perplexity, but whose IP is not in the operator's published ranges (display only). The lists are downloaded every 12 hours into `CRAWLER_RANGES_DIR` (default `data/crawler-ranges`). Set `false` to turn the check and the downloads off. See [docs/fake-crawlers.md](docs/fake-crawlers.md) ([Deutsch](docs/fake-crawlers-de.md)). |
| `HOME_LAT` / `HOME_LON` | Optional manual coordinates of the home pin on the map (both required). Can be changed under Settings > Home location (saved on the server, for all devices), see [docs/geolocation.md](docs/geolocation.md) |
| `HISTORY_FILE` | Legacy JSONL history source used once during automatic SQLite migration |
| `HISTORY_DATABASE_FILE` | Persistent SQLite history database, default `data/history.sqlite`; existing JSONL data is migrated automatically |
| `HISTORY_RETENTION_DAYS` | History retention window, default `90` |
| `CTI_API_KEY` | Optional CrowdSec CTI API key for on-demand IP reputation checks |
| `CTI_CACHE_FILE` | Persistent CTI cache file, default `data/cti-cache.json` |
| `CTI_CACHE_HOURS` | CTI cache duration, default `72` |
| `AUTH_USER`, `AUTH_PASSWORD` | Optional HTTP Basic Auth for pages and API. Both must be set. Browsers show a login prompt. Default: off |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_ADMIN_GROUPS` / `OIDC_OPERATOR_GROUPS` / `OIDC_VIEWER_GROUPS`, `OIDC_BUTTON_LABEL`, `OIDC_GROUPS_CLAIM`, `OIDC_SCOPES`, `OIDC_REDIRECT_URL`, `OIDC_ALLOW_HTTP` | Optional single sign-on through an OpenID Connect provider (Pocket ID, Authentik, Authelia, Keycloak ...). Off while `OIDC_ISSUER` is empty; needs `AUTH_SCOPE=actions`, a local login and `APP_URL`. The role comes from the provider's groups. See [docs/oidc.md](docs/oidc.md) (German: [docs/oidc-de.md](docs/oidc-de.md)) |
| `AUTH_SCOPE` | `all` (default): the login protects the whole app. `actions`: viewing the map stays open and changes (delete decision, allowlist, Whitelists edits, Update now) ask for the login; log lines, diagnostics, honeypot sessions and the decisions export always need it. Only has an effect when a login is set. See [Login](#login) |
| `METRICS_ENABLED` | `true` (default) serves Prometheus metrics at `GET /metrics`, see [Prometheus metrics](#prometheus-metrics-grafana). `false` turns it off |
| `OWN_DEVICES` | Optional: your own addresses, comma separated, each an IP or network and an optional name (`203.0.113.7 Home, 198.51.100.0/24 Phone`); marked in the tables and warned about before a manual ban, see [docs/own-devices.md](docs/own-devices.md). Also editable in Settings > Settings |
| `HONEYPOT_MACHINE`, `HONEYPOT_STALE_MINUTES` | Optional: name or IP of the honeypot's CrowdSec agent; adds a Diagnostics check that warns when it has not reported for more than `HONEYPOT_STALE_MINUTES` (default 30), see [docs/honeypot.md](docs/honeypot.md) |
| `HONEYPOT_LOG_DIR`, `HONEYPOT_DATABASE_FILE`, `HONEYPOT_RETENTION_DAYS` | Honeypot tab (passwords and commands from the Cowrie log): folder with `cowrie.json` (mount it read-only; empty = off), SQLite file (default `data/honeypot.sqlite`), retention in days (default 90), see [docs/honeypot.md](docs/honeypot.md) |
| `HONEYPOT_SCENARIOS` | Default `honeypot`: alerts and bans whose scenario name contains one of these comma-separated words get the origin `honeypot` (own filter, colour and tile). Empty turns it off, see [docs/honeypot.md](docs/honeypot.md) |
| `MCP_OAUTH`, `MCP_OAUTH_REDIRECTS` | OAuth for the MCP endpoint so the Claude app (phone, web) can add it as a connector. `MCP_OAUTH` (default `true`; needs a login and MCP switched on), `MCP_OAUTH_REDIRECTS` extra allowed return addresses, comma separated. See [docs/mcp.md](docs/mcp.md) |
| `SETTINGS_FILE` | Settings that an AI changed through MCP (`set_config`), default `data/settings.json`. They override the env file until reset in Settings > AI access. See [docs/mcp.md](docs/mcp.md#changing-settings) |
| `MCP_FILE`, `MCP_AUDIT_FILE` | AI access (MCP), see [AI access](#ai-access-mcp). `MCP_FILE` (default `data/mcp.json`) stores the on/off switch and the token hashes, `MCP_AUDIT_FILE` (default `data/mcp-audit.jsonl`) the audit log |
| `USERS_FILE` | Where the users with roles are stored (Settings > Users), default `data/users.json`. Not part of the backup. See [docs/users.md](docs/users.md) |
| `PASSKEY_FILE`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN` | Passkeys, see [Login](#login). `PASSKEY_FILE` (default `data/passkeys.json`) stores the registered passkeys. RP ID (the domain) and origin are taken from the request; set them only if your reverse proxy hides the real host name, for example `WEBAUTHN_RP_ID=map.example.com` and `WEBAUTHN_ORIGIN=https://map.example.com` |
| `AUTH_TOKEN` | Optional token for scripts and proxies, sent as `Authorization: Bearer <token>` or `X-Auth-Token: <token>`. Default: off |
| `TRUST_PROXY` | Which proxies may tell the app the visitor's address (`X-Forwarded-For`). `true` (default): only proxies on a loopback, private (`10.x`, `172.16-31.x`, `192.168.x`, IPv6 `fc00::/7`) or VPN (`100.64.0.0/10`) address, and the address is the first one from the right that is not such a proxy, so a forged header is ignored. `false`: never (no proxy in front). Or a list of proxy addresses/networks, for example `172.18.0.2, 10.0.0.0/8`, if your proxy has a public address. The address is used for the lock after wrong passwords and for visitor IPs |
| `ACCESS_LOG_ENABLED` | Optional demo visit logging, default `false` |
| `ACCESS_LOG_FILE` | Persistent demo visit log file, default `data/access-log.jsonl` |
| `ACCESS_LOG_RETENTION_DAYS` | Demo visit log retention, default `30` |
| `BAN_NOTIFY_ENABLED` | Ban-Benachrichtigungen bei neuen eigenen Bans (Webhook Home Assistant + Gotify) einschalten, default `false`. Nur Origins aus `BAN_NOTIFY_ORIGINS`, nie `CAPI`/`lists`, nie im Demo- oder Sample-Modus |
| `BAN_NOTIFY_WEBHOOK_URL` | Webhook-URL (Home Assistant), per POST eine JSON-Payload pro neuem Ban. Mehrere Szenarien derselben IP im selben Refresh-Zyklus werden pro IP und Origin zu einer Meldung gesammelt (Felder `scenarios`, `scenarioCount`) |
| `BAN_NOTIFY_GOTIFY_URL` / `BAN_NOTIFY_GOTIFY_TOKEN` | Gotify URL/Token für Ban-Nachrichten (getrennt von den Release-Update-Benachrichtigungen unter `GOTIFY_URL`/`GOTIFY_TOKEN`) |
| `BAN_NOTIFY_NTFY_URL` / `BAN_NOTIFY_NTFY_TOKEN` | ntfy: URL mit Topic (`https://ntfy.sh/mein-topic`), Token nur für geschützte Topics |
| `BAN_NOTIFY_APPRISE_URL` / `BAN_NOTIFY_APPRISE_TAG` | Apprise API: Adresse des notify-Endpunkts mit Schlüssel (`http://apprise:8000/notify/crowdsec`), optional ein Tag |
| `BAN_NOTIFY_MQTT_URL`, `_USER`, `_PASSWORD`, `_TOPIC` | MQTT-Broker (`mqtt://` oder `mqtts://`), Topic Standard `crowdsec-map/events`; JSON-Payload wie beim Webhook |
| `BAN_NOTIFY_SMTP_HOST`, `_PORT`, `_SECURE`, `_USER`, `_PASSWORD`, `BAN_NOTIFY_EMAIL_FROM`, `BAN_NOTIFY_EMAIL_TO` | E-Mail über SMTP (Port 587 STARTTLS, 465 TLS; `_SECURE` überschreibt), Empfänger kommasepariert. Details in [docs/notifications-de.md](docs/notifications-de.md) |
| `BAN_NOTIFY_SCENARIOS` | Kommaseparierte Szenarien, auf die Benachrichtigungen eingeschränkt werden (leer = alle). Vergleich ohne `crowdsecurity/`-Präfix, kleingeschrieben. Ein Eintrag muss den ganzen Namen treffen; `*` ist ein Platzhalter, z. B. `*honeypot*`, `paddy73/*` oder `CVE-*`. Settings > Diagnostics weist auf Einträge hin, die zu keinem gespeicherten Szenario passen |
| `BAN_NOTIFY_EXCLUDED_SCENARIOS` | Kommaseparierte Szenarien, die nie gemeldet werden (alle anderen schon; leer = keine Ausnahme). Gleiche Schreibweise wie `BAN_NOTIFY_SCENARIOS`, die Ausschlussliste hat Vorrang |
| `BAN_NOTIFY_SUCCESS` | `true`: eigene Meldung (Gotify/Webhook, `event: "possible_success"`), wenn eine HTTP-Anfrage hinter einem Alert mit 2xx beantwortet wurde. Gilt unabhängig von `BAN_NOTIFY_SCENARIOS` und `BAN_NOTIFY_EXCLUDED_SCENARIOS`; braucht die LAPI-Watcher-Anmeldung |
| `BAN_NOTIFY_SUCCESS_IGNORED_SCENARIOS` | Szenarien, bei denen 2xx normal ist und nie gemeldet wird (Standard `http-crawl-non_statics,http-bad-user-agent`, `*` als Platzhalter) |
| `BAN_NOTIFY_OUTAGE` | `true` (Standard): Meldung, wenn die CrowdSec-LAPI zwei Prüfungen in Folge (jede Minute) nicht antwortet oder ein Bouncer keine Decisions mehr abholt (länger als `BOUNCER_STALE_MINUTES` still oder nie abgeholt), und eine weitere, wenn alles wieder läuft. Gleiche Kanäle wie die Ban-Meldungen (braucht `BAN_NOTIFY_ENABLED=true`), Webhook mit `event: "outage"`. Bouncer-Meldungen brauchen `CROWDSEC_CONTAINER`. Der Stand steht in `data/outage-state.json` (`OUTAGE_STATE_FILE`), ein Neustart wiederholt nichts |
| `HEARTBEAT_URL` | Ping-URL eines externen Dienstes (healthchecks.io, Uptime-Kuma-Push-Monitor). Die App ruft sie per `GET` auf, damit du merkst, wenn der ganze Server ausfällt. Leer = aus. Die URL ist ein Geheimnis und wird nie vollständig geloggt, siehe [docs/notifications-de.md](docs/notifications-de.md#heartbeat-merken-wenn-der-ganze-server-ausfällt) |
| `HEARTBEAT_INTERVAL_SECONDS` | Abstand der Pings in Sekunden (Standard `60`, mindestens `10`) |
| `BAN_NOTIFY_DIGEST` | `true`: eine Meldung pro Tag mit den Zahlen der letzten 24 Stunden (Alerts, IPs, Bans, pro Szenario, auch der ausgeschlossenen, und mögliche Treffer mit 2xx). Gleiche Kanäle wie die Ban-Meldungen, Webhook mit `event: "digest"`. Standard `false` |
| `BAN_NOTIFY_WEEKLY` | `true`: ein Wochenbericht (letzte 7 Tage aus dem Verlauf: Angriffe, gesperrte IPs, Szenarien, Länder, Anbieter, neue Anbieter), gleiche Kanäle, Webhook mit `event: "weekly"`. Standard `false` |
| `BAN_NOTIFY_WEEKLY_DAY` | Wochentag des Berichts, 1 = Montag bis 7 = Sonntag (Standard `1`), zur Stunde von `BAN_NOTIFY_DIGEST_HOUR` |
| `BAN_NOTIFY_DIGEST_HOUR` | Stunde der Zusammenfassung, 0 bis 23 (Standard `7`), in Ortszeit des Containers: `TZ` setzen, z. B. `Europe/Zurich`, sonst gilt UTC |
| `BAN_NOTIFY_ORIGINS` | Kommaseparierte Origins neuer Bans, default `crowdsec`. Beispiel: `crowdsec,home-assistant` |
| `OWN_DEVICES` | Optional: deine eigenen Adressen, kommagetrennt, je eine IP oder ein Netz und ein optionaler Name (`203.0.113.7 Zuhause, 198.51.100.0/24 Handy`); in den Tabellen markiert, vor einem manuellen Ban wird gewarnt, siehe [docs/own-devices-de.md](docs/own-devices-de.md). Auch in Einstellungen > Einstellungen änderbar |
| `HONEYPOT_MACHINE`, `HONEYPOT_STALE_MINUTES` | Optional: Name oder IP des CrowdSec-Agents des Honeypots; ergibt einen Diagnose-Check, der warnt, wenn er länger als `HONEYPOT_STALE_MINUTES` (Standard 30) nicht gemeldet hat, siehe [docs/honeypot-de.md](docs/honeypot-de.md) |
| `HONEYPOT_LOG_DIR`, `HONEYPOT_DATABASE_FILE`, `HONEYPOT_RETENTION_DAYS` | Tab Honeypot (Passwörter und Befehle aus dem Cowrie-Log): Ordner mit `cowrie.json` (nur lesend einhängen; leer = aus), SQLite-Datei (Standard `data/honeypot.sqlite`), Aufbewahrung in Tagen (Standard 90), siehe [docs/honeypot-de.md](docs/honeypot-de.md) |
| `HONEYPOT_SCENARIOS` | Standard `honeypot`: Alerts und Bans, deren Szenario-Name eines dieser kommaseparierten Wörter enthält, bekommen die Herkunft `honeypot` (eigener Filter, Farbe und Kachel). Leer schaltet ab, siehe [docs/honeypot-de.md](docs/honeypot-de.md) |
| `INVESTIGATION_LOG_PATHS` | Comma, semicolon, or newline separated log paths/globs for IP investigation |
| `PROTECTION_LOG_PATHS` | Zoraxy or Nginx Proxy Manager access-log paths/globs used only by the Protection view (NPM example: `/host-logs/log/*_access.log,/host-logs/logs/*_access.log`); default `/opt/security-stack/zoraxy/config/log/*.log` |
| `PROTECTION_DATABASE_FILE` | Persistent SQLite aggregate for the Protection view; default `data/protection.sqlite` |
| `PROTECTION_RETENTION_DAYS` | Retention period for Protection aggregates; default `7` |
| `PROXY_SILENT_HOURS` | Diagnostics line "Proxy hosts delivering logs": warns when a host seen in the proxy logs has logged nothing for this many hours while other hosts did; default `48`, `0` = off, see [docs/silent-proxy-hosts.md](docs/silent-proxy-hosts.md) |
| `NPM_PROXY_HOST_DIR` / `ZORAXY_PROXY_CONF_DIR` | Optional read-only mounts of NPM's `nginx/proxy_host` (default `/npm-proxy-host`) or Zoraxy's `conf/proxy` (default `/zoraxy-proxy-conf`): Diagnostics then reports configured hosts that never logged (see [Proxy hosts without log lines](docs/silent-proxy-hosts.md)) |
| `PROXY_SILENT_IGNORE` | Hosts the "Proxy hosts delivering logs" line never reports (comma-separated, `*.example.com` allowed); default empty |
| `INVESTIGATION_AUTO_DETECT` | Read file acquisitions from `CROWDSEC_CONTAINER` through the Docker socket, default `true` |
| `INVESTIGATION_MAX_LINES` | Default sample lines kept per investigation log source, default `50`, UI limit `1-200` |
| `INVESTIGATION_TIMEOUT_MS` | Maximum server-side investigation scan time, default `8000` |

## History storage

CrowdSec Map stores its recorded alert history in SQLite. On the first v0.2.0 start, an existing `history.jsonl` is imported transactionally and deduplicated by alert ID. The original JSONL file is renamed with a `.migrated-<timestamp>` suffix and retained as a backup. New installations write directly to `history.sqlite`.

**Recording without an open map.** The history is also filled while nobody has the map open: every minute the server asks CrowdSec only for the alerts of the last 15 minutes (never the whole alert list) and stores them; this request is shared with the "possible success" messages. If the map was stopped or CrowdSec was unreachable for a while, the next successful run asks once for the missed time (at most 24 hours back). Alerts are stored by their ID, so overlaps add nothing twice. To keep disk writes low, new alerts wait in memory and are written to `history.sqlite` in one go: when something reads the history (the History view, trends, waves, reports, MCP), once an hour as a precaution, and when the server shuts down (the app handles `SIGTERM`/`SIGINT`, so Docker stop and updates save them). The recorder's mark is written together with the alerts, so after a crash the next start asks CrowdSec again for the time since the last write (at most 24 hours back) and nothing is lost. It is off in demo mode and when `DATA_SOURCE` is not `auto` or `lapi-alerts`; it needs the watcher login (`LAPI_LOGIN`/`LAPI_PASSWORD`) like the rest of the alert reading. A failure is logged once per kind of error.

The History view has a **Waves** mode (many IPs of one provider with the same scenario, grouped into attack waves) and a **Trends** mode: log events per day or week, the change against the previous period, and countries and ASNs that appeared for the first time in the window. Details: [docs/history-trends.md](docs/history-trends.md) (German: [docs/history-trends-de.md](docs/history-trends-de.md)).

### Protection view: Zoraxy and Nginx Proxy Manager

The Protection view reads the proxy access logs listed in `PROTECTION_LOG_PATHS`. Both proxies are supported and can be mixed in one list (comma, semicolon, or newline separated).

- **Zoraxy** (default): `/opt/security-stack/zoraxy/config/log/*.log`. Nothing to configure if the logs are mounted at that path.
- **Nginx Proxy Manager**: mount NPM's log directories (`proxy-host-*_access.log` files) read-only into CrowdSec Map and point `PROTECTION_LOG_PATHS` at them. NPM writes to `log` or `logs` depending on the image and on when a host was saved, so mount every folder that exists, for example `-v /path/to/npm/data/log:/host-logs/log:ro -v /path/to/npm/data/logs:/host-logs/logs:ro` and `PROTECTION_LOG_PATHS=/host-logs/log/*_access.log,/host-logs/logs/*_access.log` (never a folder that does not exist: Docker creates it empty). CrowdSec must read both folders too; Diagnostics warns if it does not. NPM's `proxy` and `standard` formats (with `[Client <ip>]`) are recognised.
- **Both**: `PROTECTION_LOG_PATHS=/opt/security-stack/zoraxy/config/log/*.log,/host-logs/*_access.log`
- **NPMplus, Traefik, Caddy, Pangolin** (JSON logs) and the plain Nginx/Apache "combined" format are read as well. Formats without a host name (combined, Traefik text) are counted under "unknown host". Details, examples and which proxy supports AppSec: [docs/reverse-proxies.md](docs/reverse-proxies.md) ([Deutsch](docs/reverse-proxies-de.md)).
- A request counts as blocked for HTTP 403 and 429. For NPM, 444 also counts.

If no readable log is found, the Protection view shows a warning. `PROTECTION_LOG_PATHS` is separate from `INVESTIGATION_LOG_PATHS`, so Authelia or Proxmox logs never inflate proxy totals.

## IP Investigation

The IP detail overlay includes an on-demand Investigation block. When `CROWDSEC_CONTAINER` and the Docker socket are configured, it discovers file acquisitions from CrowdSec's `acquis.yaml`/`acquis.d` and scans them directly. It also scans configured, read-only mounted host logs for the selected IP and selected History window. This is designed as the web-app version of the original `csfind` workflow: compare CrowdSec context with reverse proxy, MFA, Proxmox, or other access logs. The log lines shown in the app have webhook ids, tokens, passwords and `Authorization` values replaced by `***`, and the investigation always needs the login when one is set, also with `AUTH_SCOPE=actions`.

Default investigation paths are:

```text
/opt/security-stack/zoraxy/config/log/*.log
/opt/security-stack/authelia/config/authelia.log
/var/log/pveproxy/access.log
```

When CrowdSec Map runs in Docker, the matching host paths must also be mounted into the container as read-only volumes. If no configured files are readable, the UI shows a warning instead of failing the page.

## Docker Image, Unraid, and Home Assistant

The existing `docker-compose.yml` intentionally stays build-based. This keeps the current `.101` deployment path simple and safe.

An optional published image setup is available:

```bash
docker compose -f docker-compose.image.yml up -d
```

GitHub Actions builds the image on every push to `main` and on releases. `latest` moves only with a release; the tag `main` is the newest build of `main`, which may include changes that are merged but not yet released:

```text
ghcr.io/paddy73-ch/crowdsec-map:latest   # newest release
ghcr.io/paddy73-ch/crowdsec-map:main     # newest build of main (unreleased changes included)
ghcr.io/paddy73-ch/crowdsec-map:0.4.0    # a specific release
ghcr.io/paddy73-ch/crowdsec-map:0.4      # newest patch of a minor version
ghcr.io/paddy73-ch/crowdsec-map:sha-<id> # exact commit
```

The image is published for `linux/amd64` and `linux/arm64`, so it also runs on Raspberry Pi and other ARM64 hosts (Docker picks the matching variant automatically).

The image has a built-in Docker `HEALTHCHECK` that calls `GET /api/health` every 30 seconds, so `docker ps` shows `healthy` or `unhealthy` and Compose `depends_on: condition: service_healthy` works. It uses the container's `PORT` and needs no login, even when authentication is enabled.

The sidebar shows the app version and the commit ID of the running build (e.g. `v0.4.0 · a1b2c3d`), so builds are easy to tell apart. Clicking the version opens the changelog.

- Unraid: update with Force Update in the Docker tab; the **Update now** button needs Watchtower, see [Updating on Unraid](docs/unraid.md#updating-on-unraid). See [docs/unraid.md](docs/unraid.md) and [packaging/unraid/crowdsec-map.xml](packaging/unraid/crowdsec-map.xml). The template has been verified on Unraid 7.4 (v1.4.3, non-root, no extra parameters needed).
- Which reverse proxy supports AppSec and which log formats the Protection view reads: [docs/reverse-proxies.md](docs/reverse-proxies.md) ([Deutsch](docs/reverse-proxies-de.md)).
- Fake crawlers (a request claims to be Googlebot but comes from a foreign network): [docs/fake-crawlers.md](docs/fake-crawlers.md) ([Deutsch](docs/fake-crawlers-de.md)).
- AppSec (CrowdSec WAF) for Nginx Proxy Manager on Unraid, via NPMplus: [docs/appsec-npm.md](docs/appsec-npm.md) ([Deutsch](docs/appsec-npm-de.md)). Not tested on a real server yet.
- Home Assistant: see [docs/home-assistant.md](docs/home-assistant.md); sensors through MQTT Discovery (`HA_MQTT_ENABLED=true`): [docs/home-assistant-mqtt.md](docs/home-assistant-mqtt.md) ([Deutsch](docs/home-assistant-mqtt-de.md))
- Home Assistant login ban (German): block failed Home Assistant logins via the CrowdSec LAPI, see [docs/ha-login-ban-de.md](docs/ha-login-ban-de.md) (v2, via LAPI) and the older SSH variant [docs/ha-login-ban-ssh-de.md](docs/ha-login-ban-ssh-de.md) (v1)
- Generic Docker Compose image setup: see [docker-compose.image.yml](docker-compose.image.yml)

## Update button (Watchtower)

If [nickfedor/watchtower](https://github.com/nicholas-fedor/watchtower) runs next to CrowdSec Map, the changelog can start the update itself: click the version in the sidebar, then **Update now**. The app only calls Watchtower's HTTP API, so it needs no Docker socket for this. The page reloads once the new version is up.

1. Give Watchtower the API and a token (e.g. `openssl rand -hex 32`), then recreate it:
   ```yaml
   environment:
     WATCHTOWER_HTTP_API_ENDPOINTS: "update"
     WATCHTOWER_HTTP_API_TOKEN: "<token>"
     # Without this, enabling the API switches scheduled updates off.
     WATCHTOWER_HTTP_API_PERIODIC_POLLS: "true"
   ```
2. Give CrowdSec Map `WATCHTOWER_URL=http://watchtower:8080` and `WATCHTOWER_TOKEN=<token>`, then recreate it. Both containers must share a Docker network; the Watchtower port does not have to be published.

To update only with the button, leave out `WATCHTOWER_HTTP_API_PERIODIC_POLLS` (this stops the schedule for all containers Watchtower watches).

Notes:

- Watchtower updates every container it watches that uses the `ghcr.io/paddy73-ch/crowdsec-map` image (any tag). Images you build yourself are not matched.
- Shortly after a release the image may still be building. The button then reports that the old version is still running; try again later.
- The app has no login: anyone who reaches it can press the button. Do not publish the Watchtower port to the internet.

### Gotify message for new releases

Set `GOTIFY_URL` (e.g. `http://gotify:80`) and `GOTIFY_TOKEN` (a Gotify application token) and the app sends one Gotify message per new release (title "CrowdSec Map x.y.z available"). With `APP_URL` (e.g. `http://192.168.1.10:8088`) a tap on the message opens the app directly on the changelog with the **Update now** button (link `APP_URL/#update`); you still confirm there. The link only opens the page and never starts the update by itself, so link previews cannot trigger it. The app checks GitHub every hour in the background (`UPDATE_CHECK` must stay on); the last notified version is stored in `data/update-notified.json`, so restarts do not repeat the message. This also works on Unraid, where you then update with Force Update.

Combined with the button, leave out `WATCHTOWER_HTTP_API_PERIODIC_POLLS` in Watchtower: it then updates only when you press the button, and Gotify tells you when there is something to update. Note that this stops Watchtower's schedule for all containers it watches.

## Diagnostics

Settings > Diagnostics runs its checks automatically each time the tab is opened (with the time of the last run; the round-arrows button next to the heading runs them again) and shows what works and what does not, so you do not need a terminal: LAPI reachable, watcher login and API key accepted, Docker socket and CrowdSec container found (when `CROWDSEC_CONTAINER` is set), bouncers pulling, the log sources CrowdSec reads (see below), readable log files for the Investigation view, data folder writable, login and actions, ASN lookup (DNS; on failure it names the DNS servers in use and how many AS names were resolved already, because a timeout usually means a slow or filtering DNS server), plus version, Node version, whether the app runs as root and the data source. Each line is green (ok), yellow (warning), red (failed) or grey (information) with a hint on how to fix it. When `HONEYPOT_MACHINE` is set there is also a check that the honeypot agent has reported to the LAPI recently. There is also a check for AI access (MCP): it shows whether MCP is on, how many tokens exist (read only or read + actions), which action functions are switched on, and warns when actions are on without `ACTIONS_ENABLED=true`, without the Docker socket for ban/allowlist, without a login or without a token. No token values are shown. There is also a check for the ban notification configuration: it reports when notifications are disabled (BAN_NOTIFY_ENABLED is not set), when they are enabled without a channel (set BAN_NOTIFY_WEBHOOK_URL or BAN_NOTIFY_GOTIFY_URL with BAN_NOTIFY_GOTIFY_TOKEN), warns when a configured channel is not reachable (a GET is sent to the endpoint, no ban message is posted), and otherwise shows the configured origins (BAN_NOTIFY_ORIGINS, default crowdsec) and scenarios (BAN_NOTIFY_SCENARIOS). The line "Log sources read by CrowdSec" lists every source CrowdSec has in its acquisition (file, Docker container, journald ...) with the lines read, parsed, not parsed and poured into scenario buckets, taken from `cscli metrics show acquisition` (needs `CROWDSEC_CONTAINER` and the Docker socket). Sources that read nothing or parse nothing are marked, but stay grey information, not a warning: the counters start at zero whenever CrowdSec restarts and a quiet log is normal; a log that is read but never parsed needs a matching parser (collection). Only the logs of the CrowdSec next to the map appear here; a honeypot with its own agent keeps its logs there and only reports alerts. "Copy report" puts the result on the clipboard as text, handy for a bug report. No passwords, tokens or API keys appear in it. The same data is available as `GET /api/system/diagnostics`; with `AUTH_SCOPE=all` it needs the login like every other endpoint.

The line "CrowdSec hub" lists how many collections, scenarios and parsers are installed and which of them have a newer version, were changed locally or are your own (such as a honeypot or a custom parser). It only reads `cscli hub list` and changes nothing: upgrading stays with `cscli hub upgrade`. Updates are compared with CrowdSec's local copy of the hub index, so the line also shows how old that index is and never reports "everything current" when the index is a week old or its age is unknown. Needs `CROWDSEC_CONTAINER` and the Docker socket. Details: [docs/hub-status.md](docs/hub-status.md) ([Deutsch](docs/hub-status-de.md)).

The line "Proxy hosts delivering logs" warns when a proxy host that appeared in the access logs has logged no request for 48 hours (`PROXY_SILENT_HOURS`) while other hosts still did, for example an Nginx Proxy Manager host that lost its log. Details: [docs/silent-proxy-hosts.md](docs/silent-proxy-hosts.md) ([Deutsch](docs/silent-proxy-hosts-de.md)).

The line "What the bouncers blocked" shows, for every bouncer that reports usage numbers, how much it blocked and checked, how many bans it holds and which origin the blocks came from: your own detections (`crowdsec`), the community blocklist (`CAPI`), manual bans (`cscli`) or a subscribed blocklist (`lists:<name>`). It reads `cscli metrics show bouncers` and changes nothing. Needs `CROWDSEC_CONTAINER`, the Docker socket and the `prometheus` section enabled in CrowdSec's `config.yaml` (as for the log sources). Bouncers that do not send usage reports do not appear, and the counts cover the reports CrowdSec still keeps, not all time. Details: [docs/bouncer-metrics.md](docs/bouncer-metrics.md) ([Deutsch](docs/bouncer-metrics-de.md)).

The block "This device: load times" (closed by default, above the checks) lists the last 16 recordings of this browser, newest first: each time the map was opened and the first load of the History, Protection and Decisions views after opening the page (these show only the time of the request itself, counted from sending it, and the server time), with when, the app version of the page that was running (entries from before this was recorded show none; right after an update an old cached page can still run for one load), the connection the browser reports (type, round-trip time, speed, where the browser tells), when the page was ready, and when the first data and the full list arrived, each counted from opening the page, with how long the server took to start answering and the size of the answer, and underneath the steps the server went through to build that answer (alerts, active bans, providers, ban tracking, total). It is stored in this browser only (nothing is sent to the server) and helps to find where the time goes when the map opens slowly.

The line "Scenarios in simulation mode" lists the scenarios that only raise alerts and do not block (`cscli simulation`), which is handy to try a new scenario safely. It is yellow while any scenario is simulated, so reduced protection is never hidden. Admins can put a scenario in simulation ("Simulate") or back to normal ("Block again") after a confirmation; this needs `ACTIONS_ENABLED=true`, `CROWDSEC_CONTAINER` and the Docker socket, and it only edits `simulation.yaml`. **CrowdSec reads that file only when it starts or reloads**, and the app does not restart it: the line compares the file's change time with the container start and says "NOT active yet" until CrowdSec was restarted (`docker restart <container>`). Global simulation is only shown with a warning and the command to turn it off, never switched here; operators and viewers cannot change anything. Details: [docs/scenario-simulation.md](docs/scenario-simulation.md) ([Deutsch](docs/scenario-simulation-de.md)).

The first line, "Setup steps", shows which first-run settings are done and which are missing (login, action buttons, proxy logs, ban messages, time zone). For each missing step it gives the finished command to copy, for Docker (the setup script `scripts/autosetup-crowdsec-map.sh`) or Unraid (the values for the container template). The app never starts the scripts itself, because they change the server and the container has no rights there; you run the command on the server. Details: [docs/setup-assistant.md](docs/setup-assistant.md).

## AI access (MCP)

An optional MCP server (`POST /mcp`) lets an AI assistant such as Claude query decisions, alerts, IP history, bouncers, allowlists and diagnostics. It is off and read-only by default, needs a login, and is managed in Settings > AI access: switch on, create and revoke tokens, copy a client snippet, connect the Claude app on the phone or web through OAuth, and see an audit log of every call. Actions (ban for a limited time, delete decisions, allowlist, remove allowlist entries) are possible only with `ACTIONS_ENABLED=true`, a master switch, a separate switch per function and a "Read + actions" token. Your own shortcuts (saved instructions such as a weekly report) are offered as MCP prompts and through `get_shortcut`, and give the AI no extra rights. A further switch lets an AI change a few harmless settings (ban messages, bouncer stale time, decision grouping, cache time); logins, tokens and secrets can never be changed that way. Details: [docs/mcp.md](docs/mcp.md) (German: [docs/mcp-de.md](docs/mcp-de.md)). With Nginx Proxy Manager you can let the Claude cloud reach only the MCP paths: [docs/mcp.md](docs/mcp.md#nginx-proxy-manager-let-claude-reach-only-the-mcp-endpoint). Cheat sheet with example questions and tips: [docs/CrowdsecMap.md](docs/CrowdsecMap.md) (German: [docs/CrowdsecMap-de.md](docs/CrowdsecMap-de.md)).

## Backup and restore

Settings > Backup downloads one JSON file with your browser settings (theme, refresh interval, home pin, filters, sort order, table columns), the AI access (MCP) switches and tokens, and the allowlist entries with their notes. Tokens are stored as SHA-256 hashes only, so a restore keeps existing AI clients working without the file ever containing a usable token. A restore adds missing allowlist entries to CrowdSec (needs `ACTIONS_ENABLED=true` and the Docker socket) and skips entries that exist or have expired. Backup and restore need a login (`AUTH_USER`/`AUTH_PASSWORD` or `AUTH_TOKEN`), also with `AUTH_SCOPE=actions`. Passkeys, users and passwords (`data/users.json`) and environment variables are not included. Details: [docs/backup.md](docs/backup.md) (German: [docs/backup-de.md](docs/backup-de.md)).

## Honeypot origin

Hits of your own honeypot (scenario name contains `honeypot`, configurable with `HONEYPOT_SCENARIOS`) are shown as the separate origin **Honeypot** with its own filter, colour and Decisions tile. The map does not run a honeypot; run it isolated with its own CrowdSec agent. Details and German version: [docs/honeypot.md](docs/honeypot.md), [docs/honeypot-de.md](docs/honeypot-de.md). The Honeypot tab shows attacker passwords, commands and sessions from the Cowrie log (`HONEYPOT_LOG_DIR`, read-only mount). Guide for Unraid (with risk warning): [docs/honeypot-unraid.md](docs/honeypot-unraid.md), [docs/honeypot-unraid-de.md](docs/honeypot-unraid-de.md).

## Prometheus metrics (Grafana)

`GET /metrics` serves alerts, active bans and attackers per country (also per scenario and origin) in the Prometheus text format, so Grafana can chart them. It follows the same login rules as the other read endpoints (use `authorization` with the `AUTH_TOKEN` in the scrape config, or Basic Auth) and is switched off with `METRICS_ENABLED=false`. A ready-to-import Grafana dashboard is included ([docs/grafana/crowdsec-map-dashboard.json](docs/grafana/crowdsec-map-dashboard.json)). Metric list, scrape config and Grafana queries: [docs/prometheus.md](docs/prometheus.md) (German: [docs/prometheus-de.md](docs/prometheus-de.md)).

## Login

By default CrowdSec Map has no login (backward compatible). To protect the whole app, including all read endpoints, set one or both:

```yaml
environment:
  AUTH_USER: "admin"
  AUTH_PASSWORD: "a-long-random-password"   # Basic Auth, the browser asks once
  AUTH_TOKEN: "another-long-random-string"  # for scripts: Authorization: Bearer <token>
```

- With Basic Auth the browser shows its login prompt. A token alone cannot be entered in a browser, use it for scripts or a reverse proxy that adds the header.
- Only `GET /api/health` stays open (it answers just `{"ok":true}` without a login), so Docker and uptime checks keep working.
- **Login only for changes:** with `AUTH_SCOPE=actions` everyone on the network can still view the map, and the browser asks for the password when someone deletes a decision, allowlists an IP, edits the Whitelists tab or presses "Update now", and when someone opens log lines (IP investigation), Settings > Diagnostics, the Honeypot tab or the decisions export. The wrong-password lock also applies to the built-in `AUTH_USER` password: a locked address is refused even with the right password. The browser then remembers the login until it is closed. Keep the default `AUTH_SCOPE=all` if the app is reachable from outside your LAN. Put the password in the environment file or the `environment:` block next to `AUTH_USER`, never in the image or the repository, and restart the container after changing it.
- **Passkeys:** when a login is set, you can add passkeys (Touch ID, phone, password manager) in Settings > Passkeys. Log in with the password once, enter a name and press "Add passkey". After that, deleting a decision, allowlisting and "Update now" ask for the passkey instead of the password (with `AUTH_SCOPE=actions`; the password prompt appears if you cancel). A passkey login lasts 12 hours in that browser and can be ended with "Sign out". Browsers only allow passkeys on **HTTPS** (or `localhost`) and bind them to the domain you registered them on, so use the same `https://` address every time. When the map is opened over `http://` or by a bare IP address, Settings > Passkeys shows a notice that passkeys need an HTTPS address with a domain name, and hides "Add passkey". The password keeps working, also over plain `http://` by IP. With `AUTH_SCOPE=all` the browser's password prompt appears before the page loads, so passkeys help only with `actions`. Passkeys are stored in `data/passkeys.json`; keep that file on the data volume.
- **Users and roles:** besides this login you can add users in Settings > Users: viewer (looks only), operator (also bans, unbans and edits the allowlist) and admin (everything, including settings, AI access, backups and users). The login above is always an admin and keeps working; viewers do not see the ban and allowlist buttons. Users sign in with the form in Settings > Account, a passkey or the browser prompt. Passwords are stored as scrypt hashes in `data/users.json` (`USERS_FILE`), which is not part of the backup. Details: [docs/users.md](docs/users.md) (German: [docs/users-de.md](docs/users-de.md)).
- **Single sign-on (OIDC):** optional button `Sign in with <provider>` in Settings > Account. Pocket ID, Authentik, Authelia, Keycloak or any OpenID Connect provider; the role (viewer, operator, admin) comes from the provider's groups at every sign-in, someone in none of the listed groups is refused, and a provider account never takes over a local user or the env login with the same name. Off by default, needs `AUTH_SCOPE=actions`, `APP_URL` and the local login as the way back in. Details and setup for Pocket ID, Authentik and Authelia: [docs/oidc.md](docs/oidc.md) (German: [docs/oidc-de.md](docs/oidc-de.md)).
- **Two-factor sign-in (TOTP):** every account, the built-in login included, can add a code from an authenticator app to the sign-in form (Settings > Account > Two-factor sign-in, QR code drawn locally, ten single-use recovery codes). Off by default, needs `AUTH_SCOPE=actions` because the browser's password prompt cannot ask for a code; Basic Auth is refused for such an account, `AUTH_TOKEN` and MCP tokens stay separate keys, and admins can reset an account in Settings > Users (or `node server/resetTotp.js` on the server). Details: [docs/two-factor.md](docs/two-factor.md) (German: [docs/two-factor-de.md](docs/two-factor-de.md)).
- Credentials are sent in clear text over HTTP. Use HTTPS, for example through your reverse proxy.
- If `ACTIONS_ENABLED=true` and no login is configured, the app prints a warning at startup.
- This is a simple shared login, not a replacement for a proper identity provider such as Authelia.

## Releases and Changelog

The app checks the latest GitHub release every hour (`UPDATE_CHECK`, default on). When a newer version exists, a yellow arrow badge appears next to the version in the sidebar and in the toolbar; clicking the badge or the version opens the changelog with the update instructions. Each version shows its release date on the right of its heading. An open page asks the app again every 10 minutes and when you return to the tab (the app itself asks GitHub at most once an hour), so a newer release shows up without a reload. The check button checks again right away and skips the one-hour cache (GitHub is asked at most every 15 seconds); `GET /api/system/update-status?refresh=1` does the same. On phones, where the sidebar is hidden, the version is shown under the toolbar title and in Settings. The check button (circular arrows) is in Settings and in the changelog (next to the close button). If Watchtower does not answer within 10 seconds or says an update is already running, the app assumes it is working and keeps the spinner; a real error (wrong token, update API off, Watchtower unreachable) reopens the changelog window with the message, even if you closed it. While **Update now** runs, the badge shows a spinner; the app remembers this for three minutes, so a reloaded page or another device shows the spinner too and reloads itself once the new version answers. A release is published a few minutes before its container image. Until the image is in the registry (`ghcr.io`), the badge is a grey hourglass, the changelog window says that the image is still being built (after an hour: not available yet), and there is no **Update now** button and no Gotify message; the app checks again after about 5 minutes. The changelog window already lists the changes of the newest release at that point. If the registry cannot be reached, the update is offered when the release is an hour old. The check fails silently when offline.

Versions follow [Semantic Versioning](https://semver.org/). Releases and the changelog are generated automatically by [release-please](https://github.com/googleapis/release-please). Nobody edits `CHANGELOG.md` or the version in `package.json` by hand.

1. Every pull request title must be a [Conventional Commit](https://www.conventionalcommits.org/) title, because the squash-merge uses it as the commit message. A CI check (`PR title`) enforces this:
   - `feat: ...` is a minor release, `fix: ...` and `perf: ...` are patch releases, `feat!: ...` or a `BREAKING CHANGE:` footer is a major release.
   - `docs:`, `chore:`, `ci:`, `refactor:`, `test:` and `build:` appear in no release by themselves.
2. After each merge to `main`, release-please keeps one pull request named "chore(main): release x.y.z" up to date. It bumps `package.json` and adds the changelog entry built from the merged PR titles.
   Pull requests opened by release-please with `GITHUB_TOKEN` do not start the required checks on their own, and GitHub may show them as "waiting for approval". Click **Approve workflows to run** on the PR, or close and reopen it; the checks then run and **Squash and merge** becomes available.
3. Merging that release PR creates the tag `vX.Y.Z` and the GitHub release, and publishes the image tags `X.Y.Z`, `X.Y` and `latest`.
4. The sidebar shows the version and commit ID of the running build; clicking it opens the changelog.

Documentation is part of every change: if behaviour, settings, environment variables or installation steps change, update `README.md` and the files in `docs/` in the same pull request. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Local Development

```bash
npm install
npm run dev
```

Frontend:

```text
http://localhost:5173
```

The dev server only listens on your own computer (`127.0.0.1`), not on the network. Keep it that way: Vite dev servers have had critical remote-code-execution flaws (CVE-2026-140097, fixed in Vite 6.4.6). If you need to open it from another device, use an SSH tunnel instead of `--host 0.0.0.0`.

Backend:

```text
http://localhost:8088/api/attacks
```

`/api/attacks?origin=crowdsec` returns only the alerts with that origin (CrowdSec's own detections; the totals still count all alerts, the answer carries `"partial": true`). The browser asks for this first so the map appears quickly, then loads the full list. Answers are gzip-compressed when the client accepts it. The public address of your server (shown in the toolbar and used by the ban protection) is looked up in the background; the map never waits for it. The app's own files (page, JavaScript, CSS) are served gzip-compressed too and, because Vite names them after their content, cached by the browser for a year; only the small start page is checked again on each visit.

## Notes

- If CrowdSec does not provide coordinates, the app tries to resolve locations with the local GeoIP databases (DB-IP Lite, downloaded monthly, with the bundled `geoip-lite` as fallback). Accuracy limits and the home pin (`HOME_LAT` / `HOME_LON`, Settings > Home location) are described in [docs/geolocation.md](docs/geolocation.md).
- If `DATA_SOURCE=auto` cannot reach a real source, the app falls back to sample data and shows an amber banner above the map. With an explicit source such as `DATA_SOURCE=lapi-alerts` it never falls back to sample data: when the source fails you get a red error banner and an empty map.
- The LAPI watcher token is renewed automatically: if the LAPI answers 401 (for example after the CrowdSec container restarted), CrowdSec Map logs in again and retries the request once.
- Using `cscli` from a separate container requires Docker socket access. Use LAPI if you want to avoid mounting the Docker socket.

## Attribution

IP geolocation data: [IP Geolocation by DB-IP](https://db-ip.com) (IP to City Lite, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).

## Support the project

CrowdSec Map is free and open source. If it saves you time, you can [buy me a coffee](https://www.buymeacoffee.com/paddy73.ch).

## License

CrowdSec Map is released under the GNU Affero General Public License v3.0 only. See [LICENSE](LICENSE).
