# Reverse proxies: logs for the Protection view and AppSec support

Everything in CrowdSec Map except the **Protection** view comes straight from CrowdSec, so it works with any reverse proxy. Only Protection reads the proxy's access log, and it needs to understand the log format.

> **Status:** the Traefik and Caddy formats were taken from the official documentation and covered by unit tests, but not checked against a real Traefik or Caddy yet. If a log is not read, check Settings > Diagnostics and open an issue with one (anonymised) line.

## Which log formats the Protection view reads

Set `PROTECTION_LOG_PATHS` to the log file(s), mounted read-only (see the [README](../README.md#protection-view-zoraxy-and-nginx-proxy-manager)). Several proxies can be mixed in one list.

| Proxy | Format | Website split | How to get it |
| --- | --- | --- | --- |
| Zoraxy | Zoraxy log | yes | default, nothing to do |
| Nginx Proxy Manager | `proxy` / `standard` | yes | default |
| NPMplus | `alog` | yes | default |
| Traefik | JSON (`ClientHost`, `RequestHost`, `DownstreamStatus`) | yes | `accessLog.format: json` |
| Traefik | default text format (CLF) | no | default; set `format: json` to get websites |
| Caddy | JSON (`request.host`, `request.client_ip`, `status`, `ts`) | yes | `log { output file /var/log/caddy/access.log }` (JSON is the default for files) |
| Nginx, Apache (plain) | "combined" format | no | default of `access_log` |
| Pangolin | Traefik JSON; `RequestHost` is missing in Pangolin's CrowdSec template | only with `RequestHost: keep` | see the Pangolin section |
| SWAG | "combined" format (`/config/log/nginx/access.log`) | no; yes with a second JSON log | see the SWAG section |
| Anything else with JSON lines | keys such as `status`, `host`, `client_ip` | if a host key exists | |

HAProxy and Envoy are not read yet.

**No website column:** the combined format and Traefik's text format do not contain the host name. The requests are still counted and the client IPs still work, but all of them are listed under "unknown host" instead of per website. Use JSON logs if you want the split.

### Traefik

```yaml
# traefik.yml
accessLog:
  filePath: /var/log/traefik/access.log
  format: json
```

Mount `/var/log/traefik` read-only into CrowdSec Map and set `PROTECTION_LOG_PATHS=/host-logs/access.log`. Traefik's `ClientHost` is the value of the `X-Forwarded-For` header if the entry point keeps one, otherwise the real peer address; Traefik does not check that header. So behind Cloudflare or another proxy, only let Traefik trust forwarded headers from that proxy (`forwardedHeaders.trustedIPs`), otherwise the "client" in the log can be forged.

### Caddy

```caddyfile
{
	servers {
		trusted_proxies static private_ranges
	}
}
example.com {
	log {
		output file /var/log/caddy/access.log
	}
	reverse_proxy app:8080
}
```

CrowdSec Map prefers `request.client_ip`, which honours `trusted_proxies` (Caddy 2.7 and later), and falls back to `request.remote_ip`. Without `trusted_proxies`, a Caddy that sits behind another proxy logs that proxy's address. Caddy writes `ts` as Unix seconds by default; ISO strings work too.

### Pangolin

Pangolin runs on Traefik. The installer with `--crowdsec` turns on Traefik's access log and writes it as JSON to `config/traefik/logs/access.log` (`/var/log/traefik/access.log` inside the container). Without CrowdSec, Pangolin writes no access log; then enable `accessLog` in `config/traefik/traefik_config.yml` yourself (as in the Traefik section above).

Pangolin's template uses `fields.defaultMode: drop` and keeps only a selection of fields. `RequestHost` is not among them, so CrowdSec Map counts the requests and client IPs but lists everything under "unknown host". To get the split by website, add one field:

```yaml
# config/traefik/traefik_config.yml
accessLog:
  fields:
    names:
      RequestHost: keep   # in addition to the entries already there
```

Settings > Diagnostics shows the line **Traefik log has host names** and warns while the newest lines of a Traefik JSON log have no `RequestHost`. After the change, restart Traefik, mount `config/traefik/logs` read-only into CrowdSec Map and point `PROTECTION_LOG_PATHS` at `access.log`. The template only logs status codes 200-299, 400-499 and 500-599, so redirects (3xx) are missing from the request count; blocked requests (403/429) are included. Pangolin's CrowdSec setup uses the Traefik plugin, so AppSec is possible (table below).

### SWAG and plain Nginx

SWAG writes `/config/log/nginx/access.log` in the "combined" format. CrowdSec Map reads it, but without host names: all websites appear under "unknown host" because the format contains no host.

To get the split, write a second log in JSON next to the existing one. Do not change the existing log: CrowdSec's Nginx parser expects "combined". In `nginx.conf`, inside the `http {}` block:

```nginx
log_format map_json escape=json '{"time":"$time_iso8601","remote_addr":"$remote_addr","host":"$host","status":"$status","request":"$request"}';
access_log /config/log/nginx/access_map.log map_json;
```

Then add `/config/log/nginx/access_map.log` to `PROTECTION_LOG_PATHS`. Behind another proxy or Cloudflare, Nginx must know the real client address (`real_ip_header` with `set_real_ip_from`), otherwise the log shows that proxy's address. The same applies to Nginx without SWAG.

> **Status:** the Pangolin log and the JSON example were checked against CrowdSec Map's parser (sample lines), but not against a real Pangolin or SWAG. Please report if it does not fit.

## Which proxy supports CrowdSec AppSec (WAF)?

AppSec asks CrowdSec about every request and answers `403` for matching rules. Blocked attempts become normal alerts in CrowdSec Map. This needs a remediation component in the proxy:

| Proxy | AppSec | Guide |
| --- | --- | --- |
| Nginx, OpenResty | yes | [CrowdSec quickstart](https://docs.crowdsec.net/docs/appsec/quickstart/nginxopenresty/) |
| Nginx Proxy Manager | only as NPMplus | [appsec-npm.md](appsec-npm.md) |
| Traefik | yes (plugin) | [CrowdSec quickstart](https://docs.crowdsec.net/docs/appsec/quickstart/traefik/) |
| HAProxy | yes (SPOA) | [CrowdSec quickstart](https://docs.crowdsec.net/docs/appsec/quickstart/haproxy_spoa/) |
| Envoy Gateway | yes | [CrowdSec quickstart](https://docs.crowdsec.net/docs/appsec/quickstart/envoy-gateway/) |
| Apache | yes | [CrowdSec quickstart](https://docs.crowdsec.net/docs/appsec/quickstart/apache/) |
| Caddy | community module, not in CrowdSec's own guides | [caddy-crowdsec-bouncer](https://github.com/hslatman/caddy-crowdsec-bouncer) (check its README for AppSec) |
| Zoraxy | not available yet | - |

The list follows CrowdSec's documentation as of December 2026; check the guide of your version before you start.
