# History: recurring attackers and trends

The History view has two modes, switched at the top.

## Recurring

Groups the recorded alerts by IP, /24, ASN, country or scenario and shows on how many days each group appeared. Click a row to see its IPs and the details of one IP.

## Trends

Shows how the activity develops over the selected window (7, 30 or 90 days):

- **Log events per day or week.** One bar per day or per calendar week (Monday to Sunday, UTC). Empty days stay visible as gaps. Hover a bar for the exact numbers. The choice "Per day / Per week" is remembered in the browser.
- **Totals.** Log events and distinct IPs in the window, and the change compared with the previous period of the same length.
- **New countries and new ASNs.** Countries and ASNs whose first recorded sighting falls inside the window, with log events, IPs and when they first appeared. Alerts without a country or AS name are left out. Providers are grouped by AS number, so one provider that CrowdSec reports under two names (for example `GOOGLE-CLOUD-PLATFORM` and `Google LLC`) counts once and an old provider is not reported as new. Entries stored before this change count by name until they age out of the history.

Everything is computed from the local history database (`HISTORY_DATABASE_FILE`). It only knows what CrowdSec Map recorded and still keeps (`HISTORY_RETENTION_DAYS`, default 90). A country or ASN seen before that range counts as new again, and when recording started less than a window ago, "new" means "first seen after the first recorded day". The view says so when this applies.

API: `GET /api/history/trends?days=30&bucket=day|week`, with the same login rules and cache as the other read endpoints.
