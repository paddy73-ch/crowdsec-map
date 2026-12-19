# Geolocation and home position

This page explains where the points on the map come from and how the "home" pin is positioned.

## Where attacker locations come from

For every alert, CrowdSec Map resolves the attacker position in this order:

1. **CrowdSec data.** If the alert contains `source.latitude` and `source.longitude`, those values are used, together with `source.cn` (country) and the city if present.
2. **Local GeoIP database.** If CrowdSec provides no coordinates, the source IP is looked up locally: first in the DB-IP "IP to City Lite" database the app downloads itself (see below), then in the [`geoip-lite`](https://github.com/geoip-lite/node-geoip) database that ships with the app. No IP address ever leaves the host.
3. **No position.** If neither source knows the IP (for example private, loopback, or unlisted addresses), the entry has no coordinates and is not drawn on the map. It still appears in the tables.

The Protection view and the optional access log use the same databases, but only for the country. Decisions take their country from CrowdSec's alert for the same IP first.

### Accuracy limits

- GeoIP positions are estimates. They usually point to the city, region, or even just the centre of a country, not to a real address.
- Cloud, VPN, proxy, and hosting IPs are often located at the provider's registered site, not where the attacker really sits.
- The bundled `geoip-lite` database is only updated when the app (or its Docker image) is updated, so recently reassigned IP ranges can be wrong. The monthly DB-IP download below reduces this.
- Many IPs from one area are drawn on top of each other; use the map's group selection to see them individually.

## Monthly GeoIP update (DB-IP Lite)

The app downloads the free [DB-IP](https://db-ip.com) "IP to City Lite" database (about 60 MB, `.mmdb`) from `download.db-ip.com` into `GEOIP_DIR` (default `data/geoip`, keep it on the data volume). The first check runs shortly after start, then once a day; a new file is only fetched when DB-IP has published a newer month. If the new month is not out yet, the previous one is used. A broken or interrupted download is discarded and the old database stays in use.

- `GEOIP_UPDATE=false` turns the download off; the bundled `geoip-lite` database is then the only source.
- The container needs outbound HTTPS to `download.db-ip.com`. Only the download request is sent, no IP address of yours.
- The database holds roughly 130 MB in memory while it is loaded, like `geoip-lite`.
- Each IP lookup is cached in memory for the running process, so the same IP is only looked up once; the cache is cleared when a new database is loaded.
- The app logs `GeoIP: using DB-IP Lite <month>` at start and `GeoIP update failed: ...` if a download fails.

IP Geolocation by [DB-IP](https://db-ip.com), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Home pin

The home pin is the target of the attack lines on the map. It marks your own server or site. There are three levels, highest priority first:

| Priority | Source | Where it applies |
| --- | --- | --- |
| 1 | **Settings > Home location** in the web UI | This browser only |
| 2 | `HOME_LAT` / `HOME_LON` environment variables | All browsers (server default) |
| 3 | Built-in default position | Used if neither of the above is set |

### Server default: `HOME_LAT` / `HOME_LON`

Set both variables in `.env` (decimal degrees, latitude -90..90, longitude -180..180):

```env
HOME_LAT=47.0000
HOME_LON=9.0000
```

- Both must be set and valid. If only one is set, or a value is out of range, the server logs `Ignoring HOME_LAT/HOME_LON` and the built-in default is used.
- The value is delivered to the browser through `/api/attacks`, so changing it needs a container restart.
- A rounded value (two or three decimals, roughly 1 km or 100 m) is enough for the map and avoids publishing an exact address, for example in screenshots.

### Per-browser override: Settings > Home location

Open **Settings** (gear icon) and use the **Home location** box:

- Click the small world map to set the position, or type latitude and longitude and press **Apply**.
- The value is stored in the browser's `localStorage` (`crowdsec-map-home-location`). It never leaves the browser and is not sent to the server.
- It overrides `HOME_LAT` / `HOME_LON` for that browser only. Other browsers, devices, or users still see the server default.
- **Reset** removes the override and returns to the server default.
- Clearing the site data of the browser also removes the override.

## ASN / provider lookup

CrowdSec adds the autonomous system (provider) to alerts it detects itself. Alerts that were injected through the LAPI, for example by the Home Assistant login-ban script (origin `home-assistant`), have none, because `geoip-lite` contains no ASN data.

For those alerts the app looks up the AS through the free [Team Cymru IP-to-ASN](https://team-cymru.com/community-services/ip-asn-mapping/) DNS service (`origin.asn.cymru.com`). The country is filled from the same answer if the offline database did not know it.

- Only public IPs of alerts without an AS name are queried. Internal addresses never leave the host.
- Results are cached in memory for 24 hours (failed lookups for one hour). A slow resolver delays the dashboard by 3 seconds at most.
- Set `ASN_LOOKUP=false` to disable the lookup and keep the app fully offline. The container then needs no DNS access beyond what CrowdSec itself uses.
- A failed lookup (for example a DNS timeout) is retried once, remembered for one minute only and logged as `ASN lookup for <ip> failed: <code>` (at most every 10 minutes), so a short DNS hiccup does not hide the provider.
