# Honeypot origin

CrowdSec Map can show hits of your own honeypot as a separate origin, **Honeypot**, so you can filter, colour and count them apart from normal attacks.

The map does not run a honeypot. Run it isolated on its own VM or LXC (for example Cowrie for SSH and a static web page with fake logins) with a CrowdSec agent that reports to your LAPI. Never run it next to the map or with access to the Docker socket or your LAN.

## How a hit is recognised

CrowdSec reports honeypot alerts and bans with the origin `crowdsec`. The map tells them apart by the **scenario name**: if it contains one of the words in `HONEYPOT_SCENARIOS` (default `honeypot`, case-insensitive), the alert or decision gets the origin `honeypot`. Name your own scenario accordingly, for example `yourname/honeypot-contact`.

Only the origins `crowdsec` and empty are overridden. Decisions from `CAPI`, `lists` or manual bans keep their origin.

## What changes in the UI

- **Live:** "honeypot" appears in the Origin filter and the Origin column, shown as a purple label.
- **Live, map:** honeypot dots, arcs and signals are always purple, whatever the age of the hit (the age legend shows a purple "honeypot" entry).
- **Live, "Show honeypot" filter** (next to Origin, only visible when honeypot hits exist, remembered in the browser): *All* shows everything. *List only* shows them in the table, tiles and chart but draws no dots on the map. *Map only* hides honeypot hits from the table, tiles, rankings and activity chart but keeps the purple dots on the map. *None* hides them everywhere, map included. The Honeypot tab is not affected.
- **Honeypot tab, Export:** the **Export** button next to the refresh button downloads **all** sessions of the chosen time range (1, 7, 30 or 90 days) as a JSON file, with every login and command attackers typed. The table in the tab shows only the latest sessions; the export is not limited. The file holds attacker input only, as plain text.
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

## Honeypot sessions (passwords and commands)

The **Honeypot** tab shows what attackers typed into a Cowrie decoy: top passwords, usernames and commands, SSH clients, and the latest sessions (IP, country, logins, commands, duration). Click a session to see its logins and commands.

The map reads Cowrie's JSON log (`cowrie.json`, also rotated copies such as `cowrie.json.1` or the dated `cowrie.json.2026-12-21`; compressed `.gz` files are skipped) and keeps the events in its own SQLite database, `data/honeypot.sqlite`, so passwords and commands stay after the log is rotated. Retention is 90 days. The feature is off until you set `HONEYPOT_LOG_DIR`.

1. Make the Cowrie log folder readable inside the map container, **read-only**. The decoy needs no network access to the map: with the honeypot in a Proxmox LXC, bind-mount the folder from the Proxmox host into the map's container (`pct set <map-ctid> -mp0 /path/on/host,mp=/honeypot-logs,ro=1`), then mount it into the map container (`/honeypot-logs:/honeypot-logs:ro`). Do not open the decoy's firewall for this.
2. Set `HONEYPOT_LOG_DIR=/honeypot-logs`. The files must be readable for the user of the map container (uid 1000 unless `RUN_AS_ROOT=true`).
3. Open the Honeypot tab. Settings > Diagnostics is not needed; an unreadable folder shows a warning in the tab.

Everything in these logs was typed by attackers. The map shows it as plain text, shortens each value to 300 characters and never runs or downloads anything (download URLs are only listed).

| Variable | Default | Meaning |
|---|---|---|
| `HONEYPOT_LOG_DIR` | empty (off) | Folder with `cowrie.json` |
| `HONEYPOT_DATABASE_FILE` | `data/honeypot.sqlite` | SQLite file for the sessions |
| `HONEYPOT_RETENTION_DAYS` | `90` | How long events are kept |

API: `GET /api/honeypot?days=7&limit=50`.

## Ban notifications

Ban notifications only report origins listed in `BAN_NOTIFY_ORIGINS` (default `crowdsec`). Honeypot bans have the origin `honeypot` now. To keep getting messages for them, set `BAN_NOTIFY_ORIGINS=crowdsec,honeypot`. Honeypot hits are frequent, so you may rather leave them out.

Running the decoy on Unraid instead of Proxmox: [honeypot-unraid.md](honeypot-unraid.md) (read the risk section first).
