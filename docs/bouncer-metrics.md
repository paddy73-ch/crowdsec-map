# What the bouncers blocked

Settings > Diagnostics has the line **What the bouncers blocked**. For every bouncer that reports usage numbers to CrowdSec it shows:

- **Blocked**: requests (or packets, bytes) the bouncer stopped.
- **Checked**: requests the bouncer looked at (when it reports that).
- **Active bans**: bans the bouncer currently holds.
- Below each bouncer, the same numbers per **origin**, so you can see which source the blocks came from:

| Origin | Meaning |
| --- | --- |
| crowdsec (own detections) | Bans from your own CrowdSec, including the honeypot. |
| CAPI (community blocklist) | The shared community blocklist. |
| cscli (manual bans) | Bans you added by hand, for example with the Ban button. |
| `<name>` (blocklist) | A blocklist you subscribed to (`lists:<name>`). |

The map only reads (`cscli metrics show bouncers -o json`). It changes nothing.

## Good to know

- **Only bouncers that send usage reports appear.** A bouncer without this feature can work fine and still be missing here. The Bouncer status in the sidebar shows whether it pulls decisions at all. The Zoraxy bouncer sends `dropped` and `processed` per origin.
- The counters are the reports CrowdSec still keeps in its database, not all time. After CrowdSec cleans up or starts fresh they begin again.
- Each bouncer counts in its own unit: a web proxy in requests, a firewall in packets and bytes. The numbers of different bouncers are therefore not added together.
- The Local API only reports bouncers' numbers through `cscli`, so this needs `CROWDSEC_CONTAINER`, the Docker socket and the `prometheus` section in CrowdSec's `config.yaml` (`prometheus.enabled: true`), like the log sources line. Without it the line says what is missing.
- A high number from `CAPI` is normal: most bad traffic is already known to the community list.
