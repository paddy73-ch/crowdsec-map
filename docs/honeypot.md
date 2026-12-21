# Honeypot origin

CrowdSec Map can show hits of your own honeypot as a separate origin, **Honeypot**, so you can filter, colour and count them apart from normal attacks.

The map does not run a honeypot. Run it isolated on its own VM or LXC (for example Cowrie for SSH and a static web page with fake logins) with a CrowdSec agent that reports to your LAPI. Never run it next to the map or with access to the Docker socket or your LAN.

## How a hit is recognised

CrowdSec reports honeypot alerts and bans with the origin `crowdsec`. The map tells them apart by the **scenario name**: if it contains one of the words in `HONEYPOT_SCENARIOS` (default `honeypot`, case-insensitive), the alert or decision gets the origin `honeypot`. Name your own scenario accordingly, for example `yourname/honeypot-contact`.

Only the origins `crowdsec` and empty are overridden. Decisions from `CAPI`, `lists` or manual bans keep their origin.

## What changes in the UI

- **Live:** "honeypot" appears in the Origin filter and the Origin column, shown as a purple label.
- **Decisions:** a "Honeypot" tile next to CrowdSec, CAPI and Lists. Click it to show only honeypot bans.
- **History, MCP and Prometheus:** the origin value `honeypot` is used like any other origin (for example `crowdsec_map_active_bans_by_origin{origin="honeypot"}`).

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `HONEYPOT_SCENARIOS` | `honeypot` | Comma-separated words; a scenario whose name contains one of them gets the origin `honeypot`. Empty turns the feature off. Example: `honeypot,cowrie` |
| `HONEYPOT_MACHINE` | empty | Name or IP address of the honeypot's CrowdSec agent on the LAPI (`cscli machines list`), comma-separated for several. Set it to get the check "Honeypot agent reporting" in Settings > Diagnostics. Empty: no check |
| `HONEYPOT_STALE_MINUTES` | `30` | The check warns when the agent has not contacted the LAPI for longer than this |

## Diagnostics check

With `HONEYPOT_MACHINE` set, Settings > Diagnostics shows "Honeypot agent reporting". It reads `cscli machines list` (needs `CROWDSEC_CONTAINER` and the Docker socket) and warns when the agent is not registered, not validated, has never contacted the LAPI or has been silent for more than `HONEYPOT_STALE_MINUTES`. The latest of heartbeat and last alert push counts.

## Ban notifications

Ban notifications only report origins listed in `BAN_NOTIFY_ORIGINS` (default `crowdsec`). Honeypot bans have the origin `honeypot` now. To keep getting messages for them, set `BAN_NOTIFY_ORIGINS=crowdsec,honeypot`. Honeypot hits are frequent, so you may rather leave them out.

Running the decoy on Unraid instead of Proxmox: [honeypot-unraid.md](honeypot-unraid.md) (read the risk section first).
