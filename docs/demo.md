# Demo mode

`DEMO_MODE=true` (see `docker-compose.demo.yml`) runs CrowdSec Map without a CrowdSec connection, on a sanitized snapshot. The public demo at https://crowdsec-map-demo.paddy73.ch uses it.

## Simulated actions

Visitors can try the write functions, but nothing is executed:

- **Delete decision** and **Add to allowlist** (permanent, 15 minutes, 1 hour, 24 hours) in the event drawer of the Live view.
- **Add** and **Remove** on the Whitelists page.
- **Ban IP** in the Decisions view (checked, but the new ban does not appear in the list). Network bans (`203.0.113.0/24`) are checked and simulated the same way.

The server does not run `cscli`, does not use the Docker socket and does not contact a LAPI. It only checks the input and answers "ok, simulated". The change is stored in the visitor's browser (local storage, key `crowdsec-map-demo-state`) and sent with the next read in the `X-Demo-State` header. The Decisions list then hides the IPs this visitor deleted or allowlisted, and the Whitelists page shows their entries next to a few example entries from the reserved documentation ranges (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`). Temporary entries expire as in CrowdSec.

Because the server keeps no state, visitors never see each other's changes and a restart changes nothing. **Reset demo changes** on the Whitelists page clears the browser state.

## Sample data

So that every page has something to show, demo mode generates invented data when it starts. The generator is seeded by the date, so a restart gives the same data and never duplicates it. All addresses come from reserved example ranges (`198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `192.0.2.0/24`), names are made up.

- **History and Trends:** about 60 days of alerts in the demo's history database, with a slow upward trend, so the 30-day comparison works.
- **Honeypot:** two weeks of invented Cowrie sessions (passwords, commands, a download) in the demo's honeypot database. The tab is visible without `HONEYPOT_LOG_DIR`.
- **Protection:** seven days of invented proxy request counts for five example hostnames (`*.example.net`), including the client IPs behind blocked requests. The page shows no "no readable logs" warning in demo mode.
- **Active bans:** the sidebar counter and the Bans list show the snapshot decisions with times relative to now. Your simulated deletions and allowlist entries remove them from the counter and the list in your browser.
- **Notifications:** the page is shown as it would look, with a note; saving is off.
- **Bouncers:** four example bouncers, one of them stale on purpose.
- **Diagnostics:** an example result of a healthy setup, with an example table of log sources, example bouncer numbers, an example hub status and an example scenario in simulation; the lines say that they are examples.
- **AI access (MCP):** two example tokens (one of them a connected app) and a short audit log. It is read-only: nothing can be switched on or created, and `/mcp` itself stays closed (HTTP 403).

Still disabled in demo mode: backup and restore, the update button, ban notifications, MCP write tools and everything that needs a login or credentials.
