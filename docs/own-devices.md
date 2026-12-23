# My devices

Tell the map which addresses are yours (home connection, phone, office). Then:

- every table shows a small green mark behind such an address (Live attacks, Decisions, the IP window), with your name for it;
- a manual ban of an own device, or of a network that contains one, shows a warning first ("You may lock yourself out") and the button reads **Ban anyway**;
- the AI tool `ban_ip` refuses them completely.

## Setting it up

Settings > Settings > **My devices**. One entry per line or comma separated: an IP or a network, then an optional name.

```
203.0.113.7 Home
198.51.100.0/24 Phone Swisscom
2001:db8:1::/48 Office
```

Or as env variable `OWN_DEVICES=203.0.113.7 Home, 198.51.100.0/24 Phone Swisscom`. A value saved in the app wins until you press "Use env file value". An AI cannot change this list (set_config does not offer it).

## What it does not do

The map cannot stop CrowdSec from banning an address on its own (for example after a failed login of yours). To keep an address safe from that, put it on an allowlist (Whitelists view); a temporary entry for a changing phone address is possible there as well.
