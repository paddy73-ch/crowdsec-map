# Why was this IP banned?

Open the details of an IP (click it in a table, or tap the link in a ban message). The block **Why was this IP banned?** has a **Show** button. It lists the alerts CrowdSec has for that IP and, for each alert, the HTTP requests behind it: status, method, host and path. This is what CrowdSec sent along with the alert; no log files are read. Up to 10 requests per alert are shown, and some scenarios send none.

- Secrets in paths are masked (`/api/webhook/***`), like in the log viewer: webhook ids (including n8n `/webhook-test/`, `/webhook-waiting/`), share links (`/share/<key>`, `/s/<token>`), and the values of parameters such as `token`, `code`, `state`, `reset_token`, `authSig`, `password`, `api_key`. This also works when the URL is encoded (`%3Ftoken%3D`).
- It needs a login whenever a login is set up, also with `AUTH_SCOPE=actions` (the requests can reveal private paths). Reading is allowed for every role.
- If it was not an attack, the buttons **Lift ban** and **Allow for 1 hour** at the top of the same window take care of it (they need `ACTIONS_ENABLED` and an operator login, see [notifications](notifications.md)).
- IPs that were blocked **only** by a **blocklist** (the community list CAPI or a subscribed list) have no alert on your server. For them there is no button and no sign-in: the block shows the ban straight from the Decisions list it was opened from, for example *Blocked by CAPI (community blocklist) · Reason: http:scan · no incident on this server*. For a subscribed list it reads *Blocked by lists (subscribed blocklist) · Reason: …*. If the IP also has an own ban, the button stays. When the window is opened from elsewhere (History, a link in a message), the button asks CrowdSec for that one IP only, never the whole decision list, and shows the same ban.

While the button shows **Waiting…**, the map is waiting for your sign-in (a passkey or password prompt of the browser) or for CrowdSec; a hint under the button says so.

API: `GET /api/ip/<ip>/why`.

## Banned by the app itself (Home Assistant)

Some apps ban an address on their own after failed logins. Home Assistant writes it to `ip_bans.yaml` and never lifts the ban; from then on every request of that device gets `403`. A phone app that keeps retrying then looks like an attack and CrowdSec bans the address too.

When every request behind an IP's alerts was answered with `403` (at least two), the block shows the note **Possibly banned by the app itself**. It is a hint from the 403 pattern only: the map cannot read the app's ban list. If it is your own device, remove the address from `ip_bans.yaml` (or Settings > System > Repairs in Home Assistant, depending on the version), restart Home Assistant, and allow the IP here for an hour. Honeypot alerts never trigger the note.
