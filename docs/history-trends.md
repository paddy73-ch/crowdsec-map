# History: recurring attackers and trends

The History view has three modes, switched at the top.

## Recurring

Groups the recorded alerts by IP, /24 (IPv6: /64), ASN, country or scenario and shows on how many days each group appeared. Click a row to see its IPs and the details of one IP.

## Waves

Summarises attack waves: many different IPs of one provider (grouped by AS number) with the same scenario, close in time. A wave needs at least 5 different IPs, and a pause of more than 6 hours starts a new wave. Each row shows the provider, scenario, number of IPs and log events, the main country, first and last sighting, and "active" while the last sighting is less than 6 hours old. Hover a row for example IPs. The window follows the 7/30/90 day selection. Alerts without an AS number are not considered.

Waves are computed from the local history database only; CrowdSec is not asked for anything and the result is cached like the other history answers, so the view does not process all alerts again every minute.

API: `GET /api/history/waves?days=7&minIps=5` (`minIps` 3 to 100).

### Ban a wave with one button

With `ACTIONS_ENABLED=true`, a CrowdSec container and an operator login, every wave row has a **Ban wave** button. It bans the IP addresses that were seen in that wave, not the whole address space of the provider (a wave can come from a big provider such as Google). The click first asks the server what would happen and shows it: "Ban 23 IPs of AS15169 for 24 hours?" with the duration (15 minutes to 7 days, never permanent) and how many addresses are skipped. Only after "Confirm" the bans are made.

Skipped, with the reason on hover: addresses that are already banned, internal addresses (LAN, loopback, VPN), this server's own address, your own devices (Settings > My devices), the address you are working from, and everything on an allowlist. The server finds the addresses itself from the recorded history; the browser only names the wave. A wave with more than 300 addresses is refused instead of cut. The bans carry the reason "Attack wave: provider / scenario" in CrowdSec.

API: `POST /api/actions/ban-wave` with `asNumber`, `scenario`, `firstSeen` (as in the wave list), `duration` and optionally `dryRun: true` (only counts). Needs the operator role like the other ban actions. In demo mode it is only simulated.

## Trends

Shows how the activity develops over the selected window (7, 30 or 90 days):

- **Log events per day or week.** One bar per day or per calendar week (Monday to Sunday, UTC). Empty days stay visible as gaps. Hover a bar for the exact numbers. The choice "Per day / Per week" is remembered in the browser.
- **Totals.** Log events and distinct IPs in the window, and the change compared with the previous period of the same length.
- **New countries and new ASNs.** Countries and ASNs whose first recorded sighting falls inside the window, with log events, IPs and when they first appeared. Alerts without a country or AS name are left out. Providers are grouped by AS number, so one provider that CrowdSec reports under two names (for example `GOOGLE-CLOUD-PLATFORM` and `Google LLC`) counts once and an old provider is not reported as new. Entries stored before this change count by name until they age out of the history.

Everything is computed from the local history database (`HISTORY_DATABASE_FILE`). It only knows what CrowdSec Map recorded and still keeps (`HISTORY_RETENTION_DAYS`, default 90). A country or ASN seen before that range counts as new again, and when recording started less than a window ago, "new" means "first seen after the first recorded day". The view says so when this applies.

API: `GET /api/history/trends?days=30&bucket=day|week`, with the same login rules and cache as the other read endpoints.

**Recording without an open map.** The history is also filled while nobody has the map open: every minute the server asks CrowdSec only for the alerts of the last 15 minutes (never the whole alert list) and stores them; this request is shared with the "possible success" messages. If the map was stopped or CrowdSec was unreachable for a while, the next successful run asks once for the missed time (at most 24 hours back). Alerts are stored by their ID, so overlaps add nothing twice. It is off in demo mode and when `DATA_SOURCE` is not `auto` or `lapi-alerts`; it needs the watcher login (`LAPI_LOGIN`/`LAPI_PASSWORD`) like the rest of the alert reading. A failure is logged once per kind of error.
