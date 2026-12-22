# Demo mode

`DEMO_MODE=true` (see `docker-compose.demo.yml`) runs CrowdSec Map without a CrowdSec connection, on a sanitized snapshot. The public demo at https://crowdsec-map-demo.paddy73.ch uses it.

## Simulated actions

Visitors can try the write functions, but nothing is executed:

- **Delete decision** and **Add to allowlist** (permanent, 15 minutes, 1 hour, 24 hours) in the event drawer of the Live view.
- **Add** and **Remove** on the Whitelists page.

The server does not run `cscli`, does not use the Docker socket and does not contact a LAPI. It only checks the input and answers "ok, simulated". The change is stored in the visitor's browser (local storage, key `crowdsec-map-demo-state`) and sent with the next read in the `X-Demo-State` header. The Decisions list then hides the IPs this visitor deleted or allowlisted, and the Whitelists page shows their entries next to a few example entries from the reserved documentation ranges (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`). Temporary entries expire as in CrowdSec.

Because the server keeps no state, visitors never see each other's changes and a restart changes nothing. **Reset demo changes** on the Whitelists page clears the browser state.

Still disabled in demo mode: backup and restore, the update button, ban notifications, MCP write tools and everything that needs a login or credentials.
