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
