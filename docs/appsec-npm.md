# CrowdSec AppSec (WAF) for Nginx Proxy Manager on Unraid

> **Status: not tested on a real server yet.** The steps follow the [CrowdSec AppSec quickstart for NPMplus](https://docs.crowdsec.net/docs/v1.7/appsec/quickstart/npmplus) and the [NPMplus](https://github.com/ZoeyVid/NPMplus) documentation, adapted for Unraid. Where something is a guess it says so. Do the backup first.

This guide assumes CrowdSec and CrowdSec Map already run on your Unraid server (see [crowdsec-unraid.md](crowdsec-unraid.md) for CrowdSec and [unraid.md](unraid.md) for the Map). It adds AppSec, CrowdSec's web application firewall (WAF): the proxy asks CrowdSec about every request, and requests that match a rule (for example `/.env`, known exploits for popular software) are answered with `403` before they reach your services. Blocked attempts become normal CrowdSec alerts, so they show up in CrowdSec Map without any change (scenario names like `crowdsecurity/vpatch-env-access`). Repeat offenders get banned by the usual bouncer.

## Which Nginx Proxy Manager?

AppSec needs a proxy that has the CrowdSec OpenResty bouncer built in.

| Image | AppSec | Verdict |
| --- | --- | --- |
| `jc21/nginx-proxy-manager` (the usual "Nginx-Proxy-Manager-Official" app) | No bouncer, no AppSec | CrowdSec reads its logs and bans through other bouncers, but there is no WAF. |
| `lepresidente/nginxproxymanager` (fork with the bouncer, in CrowdSec's 2022 blog post) | Not AppSec; the fork is no longer maintained (says CrowdSec's own article) | Do not use. |
| **[NPMplus](https://github.com/ZoeyVid/NPMplus)** (`ghcr.io/zoeyvid/npmplus`) | Built in, used by CrowdSec's own AppSec quickstart | **Recommended.** Active project, Unraid template in Community Apps, imports an existing NPM install. |

So AppSec on NPM means moving to NPMplus. It is a fork of NPM with the same idea and a similar web interface, but **the move cannot be undone** (NPMplus does not export back to NPM), and some forms changed, so check every proxy host afterwards. Plan about an hour; your sites are down while the old container is stopped.

## 1. Back up

1. Stop the NPM container in the Unraid **Docker** tab.
2. Copy its folders in the Unraid terminal (adjust the names to your paths, see the container's **Edit** page):

   ```bash
   cp -a /mnt/user/appdata/nginx-proxy-manager /mnt/user/appdata/nginx-proxy-manager.backup
   ```

3. Keep the old container and the backup until everything works. The way back: stop NPMplus, restore the backup folder over the NPM data folder and start the old NPM container. NPMplus moves the certificate folder into its own data while importing, so never mount the only copy of your certificates.

## 2. A shared Docker network

CrowdSec, the proxy and CrowdSec Map reach each other by container name on a custom network. Check whether yours already uses one (**Network Type** on each container's Edit page, for example `proxynet`). If not, create it once in the terminal and choose it as Network Type for CrowdSec and NPMplus:

```bash
docker network create proxynet
```

## 3. Switch on AppSec in CrowdSec

Do not publish port 7422; only the proxy should reach it.

1. Create `acquis.d/appsec.yaml` in the CrowdSec config folder (the host folder mapped to `/etc/crowdsec`, for example `/mnt/user/appdata/crowdsec/config`):

   ```yaml
   appsec_configs:
     - crowdsecurity/appsec-default
   labels:
     type: appsec
   listen_addr: 0.0.0.0:7422
   source: appsec
   ```

2. Open the CrowdSec container's console (Docker tab, click the icon, **Console**) and install the rules:

   ```bash
   cscli collections install crowdsecurity/appsec-virtual-patching crowdsecurity/appsec-generic-rules
   ```

3. Restart the CrowdSec container.

## 4. Install NPMplus and bring your data over

1. In **Apps**, search for `npmplus` and install it. Network Type: `proxynet`. Keep ports 80, 443 (TCP and UDP) and 81 as in your old NPM (the old container must be stopped, or the ports clash). Set `ACME_EMAIL` and `TZ`, and keep `LOGROTATE=true`: without it NPMplus writes no access log and CrowdSec cannot read it.
2. **Before the first start** copy your old data into the NPMplus data folder (default `/mnt/user/appdata/npmplus`):

   ```bash
   cp -a /mnt/user/appdata/nginx-proxy-manager/data/. /mnt/user/appdata/npmplus/
   ```

3. Add a temporary path to the template (**Add another Path**): container path `/etc/letsencrypt`, host path = a **copy** of the old NPM `letsencrypt` folder (`cp -a` it first). Start the container. NPMplus imports your certificates into its data folder and tells you in its log to remove the mount.
4. Remove the temporary `/etc/letsencrypt` path and apply.
5. Log in on port 81 with your old NPM login (no new password is generated when migrating). Check every proxy host: where NPM itself was reached through the proxy, the scheme must be `https`.

Source for these steps: the NPMplus README ("Migration from upstream nginx-proxy-manager").

## 5. Let CrowdSec read the NPMplus logs

1. Give the CrowdSec container a read-only path: host `/mnt/user/appdata/npmplus/nginx/logs`, container `/opt/npmplus/nginx/logs`.
2. In the CrowdSec console install the parsers: `cscli collections install ZoeyVid/npmplus`.
3. Create `acquis.d/npmplus.yaml` (replace the old NPM file, so nothing is read twice):

   ```yaml
   filenames:
     - /opt/npmplus/nginx/logs/*.log
   labels:
     type: npmplus
   ---
   filenames:
     - /opt/npmplus/nginx/logs/*.log
   labels:
     type: modsecurity
   ```

4. Restart CrowdSec. If CrowdSec Map reads the proxy logs (`PROTECTION_LOG_PATHS`), point the read-only mount to the new log folder. The Protection view reads the NPMplus log format (`access.log`) from the version that includes PR #270; the format was taken from the NPMplus source, not from a real log, so check Settings > Diagnostics and the Protection view after the switch. Mount the folder read-only and set `PROTECTION_LOG_PATHS=/host-logs/access.log`.

## 6. Connect the proxy to CrowdSec

1. Create a key in the CrowdSec console: `cscli bouncers add npmplus -o raw` and copy it.
2. Edit `/mnt/user/appdata/npmplus/crowdsec/crowdsec.conf` (it appears after the first start) and set:

   ```ini
   ENABLED=true
   API_URL=http://crowdsec:8080
   API_KEY=<the key>
   APPSEC_URL=http://crowdsec:7422
   ```

   `crowdsec` is the name of your CrowdSec container. The NPMplus docs use host networking where these are `127.0.0.1`; the Unraid template uses bridge networking, so the container names above replace them.
3. Restart NPMplus and read its log (Docker tab, **Logs**). `APPSEC_FAILURE_ACTION` decides what happens when AppSec is unreachable: `deny` blocks all traffic, `allow` lets it pass. Start with `allow` until the test below works, then decide.

Unraid caveat: the access log must show visitors' real IPs. If you only see the Unraid or Docker gateway address, the bans would hit the wrong address; then switch NPMplus to host networking (Network Type `host`, and set the three URLs to `http://127.0.0.1:...` with the ports of CrowdSec published on the host).

## 7. Test

From a device outside your network (mobile data) or a machine that is not allowlisted, request a path that AppSec knows:

```bash
curl -I https://your-site.example/.env
```

Expected: `403`. In the CrowdSec console, `cscli metrics show appsec` shows the rule `crowdsecurity/vpatch-env-access` with one hit, and `cscli alerts list` has the alert. In CrowdSec Map it appears in Live attacks and History with that scenario within a refresh cycle. Do not test from your own allowlisted address: allowlisted IPs skip the rules.

A comment on a community walkthrough reports that the WAF stayed silently inactive until a config fix, so always run this test; "no errors in the log" is not proof.

## Limits and notes

- AppSec buffers request bodies; bodies over 10 MiB are blocked by default, which can break large uploads (for example to a Nextcloud). Check your hosts.
- Expect false positives with unusual web apps. Look at `cscli alerts list` after a day; a rule can be turned off in the AppSec config.
- The bouncer protects only the hosts that go through NPMplus.
- CrowdSec Map needs no setting for AppSec. AppSec alerts are ordinary alerts and show with origin `crowdsec`.
