# Changelog

All notable changes to CrowdSec Map are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/) and the project uses
[Semantic Versioning](https://semver.org/). Entries from 0.5.0 on are generated
by release-please from Conventional Commit titles.

## 0.4.0 (2026-12-08)

First tracked release. It summarises everything merged since the Protection view landed (PRs #3 to #30).

### Features

* Whitelists view with allowlist management: add IPs, remove entries, delete decisions from the selected event (#14, #17, #26)
* Settings menu with internal IP filter (#7)
* Home location: `HOME_LAT`/`HOME_LON` override, and Settings > Home location by map click or latitude/longitude (#9, #13)
* Protection view: access-log statistics from Zoraxy and Nginx Proxy Manager, blocked-IP summary by origin, client IPs behind hostnames, sortable headers (#4, #5, #6, #23)
* Sortable column headers in History and Live tables (#3)
* Decisions auto-refresh with a unified refresh button (#4)
* Unraid: Docker socket and `CROWDSEC_CONTAINER` are optional, falling back to the LAPI when Docker is unreachable (#25)
* Apple-style UI basics: press feedback, reduced motion/transparency, `dvh` and safe areas (#29)
* App version in the sidebar now includes the build's commit ID (e.g. `v0.4.0 · a1b2c3d`), and image releases are tagged with semantic versions

### Bug Fixes

* Toolbar layout: no more overlap of interval and refresh, view tabs keep their position, source/interval visible on Live, settings button moved to the sidebar (#8, #10, #16, #18)
* Whitelist cards size to their content and the list scrolls (#19)
* Rebuild `protection_hourly` when the internal column is missing (#11)

### Documentation

* Whitelists view, `CROWDSEC_CONTAINER`, Nginx Proxy Manager, geolocation sources and home location (#21, #24, #30)
* German guides for banning failed Home Assistant logins via CrowdSec (#27, #28)

### Build

* Deploy script and updated GitHub Actions (#12)
