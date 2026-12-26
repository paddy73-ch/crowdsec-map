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

Nginx Proxy Manager writes host logs to `data/log` or `data/logs` depending on the image and on when a host was last saved (the jlesage image links `logs` to `log` at every start; if `logs` is a real folder instead, the two differ and a host can move from one to the other). If only one folder is mounted, hosts in the other one suddenly look silent, and CrowdSec does not see them at all.

- Mount every folder that exists read-only, for example at `/host-logs/log` and `/host-logs/logs`, and list both in `PROTECTION_LOG_PATHS`. Do not mount a folder that does not exist: Docker would create it as an empty real folder, and then the two really do differ.
- When both paths lead to the same folder, the map counts each file once.
- The Diagnostics line **Nginx Proxy Manager log folders** shows which folders the map reads and, when there are two real ones, which folder each host was last written to.
- It warns when CrowdSec does not read an access log (`*_access.log`) that was written within `PROXY_SILENT_HOURS` (default 48). The map only displays; CrowdSec detects the attacks, so it needs both folders too. The check compares file names with the sources from `cscli metrics show acquisition`, so it needs `CROWDSEC_CONTAINER` and the Docker socket. The warning shows a proposed acquisition file below it, for example `filenames: - /var/log/proxy/logs/*_access.log` with `labels: type: nginx-proxy-manager`. Mount the missing NPM folder read-only into the CrowdSec container at that path, save the proposal as a second file in `acquis.d`, and restart CrowdSec. The path is derived from the folder CrowdSec already reads; adjust it to your mount.

## Limits

- The map only knows host names from log lines. A host that **never** logged cannot be found. Compare the host list in the Protection view with the hosts of your proxy once after setup.
- Silent for 48 hours can also just mean that nobody visited. Raise `PROXY_SILENT_HOURS` for hosts that are rarely used, or set it to `0` to switch the line off.
- The time cannot be longer than the retention period; with `PROTECTION_RETENTION_DAYS=1` the effective limit is 23 hours.
- Needs `PROTECTION_LOG_PATHS` to point at readable logs.

## Settings

| Variable | Meaning |
| --- | --- |
| `PROXY_SILENT_HOURS` | Hours without a request until a host is reported; default `48`, `0` = off |
| `PROXY_SILENT_IGNORE` | Comma-separated host names that are never reported, `*.example.com` matches all subdomains; default empty |
