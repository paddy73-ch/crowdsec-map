# Geolocation and home position

Deutsch: [geolocation-de.md](geolocation-de.md)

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

The home pin is the target of the attack lines on the map. It marks your own server or site. There are four levels, highest priority first:

| Priority | Source | Where it applies |
| --- | --- | --- |
| 1 | **Settings > Home location > Use in this browser** | This browser only |
| 2 | **Settings > Home location > Save for all devices** (kept in `data/settings.json`) | All browsers and devices |
| 3 | `HOME_LAT` / `HOME_LON` environment variables | All browsers (server default) |
| 4 | Built-in default position | Used if none of the above is set |

Both `HOME_LAT` / `HOME_LON` and the value saved for all devices are server values. The first start of this version takes `HOME_LAT` / `HOME_LON` over into the saved settings (like the other changeable settings), and a changed value in the env file is taken over again. **Remove server value** goes back to the env file value.

> **Privacy:** the home position is part of the map data and is stored exactly as you set it, without rounding. Everyone who can open the map without a login sees it, and it is visible in screenshots. If that is a problem, set a rough position (two or three decimals are about 1 km or 100 m), or protect the map with a login (`AUTH_SCOPE=all`).

### Set it in the app: Settings > Home location

- **Map:** zoom with the mouse wheel, two fingers (pinch) or the **+** / **-** buttons and move the map by dragging. Click or tap the place to put the pin there, and drag the pin to correct it. **Crosshair** zooms to the pin, **globe** shows the whole world again. The map zooms in to about 15 m per pixel.
- **Coordinates:** type latitude and longitude (decimal degrees, latitude -90..90, longitude -180..180) in the two fields. The pin follows.
- **My location:** asks the browser for the position of the device (GPS on a phone, otherwise Wi-Fi and network). The browser asks for permission first, and only shares the position on **https** pages (or `localhost`). Over plain `http://` with a LAN address the button shows a hint instead; open the map through its https address or type the coordinates. If the permission is refused, the button says so and nothing changes. The device's own accuracy ("to about 12 m") is shown, and drawn as a circle on the map.
- **Nothing is applied until you press a button.** Moving the pin or finding the position only changes the fields.
- **Use in this browser** keeps the position in the browser's `localStorage` (`crowdsec-map-home-location`). It never leaves the browser. **Remove browser value** deletes it.
- **Save for all devices** writes the position to the server, so every browser and device shows it. It needs an administrator (or the built-in login `AUTH_USER` / `AUTH_TOKEN`), like every server setting, and is not possible in demo mode or without a login set up. It also removes this browser's own value, so this browser follows the server. **Remove server value** goes back to `HOME_LAT` / `HOME_LON`, or to the default.
- Existing browser values and the two environment variables are kept; nothing is migrated or lost.
- The server value is also part of the backup (Settings > Backup). An AI assistant (MCP) cannot change it.

### How exact can the map be?

The map in the app is built in and shows country borders only (Natural Earth, 1:110 million). No cities, roads or coastline details, and borders can be a few kilometres off. Zooming in makes the click more precise (about 15 m per pixel at the highest zoom), but there is nothing on the map to orient by inside a country. So for an exact home position use **My location** (accuracy as reported by the device) or type coordinates you copied from any map. A street map would need tiles from an outside service, which would send the area you look at, and your IP address, to that service; the app does not do that.

## ASN / provider lookup

CrowdSec adds the autonomous system (provider) to alerts it detects itself. Alerts that were injected through the LAPI, for example by the Home Assistant login-ban script (origin `home-assistant`), have none, because `geoip-lite` contains no ASN data.

For those alerts the app looks up the AS through the free [Team Cymru IP-to-ASN](https://team-cymru.com/community-services/ip-asn-mapping/) DNS service (`origin.asn.cymru.com`). The country is filled from the same answer if the offline database did not know it.

- Only public IPs of alerts without an AS name are queried. Internal addresses never leave the host.
- Results are cached in memory for 24 hours (failed lookups for one hour). A slow resolver delays the dashboard by 3 seconds at most.
- Set `ASN_LOOKUP=false` to disable the lookup and keep the app fully offline. The container then needs no DNS access beyond what CrowdSec itself uses.
- A failed lookup (for example a DNS timeout) is retried once, remembered for one minute only and logged as `ASN lookup for <ip> failed: <code>` (at most every 10 minutes), so a short DNS hiccup does not hide the provider.
