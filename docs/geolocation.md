# Geolocation and home position

This page explains where the points on the map come from and how the "home" pin is positioned.

## Where attacker locations come from

For every alert, CrowdSec Map resolves the attacker position in this order:

1. **CrowdSec data.** If the alert contains `source.latitude` and `source.longitude`, those values are used, together with `source.cn` (country) and the city if present.
2. **Local GeoIP fallback.** If CrowdSec provides no coordinates, the source IP is looked up in the offline [`geoip-lite`](https://github.com/geoip-lite/node-geoip) database that ships with the app. No external service is contacted.
3. **No position.** If neither source knows the IP (for example private, loopback, or unlisted addresses), the entry has no coordinates and is not drawn on the map. It still appears in the tables.

The Protection view and the optional access log use the same `geoip-lite` database, but only for the country.

### Accuracy limits

- GeoIP positions are estimates. They usually point to the city, region, or even just the centre of a country, not to a real address.
- Cloud, VPN, proxy, and hosting IPs are often located at the provider's registered site, not where the attacker really sits.
- The bundled `geoip-lite` database is only updated when the app (or its Docker image) is updated, so recently reassigned IP ranges can be wrong.
- Many IPs from one area are drawn on top of each other; use the map's group selection to see them individually.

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
