# Banning a whole network

In the Decisions view, **Ban IP** also takes a network in CIDR notation, for example `93.123.109.0/24`. All addresses in it are blocked for the chosen time (15 minutes to 7 days, never permanent). Use it when many attackers come from the same network, like `93.123.109.107` and `93.123.109.165` one after the other.

Needs `ACTIONS_ENABLED=true`, `CROWDSEC_CONTAINER` and the Docker socket, like the other actions (`cscli decisions add --range`). Viewers cannot use it, operators and admins can.

## Rules that protect you

| Rule | Why |
| --- | --- |
| IPv4 networks from /16 to /31, IPv6 from /48 to /127 | A bigger network would block far too many addresses. |
| The address must be the network start (`93.123.109.0/24`, not `93.123.109.5/24`) | A typo is not widened silently; the message says what you probably meant. |
| Refused if the network contains an internal address (LAN, loopback, VPN, CGNAT, IPv6 private) | You must not lock yourself out. |
| Refused if it contains the address your browser comes from | Same. |
| Refused if it contains this server's own public address | Same. |
| Refused if it overlaps an allowlist entry (an IP or a range) | Allowlisted addresses stay allowed. |

The confirmation step says that every address in the network is blocked.

## Suggestions

When three or more different addresses of the same /24 (IPv4) or /64 (IPv6) are banned by CrowdSec itself, the Ban form shows the network as a button with the number of addresses (hover: examples). A click fills the field and the reason with the most common scenario; you still confirm the ban.

Bans from the community list (`CAPI`) and from blocklists (`lists`) are not counted, because they are large shared lists. Networks that are already banned as a range, internal networks and networks that overlap an allowlist entry are not suggested.

## Lifting a network ban

Rows with the scope `Range` have a **Lift ban** button. It removes exactly that network decision (`cscli decisions delete --range`). Single IP bans inside the network stay.

## What is not included

The AI assistant tool `ban_ip` still bans single IPs only. Networks are not available through MCP.
