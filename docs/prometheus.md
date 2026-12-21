# Prometheus metrics for Grafana

CrowdSec Map exposes `GET /metrics` in the Prometheus text format, so Prometheus can scrape it and Grafana can draw alerts, bans and attackers per country. It is on by default; set `METRICS_ENABLED=false` to turn it off (the endpoint then answers 404).

## Metrics

All metrics are gauges built from the data the dashboard shows right now (the alerts CrowdSec lists and the active bans). They are not counters over time; use Prometheus functions such as `max_over_time` or `delta` for trends.

| Metric | Labels | Meaning |
| --- | --- | --- |
| `crowdsec_map_build_info` | `version` | Version of CrowdSec Map, always 1 |
| `crowdsec_map_source_ok` | | 1 when the active bans could be read, 0 when reading failed |
| `crowdsec_map_alerts` | | Alerts currently listed |
| `crowdsec_map_alerts_by_country` | `country` | Alerts per source country (ISO code, `unknown` if not resolved) |
| `crowdsec_map_alerts_by_scenario` | `scenario` | Alerts per scenario |
| `crowdsec_map_attackers_by_country` | `country` | Distinct attacker IPs per country |
| `crowdsec_map_active_bans` | | Active bans |
| `crowdsec_map_active_bans_by_country` | `country` | Active bans per country |
| `crowdsec_map_active_bans_by_origin` | `origin` | Active bans per origin (`crowdsec`, `cscli`, `CAPI`, lists) |

## Prometheus scrape config

```yaml
scrape_configs:
  - job_name: crowdsec-map
    scrape_interval: 60s
    static_configs:
      - targets: ["crowdsec-map:8088"]
```

With `AUTH_TOKEN` set (and `AUTH_SCOPE=all`), add the token:

```yaml
    authorization:
      type: Bearer
      credentials: "<AUTH_TOKEN>"
```

With only `AUTH_USER`/`AUTH_PASSWORD`, use `basic_auth: { username: ..., password: ... }`. With `AUTH_SCOPE=actions`, reading is open and no login is needed.

The answer comes from the same short cache as the dashboard (`ATTACKS_CACHE_SECONDS`, default 60), so scraping more often than that gives no fresher values and does not load CrowdSec more.

## Ready-made Grafana dashboard

[docs/grafana/crowdsec-map-dashboard.json](grafana/crowdsec-map-dashboard.json) is a dashboard you can import as it is (Grafana 10 or newer). In Grafana choose Dashboards > New > Import, upload the file and pick your Prometheus data source. It shows the status of the source, active bans, alerts and countries, trends over time (bans, alerts, bans per origin, change per hour), the top attackers per country, bans per country and alerts per scenario, and a world map of active bans per country. The `Job` variable at the top selects the scrape job (`crowdsec-map` in the config above; "All" works too). The panels read only the metrics listed above, so nothing else has to be set up.

## Grafana examples

- Attackers per country (bar gauge): `topk(10, crowdsec_map_attackers_by_country)`
- Active bans over time: `crowdsec_map_active_bans`
- Alerts per scenario: `crowdsec_map_alerts_by_scenario`
- World map (Geomap, "lookup" by country code): `crowdsec_map_active_bans_by_country`
