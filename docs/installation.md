# Installation guide

Deutsch: [installation-de.md](installation-de.md). The flow is always the same: **1. Requirements, 2. What the script does for you, 3. What you still do yourself.**

## 1. Requirements

| What | Needed for | Details |
| --- | --- | --- |
| Docker with Compose (or Unraid) | Always | The image `ghcr.io/paddy73-ch/crowdsec-map:latest` contains everything else. Port `8088`, persistent volume at `/app/data` |
| Running CrowdSec with a reachable LAPI | Real data | Default `http://crowdsec:8080`. Without it the Map shows sample data |
| Watcher (machine) login `LAPI_LOGIN` + `LAPI_PASSWORD` | Alerts, History, "Delete decision" without socket | Created by the script (or `cscli machines add crowdsec-map --auto`) |
| Bouncer key `LAPI_API_KEY` | Decisions view | Created by the script (or `cscli bouncers add crowdsec-map`) |
| `CROWDSEC_CONTAINER` + Docker socket | `cscli` fallback, Whitelists view, "Allowlist IP", log auto-detect | Optional. The socket gives practically root access to the host. Set both or neither |
| CrowdSec 1.6.8+ | Whitelists view, "Allowlist IP" | Allowlists do not exist in older versions |
| Proxy access logs + `PROTECTION_LOG_PATHS` | Protection view | Zoraxy or Nginx Proxy Manager (NPM), mounted read-only |
| `ACTIONS_ENABLED=true` | "Delete decision" / "Allowlist IP" buttons | The app has no login: only on a trusted LAN or behind authentication |
| `TRUST_PROXY=true` (default) | Behind a reverse proxy | Do not expose the app to the internet without authentication |

Minimum for your own data: reachable LAPI + watcher login (+ bouncer key for Decisions). Everything else is optional.

## Option A: Docker / Compose

### 2. What the script does (`scripts/autosetup-crowdsec-map.sh`)

1. Detects the CrowdSec container (or a native `cscli`) and its LAPI URL.
2. Creates the machine `crowdsec-map` and the bouncer `crowdsec-map` and writes `LAPI_URL`, `LAPI_LOGIN`, `LAPI_PASSWORD`, `LAPI_API_KEY` into `.env` (mode 600). Existing credentials are kept unless you pass `--rotate`.
3. Reads CrowdSec's log acquisitions and writes `docker-compose.autosetup.yml` with matching read-only log mounts for the IP Investigation panel.
4. Optionally stores a CTI key (`--cti-key` / `--cti-key-stdin`).
5. Prints a summary; `--check` re-runs only the diagnosis.

It does **not** enable `ACTIONS_ENABLED`, set `PROTECTION_LOG_PATHS`, or join Docker networks.

### 3. Steps for you

1. Get the files and run the script on the host that runs CrowdSec:
   ```bash
   git clone https://github.com/paddy73-ch/crowdsec-map && cd crowdsec-map
   bash scripts/autosetup-crowdsec-map.sh
   ```
2. **Network:** the LAPI URL uses the CrowdSec container name, so the Map must share a Docker network with it. `docker-compose.yml` joins the external network `security-stack_proxy` (create it with `docker network create security-stack_proxy` or edit the name to your CrowdSec network). With `docker-compose.image.yml`, add your CrowdSec network the same way.
3. Start it:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.autosetup.yml up -d --build
   ```
   (or `-f docker-compose.image.yml` to use the published image instead of building.)
4. Open `http://<host>:8088`.
5. Optional, in `.env`: `ACTIONS_ENABLED=true` (see the warning above), `PROTECTION_LOG_PATHS` plus a read-only mount of the Zoraxy/NPM log folder (NPM example: mount `/path/to/npm/data/logs:/host-logs:ro`, set `PROTECTION_LOG_PATHS=/host-logs/*_access.log`), `HOME_LAT`/`HOME_LON`.
6. Verify: `bash scripts/autosetup-crowdsec-map.sh --check`.

## Option B: Unraid

### 2. What the script does (`packaging/unraid/install-template.sh`)

1. Downloads the current template into Unraid's user templates (the old one is kept as `.bak`).
2. With `--detect`: finds a running Nginx Proxy Manager, mounts its log folder read-only at `/host-logs` and sets `PROTECTION_LOG_PATHS=/host-logs/*_access.log`.
3. With `--enable-docker-socket`: finds the CrowdSec container and sets `CROWDSEC_CONTAINER` and the Docker Socket path together.

Without flags nothing is enabled. It does **not** create LAPI credentials and does not change containers that already exist.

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

More details: [unraid.md](unraid.md), [setup-assistant.md](setup-assistant.md).
