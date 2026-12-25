# Proxy hosts without log lines

German version: [silent-proxy-hosts-de.md](silent-proxy-hosts-de.md)

Settings > Diagnostics has the line **Proxy hosts delivering logs**. It warns when a proxy host that used to appear in your access logs has stopped logging, while other hosts still log.

This matters because CrowdSec only sees what is in a log. A host without a log can be attacked and nothing is detected, banned or shown. With Nginx Proxy Manager this happens easily: a host with its own `access_log` in "Custom Nginx Configuration", a host that was recreated with a new id, or a log that is no longer mounted.

## How it works

The Protection view already counts requests per host name from the logs in `PROTECTION_LOG_PATHS` (Zoraxy, Nginx Proxy Manager, NPMplus, Traefik, Caddy). The line uses these counts:

- A host counts as silent when it logged at least 10 requests in the retention period (`PROTECTION_RETENTION_DAYS`, default 7 days) and has logged nothing for `PROXY_SILENT_HOURS` (default 48).
- Hosts where at least 80% of the requests were refused (blocked by the proxy or CrowdSec) are skipped: scanners invent host names in the Host header, and those are no sites to monitor.
- It only warns while other hosts logged within the last 6 hours. If no host logged, the message says that the logs as a whole look stalled (check that the proxy still writes and the folder is still mounted).
- Very quiet hosts (fewer than 10 requests) are ignored, so a rarely visited internal page does not cause a warning.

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
