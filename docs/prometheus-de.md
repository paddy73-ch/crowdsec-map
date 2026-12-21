# Prometheus-Metriken für Grafana

CrowdSec Map stellt `GET /metrics` im Prometheus-Textformat bereit. Prometheus kann das abfragen, Grafana zeigt daraus Alerts, Bans und Angreifer pro Land. Der Endpunkt ist standardmässig an; mit `METRICS_ENABLED=false` wird er abgeschaltet (Antwort dann 404).

## Metriken

Alle Metriken sind Gauges und stammen aus den Daten, die das Dashboard gerade zeigt (die Alerts, die CrowdSec auflistet, und die aktiven Bans). Es sind keine Zähler über die Zeit; für Verläufe nutzt man Prometheus-Funktionen wie `max_over_time` oder `delta`.

| Metrik | Labels | Bedeutung |
| --- | --- | --- |
| `crowdsec_map_build_info` | `version` | Version von CrowdSec Map, immer 1 |
| `crowdsec_map_source_ok` | | 1, wenn die aktiven Bans gelesen werden konnten, 0 bei Fehler |
| `crowdsec_map_alerts` | | Aktuell gelistete Alerts |
| `crowdsec_map_alerts_by_country` | `country` | Alerts pro Herkunftsland (ISO-Code, `unknown` wenn unbekannt) |
| `crowdsec_map_alerts_by_scenario` | `scenario` | Alerts pro Szenario |
| `crowdsec_map_attackers_by_country` | `country` | Verschiedene Angreifer-IPs pro Land |
| `crowdsec_map_active_bans` | | Aktive Bans |
| `crowdsec_map_active_bans_by_country` | `country` | Aktive Bans pro Land |
| `crowdsec_map_active_bans_by_origin` | `origin` | Aktive Bans pro Origin (`crowdsec`, `cscli`, `CAPI`, Listen) |

## Prometheus-Konfiguration

```yaml
scrape_configs:
  - job_name: crowdsec-map
    scrape_interval: 60s
    static_configs:
      - targets: ["crowdsec-map:8088"]
```

Mit gesetztem `AUTH_TOKEN` (und `AUTH_SCOPE=all`) kommt der Token dazu:

```yaml
    authorization:
      type: Bearer
      credentials: "<AUTH_TOKEN>"
```

Bei nur `AUTH_USER`/`AUTH_PASSWORD` nimmt man `basic_auth: { username: ..., password: ... }`. Mit `AUTH_SCOPE=actions` ist Lesen offen, ein Login ist nicht nötig.

Die Antwort kommt aus demselben kurzen Cache wie das Dashboard (`ATTACKS_CACHE_SECONDS`, Standard 60). Häufigeres Abfragen liefert keine frischeren Werte und belastet CrowdSec nicht zusätzlich.

## Fertiges Grafana-Dashboard

[docs/grafana/crowdsec-map-dashboard.json](grafana/crowdsec-map-dashboard.json) ist ein Dashboard, das sich unverändert importieren lässt (Grafana 10 oder neuer). In Grafana: Dashboards > New > Import, Datei hochladen und die Prometheus-Datenquelle wählen. Es zeigt den Status der Quelle, aktive Bans, Alerts und Länder, Verläufe (Bans, Alerts, Bans pro Origin, Änderung pro Stunde), die Top-Angreifer pro Land, Bans pro Land und Alerts pro Szenario sowie eine Weltkarte der aktiven Bans pro Land. Die Variable `Job` oben wählt den Scrape-Job (`crowdsec-map` in der Konfiguration oben, "All" geht auch). Die Panels nutzen nur die oben aufgeführten Metriken, es ist nichts weiter einzurichten.

## Grafana-Beispiele

- Angreifer pro Land (Bar gauge): `topk(10, crowdsec_map_attackers_by_country)`
- Aktive Bans im Zeitverlauf: `crowdsec_map_active_bans`
- Alerts pro Szenario: `crowdsec_map_alerts_by_scenario`
- Weltkarte (Geomap, Lookup nach Ländercode): `crowdsec_map_active_bans_by_country`
