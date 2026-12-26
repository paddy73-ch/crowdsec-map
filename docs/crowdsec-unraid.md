# Install CrowdSec on Unraid

> **Status: not tested on a real Unraid server yet.** The steps follow the official [CrowdSec Docker documentation](https://docs.crowdsec.net/docs/getting_started/install_crowdsec/) and are adapted for Unraid. Where something is a guess it says so. Check names and paths against your own server.

CrowdSec Map only shows what CrowdSec detects, so CrowdSec has to run first. This guide installs it as a Docker container on Unraid and connects it to your reverse proxy logs. Afterwards continue with [unraid.md](unraid.md) (install CrowdSec Map). If you also want a web application firewall, see [appsec-npm.md](appsec-npm.md).

## What you get, and what not

CrowdSec has two parts. The **engine** reads logs and decides who is bad (the "alerts" and "decisions" the Map shows). A **bouncer** enforces the decisions (blocks the IP in a firewall or proxy). This guide sets up the engine. Without a bouncer nothing is blocked; the Map then shows what *would* be banned. Bouncers are in the last section.

## 1. Create the folders

In the Unraid terminal:

```bash
mkdir -p /mnt/user/appdata/crowdsec/config /mnt/user/appdata/crowdsec/data
```

## 2. A shared Docker network

CrowdSec, your proxy and CrowdSec Map reach each other by container name on a custom network. Create it once (skip it if you already have one, for example `proxynet`):

```bash
docker network create proxynet
```

## 3. Add the CrowdSec container

Docker tab > **Add Container** (if the Apps tab offers a CrowdSec template, compare it with the values below). Switch on **Advanced View**.

| Field | Value |
| --- | --- |
| Name | `crowdsec` (CrowdSec Map uses this name) |
| Repository | `crowdsecurity/crowdsec:latest` |
| Network Type | Custom: `proxynet` |
| Path `/etc/crowdsec` | `/mnt/user/appdata/crowdsec/config` |
| Path `/var/lib/crowdsec/data` | `/mnt/user/appdata/crowdsec/data` |
| Variable `COLLECTIONS` | `crowdsecurity/linux crowdsecurity/nginx-proxy-manager` (space separated; NPM users only need the second one for their proxy logs) |
| Variable `TZ` | your time zone, for example `Europe/Zurich` |

Do **not** publish port 8080 (the local API, "LAPI") on the host unless another machine needs it: containers on `proxynet` reach it as `http://crowdsec:8080`. Do not publish 7422 (AppSec) either.

Add the log folder of your reverse proxy as a read-only path in the next step before you start the container, or start now and edit afterwards. On the first start with an empty config folder the image fills it with the default configuration.

## 4. Let CrowdSec read your proxy logs

1. Add a path (**Add another Path**, access mode **Read Only**): host = the log folder of your proxy, container = `/var/log/proxy`. For the usual Nginx Proxy Manager app the logs are in its data folder, for example `/mnt/user/appdata/nginx-proxy-manager/data/logs` (check the container's Edit page for your path). NPM writes to the folder `log` or `logs` depending on the image; if both exist in that data folder, add a second path for the other one (for example container `/var/log/proxy2`) and a second acquisition entry, otherwise some hosts are not read. A folder that does not exist must not be added: Docker would create it empty.
2. Create `/mnt/user/appdata/crowdsec/config/acquis.d/proxy.yaml` (create the `acquis.d` folder if it is missing):

   ```yaml
   filenames:
     - /var/log/proxy/*.log
   labels:
     type: nginx-proxy-manager
   ```

   The parser `crowdsecurity/nginx-proxy-manager-logs` in the [CrowdSec Hub](https://github.com/crowdsecurity/hub) only accepts events whose program name starts with `nginx-proxy-manager`, and for log files CrowdSec takes that name from the `type` label, so `type: nginx-proxy-manager` is the matching value. The Hub parser was checked; that CrowdSec derives the program from `type` is from CrowdSec's documentation and was not tested here. If no lines are parsed (step 5), compare the label with the parser's `filter` line.
3. Restart the CrowdSec container.

You can add more sources (for example the Unraid syslog, SSH logs from `/var/log`) as more files in `acquis.d`. Start with the proxy.

## 5. Check that it works

In the CrowdSec container's console (Docker tab, container icon, **Console**), or with `docker exec crowdsec ...` in the terminal:

```bash
cscli lapi status          # "You can successfully interact with Local API"
cscli collections list     # your collections, state "enabled"
cscli metrics show acquisition   # "Lines parsed" grows after some web traffic
```

If "Lines read" is 0, the log path is wrong or not mounted. If "Lines read" grows but "Lines parsed" stays 0, the `type` label does not match the parser.

## 6. Optional: the CrowdSec Console

A free account at [app.crowdsec.net](https://app.crowdsec.net) gives you the community blocklist subscriptions and a web overview. In the Console create an "engine", copy the enrol key and run `cscli console enroll <key>`, then accept the engine in the Console and restart CrowdSec. Not needed for CrowdSec Map.

### Optional: SQLite WAL mode

CrowdSec warns at start that its SQLite database runs without WAL (write-ahead logging) and that the API can stall during writes. To switch it on, edit `config/config.yaml` (on Unraid `/mnt/user/appdata/crowdsec/config/config.yaml`) and set `use_wal: true` inside the existing `db_config:` block:

```yaml
db_config:
  type: sqlite
  db_path: /var/lib/crowdsec/data/crowdsec.db
  use_wal: true
```

Restart the CrowdSec container afterwards. Keep a copy of the file first. WAL only reduces lock conflicts; it does not make heavy queries (for example listing very many alerts) cheaper.

## 7. Connect CrowdSec Map

Install CrowdSec Map as described in [unraid.md](unraid.md): put it on the same network (`proxynet`), set `LAPI_URL=http://crowdsec:8080`, `DATA_SOURCE=lapi-alerts` and use `LAPI_AUTO_SETUP` (see "Automatic LAPI setup" there). The allowlist features need CrowdSec 1.6.8 or newer, which `latest` is.

## Blocking: bouncers

The engine only decides. Pick the enforcement that fits your setup (not tested by this project on Unraid):

- **Web application firewall and blocking in the proxy:** follow [appsec-npm.md](appsec-npm.md). It moves from Nginx Proxy Manager to NPMplus, which has the bouncer and AppSec built in.
- **Other bouncers:** the [CrowdSec Hub](https://app.crowdsec.net/hub/bouncers) lists them (firewall, Nginx, Traefik, Cloudflare and others). Unraid has no package manager for the host, so the firewall bouncer for the Unraid host itself is not covered here; bouncers that run as containers or inside your proxy are the practical route. A bouncer needs a key from `cscli bouncers add <name>` and the CrowdSec URL `http://crowdsec:8080`.

CrowdSec Map shows whether bouncers pull decisions (Settings > Diagnostics) once the Docker socket is set up as described in [unraid.md](unraid.md).
