# Honeypot origin

CrowdSec Map can show hits of your own honeypot as a separate origin, **Honeypot**, so you can filter, colour and count them apart from normal attacks.

The map does not run a honeypot. Run it isolated on its own VM or LXC (for example Cowrie for SSH and a static web page with fake logins) with a CrowdSec agent that reports to your LAPI. Never run it next to the map or with access to the Docker socket or your LAN.

## Protect the honeypot with firewall rules

A honeypot is meant to be broken into, so assume it will be. The firewall rules decide what a taken-over honeypot can do next. Set them **before** you forward any port on the router and test them (see below). The rule of thumb: let in only the decoy ports, let out only the path to your LAPI, and block everything else in both directions.

| Direction | Allow | Why |
|---|---|---|
| In | TCP 22, 23, 8080, 8888 (the decoy ports you use) | the bait |
| In | your management access, only while you set it up | remove it afterwards |
| Out | TCP `<LAPI-IP>:8080` | the agent reports its alerts |
| Out | nothing else | no internet, no DNS, no LAN, no other hosts |

Replies to allowed connections pass automatically (connection tracking). Updates need a short, deliberate opening of the outgoing rules (or a package cache you allow explicitly); close it again afterwards and repeat the test.

**Where the firewall must sit:** outside the guest if you can. A firewall inside the honeypot can be switched off by whoever takes it over; a firewall on the hypervisor cannot.

### Proxmox (recommended)

Enable the firewall for the guest (Datacenter, node and guest level, and "Firewall" on the guest's network device) and give the guest its own rule file `/etc/pve/firewall/<VMID>.fw`:

```ini
[OPTIONS]
enable: 1
policy_in: DROP
policy_out: DROP

[RULES]
IN ACCEPT -p tcp -dport 22
IN ACCEPT -p tcp -dport 23
IN ACCEPT -p tcp -dport 8080
IN ACCEPT -p tcp -dport 8888
OUT ACCEPT -dest 192.168.1.10 -p tcp -dport 8080   # your LAPI, adjust
```

Check the Proxmox firewall documentation before you enable the datacenter firewall for the first time: its default rules decide what can still reach the Proxmox host itself, so make sure your own access stays open.

### Second layer: block the honeypot on the host and on the other guests

The rules above sit on the honeypot's own firewall. If that rule file is missing, the guest firewall is switched off or one flag is wrong, nothing else stops the honeypot. So add a second layer: the Proxmox host and every other guest also drop everything that comes from the honeypot's address. The honeypot needs a **fixed IP address** for this.

On the host (`/etc/pve/nodes/<nodename>/host.fw`), drop what comes from the honeypot (`192.168.1.50` is an example):

```ini
[RULES]
IN DROP -source 192.168.1.50
```

**This alone is not enough on the host.** Proxmox has built-in rules that let the `management` IP set reach the host (SSH 22, SPICE 3128, VNC 5900-5999, web UI 8006) and that apply before your rules. Without your own definition, that set is the whole local network, so the honeypot, sitting in that network, can still reach port 22 and 8006 despite the `IN DROP`. This was seen with the nftables-based firewall (`proxmox-firewall`); the older iptables-based firewall may order the rules differently, so check the [Proxmox firewall documentation](https://pve.proxmox.com/pve-docs/chapter-pve-firewall.html) for the one you run. The fix is to define the `management` set yourself in `/etc/pve/firewall/cluster.fw`, with your LAN but without the honeypot (an entry with `!` in front excludes an address):

```ini
[IPSET management]
192.168.1.0/24
!192.168.1.50
```

**Not verified:** this set-up follows the Proxmox documentation but has not been confirmed on a running system. Proxmox also adds the local cluster network to the `management` set automatically, so whether the `!` entry takes the honeypot out has to be proven with the test below before you rely on it. Keep your own management address in the set, or you lock yourself out of the web UI.

The standard `blacklist` IP set in `cluster.fw` does not fit here: it drops an address on every host and guest firewall, which would also cut the honeypot off from CrowdSec and the package cache.

On every other guest (`/etc/pve/firewall/<VMID>.fw`) do the same, with the guest firewall switched on. Where a guest must stay reachable from the honeypot, put the exception **before** the drop rule, because the rules are processed in order:

```ini
[OPTIONS]
enable: 1

[RULES]
# the guest that runs the LAPI: the agent reports here
IN ACCEPT -source 192.168.1.50 -p tcp -dport 8080
# package cache, if you use one (3142 is the apt-cacher-ng default)
# IN ACCEPT -source 192.168.1.50 -p tcp -dport 3142
IN DROP -source 192.168.1.50
```

Without the LAPI exception the agent stops reporting. Guests that need no exception only get the `IN DROP` line. Remember the firewall flag on each guest's network device too. Check the exact syntax in the [Proxmox firewall documentation](https://pve.proxmox.com/pve-docs/chapter-pve-firewall.html); I have not tried these lines on a live system.

### Unraid and other hosts

Unraid has no per-guest firewall. Use `nftables` inside a VM and `iptables` rules on the host as shown in [honeypot-unraid.md](honeypot-unraid.md). Other hypervisors or a router with VLAN support work the same way: block everything from the honeypot except the LAPI.

### Test the rules

From inside the honeypot, every one of these must fail, except the LAPI:

```bash
curl -m 3 https://example.com        # must fail (no internet)
ping -c1 -W2 <another-LAN-device>    # must fail (no LAN)
curl -m 3 https://<proxmox-host>:8006   # must fail (no hypervisor web UI)
curl -m 3 http://<another-guest-IP>      # must fail (no other guests)
curl -m 3 http://<LAPI-IP>:8080/health   # must answer
```

From another device in your LAN, the four decoy ports must answer and every other port must not. Repeat the test after every reboot, update and change of the rules.

Without VLANs the honeypot still sits in the same layer-2 network as your LAN: IP traffic is blocked, but broadcasts stay visible. A managed switch with a VLAN is the stronger setup.

### Test the second layer

The honeypot's own outgoing rules hide a gap in the second layer: as long as they block everything, the other rules are never tested. So open them **briefly** for one control target at a time. In the honeypot's rule file add, for example, `OUT ACCEPT -dest <proxmox-host-IP> -p tcp -dport 22`, apply it, and run:

```bash
nc -zv -w3 <proxmox-host-IP> 22     # must fail (host drop)
nc -zv -w3 <proxmox-host-IP> 8006   # must fail
nc -zv -w3 <other-guest-IP> <port>  # must fail (a port that is open on that guest)
```

Use a port that is really open on the target, so a failure means the rule blocked it and not that nothing listens. Test the same from a normal LAN device first: it must connect. Then remove the temporary `OUT ACCEPT` line again and run the tests above once more.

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

The **Honeypot** tab shows what attackers typed into a Cowrie decoy: top passwords, usernames and commands, SSH clients, and the latest sessions (IP, country, logins, commands, duration). Click a session to see its logins and commands. The country is the one CrowdSec reported for the IP (as in the other views); only when the IP has no stored alert yet, the local GeoIP database is used.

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
