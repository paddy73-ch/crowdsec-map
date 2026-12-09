#!/usr/bin/env bash
# Maintainer helper: pull the latest image and recreate the production service on CT 101 via the Proxmox host.
set -euo pipefail

ssh pve "pct exec 101 -- sh -c 'cd /opt/security-stack && docker compose pull crowdsec-map && docker compose up -d --no-deps crowdsec-map'"
