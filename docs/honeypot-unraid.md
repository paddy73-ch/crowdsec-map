# Honeypot on Unraid (guide with risk warning)

This guide shows how to run the same decoy as in the [honeypot docs](honeypot.md) on an Unraid server instead of Proxmox: Cowrie (SSH 22, Telnet 23), a static nginx fake-login page (8080/8888) and a CrowdSec agent that reports hits to an existing LAPI. The map itself does not run a honeypot; it only needs `HONEYPOT_SCENARIOS` (see [honeypot.md](honeypot.md)).

> This guide is a draft and has **not** been tested on Unraid. The setup is derived from a working Proxmox honeypot. Check every step before you open the router.

## ⚠️ Risks, please read first

A honeypot is a deliberately attackable service that is reachable from the internet. On an Unraid server that also holds your data, that is riskier than on a throwaway guest.

- **Unraid has no per-guest firewall.** On Proxmox the firewall sits on the host, outside the guest. On Unraid you only have `iptables` on the host, which you must maintain yourself. A rule that is missing after a reboot means no egress filter any more.
- **A Docker decoy shares the kernel with Unraid.** A container escape (kernel or runtime bug) gives root on the host, and with it every share, VM and container. A VM is separated much better, but not invulnerable.
- **Unraid runs as root with no user separation.** There is no second layer once the host is taken over.
- **No VLANs, weaker isolation in the LAN.** Without a managed switch the decoy sits in the same layer-2 network as your LAN. On IP level everything except the LAPI can be blocked, but broadcasts and ARP stay visible. With Docker networks the filter rules also run on the very host you want to protect.
- **Port forwarding opens ports on the router.** Every forwarded port brings scans, brute force and real exploits against Cowrie, nginx and the Docker runtime. Ports 22 and 23 on the router must go to the decoy, not to Unraid SSH or the web UI.
- **The egress filter is the most important part.** Without it a compromised decoy can send spam, attack others or scan your LAN. Your connection then becomes the attacker, with consequences for you (provider block, complaints).
- **Attacker data:** Cowrie stores passwords, commands and downloaded malware files. These files are real malware. Never run them and never put them on a share that Windows/Mac clients can reach.
- **Privacy and legal:** The logs contain third-party IP addresses. Check that running a honeypot is allowed in your environment (provider terms, employer, tenancy).
- **Availability:** A decoy that crashes or fills the disk must not take Unraid down. Set memory, CPU, PID and log limits.

**Recommendation:** Prefer a separate small device or your Proxmox host for the honeypot. If you still want Unraid, use **option A (VM)**. **Option B (Docker)** is the weaker solution and only makes sense if you accept the risks above. If the server holds important data and you have no current backup, do not do this.

## Overview

```text
Internet --(router: 22, 23, 8080, 8888)--> Honeypot (VM or Docker network on Unraid)
                                           |- Cowrie (SSH 22, Telnet 23)
                                           |- nginx decoy (8080, 8888)
                                           '- CrowdSec agent --> LAPI (only this path, port 8080)
                                                                   |
                                                Alert "paddy73/honeypot-*" --> decision
                                                --> bouncer blocks the IP
                                                --> CrowdSec Map shows origin "Honeypot"
```

The scenarios are the same as in the Proxmox setup, one per service, every contact is a hit: `paddy73/honeypot-ssh` (22), `paddy73/honeypot-telnet` (23), `paddy73/honeypot-http-8080`, `paddy73/honeypot-http-8888`. In addition the `PumbaLP/cowrie-precision` scenario from the `PumbaLP/cowrie` collection and the generic `crowdsecurity/ssh-bf`, `ssh-slow-bf`, `telnet-bf`. The names contain `honeypot`, so the map recognises the hits (`HONEYPOT_SCENARIOS`).

## Which option?

| | A: VM with its own firewall | B: Docker in its own bridge network |
|---|---|---|
| Separation from the Unraid host | own kernel (KVM) | shared kernel |
| Egress filter | inside the VM and/or router, plus rules on the host | `iptables` on the host (`DOCKER-USER`) |
| Effort | higher (maintain a VM, about 1 GB RAM) | low |
| If the decoy is broken out of | attacker is only in the VM | attacker is root on Unraid at once |
| Recommended | yes | only with consciously accepted risk |

**Why not macvlan/ipvlan?** A container with its own LAN IP (macvlan/ipvlan) looks cleaner, but not for the egress filter: its traffic leaves the host straight through the network card and does not pass the `FORWARD`/`DOCKER-USER` chains, so host `iptables` cannot reliably block it. On some Unraid systems macvlan is also unstable (kernel messages, host cannot reach the container). If you want macvlan/ipvlan you must filter egress outside Unraid, for example at the router or a switch, which is hardly possible with stock Asus firmware. That is why this guide uses a bridge network for Docker.

## Common preparation

1. **Backup.** A current backup of appdata and important shares before you open anything.
2. **Router.** Turn off remote access to the router UI and SSH from the WAN (Asus: Administration → System). Create port forwards only at the end.
3. **LAPI.** On the CrowdSec instance that collects the hits, create a separate machine for the agent. The name `honeypot` is an example:

   ```bash
   cscli machines add honeypot --auto -f honeypot-lapi.yaml
   ```

   The file contains URL, login and password. It belongs on the decoy only. `url:` must be the LAN address of the LAPI, for example `http://192.168.1.10:8080`.
4. **Own test IP.** Your LAN addresses should be on the allowlist anyway. Test from outside (phone on mobile data) and release the test IP afterwards (`cscli decisions delete --ip <IP>`).
5. **Do not mix up Unraid's own ports.** Unraid uses 22 (SSH), 80/443 (web UI) and, depending on your setup, 8080 and more. So on the host the decoy listens on other ports (see option B) and the **router translates**: external 22 → Unraid IP:2222 and so on.

## Option A: VM with its own firewall (recommended)

1. In Unraid under **VMs** create a small Linux VM (Debian 13, 1 vCPU, 1 GB RAM, 8 to 16 GB disk). Put the disk image on the cache or a separate pool, not on the array. Network source: a bridge (`br0`) with a fixed LAN IP.
2. **No** passthrough devices, **no** 9p/virtiofs shares from Unraid into the VM, no access to `/mnt/user`.
3. Inside the VM move the guest's own SSH to another port or turn it off (port 22 belongs to the decoy) and install Docker plus Compose.
4. **Firewall inside the VM** (`nftables` or `ufw`), default **drop** in both directions:
   - inbound: TCP 22, 23, 8080, 8888 (plus your management port for a while, if you need it)
   - outbound: only TCP `<LAPI-IP>:8080` and replies on existing connections
   - no DNS, no internet in the steady state (updates: see below)

   Example `nftables`:

   ```nft
   table inet honeypot {
     chain input {
       type filter hook input priority 0; policy drop;
       ct state established,related accept
       iif lo accept
       tcp dport { 22, 23, 8080, 8888 } accept
     }
     chain forward { type filter hook forward priority 0; policy drop; }
     chain output {
       type filter hook output priority 0; policy drop;
       ct state established,related accept
       oif lo accept
       ip daddr 192.168.1.10 tcp dport 8080 accept   # LAPI, adjust
     }
   }
   ```

   Note: Docker adds its own rules and can route published ports around `nftables`. Always verify the result with the "Test the isolation" step, especially the egress filter. Simpler: run Cowrie and nginx **directly** in the VM without Docker.
5. **Additionally on the Unraid host** (second layer in case the VM firewall fails): block traffic from the VM IP to the Unraid host itself (web UI, SSH, NFS/SMB). A fixed VM IP is required. Example (Unraid IP `192.168.1.5`, VM IP `192.168.1.50`):

   ```bash
   iptables -I INPUT 1 -s 192.168.1.50 -d 192.168.1.5 -j DROP
   ```

   With a bridge, traffic from the VM to other LAN devices does not pass through Unraid and cannot be filtered there. That only works in the VM firewall.
6. Then set up the files from "Decoy files" below inside the VM.

## Option B: Docker in its own bridge network

Here the decoy shares the kernel with Unraid. Read the risks above once more.

### 1. Own network and folders

```bash
docker network create --subnet 172.30.0.0/24 honeypot
mkdir -p /mnt/user/appdata/honeypot/{decoy,crowdsec/config,crowdsec/data,logs/cowrie,logs/nginx}
```

Put the appdata folder on a pool or the cache. Cowrie must not have access to other shares.

### 2. Egress filter on the host

Unraid uses `iptables`. Docker maintains the `DOCKER-USER` chain, which is evaluated before Docker's own rules. First check that it exists: `iptables -S DOCKER-USER`.

```bash
SUBNET=172.30.0.0/24
LAPI=192.168.1.10            # adjust

# Order: what you insert first ends up last.
iptables -I DOCKER-USER 1 -s $SUBNET -j DROP
iptables -I DOCKER-USER 1 -s $SUBNET -d $LAPI -p tcp --dport 8080 -j ACCEPT
iptables -I DOCKER-USER 1 -s $SUBNET -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
# The decoy must not reach the Unraid host itself (web UI, SSH, SMB)
iptables -I INPUT 1 -s $SUBNET -j DROP
```

If the LAPI runs on the same Unraid server, open only that one port in `INPUT` (`-d <unraid-ip> -p tcp --dport 8080 -j ACCEPT` before the DROP rule) and nothing else.

**These rules do not survive a reboot.** Put them in a script in the "User Scripts" plugin that runs **at array start** and **before** the decoy containers start (turn off Docker autostart for them, or let the script start them after the rules). On every run the script should first remove its own rules (`iptables -D …`) so they do not stack up, and at the end check and report whether the rules are active. If one is missing, the decoy must not run.

### 3. Decoy files

See "Decoy files", then run `docker compose up -d` in `/mnt/user/appdata/honeypot`. With the Compose Manager plugin you can create the file there as a stack.

Ports on the host (the router translates external 22/23/8080/8888 to these):

| Service | External (router) | Host port (Unraid) | In the container |
|---|---|---|---|
| Cowrie SSH | 22 | 2222 | 2222 |
| Cowrie Telnet | 23 | 2223 | 2223 |
| nginx decoy | 8080 | 18080 | 8080 |
| nginx decoy | 8888 | 18888 | 8888 |

Before opening anything, check with `ss -ltn` that the host ports are free.

## Decoy files

The `docker-compose.yml` is the same for both options. In option A keep the VM ports 22/23/8080/8888 in `ports:`, in option B use the host ports from the table.

```yaml
services:
  cowrie:
    image: cowrie/cowrie:latest
    restart: unless-stopped
    read_only: true
    user: "1000:1000"
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: 512m
    pids_limit: 200
    networks: [honeypot]
    ports:
      - "2222:2222"      # option A: "22:2222"
      - "2223:2223"      # option A: "23:2223"
    volumes:
      - ./logs/cowrie:/cowrie/cowrie-git/var/log/cowrie
    tmpfs:
      - /tmp
      - /cowrie/cowrie-git/var/lib/cowrie/downloads:size=64m,noexec,nosuid
  decoy:
    image: nginx:stable-alpine
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    cap_add: [CHOWN, SETGID, SETUID, NET_BIND_SERVICE]
    security_opt: ["no-new-privileges:true"]
    mem_limit: 128m
    pids_limit: 100
    networks: [honeypot]
    ports:
      - "18080:8080"     # option A: "8080:8080"
      - "18888:8888"     # option A: "8888:8888"
    volumes:
      - ./decoy/nginx.conf:/etc/nginx/nginx.conf:ro
      - ./decoy/html:/usr/share/nginx/html:ro
      - ./logs/nginx:/var/log/nginx
    tmpfs:
      - /var/cache/nginx
      - /var/run
  agent:
    image: crowdsecurity/crowdsec:latest
    restart: unless-stopped
    # No default entrypoint: it would download hub items on start
    entrypoint: ["crowdsec", "-c", "/etc/crowdsec/config.yaml", "-no-api"]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: 512m
    pids_limit: 200
    networks: [honeypot]
    volumes:
      - ./crowdsec/config:/etc/crowdsec
      - ./crowdsec/data:/var/lib/crowdsec/data
      - ./logs/cowrie:/var/log/cowrie:ro
      - ./logs/nginx:/var/log/nginx:ro
networks:
  honeypot:
    external: true     # option B; in option A let Compose create the network
```

Notes:

- **Cowrie** listens on 2222/2223 without root. Image tags and paths can change, check them against the Cowrie docs. Cowrie should log JSON (`cowrie.json`). For safety, downloads are limited to a small tmpfs mounted `noexec` and are lost on restart. If you want to keep malware samples, put them on a separate volume no other device can reach.
- **nginx** serves static fake-login pages only (no PHP, no form handling). In `nginx.conf` use two `server` blocks (8080, 8888), each with its own access log (`access-8080.log`, `access-8888.log`), so the agent can tell them apart.
- **Agent:** It reads the logs only (`:ro`), has no Docker socket and no connection to other shares.

### Set up the agent so it does not download hub items at start

The agent must be able to start with egress blocked. The image's default entrypoint tries to install hub collections at start and ends in a crash loop when egress is blocked. So:

1. **Once, with egress open** (option B: before the DROP rules and without router forwards; option A: firewall not active yet): prepare config and hub items.

   ```bash
   cd /mnt/user/appdata/honeypot
   docker run --rm -v $PWD/crowdsec/config:/etc/crowdsec -v $PWD/crowdsec/data:/var/lib/crowdsec/data \
     -e DISABLE_LOCAL_API=true --entrypoint /bin/sh crowdsecurity/crowdsec:latest \
     -c 'cp -an /staging/etc/crowdsec/. /etc/crowdsec/ 2>/dev/null; cscli hub update && cscli collections install PumbaLP/cowrie crowdsecurity/nginx crowdsecurity/sshd'
   ```

   Paths and the exact command depend on the image version. The goal is that `crowdsec/config` then contains the configuration, parsers and collections.
2. Save `honeypot-lapi.yaml` from the "LAPI" step as `crowdsec/config/local_api_credentials.yaml` and check that `url:` points at the LAPI.
3. In `crowdsec/config/acquis.yaml` add the logs (Cowrie JSON and the two nginx access logs) with the matching `labels.type` (`cowrie`, `nginx`).
4. Create the four scenarios `paddy73/honeypot-{ssh,telnet,http-8080,http-8888}` as files under `crowdsec/config/scenarios/`. They are `trigger` scenarios: they fire on the first matching event. For HTTP you separate the two decoy ports by the access log path (`evt.Meta.datasource_path`), for SSH and Telnet by `evt.Meta.service`. The exact filters depend on the parser; the easiest way is to copy them from an existing Proxmox setup (`/opt/honeypot/crowdsec/config/scenarios/honeypot-*.yaml`) or from the `PumbaLP/cowrie` hub entry.
5. Start with egress blocked (`docker compose up -d`) and check that the agent does not restart (`docker compose logs agent`).
6. **Hub updates** from now on are manual: open egress briefly, run `cscli hub update && cscli hub upgrade`, close egress again and verify. Plan this once a month at most.

## Test the isolation

Do this before you open the router. From the container (option B) or the VM (option A):

```bash
docker exec honeypot-cowrie-1 sh -c 'wget -T 3 -qO- https://example.com || echo blocked'     # must print "blocked"
docker exec honeypot-agent-1 sh -c 'wget -T 3 -qO- http://<LAPI-IP>:8080/health || echo blocked'  # LAPI must answer
docker exec honeypot-agent-1 sh -c 'wget -T 3 -qO- http://<Unraid-IP>/ || echo blocked'      # must print "blocked"
docker exec honeypot-agent-1 sh -c 'ping -c1 -W2 <other-LAN-device> || echo blocked'         # must print "blocked"
```

(Check container names with `docker ps`. Commands missing in an image can be replaced by a second throwaway container in the same network.) Repeat the test after **every Unraid reboot** until you trust the start script.

## Set up the router

Only after the test passed. All entries use TCP, the target is the VM IP (option A) or the Unraid IP (option B):

| External | Target option A (VM) | Target option B (Unraid) |
|---|---|---|
| 22 | VM:22 | Unraid:2222 |
| 23 | VM:23 | Unraid:2223 |
| 8080 | VM:8080 | Unraid:18080 |
| 8888 | VM:8888 | Unraid:18888 |

Check that remote access to the router and Unraid from the WAN is off (no port 22, 80, 443 or 8080 forwarded to Unraid except the entries above).

## Test from outside

With your phone on mobile data (Wi-Fi off), not from the LAN, because LAN addresses are on the allowlist and raise no alert:

```bash
ssh test@<WAN-IP>                      # enter a wrong password
curl -d 'u=a&p=b' http://<WAN-IP>:8080/wp-login.php
```

On the LAPI side run `cscli alerts list` and `cscli decisions list`. Expect an alert `paddy73/honeypot-ssh` or `-http-8080` and the origin "honeypot" in the map. Release the test IP afterwards.

## Operation

- **Updates:** manual and rare. Open egress first, then `docker compose pull && docker compose up -d` and the hub update, then close egress again and repeat the isolation test.
- **Logs:** Cowrie and nginx logs grow. Set up logrotate or a size limit and check the pool with `df -h`.
- **Unraid updates:** After an update or reboot check that the egress rules are active again (`iptables -S DOCKER-USER`, `iptables -S INPUT`) **before** the decoy containers run.
- **Map:** `HONEYPOT_SCENARIOS` defaults to `honeypot`. For `PumbaLP/cowrie` hits set `HONEYPOT_SCENARIOS=honeypot,cowrie`. Ban notifications for honeypot hits only appear with `BAN_NOTIFY_ORIGINS=crowdsec,honeypot`.
- A ban protects your websites at the reverse proxy, not the decoy itself. Every GET on the HTTP decoys counts as a hit.

## Known limits

- Unraid has no firewall outside the host. Isolation is weaker than on Proxmox.
- Without a VLAN the decoy is in the same layer-2 network as your LAN.
- The ban duration for honeypot hits follows the LAPI profile (default 4 hours).
- Banned IPs create no further alerts while the ban lasts.

## Tear down

1. Delete the port forwards on the router.
2. Option B: `docker compose down`, `docker network rm honeypot`, remove the rules in `DOCKER-USER` and `INPUT`, delete the start script and the folder `/mnt/user/appdata/honeypot` (Cowrie downloads contain malware). Option A: delete the VM with its disk and remove the host rule.
3. On the LAPI delete the machine: `cscli machines delete honeypot`.
