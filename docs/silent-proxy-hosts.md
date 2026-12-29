# Proxy hosts without log lines

German version: [silent-proxy-hosts-de.md](silent-proxy-hosts-de.md)

Settings > Diagnostics has the line **Proxy hosts delivering logs**. It warns when a proxy host that used to appear in your access logs has stopped logging, while other hosts still log.

This matters because CrowdSec only sees what is in a log. A host without a log can be attacked and nothing is detected, banned or shown. With Nginx Proxy Manager this happens easily: a host with its own `access_log` in "Custom Nginx Configuration", a host that was recreated with a new id, or a log that is no longer mounted.

## How it works

The Protection view already counts requests per host name from the logs in `PROTECTION_LOG_PATHS` (Zoraxy, Nginx Proxy Manager, NPMplus, Traefik, Caddy). The line uses these counts:

- A host counts as silent when it logged at least 10 requests in the retention period (`PROTECTION_RETENTION_DAYS`, default 7 days) and has logged nothing for `PROXY_SILENT_HOURS` (default 48).
- It only warns while other hosts logged within the last 6 hours. If no host logged, the message says that the logs as a whole look stalled (check that the proxy still writes and the folder is still mounted).
- Very quiet hosts (fewer than 10 requests) are ignored, so a rarely visited internal page does not cause a warning.

## Two log folders (`log` and `logs`)

Nginx Proxy Manager writes host logs to `data/log` or `data/logs` depending on the image and on when a host was last saved. If only one folder is mounted, hosts in the other one suddenly look silent, and CrowdSec does not see them at all.

**Recommended fix (jlesage image):** at every start the image links `logs` to `log`, so normally there is one folder under two names. If `logs` is a real folder instead (for example because Docker created an empty one for a mount whose host folder did not exist), the two differ. Stop Nginx Proxy Manager, rename the real `logs` folder, start it again: the image creates the link and moves all hosts to `log`. Then only `log` has to be mounted into CrowdSec and CrowdSec Map. Other images may behave differently; there, mount both folders as below.

If you keep two real folders:

- Mount every folder that exists read-only, for example at `/host-logs/log` and `/host-logs/logs`, and list both in `PROTECTION_LOG_PATHS`. Do not mount a folder that does not exist: Docker would create it as an empty real folder.
- When both paths lead to the same folder, the map counts each file once.

The Diagnostics line **Nginx Proxy Manager log folders**:

- shows which folders the map reads and, when there are two real ones, which folder each host was last written to, and points to the fix above;
- warns when CrowdSec does not read an access log (`*_access.log`) that was written after CrowdSec started and within `PROXY_SILENT_HOURS` (default 48). A log written before CrowdSec started is not reported: CrowdSec lists a file in its metrics only after it read a line from it, so quiet logs are missing there although CrowdSec watches them. The check compares file names with `cscli metrics show acquisition` and needs `CROWDSEC_CONTAINER` and the Docker socket;
- with two real folders, shows a proposed acquisition file below the warning, for example `filenames: - /var/log/proxy/logs/*_access.log` with `labels: type: nginx-proxy-manager`. Mount the missing NPM folder read-only into the CrowdSec container at that path, save the proposal as a second file in `acquis.d`, and restart CrowdSec. The path is derived from the folder CrowdSec already reads; adjust it to your mount;
- mentions the default-site logs (`fallback_access.log`, `fallback_http_access.log`, ...) separately and only as an option: they hold requests for host names that no proxy host has, often scanners, and CrowdSec does not read them unless you add them. `default-host_access.log` belongs to the same group: NPM writes it when Settings > Default Site is set to something other than the Congratulations page. It is in the `combined` format, not the format of the proxy hosts, so it needs its own acquisition entry with `type: nginx` instead of `nginx-proxy-manager`.

The map only displays; CrowdSec detects the attacks, so it needs the same folders.

## Hosts that never logged (optional)

A host that was set up but never wrote a log line does not show up in the logs, so the lines above cannot see it. Typical case: the host writes to a log folder that is not mounted. If you additionally mount the proxy's host files **read-only**, the map compares the configured hosts with the host names it has seen in the logs (retention period, `PROTECTION_RETENTION_DAYS`). Without the mount nothing changes.

**Nginx Proxy Manager.** Mount only the folder `nginx/proxy_host` (original image `/data/nginx/proxy_host`, jlesage image `/config/nginx/proxy_host`) at `/npm-proxy-host` (`NPM_PROXY_HOST_DIR`). Never mount the whole NPM data folder: it holds certificates and the database. Do not mount a folder that does not exist (Docker would create it). The line **Nginx Proxy Manager hosts without a log** reads only `server_name` and `access_log` from the `*.conf` files and shows host names and log file names, nothing else.

- A host whose log file the map does not read (folder not mounted, custom path) is a **warning**: nobody sees attacks on it.
- A host with a log file but no log line is only a **hint**: a new host nobody has visited looks the same.

**Zoraxy.** Mount `conf/proxy` read-only at `/zoraxy-proxy-conf` (`ZORAXY_PROXY_CONF_DIR`). The line **Zoraxy hosts without a log** reads only the host names (`RootOrMatchingDomain`, `MatchingDomainAlias`), `Disabled` and the logging switches of each `*.config` file. The files also hold authentication settings; they are neither shown nor stored. Disabled hosts are skipped.

- Logging switched off for a host (`DisableLogging`) is a **warning**: the host never appears in the logs.
- Rejected/failed or successful requests not logged (`DisableErrorRequestLogging`, `DisableSuccRequestLogging`) is a **warning** too, because those requests are missing in CrowdSec.
- A host without a log line otherwise is a **hint**.

`PROXY_SILENT_IGNORE` applies to both lines.

## Limits

- Without the proxy's host files (next section) the map only knows host names from log lines, so a host that **never** logged cannot be found. Compare the host list in the Protection view with the hosts of your proxy once after setup, or mount the host files.
- Silent for 48 hours can also just mean that nobody visited. Raise `PROXY_SILENT_HOURS` for hosts that are rarely used, or set it to `0` to switch the line off.
- The time cannot be longer than the retention period; with `PROTECTION_RETENTION_DAYS=1` the effective limit is 23 hours.
- Needs `PROTECTION_LOG_PATHS` to point at readable logs.

## Settings

| Variable | Meaning |
| --- | --- |
| `PROXY_SILENT_HOURS` | Hours without a request until a host is reported; default `48`, `0` = off |
| `NPM_PROXY_HOST_DIR` | Container path of the read-only NPM `nginx/proxy_host` folder; default `/npm-proxy-host`, the line only appears when the folder is mounted |
| `ZORAXY_PROXY_CONF_DIR` | Container path of the read-only Zoraxy `conf/proxy` folder; default `/zoraxy-proxy-conf`, the line only appears when the folder is mounted |
| `PROXY_SILENT_IGNORE` | Comma-separated host names that are never reported, `*.example.com` matches all subdomains; default empty |
