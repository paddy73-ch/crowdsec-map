# CrowdSec hub status

Settings > Diagnostics has the line **CrowdSec hub (collections, scenarios, parsers)**. It shows which hub items your CrowdSec has installed and whether a newer version exists. Outdated scenarios and parsers do not recognise new attacks, and until now you only saw that with `cscli hub list`.

The map only **reads**. It never installs, upgrades, removes or reloads anything in CrowdSec.

## What you see

- A summary: number of installed items (collections, scenarios, parsers) and how many fall into each group below.
- A table of the items that need a look. Up-to-date items are not listed, so the table stays short.
- How old CrowdSec's hub index is.

| State | Meaning |
| --- | --- |
| update available | The hub index has a newer version than the installed one. Yellow line. |
| changed locally | A hub item you edited (CrowdSec calls it tainted). An upgrade does not replace it. Grey line. |
| your own | An item you wrote yourself, for example a honeypot scenario or a parser for your own logs. Normal, no error. |

## About the age of the hub index

CrowdSec compares the installed version with its **local copy** of the hub index, not with the live hub. That copy changes only when `cscli hub update` runs: the CrowdSec Docker image does it at start, package installs usually by a daily cron job. If the copy is old, newer versions are simply not visible.

So the line is only green when the index is younger than 7 days. With an older index, or when its age cannot be read, the line is grey and says so. In that case run `cscli hub update` first.

## Upgrading

```
docker exec crowdsec cscli hub update
docker exec crowdsec cscli hub upgrade
docker restart crowdsec
```

Replace `crowdsec` with the name of your container (`CROWDSEC_CONTAINER`).

## Requirements

`CROWDSEC_CONTAINER` and the Docker socket, like the bouncer status and the log sources. Without them the line says that the hub is not read. Tested against the CrowdSec v1.8.2 source; older versions with a different `cscli hub list` output may show fewer item types.
