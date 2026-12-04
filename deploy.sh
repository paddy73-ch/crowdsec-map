ssh pve "pct exec 101 -- sh -c 'cd /opt/security-stack && docker compose pull crowdsec-map && docker compose up -d --no-deps crowdsec-map'"
