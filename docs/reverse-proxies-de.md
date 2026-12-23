# Reverse Proxies: Logs für die Protection-Ansicht und AppSec-Unterstützung

Alles ausser der Ansicht **Protection** kommt direkt von CrowdSec und funktioniert mit jedem Reverse Proxy. Nur Protection liest das Zugriffslog des Proxys und muss dafür das Logformat verstehen.

> **Stand:** Die Formate von Traefik und Caddy stammen aus der offiziellen Dokumentation und sind mit Unit-Tests abgedeckt, wurden aber noch nicht mit einem echten Traefik oder Caddy geprüft. Wird ein Log nicht gelesen, Settings > Diagnostics ansehen und ein Issue mit einer (anonymisierten) Zeile eröffnen.

## Welche Logformate die Protection-Ansicht liest

`PROTECTION_LOG_PATHS` auf die Logdatei(en) setzen, schreibgeschützt eingebunden (siehe [README](../README.md#protection-view-zoraxy-and-nginx-proxy-manager)). Mehrere Proxys lassen sich in einer Liste mischen.

| Proxy | Format | Aufteilung nach Website | So kommt man dazu |
| --- | --- | --- | --- |
| Zoraxy | Zoraxy-Log | ja | Standard |
| Nginx Proxy Manager | `proxy` / `standard` | ja | Standard |
| NPMplus | `alog` | ja | Standard |
| Traefik | JSON (`ClientHost`, `RequestHost`, `DownstreamStatus`) | ja | `accessLog.format: json` |
| Traefik | Standard-Textformat (CLF) | nein | Standard; mit `format: json` gibt es die Websites |
| Caddy | JSON (`request.host`, `request.client_ip`, `status`, `ts`) | ja | `log { output file /var/log/caddy/access.log }` (JSON ist bei Dateien der Standard) |
| Nginx, Apache (pur) | Format "combined" | nein | Standard von `access_log` |
| Alles andere mit JSON-Zeilen | Schlüssel wie `status`, `host`, `client_ip` | wenn ein Host-Schlüssel da ist | |

HAProxy und Envoy werden noch nicht gelesen.

**Keine Website-Spalte:** Das Combined-Format und Traefiks Textformat enthalten keinen Hostnamen. Die Anfragen werden trotzdem gezählt und die Client-IPs funktionieren weiter, aber alle erscheinen unter "unknown host" statt pro Website. Wer die Aufteilung will, nimmt JSON-Logs.

### Traefik

```yaml
# traefik.yml
accessLog:
  filePath: /var/log/traefik/access.log
  format: json
```

`/var/log/traefik` schreibgeschützt in CrowdSec Map einhängen und `PROTECTION_LOG_PATHS=/host-logs/access.log` setzen. Traefiks `ClientHost` ist der Wert des Headers `X-Forwarded-For`, falls der Entrypoint einen behält, sonst die echte Peer-Adresse; Traefik prüft diesen Header nicht. Hinter Cloudflare oder einem anderen Proxy sollte Traefik deshalb nur von diesem Proxy weitergeleitete Header akzeptieren (`forwardedHeaders.trustedIPs`), sonst kann der "Client" im Log gefälscht sein.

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

CrowdSec Map bevorzugt `request.client_ip`, das `trusted_proxies` berücksichtigt (Caddy 2.7 und neuer), und fällt auf `request.remote_ip` zurück. Ohne `trusted_proxies` loggt ein Caddy hinter einem anderen Proxy dessen Adresse. Caddy schreibt `ts` standardmässig als Unix-Sekunden; ISO-Strings funktionieren auch.

## Welcher Proxy unterstützt CrowdSec AppSec (WAF)?

AppSec fragt CrowdSec bei jeder Anfrage und antwortet bei passenden Regeln mit `403`. Blockierte Versuche erscheinen als normale Alerts in CrowdSec Map. Dafür braucht der Proxy eine Remediation-Komponente:

| Proxy | AppSec | Anleitung |
| --- | --- | --- |
| Nginx, OpenResty | ja | [CrowdSec-Quickstart](https://docs.crowdsec.net/docs/appsec/quickstart/nginxopenresty/) |
| Nginx Proxy Manager | nur als NPMplus | [appsec-npm-de.md](appsec-npm-de.md) |
| Traefik | ja (Plugin) | [CrowdSec-Quickstart](https://docs.crowdsec.net/docs/appsec/quickstart/traefik/) |
| HAProxy | ja (SPOA) | [CrowdSec-Quickstart](https://docs.crowdsec.net/docs/appsec/quickstart/haproxy_spoa/) |
| Envoy Gateway | ja | [CrowdSec-Quickstart](https://docs.crowdsec.net/docs/appsec/quickstart/envoy-gateway/) |
| Apache | ja | [CrowdSec-Quickstart](https://docs.crowdsec.net/docs/appsec/quickstart/apache/) |
| Caddy | Community-Modul, nicht in CrowdSecs eigenen Anleitungen | [caddy-crowdsec-bouncer](https://github.com/hslatman/caddy-crowdsec-bouncer) (AppSec im README prüfen) |
| Zoraxy | noch nicht verfügbar | - |

Die Liste folgt CrowdSecs Dokumentation vom Dezember 2026; vor dem Start die Anleitung der eigenen Version prüfen.
