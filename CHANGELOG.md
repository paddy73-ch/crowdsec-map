# Changelog

All notable changes to CrowdSec Map are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/) and the project uses
[Semantic Versioning](https://semver.org/). Entries from 0.5.0 on are generated
by release-please from Conventional Commit titles.

## [1.33.10](https://github.com/paddy73-ch/crowdsec-map/compare/v1.33.9...v1.33.10) (2027-01-01)


### Bug Fixes

* IPv6 addresses work like IPv4 (IP details, clickable rows, /64 grouping, sorting) ([#407](https://github.com/paddy73-ch/crowdsec-map/issues/407)) ([aa5211e](https://github.com/paddy73-ch/crowdsec-map/commit/aa5211e9693e447a3cb06ae50bf8b5cc2c21c3ab))


### Reverts

* Undo IPv6 support from [#407](https://github.com/paddy73-ch/crowdsec-map/issues/407) (idea belongs to [#356](https://github.com/paddy73-ch/crowdsec-map/issues/356)) ([#409](https://github.com/paddy73-ch/crowdsec-map/issues/409)) ([447566a](https://github.com/paddy73-ch/crowdsec-map/commit/447566aff7edace7c86f82f7f72900836192538a))

## [1.33.9](https://github.com/paddy73-ch/crowdsec-map/compare/v1.33.8...v1.33.9) (2026-12-31)


### Bug Fixes

* choose how many hostnames the Protection view lists, drop the Grafana note ([#403](https://github.com/paddy73-ch/crowdsec-map/issues/403)) ([3fd7aa1](https://github.com/paddy73-ch/crowdsec-map/commit/3fd7aa148113d36c2114b36221ff948712f72d7a))
* show the decision list at hand at once and reload it only when somebody opens the view ([#404](https://github.com/paddy73-ch/crowdsec-map/issues/404)) ([af74f00](https://github.com/paddy73-ch/crowdsec-map/commit/af74f008b439c8b4b702d7a8325475c6f18b51c1))
* write the alert history and the alert list to disk only on read, hourly and at shutdown ([#406](https://github.com/paddy73-ch/crowdsec-map/issues/406)) ([ebe4e24](https://github.com/paddy73-ch/crowdsec-map/commit/ebe4e245c49a947f0a666216a36614c98f8407cc))

## [1.33.8](https://github.com/paddy73-ch/crowdsec-map/compare/v1.33.7...v1.33.8) (2026-12-31)


### Bug Fixes

* keep the alert list in a file so a restart or update does not wait for the full load ([#401](https://github.com/paddy73-ch/crowdsec-map/issues/401)) ([539342c](https://github.com/paddy73-ch/crowdsec-map/commit/539342cd30b8b07a078dbd83d06e866c475605cc))

## [1.33.7](https://github.com/paddy73-ch/crowdsec-map/compare/v1.33.6...v1.33.7) (2026-12-31)


### Bug Fixes

* record the load time of the History, Protection and Decisions views and list the device load times below To do ([#399](https://github.com/paddy73-ch/crowdsec-map/issues/399)) ([a3a3c79](https://github.com/paddy73-ch/crowdsec-map/commit/a3a3c7937e50b0976336ab79142c12072ee1b518))

## [1.33.6](https://github.com/paddy73-ch/crowdsec-map/compare/v1.33.5...v1.33.6) (2026-12-31)


### Bug Fixes

* keep the time range menu fully inside the screen ([#396](https://github.com/paddy73-ch/crowdsec-map/issues/396)) ([543dbf2](https://github.com/paddy73-ch/crowdsec-map/commit/543dbf253c5e7cd68ec476bad3a09c5b2ae6da6d))
* load the alert list in the background so opening the map never waits for it ([#395](https://github.com/paddy73-ch/crowdsec-map/issues/395)) ([40586a8](https://github.com/paddy73-ch/crowdsec-map/commit/40586a89b9d148cc8a051f0dbadf0a844db6851b))
* show the app version with each recorded load time ([#398](https://github.com/paddy73-ch/crowdsec-map/issues/398)) ([9ad9dc5](https://github.com/paddy73-ch/crowdsec-map/commit/9ad9dc53a81aa5af7674b6e3c51eda547c301f16))

## [1.33.5](https://github.com/paddy73-ch/crowdsec-map/compare/v1.33.4...v1.33.5) (2026-12-31)


### Bug Fixes

* the live map no longer waits for the public IP lookup, and the load times show the server steps ([#393](https://github.com/paddy73-ch/crowdsec-map/issues/393)) ([208516a](https://github.com/paddy73-ch/crowdsec-map/commit/208516a1c3546f1e244759912814b79af44cbbcb))

## [1.33.4](https://github.com/paddy73-ch/crowdsec-map/compare/v1.33.3...v1.33.4) (2026-12-31)


### Bug Fixes

* add an hour slider (1 to 48 hours) to the Live time range menu and remember the choice ([#392](https://github.com/paddy73-ch/crowdsec-map/issues/392)) ([d9d6d67](https://github.com/paddy73-ch/crowdsec-map/commit/d9d6d67aac799bbf44ee86afc6dc221f554c374b))
* show the load times of this device in Settings &gt; Diagnostics ([#391](https://github.com/paddy73-ch/crowdsec-map/issues/391)) ([aa4d854](https://github.com/paddy73-ch/crowdsec-map/commit/aa4d854c3866310f8b89159ca784805dde721e27))


### Performance Improvements

* serve the app's own files compressed and cached so the page opens faster on slow connections ([#389](https://github.com/paddy73-ch/crowdsec-map/issues/389)) ([f357cd5](https://github.com/paddy73-ch/crowdsec-map/commit/f357cd556f3e45b4230419dd024a8998cf3e0afc))

## [1.33.3](https://github.com/paddy73-ch/crowdsec-map/compare/v1.33.2...v1.33.3) (2026-12-30)


### Bug Fixes

* mcp backup credential forgery ([#387](https://github.com/paddy73-ch/crowdsec-map/issues/387)) ([4ee5977](https://github.com/paddy73-ch/crowdsec-map/commit/4ee5977ea645eb47a1648bb1532a27a404731371))

## [1.33.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.33.1...v1.33.2) (2026-12-30)


### Bug Fixes

* mark attacker-controlled MCP tool text as untrusted data ([#385](https://github.com/paddy73-ch/crowdsec-map/issues/385)) ([34a4922](https://github.com/paddy73-ch/crowdsec-map/commit/34a4922c26adf19ae0dd558c9058fc82a800a8dd))
* migrate the old {hash, revokedAt} revoked-token record shape ([#384](https://github.com/paddy73-ch/crowdsec-map/issues/384)) ([84289b8](https://github.com/paddy73-ch/crowdsec-map/commit/84289b817dbd7f1f8eaccaee1276dbde59d95266))
* require TLS for SMTP ban and digest notifications ([#381](https://github.com/paddy73-ch/crowdsec-map/issues/381)) ([6784463](https://github.com/paddy73-ch/crowdsec-map/commit/6784463a0afd83003fe1820a43f5eaf3eb79587a))
* sign MCP backup tokens and settings to block forged credentials ([#383](https://github.com/paddy73-ch/crowdsec-map/issues/383)) ([b14a9b5](https://github.com/paddy73-ch/crowdsec-map/commit/b14a9b5d2eb411c16d34abc311bb4a4ecfbe28df))


### Performance Improvements

* show the live map faster by loading CrowdSec's own detections first ([#386](https://github.com/paddy73-ch/crowdsec-map/issues/386)) ([5045e0e](https://github.com/paddy73-ch/crowdsec-map/commit/5045e0e9dad772698bd677d77a3a5c1f0e5c54f0))

## [1.33.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.33.0...v1.33.1) (2026-12-30)


### Bug Fixes

* explain "lists" as subscribed blocklist in the ban reason ([#379](https://github.com/paddy73-ch/crowdsec-map/issues/379)) ([cb7afca](https://github.com/paddy73-ch/crowdsec-map/commit/cb7afcac96ef0217fb88da197ac5d06693a6bac9))
* show the Investigate IP button above the mobile tab bar in the event panel ([#375](https://github.com/paddy73-ch/crowdsec-map/issues/375)) ([96d80de](https://github.com/paddy73-ch/crowdsec-map/commit/96d80dea28a21c546948eda11e36f8ea9123f04d))

## [1.33.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.32.2...v1.33.0) (2026-12-29)


### Features

* set the home location on a zoomable map, with the device position and for all devices ([#373](https://github.com/paddy73-ch/crowdsec-map/issues/373)) ([7de4145](https://github.com/paddy73-ch/crowdsec-map/commit/7de4145e53f5512799cc7aaf23876df779e5d459))

## [1.32.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.32.1...v1.32.2) (2026-12-29)


### Bug Fixes

* show "Waiting…" and a hint while the passkey prompt for "Why was this IP banned?" is open ([#372](https://github.com/paddy73-ch/crowdsec-map/issues/372)) ([a0861b3](https://github.com/paddy73-ch/crowdsec-map/commit/a0861b3af75745a02c16804d03127738a482036f))
* show the reason for IPs banned by a blocklist in "Why was this IP banned?" ([#371](https://github.com/paddy73-ch/crowdsec-map/issues/371)) ([0a776c9](https://github.com/paddy73-ch/crowdsec-map/commit/0a776c91080575655c96da337c25f27789c1e665))
* show the same country in the Honeypot tab as in the other views ([#369](https://github.com/paddy73-ch/crowdsec-map/issues/369)) ([4ab199b](https://github.com/paddy73-ch/crowdsec-map/commit/4ab199b27bb39d3a974558e8fda4d25d43504d4a))

## [1.32.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.32.0...v1.32.1) (2026-12-29)


### Bug Fixes

* report a possible hit when only two paths were answered with 2xx ([#367](https://github.com/paddy73-ch/crowdsec-map/issues/367)) ([0244748](https://github.com/paddy73-ch/crowdsec-map/commit/0244748660dec8037ffb150e3e308390cc050beb))
* treat NPM default-host log as optional default-site log in diagnostics ([#366](https://github.com/paddy73-ch/crowdsec-map/issues/366)) ([024155e](https://github.com/paddy73-ch/crowdsec-map/commit/024155ed373592a50a7b8c7de43585303b083baf))

## [1.32.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.31.2...v1.32.0) (2026-12-29)


### Features

* mark client IPs that claim to be a known crawler but are not in its published ranges ([#365](https://github.com/paddy73-ch/crowdsec-map/issues/365)) ([3a0c7e8](https://github.com/paddy73-ch/crowdsec-map/commit/3a0c7e86284c0a1b962946057febb3b755bc607c))


### Bug Fixes

* Vite dev server listens only on localhost ([#363](https://github.com/paddy73-ch/crowdsec-map/issues/363)) ([5499f6e](https://github.com/paddy73-ch/crowdsec-map/commit/5499f6ee6be9749901101c4e9fb372ebc43591dd))

## [1.31.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.31.1...v1.31.2) (2026-12-28)


### Bug Fixes

* explain Pangolin and SWAG logs and warn when the Traefik log has no host names ([#361](https://github.com/paddy73-ch/crowdsec-map/issues/361)) ([6ea9a26](https://github.com/paddy73-ch/crowdsec-map/commit/6ea9a26d355f0bd98b7f2681865a12d1eba22d13))

## [1.31.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.31.0...v1.31.1) (2026-12-26)


### Bug Fixes

* fewer false alarms for Nginx Proxy Manager log folders and a clear fix for two real folders ([#358](https://github.com/paddy73-ch/crowdsec-map/issues/358)) ([90c522b](https://github.com/paddy73-ch/crowdsec-map/commit/90c522b910b37e02081a512cf3783513efb1fa5a))

## [1.31.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.30.6...v1.31.0) (2026-12-26)


### Features

* report Nginx Proxy Manager and Zoraxy hosts that never logged in Diagnostics ([#352](https://github.com/paddy73-ch/crowdsec-map/issues/352)) ([1a21a6f](https://github.com/paddy73-ch/crowdsec-map/commit/1a21a6f560e7960deda21b1aacd47e3808eb8447))


### Bug Fixes

* find the Nginx Proxy Manager log folders of the jlesage image and hint at a second log folder ([#351](https://github.com/paddy73-ch/crowdsec-map/issues/351)) ([d91901d](https://github.com/paddy73-ch/crowdsec-map/commit/d91901d2340d2e10d0ea34825c265515cf0a4b44))
* hide more secrets in shown log lines (OAuth codes, share links, n8n webhooks, encoded URLs) ([#348](https://github.com/paddy73-ch/crowdsec-map/issues/348)) ([956c9eb](https://github.com/paddy73-ch/crowdsec-map/commit/956c9eb1bea9f6454aefbfcef54788fa983a0060))
* read both Nginx Proxy Manager log folders (log and logs) ([#349](https://github.com/paddy73-ch/crowdsec-map/issues/349)) ([41c7bcb](https://github.com/paddy73-ch/crowdsec-map/commit/41c7bcb6167ef5337f229887dcf8d6f4f533c58f))
* stop false "possibly successful" alarms for apps that answer every path with 200 ([#347](https://github.com/paddy73-ch/crowdsec-map/issues/347)) ([002c2a1](https://github.com/paddy73-ch/crowdsec-map/commit/002c2a140590633ba9f2540aceea7f0869d33683))

## [1.30.6](https://github.com/paddy73-ch/crowdsec-map/compare/v1.30.5...v1.30.6) (2026-12-25)


### Bug Fixes

* update spinner keeps turning when the phone removes animations ([#345](https://github.com/paddy73-ch/crowdsec-map/issues/345)) ([9d82897](https://github.com/paddy73-ch/crowdsec-map/commit/9d828975f4afe1882f143fddb6003b5add881319))

## [1.30.5](https://github.com/paddy73-ch/crowdsec-map/compare/v1.30.4...v1.30.5) (2026-12-25)


### Bug Fixes

* keep the update spinner after a page reload ([#343](https://github.com/paddy73-ch/crowdsec-map/issues/343)) ([1f54adc](https://github.com/paddy73-ch/crowdsec-map/commit/1f54adc6336d52c0c6476ba991fb072344e34023))
* show a newer release within the hour, also on an open page ([#341](https://github.com/paddy73-ch/crowdsec-map/issues/341)) ([3ce6d55](https://github.com/paddy73-ch/crowdsec-map/commit/3ce6d550923bd1157aeb9a65f37b55cc482d4ca1))

## [1.30.4](https://github.com/paddy73-ch/crowdsec-map/compare/v1.30.3...v1.30.4) (2026-12-25)


### Bug Fixes

* export the honeypot sessions as JSON ([#339](https://github.com/paddy73-ch/crowdsec-map/issues/339)) ([3c12646](https://github.com/paddy73-ch/crowdsec-map/commit/3c12646183785a3818462306a45383092162a3a0))
* pass PROXY_SILENT_IGNORE to the container in Compose and the Unraid template ([#338](https://github.com/paddy73-ch/crowdsec-map/issues/338)) ([8e2b334](https://github.com/paddy73-ch/crowdsec-map/commit/8e2b334f474e717506523cd4ad17ebae35cead55))

## [1.30.3](https://github.com/paddy73-ch/crowdsec-map/compare/v1.30.2...v1.30.3) (2026-12-25)


### Bug Fixes

* Diagnostics shows problems first as a to-do and folds the rest into groups ([#336](https://github.com/paddy73-ch/crowdsec-map/issues/336)) ([c2df705](https://github.com/paddy73-ch/crowdsec-map/commit/c2df705d9c84af05fbcfb8593fedabe3e8933769))
* proxy host check can skip hosts you list (PROXY_SILENT_IGNORE) ([#335](https://github.com/paddy73-ch/crowdsec-map/issues/335)) ([7ef6cf3](https://github.com/paddy73-ch/crowdsec-map/commit/7ef6cf31326ea0044e4c14f17b0c8f0f8939b63f))
* setup steps work without sudo and for own Compose files ([#334](https://github.com/paddy73-ch/crowdsec-map/issues/334)) ([a433459](https://github.com/paddy73-ch/crowdsec-map/commit/a433459ab090ba3d9f690f4be012c831973fa8ac))

## [1.30.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.30.1...v1.30.2) (2026-12-25)


### Bug Fixes

* hide the sidebar button on desktop ([#332](https://github.com/paddy73-ch/crowdsec-map/issues/332)) ([6a4a92f](https://github.com/paddy73-ch/crowdsec-map/commit/6a4a92ffddc7fbc8c38b78bfec084b5ac3514910))

## [1.30.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.30.0...v1.30.1) (2026-12-25)


### Bug Fixes

* Show a spinner instead of the update arrow while the update runs ([#330](https://github.com/paddy73-ch/crowdsec-map/issues/330)) ([bc1175f](https://github.com/paddy73-ch/crowdsec-map/commit/bc1175fcb1b4148e1f6ae500f87daeb367041821))
* show missing setup steps with copy-ready commands in Diagnostics ([#329](https://github.com/paddy73-ch/crowdsec-map/issues/329)) ([ad80291](https://github.com/paddy73-ch/crowdsec-map/commit/ad80291f264caaf4e5a2b0091ef00c0e3273f6b8))

## [1.30.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.29.3...v1.30.0) (2026-12-25)


### Features

* setup script offers login, action buttons and time zone ([#324](https://github.com/paddy73-ch/crowdsec-map/issues/324)) ([cae3b40](https://github.com/paddy73-ch/crowdsec-map/commit/cae3b40e201923dde691a07e806f58bea1007342))
* setup script sets the Protection view log paths ([#326](https://github.com/paddy73-ch/crowdsec-map/issues/326)) ([ac93b5f](https://github.com/paddy73-ch/crowdsec-map/commit/ac93b5f5b8d20f0ebf8b2fda6c5681b4c63c2fa6))
* setup script sets up ban messages ([#327](https://github.com/paddy73-ch/crowdsec-map/issues/327)) ([8109a6e](https://github.com/paddy73-ch/crowdsec-map/commit/8109a6ec10ef787d91025689f78771fbdb0c984c))
* Unraid script sets up login, action buttons, ban messages and time zone ([#328](https://github.com/paddy73-ch/crowdsec-map/issues/328)) ([73288f1](https://github.com/paddy73-ch/crowdsec-map/commit/73288f1b8fe0bddfc057495f2b18158a9e51fdac))

## [1.29.3](https://github.com/paddy73-ch/crowdsec-map/compare/v1.29.2...v1.29.3) (2026-12-24)


### Bug Fixes

* Leave downloaded blocklist and community bans out of the active bans again ([#323](https://github.com/paddy73-ch/crowdsec-map/issues/323)) ([fae8850](https://github.com/paddy73-ch/crowdsec-map/commit/fae8850d7d223891bec08cdf517f7ccb0fab769a))
* List the bouncers with an info icon at the bottom ([#320](https://github.com/paddy73-ch/crowdsec-map/issues/320)) ([386855c](https://github.com/paddy73-ch/crowdsec-map/commit/386855c5c86a2244cae0d4b9a1300dc16a6a2131))
* Load only new CrowdSec alerts after the first full load to cut CPU spikes ([#322](https://github.com/paddy73-ch/crowdsec-map/issues/322)) ([f6f24f5](https://github.com/paddy73-ch/crowdsec-map/commit/f6f24f56b45659b40ae5a74a56e0cdee821da370))

## [1.29.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.29.1...v1.29.2) (2026-12-24)


### Bug Fixes

* Hide old crowdsec-map bouncer entries and always show the own entry as on demand ([#315](https://github.com/paddy73-ch/crowdsec-map/issues/315)) ([8d90bc2](https://github.com/paddy73-ch/crowdsec-map/commit/8d90bc20ee91fccf16f3e754047de201fc15d102))
* Read active bans from the LAPI instead of cscli to avoid CrowdSec CPU spikes ([#317](https://github.com/paddy73-ch/crowdsec-map/issues/317)) ([1f40ff1](https://github.com/paddy73-ch/crowdsec-map/commit/1f40ff151f4362fb479b01668ec4395d9b2823b7))
* Remove the map's own old bouncer entries itself after an IP change ([#319](https://github.com/paddy73-ch/crowdsec-map/issues/319)) ([7b34356](https://github.com/paddy73-ch/crowdsec-map/commit/7b343564fe2a2275f7a6abbe6dd71e1fed446e6c))

## [1.29.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.29.0...v1.29.1) (2026-12-24)


### Bug Fixes

* Read the active bans only once per cache interval to cut CrowdSec CPU spikes ([#312](https://github.com/paddy73-ch/crowdsec-map/issues/312)) ([22ddfef](https://github.com/paddy73-ch/crowdsec-map/commit/22ddfeffb8c9436a983183bacb731d9e950b7452))
* Show the map's own and AppSec bouncer keys as a green dot with an info icon ([#311](https://github.com/paddy73-ch/crowdsec-map/issues/311)) ([d75faba](https://github.com/paddy73-ch/crowdsec-map/commit/d75faba7ffc3e05a1a1225b050ebf58f2193616a))

## [1.29.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.28.0...v1.29.0) (2026-12-23)


### Features

* ban attack waves through MCP and ship default shortcuts ([#308](https://github.com/paddy73-ch/crowdsec-map/issues/308)) ([c7583e0](https://github.com/paddy73-ch/crowdsec-map/commit/c7583e0d594579e89e217e8827cb1baf03876783))

## [1.28.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.27.0...v1.28.0) (2026-12-23)


### Features

* define your own shortcuts for AI access (MCP prompts) ([#306](https://github.com/paddy73-ch/crowdsec-map/issues/306)) ([0fa0959](https://github.com/paddy73-ch/crowdsec-map/commit/0fa0959c2f4b574f1119e1862866204749b65ec2))
* send a weekly report with attacks, bans and new providers ([#305](https://github.com/paddy73-ch/crowdsec-map/issues/305)) ([bbc180b](https://github.com/paddy73-ch/crowdsec-map/commit/bbc180bf03cdd4c68c8b060f1148453643fbb52d))


### Bug Fixes

* ban the IPs of an attack wave with one button in History &gt; Waves ([#304](https://github.com/paddy73-ch/crowdsec-map/issues/304)) ([060bad1](https://github.com/paddy73-ch/crowdsec-map/commit/060bad1f8ada33001b622acd97b41b269cf7bc15))

## [1.27.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.26.0...v1.27.0) (2026-12-23)


### Features

* add Home Assistant sensors through MQTT Discovery ([#301](https://github.com/paddy73-ch/crowdsec-map/issues/301)) ([ebf24d5](https://github.com/paddy73-ch/crowdsec-map/commit/ebf24d502cb4587f193cb249326438b1ab144e12))
* mark own devices and warn before banning them ([#302](https://github.com/paddy73-ch/crowdsec-map/issues/302)) ([f338c31](https://github.com/paddy73-ch/crowdsec-map/commit/f338c3159d3f23395091875b67779aeb8b312744))
* summarise attack waves of one provider in the History view ([#299](https://github.com/paddy73-ch/crowdsec-map/issues/299)) ([d2fc4d5](https://github.com/paddy73-ch/crowdsec-map/commit/d2fc4d58b9132d71006b7e278d40699a4a2a43a8))


### Bug Fixes

* don't flag catch-all start page answers as possibly successful ([#296](https://github.com/paddy73-ch/crowdsec-map/issues/296)) ([59e69d8](https://github.com/paddy73-ch/crowdsec-map/commit/59e69d80ce56ccd3e81163e70a0993f7907e7499))
* get_stats names its period, takes days and counts manual bans and tests separately ([#297](https://github.com/paddy73-ch/crowdsec-map/issues/297)) ([986e62b](https://github.com/paddy73-ch/crowdsec-map/commit/986e62b3c4db964146aac42ca18545b422f2cc6e))
* ping an external monitor (HEARTBEAT_URL) so a total server outage is noticed ([#295](https://github.com/paddy73-ch/crowdsec-map/issues/295)) ([a945ed1](https://github.com/paddy73-ch/crowdsec-map/commit/a945ed126d03cf3cbd6191560706678ffa0f2224))
* show the requests behind a ban in the IP window, with a hint when an app banned the address itself ([#300](https://github.com/paddy73-ch/crowdsec-map/issues/300)) ([732dfb0](https://github.com/paddy73-ch/crowdsec-map/commit/732dfb0fcae30d3da86a9e46b6779c475d3c5f6d))
* warn in Diagnostics when a proxy host stops delivering log lines ([#298](https://github.com/paddy73-ch/crowdsec-map/issues/298)) ([08564f9](https://github.com/paddy73-ch/crowdsec-map/commit/08564f9e224503eada5e15e82067be1167b0b5fd))

## [1.26.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.25.5...v1.26.0) (2026-12-23)


### Features

* allow a whole network temporarily in the Whitelists view ([#293](https://github.com/paddy73-ch/crowdsec-map/issues/293)) ([00ebaf7](https://github.com/paddy73-ch/crowdsec-map/commit/00ebaf7ccc376ab851b8ea4f534b16878ba65b23))


### Bug Fixes

* record alert history even when the map is not open ([#291](https://github.com/paddy73-ch/crowdsec-map/issues/291)) ([e12fa0a](https://github.com/paddy73-ch/crowdsec-map/commit/e12fa0a4b299e3159692a801ba5dfc49974b3f2d))
* unban or allow for 1 hour from the IP window opened by a ban message ([#292](https://github.com/paddy73-ch/crowdsec-map/issues/292)) ([3bc0543](https://github.com/paddy73-ch/crowdsec-map/commit/3bc05433e380d9ce91b65e07f66566c58ecebdb8))

## [1.25.5](https://github.com/paddy73-ch/crowdsec-map/compare/v1.25.4...v1.25.5) (2026-12-23)


### Bug Fixes

* show the sidebar on phones as a drawer ([#288](https://github.com/paddy73-ch/crowdsec-map/issues/288)) ([04c08f7](https://github.com/paddy73-ch/crowdsec-map/commit/04c08f765dba5b28ced86f0a24581db93b023624))

## [1.25.4](https://github.com/paddy73-ch/crowdsec-map/compare/v1.25.3...v1.25.4) (2026-12-23)


### Bug Fixes

* count a provider once when it has several names, grouped by AS number ([#284](https://github.com/paddy73-ch/crowdsec-map/issues/284)) ([7e5d5a8](https://github.com/paddy73-ch/crowdsec-map/commit/7e5d5a80ea8f5a25a200f5e74c1d982e37a5e1bd))
* Keep wrong-password lock, logs and exports behind the login ([#282](https://github.com/paddy73-ch/crowdsec-map/issues/282)) ([ff17d94](https://github.com/paddy73-ch/crowdsec-map/commit/ff17d94aa59a5a169b49814cfe606348c15361c3))
* open the banned IP when tapping the link in a ban message ([#283](https://github.com/paddy73-ch/crowdsec-map/issues/283)) ([c3572e1](https://github.com/paddy73-ch/crowdsec-map/commit/c3572e1109f1f6505205fff3a7ea48bac04268c2))
* publish the latest image only with a release ([#285](https://github.com/paddy73-ch/crowdsec-map/issues/285)) ([8f8423a](https://github.com/paddy73-ch/crowdsec-map/commit/8f8423ad6ee6da2f28db61e26e1524b9b48e7ef8))
* stop version and data source overlapping and show the Columns button on phones ([#286](https://github.com/paddy73-ch/crowdsec-map/issues/286)) ([0b24b70](https://github.com/paddy73-ch/crowdsec-map/commit/0b24b70d4148e115124f8a52c664e6f817b47ebc))

## [1.25.3](https://github.com/paddy73-ch/crowdsec-map/compare/v1.25.2...v1.25.3) (2026-12-23)


### Bug Fixes

* Read the AppSec status from the correct cscli metrics key ([#280](https://github.com/paddy73-ch/crowdsec-map/issues/280)) ([88f4a8b](https://github.com/paddy73-ch/crowdsec-map/commit/88f4a8be1a20216d587a3e45ff12af64265bc6c1))

## [1.25.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.25.1...v1.25.2) (2026-12-23)


### Bug Fixes

* Show AppSec-only bouncer keys as an info icon with a status dot ([#279](https://github.com/paddy73-ch/crowdsec-map/issues/279)) ([237159c](https://github.com/paddy73-ch/crowdsec-map/commit/237159c6de0acb7358ffb21a555c6c1cceb5947b))
* show the running version on the app's own bouncer entry after an update ([#277](https://github.com/paddy73-ch/crowdsec-map/issues/277)) ([7a777df](https://github.com/paddy73-ch/crowdsec-map/commit/7a777df25c67a7202b402d7434f5c9abdd99e7e6))

## [1.25.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.25.0...v1.25.1) (2026-12-23)


### Bug Fixes

* Do not warn about AppSec-only bouncer keys that never pull decisions ([#274](https://github.com/paddy73-ch/crowdsec-map/issues/274)) ([911232d](https://github.com/paddy73-ch/crowdsec-map/commit/911232dfa322fc558973e3d1597be446f7a59bb8))

## [1.25.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.24.3...v1.25.0) (2026-12-23)


### Features

* Ban a whole network, with suggestions for networks with many attackers ([#271](https://github.com/paddy73-ch/crowdsec-map/issues/271)) ([57d6161](https://github.com/paddy73-ch/crowdsec-map/commit/57d6161e6ee4a845325b3296f50c57af0a3dc7fd))
* Diagnostics shows scenarios in simulation mode and lets admins change them ([#272](https://github.com/paddy73-ch/crowdsec-map/issues/272)) ([4eb8441](https://github.com/paddy73-ch/crowdsec-map/commit/4eb84411a301a1f12149dc0ae12f78a876ad3a55))
* Protection view reads Traefik and Caddy logs, docs for proxy support ([#273](https://github.com/paddy73-ch/crowdsec-map/issues/273)) ([67420bf](https://github.com/paddy73-ch/crowdsec-map/commit/67420bf444b396431844e84c3496883047957017))


### Bug Fixes

* Diagnostics explains why crowdsec-map itself is not in the pulling bouncer count ([#263](https://github.com/paddy73-ch/crowdsec-map/issues/263)) ([3ac2743](https://github.com/paddy73-ch/crowdsec-map/commit/3ac27430c88aa661e42edadf02198b4233fa710c))
* Diagnostics runs automatically when the tab opens and shows the last run time ([#265](https://github.com/paddy73-ch/crowdsec-map/issues/265)) ([4789a19](https://github.com/paddy73-ch/crowdsec-map/commit/4789a198737abd4f776e1cec241e7934ddecb1d4))
* Diagnostics shows what each bouncer blocked and from which origin ([#268](https://github.com/paddy73-ch/crowdsec-map/issues/268)) ([eb717f9](https://github.com/paddy73-ch/crowdsec-map/commit/eb717f954d7baa7a29bfee7f7d540feb066abcb1))
* Diagnostics shows which CrowdSec hub items have updates ([#267](https://github.com/paddy73-ch/crowdsec-map/issues/267)) ([13404ea](https://github.com/paddy73-ch/crowdsec-map/commit/13404ead53627561fdc5819a81f7cb601e6b7725))
* read NPMplus access logs in the Protection view and IP investigation ([#270](https://github.com/paddy73-ch/crowdsec-map/issues/270)) ([ca781fe](https://github.com/paddy73-ch/crowdsec-map/commit/ca781fe8b494b4577cf97dc6ca3ef2c1e53d2d4a))
* show the log sources CrowdSec reads in Diagnostics ([#264](https://github.com/paddy73-ch/crowdsec-map/issues/264)) ([f3098ae](https://github.com/paddy73-ch/crowdsec-map/commit/f3098ae0c5157b0483e29e4e342dbe5a8def6ab7))

## [1.24.3](https://github.com/paddy73-ch/crowdsec-map/compare/v1.24.2...v1.24.3) (2026-12-23)


### Bug Fixes

* reduce CrowdSec load from repeated alert queries and stop ban-state save errors ([#260](https://github.com/paddy73-ch/crowdsec-map/issues/260)) ([26a7d06](https://github.com/paddy73-ch/crowdsec-map/commit/26a7d06de5ab1b5be495ce99e809d8b4946f12c6))

## [1.24.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.24.1...v1.24.2) (2026-12-22)


### Bug Fixes

* tell which sign-in method and OAuth client to choose when adding the Claude connector ([#253](https://github.com/paddy73-ch/crowdsec-map/issues/253)) ([4bc1ff8](https://github.com/paddy73-ch/crowdsec-map/commit/4bc1ff8d82a8e08d3f0aa8af8d675d6c782becef))

## [1.24.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.24.0...v1.24.1) (2026-12-22)


### Bug Fixes

* AI access starts with tokens, an editable app address and a guided setup for connector and token ([#251](https://github.com/paddy73-ch/crowdsec-map/issues/251)) ([7691d51](https://github.com/paddy73-ch/crowdsec-map/commit/7691d514b5fa6897441bbfab8117f4279728c619))

## [1.24.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.23.0...v1.24.0) (2026-12-22)


### Features

* add optional two-factor sign-in (TOTP) with recovery codes ([#249](https://github.com/paddy73-ch/crowdsec-map/issues/249)) ([2981405](https://github.com/paddy73-ch/crowdsec-map/commit/2981405428c6000d43a6efc7cb45720b7c8f7639))
* add users with viewer, operator and admin roles ([#247](https://github.com/paddy73-ch/crowdsec-map/issues/247)) ([032b5dc](https://github.com/paddy73-ch/crowdsec-map/commit/032b5dc2f03941bee9c7b7bcbba6abc5427cbf5a))
* sign in through an OpenID Connect provider (single sign-on) ([#250](https://github.com/paddy73-ch/crowdsec-map/issues/250)) ([06af605](https://github.com/paddy73-ch/crowdsec-map/commit/06af605bcb52eba418ebabba8a62911f8adfad74))

## [1.23.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.22.2...v1.23.0) (2026-12-22)


### Features

* add German interface language ([#246](https://github.com/paddy73-ch/crowdsec-map/issues/246)) ([806be0b](https://github.com/paddy73-ch/crowdsec-map/commit/806be0bcabea52c094b365f2e799966eff8b42d1))


### Bug Fixes

* explain "On demand" bouncers with a tooltip that links to Diagnostics ([#243](https://github.com/paddy73-ch/crowdsec-map/issues/243)) ([51f8fd6](https://github.com/paddy73-ch/crowdsec-map/commit/51f8fd674471798a14ad05488248b52e25c9e5ec))
* style the sidebar bouncer list between 621 and 900 px ([#244](https://github.com/paddy73-ch/crowdsec-map/issues/244)) ([b50e849](https://github.com/paddy73-ch/crowdsec-map/commit/b50e84911cc8b0f2331b3cc4f9b4755849740ee0))

## [1.22.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.22.1...v1.22.2) (2026-12-22)


### Bug Fixes

* show honeypot settings in the third column and list ASN lookup and AI access before ban notifications in Diagnostics ([#241](https://github.com/paddy73-ch/crowdsec-map/issues/241)) ([1c06bb3](https://github.com/paddy73-ch/crowdsec-map/commit/1c06bb3e3e486292c0cb2d1fcc85f4512f688d2f))

## [1.22.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.22.0...v1.22.1) (2026-12-22)


### Bug Fixes

* add switches for read functions and settings groups of AI access and show Settings in wide columns ([#240](https://github.com/paddy73-ch/crowdsec-map/issues/240)) ([818f365](https://github.com/paddy73-ch/crowdsec-map/commit/818f3659404255c953a4c72036813b6b783c46d9))
* remove old crowdsec-map bouncer entries from Diagnostics after confirmation ([#238](https://github.com/paddy73-ch/crowdsec-map/issues/238)) ([3752061](https://github.com/paddy73-ch/crowdsec-map/commit/3752061374cc1ed27604437b31b14c21489dc2af))

## [1.22.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.21.3...v1.22.0) (2026-12-22)


### Features

* ban an IP by hand from the Decisions view ([#233](https://github.com/paddy73-ch/crowdsec-map/issues/233)) ([3ecfe51](https://github.com/paddy73-ch/crowdsec-map/commit/3ecfe51abf28117b563ac5f1ee92b3d3fb531833))
* save Decisions searches and export decisions and alerts as JSON ([#236](https://github.com/paddy73-ch/crowdsec-map/issues/236)) ([1996f00](https://github.com/paddy73-ch/crowdsec-map/commit/1996f00f48bb030c89c2ab5138d3d63d9a747ad6))
* send a message when CrowdSec or a bouncer stops working ([#234](https://github.com/paddy73-ch/crowdsec-map/issues/234)) ([833c929](https://github.com/paddy73-ch/crowdsec-map/commit/833c92930e898d84fb443fe9c8e2fe8bcbc2533d))
* send messages to ntfy, Apprise, MQTT and email as well ([#237](https://github.com/paddy73-ch/crowdsec-map/issues/237)) ([78023e6](https://github.com/paddy73-ch/crowdsec-map/commit/78023e62c26c5a2b488d9031e7dbd9dd1d9e3713))

## [1.21.3](https://github.com/paddy73-ch/crowdsec-map/compare/v1.21.2...v1.21.3) (2026-12-22)


### Bug Fixes

* repair the Honeypot layout and fill Protection and Active Bans in the demo ([#230](https://github.com/paddy73-ch/crowdsec-map/issues/230)) ([4afe9cd](https://github.com/paddy73-ch/crowdsec-map/commit/4afe9cdd94264f6bbf2a1c8d422c7d1dc26731c0))

## [1.21.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.21.1...v1.21.2) (2026-12-22)


### Bug Fixes

* fill the public demo with sample data for honeypot, bouncers, trends, diagnostics and AI access ([#229](https://github.com/paddy73-ch/crowdsec-map/issues/229)) ([baee575](https://github.com/paddy73-ch/crowdsec-map/commit/baee575ea909e8fb7ed7a70f64a21f006724c766))
* let demo visitors try deleting decisions and the allowlist as a simulation ([#227](https://github.com/paddy73-ch/crowdsec-map/issues/227)) ([b08f11d](https://github.com/paddy73-ch/crowdsec-map/commit/b08f11d2e7c6fdcfb2149ba8c9327b53a31190ef))

## [1.21.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.21.0...v1.21.1) (2026-12-22)


### Bug Fixes

* ask to save unsaved settings before leaving a tab ([#219](https://github.com/paddy73-ch/crowdsec-map/issues/219)) ([a842de1](https://github.com/paddy73-ch/crowdsec-map/commit/a842de1847449379ce661fb91cc8633936dcde8f))

## [1.21.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.20.5...v1.21.0) (2026-12-22)


### Features

* accept * as wildcard in the ban notification scenario lists ([#212](https://github.com/paddy73-ch/crowdsec-map/issues/212)) ([c4c40b2](https://github.com/paddy73-ch/crowdsec-map/commit/c4c40b2859b629dca90517d9003a3734be2464ca))
* change more server settings in the app and send a test notification ([#216](https://github.com/paddy73-ch/crowdsec-map/issues/216)) ([f9e2275](https://github.com/paddy73-ch/crowdsec-map/commit/f9e227554bcb4b1b1d80985797aa92f8e3b86ecd))
* change notification settings and silence scenarios in Settings &gt; Notifications ([#215](https://github.com/paddy73-ch/crowdsec-map/issues/215)) ([8f36b48](https://github.com/paddy73-ch/crowdsec-map/commit/8f36b484b5f49252d54def325a560b6a606f0650))
* let an AI change selected settings through MCP with its own switch ([#209](https://github.com/paddy73-ch/crowdsec-map/issues/209)) ([397c0f5](https://github.com/paddy73-ch/crowdsec-map/commit/397c0f59bd3e335ed3f1294a1ecffe510044f5b1))
* report and mark alerts whose requests were answered with 2xx ([#213](https://github.com/paddy73-ch/crowdsec-map/issues/213)) ([dcaf775](https://github.com/paddy73-ch/crowdsec-map/commit/dcaf7751e05033de0a59d0f248b3962c873a856b))
* send an optional daily summary of all alerts per scenario ([#214](https://github.com/paddy73-ch/crowdsec-map/issues/214)) ([359286a](https://github.com/paddy73-ch/crowdsec-map/commit/359286afc69892b1f8741312e43d166fc020e4c1))
* show the HTTP requests behind each alert in MCP and filter by host, path and status ([#211](https://github.com/paddy73-ch/crowdsec-map/issues/211)) ([689916f](https://github.com/paddy73-ch/crowdsec-map/commit/689916f5a30964e33c457e0f129330fe31d92f5d))
* take env settings over into the app and correct partial scenario names by themselves ([#217](https://github.com/paddy73-ch/crowdsec-map/issues/217)) ([058273a](https://github.com/paddy73-ch/crowdsec-map/commit/058273a9b37987fb4115f1ac080e4d3c9a4450ff))


### Bug Fixes

* fit the Live filters and all view tabs on phones ([#218](https://github.com/paddy73-ch/crowdsec-map/issues/218)) ([ad37d0c](https://github.com/paddy73-ch/crowdsec-map/commit/ad37d0cb0976ae5be6cdd09a03b61b4332efa798))

## [1.20.5](https://github.com/paddy73-ch/crowdsec-map/compare/v1.20.4...v1.20.5) (2026-12-22)


### Bug Fixes

* add List only to the Live honeypot filter ([#207](https://github.com/paddy73-ch/crowdsec-map/issues/207)) ([55c22b0](https://github.com/paddy73-ch/crowdsec-map/commit/55c22b0b0c702ffa694a07860944810530b95e39))

## [1.20.4](https://github.com/paddy73-ch/crowdsec-map/compare/v1.20.3...v1.20.4) (2026-12-22)


### Bug Fixes

* adjust apple touch icon transparency ([#204](https://github.com/paddy73-ch/crowdsec-map/issues/204)) ([3a86ea0](https://github.com/paddy73-ch/crowdsec-map/commit/3a86ea0816e54475044de47d52817178213d298b))

## [1.20.3](https://github.com/paddy73-ch/crowdsec-map/compare/v1.20.2...v1.20.3) (2026-12-22)


### Bug Fixes

* adjust favicon transparency ([#203](https://github.com/paddy73-ch/crowdsec-map/issues/203)) ([08ca293](https://github.com/paddy73-ch/crowdsec-map/commit/08ca29372776698465b3201419ff1083cf0ecaea))
* choose where honeypot hits show on Live and colour them purple ([#201](https://github.com/paddy73-ch/crowdsec-map/issues/201)) ([249f38d](https://github.com/paddy73-ch/crowdsec-map/commit/249f38d86015addd74522371fbf8de97d87a608a))

## [1.20.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.20.1...v1.20.2) (2026-12-22)


### Bug Fixes

* adjust PWA icon transparency ([#198](https://github.com/paddy73-ch/crowdsec-map/issues/198)) ([f90188a](https://github.com/paddy73-ch/crowdsec-map/commit/f90188a8bb96be695bfaaab2255f1668b727ee27))
* report old map bouncer entries that CrowdSec refuses to delete ([#200](https://github.com/paddy73-ch/crowdsec-map/issues/200)) ([691a12d](https://github.com/paddy73-ch/crowdsec-map/commit/691a12df670929efad56d4f0df7eb1725c4c8db5))

## [1.20.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.20.0...v1.20.1) (2026-12-22)


### Bug Fixes

* read dated Cowrie log rotations in the Honeypot tab ([#196](https://github.com/paddy73-ch/crowdsec-map/issues/196)) ([9c6d7cd](https://github.com/paddy73-ch/crowdsec-map/commit/9c6d7cdbdd32ff3c650d887b32fa30d0ad5cd9d1))

## [1.20.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.19.0...v1.20.0) (2026-12-21)


### Features

* show honeypot attacker passwords, commands and sessions in a Honeypot tab ([#194](https://github.com/paddy73-ch/crowdsec-map/issues/194)) ([128025a](https://github.com/paddy73-ch/crowdsec-map/commit/128025aac726998aa084a2a8eaaf315e7baac8dd))
* warn in Diagnostics when the honeypot agent stops reporting ([#193](https://github.com/paddy73-ch/crowdsec-map/issues/193)) ([3126bd3](https://github.com/paddy73-ch/crowdsec-map/commit/3126bd3d0fd4036fedd1924eb22c8a9bb20d3a1e))

## [1.19.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.18.1...v1.19.0) (2026-12-21)


### Features

* let tables show, hide and reorder columns ([#189](https://github.com/paddy73-ch/crowdsec-map/issues/189)) ([b45e87d](https://github.com/paddy73-ch/crowdsec-map/commit/b45e87d3891c2eae15c68f2323cf2a398f959c45))
* show honeypot hits as their own origin ([#191](https://github.com/paddy73-ch/crowdsec-map/issues/191)) ([a6e316b](https://github.com/paddy73-ch/crowdsec-map/commit/a6e316b5b9a60a5da6eddd23b0efee02a41aadf0))

## [1.18.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.18.0...v1.18.1) (2026-12-21)


### Bug Fixes

* show a new release as pending until its container image is available ([#186](https://github.com/paddy73-ch/crowdsec-map/issues/186)) ([31210ed](https://github.com/paddy73-ch/crowdsec-map/commit/31210ed8f92a249f686d03c49d68db9be77c4a60))

## [1.18.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.17.0...v1.18.0) (2026-12-21)


### Features

* show in diagnostics whether MCP clients use a .json token or a connector ([#184](https://github.com/paddy73-ch/crowdsec-map/issues/184)) ([e1cd919](https://github.com/paddy73-ch/crowdsec-map/commit/e1cd9196c5ee48b0b697458aa2633a7911ef910c))

## [1.17.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.16.0...v1.17.0) (2026-12-21)


### Features

* add BAN_NOTIFY_EXCLUDED_SCENARIOS to report all bans except chosen scenarios ([#182](https://github.com/paddy73-ch/crowdsec-map/issues/182)) ([ab21190](https://github.com/paddy73-ch/crowdsec-map/commit/ab211904d498337f0ccfa1634f3c3121147e74ca))


### Bug Fixes

* Settings dialog no longer overflows sideways on phones (Backup, Diagnostics) ([#179](https://github.com/paddy73-ch/crowdsec-map/issues/179)) ([5444ada](https://github.com/paddy73-ch/crowdsec-map/commit/5444ada7ff9e78d3639a1464dcd68171f0e61881))

## [1.16.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.15.0...v1.16.0) (2026-12-21)


### Features

* add OAuth so the Claude app on phone and web can connect to MCP ([#178](https://github.com/paddy73-ch/crowdsec-map/issues/178)) ([8ea1a74](https://github.com/paddy73-ch/crowdsec-map/commit/8ea1a7462820874fec5d823d207604d5054da731))
* add ready-to-import Grafana dashboard for /metrics ([#175](https://github.com/paddy73-ch/crowdsec-map/issues/175)) ([faa7a1a](https://github.com/paddy73-ch/crowdsec-map/commit/faa7a1a2a7338110af0d7c8cad487c37ef76e572))
* back up and restore settings, AI access tokens and allowlist notes ([#177](https://github.com/paddy73-ch/crowdsec-map/issues/177)) ([a4c541d](https://github.com/paddy73-ch/crowdsec-map/commit/a4c541d18426cfee497dcc47711857ec61acc685))
* show attack trends per day or week and new countries and ASNs in History ([#176](https://github.com/paddy73-ch/crowdsec-map/issues/176)) ([3b030e5](https://github.com/paddy73-ch/crowdsec-map/commit/3b030e56fa66d60aff6cfb925ff392458b463b96))


### Bug Fixes

* link crowdsecurity scenarios (shown without prefix) to the Hub ([#174](https://github.com/paddy73-ch/crowdsec-map/issues/174)) ([ba96696](https://github.com/paddy73-ch/crowdsec-map/commit/ba96696d94549012fbca882e3f0f1de61606b358))
* show AI access (MCP) state and problems in Diagnostics ([#171](https://github.com/paddy73-ch/crowdsec-map/issues/171)) ([3d978f1](https://github.com/paddy73-ch/crowdsec-map/commit/3d978f1c366816ce313944e361b04c255ccba0a5))
* show decision scope as IP instead of Ip ([#172](https://github.com/paddy73-ch/crowdsec-map/issues/172)) ([fcd16e9](https://github.com/paddy73-ch/crowdsec-map/commit/fcd16e977bed159dc914e8ba8ff123efa98345ba))

## [1.15.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.14.0...v1.15.0) (2026-12-21)


### Features

* add Prometheus metrics endpoint for Grafana ([#169](https://github.com/paddy73-ch/crowdsec-map/issues/169)) ([48b0757](https://github.com/paddy73-ch/crowdsec-map/commit/48b0757eae222f96045111e67a09837183cf7c60))
* add read-only MCP server for AI assistants ([#164](https://github.com/paddy73-ch/crowdsec-map/issues/164)) ([e4bd7fa](https://github.com/paddy73-ch/crowdsec-map/commit/e4bd7fa588aae814c9608fbfc3b10a60ee3db064))
* let AI assistants ban, unban and allowlist through MCP with per-function switches ([#168](https://github.com/paddy73-ch/crowdsec-map/issues/168)) ([145ddd5](https://github.com/paddy73-ch/crowdsec-map/commit/145ddd5177ac86f1a2808ba8fc63d42dc6bc2dea))


### Bug Fixes

* add login, metrics and ban notification settings to the Unraid template and Compose files ([#170](https://github.com/paddy73-ch/crowdsec-map/issues/170)) ([32f7126](https://github.com/paddy73-ch/crowdsec-map/commit/32f7126269577544700ea56ee4a5af96cc83fbc9))
* keep dashboard caches bounded and refresh lists right after actions ([#165](https://github.com/paddy73-ch/crowdsec-map/issues/165)) ([8c3d9ff](https://github.com/paddy73-ch/crowdsec-map/commit/8c3d9ff4f49bbc32b0976f7a1f799cdf6f18970f))

## [1.14.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.13.0...v1.14.0) (2026-12-21)


### Features

* check ban notification channel reachability in diagnostics ([#156](https://github.com/paddy73-ch/crowdsec-map/issues/156)) ([28880bd](https://github.com/paddy73-ch/crowdsec-map/commit/28880bdcd1a273954644baa9e611fd5adb1aa9d6))


### Bug Fixes

* group ban notifications per IP and origin with all scenarios ([#162](https://github.com/paddy73-ch/crowdsec-map/issues/162)) ([f4bae8e](https://github.com/paddy73-ch/crowdsec-map/commit/f4bae8e21a1062034310c84971b24f829fef0724))
* link scenario names to the CrowdSec Hub ([#163](https://github.com/paddy73-ch/crowdsec-map/issues/163)) ([d5dd866](https://github.com/paddy73-ch/crowdsec-map/commit/d5dd86695b5170a6620782b9a3df13e7eb261427))
* remember the Decisions page size chosen by hand ([#161](https://github.com/paddy73-ch/crowdsec-map/issues/161)) ([101d0e9](https://github.com/paddy73-ch/crowdsec-map/commit/101d0e902425807c64acd732bd648796414fa476))
* show new status right after deleting a decision ([#159](https://github.com/paddy73-ch/crowdsec-map/issues/159)) ([a56d095](https://github.com/paddy73-ch/crowdsec-map/commit/a56d095230daff635278cd299d8ca4166fa229cc))
* tidy Decisions tab layout, compact ranking panels and aligned origin tiles ([#158](https://github.com/paddy73-ch/crowdsec-map/issues/158)) ([1cf3a5b](https://github.com/paddy73-ch/crowdsec-map/commit/1cf3a5b3424ec89b80fac763fa652cc9044b0d25))

## [1.13.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.12.0...v1.13.0) (2026-12-21)


### Features

* split Settings modal into Settings and Diagnostics tabs ([#154](https://github.com/paddy73-ch/crowdsec-map/issues/154)) ([f14cac2](https://github.com/paddy73-ch/crowdsec-map/commit/f14cac261e50f6c3ca8eb8a528a32b378e758eec))

## [1.12.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.11.0...v1.12.0) (2026-12-21)


### Features

* add ban notification configuration check to diagnostics ([#152](https://github.com/paddy73-ch/crowdsec-map/issues/152)) ([95f3b3e](https://github.com/paddy73-ch/crowdsec-map/commit/95f3b3e79a9b1b035a824589f4400ca500ea621b))

## [1.11.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.10.0...v1.11.0) (2026-12-21)


### Features

* notify new bans in the background and make origins configurable ([#150](https://github.com/paddy73-ch/crowdsec-map/issues/150)) ([c4c9620](https://github.com/paddy73-ch/crowdsec-map/commit/c4c96204704077092c7d4dfc2f72a5235eb062a0))

## [1.10.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.9.0...v1.10.0) (2026-12-20)


### Features

* add Ban notifications via webhook (Home Assistant) and Gotify ([fe3b43a](https://github.com/paddy73-ch/crowdsec-map/commit/fe3b43a2a3cc97ebdb32d174af9446ad3c1f7e46))


### Bug Fixes

* Delete docker-compose.dev.yml ([#148](https://github.com/paddy73-ch/crowdsec-map/issues/148)) ([a0be997](https://github.com/paddy73-ch/crowdsec-map/commit/a0be997b989ee8296e6242b3e38fc8e7aef31f1c))
* Update README with placeholder IPs and remove dev instructions ([#146](https://github.com/paddy73-ch/crowdsec-map/issues/146)) ([30c5be6](https://github.com/paddy73-ch/crowdsec-map/commit/30c5be65dc64e757a15d50f41c75d46299ab326f))

## [1.9.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.8.0...v1.9.0) (2026-12-20)


### Features

* restrict decisions grouping to configured origins via DECISIONS_GROUPABLE_ORIGINS ([#143](https://github.com/paddy73-ch/crowdsec-map/issues/143)) ([f920a77](https://github.com/paddy73-ch/crowdsec-map/commit/f920a775109a6a7f6de421041095e2e90b873570))

## [1.8.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.7.4...v1.8.0) (2026-12-20)


### Features

* add DECISIONS_GROUPABLE to list decisions flat when disabled ([#140](https://github.com/paddy73-ch/crowdsec-map/issues/140)) ([71dbc7f](https://github.com/paddy73-ch/crowdsec-map/commit/71dbc7f89289eae9bbf155fb2aabae9429cb0c8c))

## [1.7.4](https://github.com/paddy73-ch/crowdsec-map/compare/v1.7.3...v1.7.4) (2026-12-20)


### Bug Fixes

* keep Decisions group rows collapsed by default ([#137](https://github.com/paddy73-ch/crowdsec-map/issues/137)) ([e4832af](https://github.com/paddy73-ch/crowdsec-map/commit/e4832af5f7baa28ac833ca7bbe86ba80800cfecd))


### Performance Improvements

* cache the decision overview and memoize duration parsing ([#139](https://github.com/paddy73-ch/crowdsec-map/issues/139)) ([977bca6](https://github.com/paddy73-ch/crowdsec-map/commit/977bca68131a2c82eac30b0d1bea1fa8affb0642))

## [1.7.3](https://github.com/paddy73-ch/crowdsec-map/compare/v1.7.2...v1.7.3) (2026-12-20)


### Bug Fixes

* keep Decisions group rows collapsed by default ([#136](https://github.com/paddy73-ch/crowdsec-map/issues/136)) ([a3354a9](https://github.com/paddy73-ch/crowdsec-map/commit/a3354a97433005790516ab30f125d4a3969c0673))
* remove only stale crowdsec-map@&lt;ip&gt; bouncer leftovers at startup ([#134](https://github.com/paddy73-ch/crowdsec-map/issues/134)) ([f43abb6](https://github.com/paddy73-ch/crowdsec-map/commit/f43abb6716adb39e76b0791de62f39ddc5a4c2d5))

## [1.7.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.7.1...v1.7.2) (2026-12-19)


### Bug Fixes

* correct Decisions view pagination and add page size selector ([#132](https://github.com/paddy73-ch/crowdsec-map/issues/132)) ([b186bff](https://github.com/paddy73-ch/crowdsec-map/commit/b186bffd640161bd5d46d11555892129ae6f8588))

## [1.7.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.7.0...v1.7.1) (2026-12-19)


### Bug Fixes

* increase limit for decisions query from 50 to 100 ([59bc67b](https://github.com/paddy73-ch/crowdsec-map/commit/59bc67bef3ebf535da7b9524f727e2227f5770e3))


### Performance Improvements

* cache geo lookups and polled read endpoints, raise the attacks cache default ([d50c638](https://github.com/paddy73-ch/crowdsec-map/commit/d50c6386930a77b54d6d06a99ed545335c8eaeff))

## [1.7.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.6.7...v1.7.0) (2026-12-18)


### Features

* update the GeoIP database monthly from DB-IP Lite ([#129](https://github.com/paddy73-ch/crowdsec-map/issues/129)) ([a4d4c5f](https://github.com/paddy73-ch/crowdsec-map/commit/a4d4c5fde46efcd39597c598001ccd3381939db6))

## [1.6.7](https://github.com/paddy73-ch/crowdsec-map/compare/v1.6.6...v1.6.7) (2026-12-18)


### Bug Fixes

* take the country of decisions from CrowdSec's alert for the same IP ([#127](https://github.com/paddy73-ch/crowdsec-map/issues/127)) ([89023cd](https://github.com/paddy73-ch/crowdsec-map/commit/89023cdf84ba481970cef4b4111a90dafdd3dc5e))

## [1.6.6](https://github.com/paddy73-ch/crowdsec-map/compare/v1.6.5...v1.6.6) (2026-12-18)


### Bug Fixes

* look up the country of decisions that have none via GeoIP ([#125](https://github.com/paddy73-ch/crowdsec-map/issues/125)) ([33af13f](https://github.com/paddy73-ch/crowdsec-map/commit/33af13f9ac446e24410134e1e155dec923541313))

## [1.6.5](https://github.com/paddy73-ch/crowdsec-map/compare/v1.6.4...v1.6.5) (2026-12-18)


### Bug Fixes

* keep the Decisions filter until it is turned off ([#123](https://github.com/paddy73-ch/crowdsec-map/issues/123)) ([6205e3f](https://github.com/paddy73-ch/crowdsec-map/commit/6205e3fa29cfec0bbd07a15af20018d489b63aa2))
* show the country on grouped decision rows again ([#122](https://github.com/paddy73-ch/crowdsec-map/issues/122)) ([7b69eb7](https://github.com/paddy73-ch/crowdsec-map/commit/7b69eb7cde8a380632e6d36a10c3ace44cc3bd46))

## [1.6.4](https://github.com/paddy73-ch/crowdsec-map/compare/v1.6.3...v1.6.4) (2026-12-18)


### Bug Fixes

* use the same arrow for expand-all and per-IP expand in Decisions ([#120](https://github.com/paddy73-ch/crowdsec-map/issues/120)) ([ac9d682](https://github.com/paddy73-ch/crowdsec-map/commit/ac9d6825842d834e628c08c49dfe627bb8a85577))

## [1.6.3](https://github.com/paddy73-ch/crowdsec-map/compare/v1.6.2...v1.6.3) (2026-12-18)


### Bug Fixes

* show longest duration, arrow behind IP and expand-all in grouped decisions ([#118](https://github.com/paddy73-ch/crowdsec-map/issues/118)) ([86f98a8](https://github.com/paddy73-ch/crowdsec-map/commit/86f98a8dcbe4ae4a124b2f1f83ad1d53173f07de))

## [1.6.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.6.1...v1.6.2) (2026-12-17)


### Bug Fixes

* remove leftover crowdsec-map bouncer entries automatically at startup ([#116](https://github.com/paddy73-ch/crowdsec-map/issues/116)) ([7a726ff](https://github.com/paddy73-ch/crowdsec-map/commit/7a726ff6a9b293bb997501e6b8dba271a046d2b1))

## [1.6.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.6.0...v1.6.1) (2026-12-17)


### Bug Fixes

* do not flag crowdsec-map's own bouncer entries and explain ASN lookup timeouts in Diagnostics ([#114](https://github.com/paddy73-ch/crowdsec-map/issues/114)) ([268e057](https://github.com/paddy73-ch/crowdsec-map/commit/268e0574283658f305ff95c309af0b89ba57d776))

## [1.6.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.5.0...v1.6.0) (2026-12-17)


### Features

* allowlist an IP temporarily for 15 minutes, 1 hour or 24 hours ([#111](https://github.com/paddy73-ch/crowdsec-map/issues/111)) ([6a3a772](https://github.com/paddy73-ch/crowdsec-map/commit/6a3a772d19915084e510e3a6b6eb04de20569256))
* show decisions of the same IP in one expandable row ([#112](https://github.com/paddy73-ch/crowdsec-map/issues/112)) ([ab1a95a](https://github.com/paddy73-ch/crowdsec-map/commit/ab1a95a1c0139fc19c418ddb3335ad6f6ff9bb4b))

## [1.5.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.4.3...v1.5.0) (2026-12-17)


### Features

* add a diagnostics check to Settings ([#108](https://github.com/paddy73-ch/crowdsec-map/issues/108)) ([226eb1e](https://github.com/paddy73-ch/crowdsec-map/commit/226eb1e291519f88e62aae56da8e0505a9ecc91c))
* filter the Decisions tab by CrowdSec, CAPI or Lists tile ([#105](https://github.com/paddy73-ch/crowdsec-map/issues/105)) ([b78e313](https://github.com/paddy73-ch/crowdsec-map/commit/b78e313145f94b4ada076c8f6c56dcd5a4cdb2dc))
* show bouncer status and warn when a bouncer stops pulling ([#107](https://github.com/paddy73-ch/crowdsec-map/issues/107)) ([5d256ba](https://github.com/paddy73-ch/crowdsec-map/commit/5d256ba5b8ec1f88ee3c099dc77f22053e2b9f91))


### Bug Fixes

* explain in Settings why passkeys need an HTTPS domain, mark Unraid as verified ([#106](https://github.com/paddy73-ch/crowdsec-map/issues/106)) ([062af1e](https://github.com/paddy73-ch/crowdsec-map/commit/062af1e9ee2f68e39395fd7e0cbe6538e362b0e3))
* show bouncer status in Diagnostics ([#110](https://github.com/paddy73-ch/crowdsec-map/issues/110)) ([2fb5294](https://github.com/paddy73-ch/crowdsec-map/commit/2fb5294a34b39d314506ee60ca13589206c6d1d0))

## [1.4.3](https://github.com/paddy73-ch/crowdsec-map/compare/v1.4.2...v1.4.3) (2026-12-17)


### Bug Fixes

* align passkey and home location controls in Settings on mobile ([#103](https://github.com/paddy73-ch/crowdsec-map/issues/103)) ([a87aa65](https://github.com/paddy73-ch/crowdsec-map/commit/a87aa6534e9e8d5a61648b835776db15621d433b))

## [1.4.2](https://github.com/paddy73-ch/crowdsec-map/compare/v1.4.1...v1.4.2) (2026-12-17)


### Bug Fixes

* show the update arrow on phones as a plain orange icon again ([#101](https://github.com/paddy73-ch/crowdsec-map/issues/101)) ([a18861c](https://github.com/paddy73-ch/crowdsec-map/commit/a18861cd96e9e361d84bb5987c077b9cbb5d7234))

## [1.4.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.4.0...v1.4.1) (2026-12-17)


### Features

* open the changelog when clicking the update arrow ([#97](https://github.com/paddy73-ch/crowdsec-map/issues/97)) ([47c6866](https://github.com/paddy73-ch/crowdsec-map/commit/47c68666faed090aa580186a7d9183f704b80a84))


### Miscellaneous Chores

* release as 1.4.1 ([#99](https://github.com/paddy73-ch/crowdsec-map/issues/99)) ([10129b0](https://github.com/paddy73-ch/crowdsec-map/commit/10129b0d5a9492b5a059a4a697a6a77d4f308fed))

## [1.4.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.3.0...v1.4.0) (2026-12-17)


### Features

* move the update check button from the header into the changelog ([#92](https://github.com/paddy73-ch/crowdsec-map/issues/92)) ([074bf5c](https://github.com/paddy73-ch/crowdsec-map/commit/074bf5c2afae37e770f919d576d3da04f809e60e))


### Bug Fixes

* show local CrowdSec detections without a decision as origin crowdsec ([#96](https://github.com/paddy73-ch/crowdsec-map/issues/96)) ([ba999f6](https://github.com/paddy73-ch/crowdsec-map/commit/ba999f6d4e86652f4d5aa875071d57336f5dbbcf))
* stop the settings dialog from opening black ([#95](https://github.com/paddy73-ch/crowdsec-map/issues/95)) ([8ca57bf](https://github.com/paddy73-ch/crowdsec-map/commit/8ca57bfa1b6f9b3c18951343236124db7d8becf1))

## [1.3.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.2.0...v1.3.0) (2026-12-17)


### Features

* add Origin filter to Live view and mobile bottom tab bar ([#84](https://github.com/paddy73-ch/crowdsec-map/issues/84)) ([482857b](https://github.com/paddy73-ch/crowdsec-map/commit/482857bb784faf544fc7982a6bb4d909432a202d))
* use a compact two-row header on mobile ([#90](https://github.com/paddy73-ch/crowdsec-map/issues/90)) ([f0de208](https://github.com/paddy73-ch/crowdsec-map/commit/f0de208ba03e404199d10726fce82bc0e7e48de3))


### Bug Fixes

* move refresh button under the theme toggle on mobile and keep the source menu on screen ([#88](https://github.com/paddy73-ch/crowdsec-map/issues/88)) ([043f274](https://github.com/paddy73-ch/crowdsec-map/commit/043f2741ff0356f1072b11890545242ca7d53abd))
* open the Source menu to the left so it is not cut off on phones ([#91](https://github.com/paddy73-ch/crowdsec-map/issues/91)) ([3f5b04b](https://github.com/paddy73-ch/crowdsec-map/commit/3f5b04b7207e53d47903aa51ce5ece5b159b9d07))
* show Passkeys first in Settings and make the dialog scroll reliably on phones ([#83](https://github.com/paddy73-ch/crowdsec-map/issues/83)) ([715e669](https://github.com/paddy73-ch/crowdsec-map/commit/715e6694b8c810c5c2e67b289de790913e5e1c1b))
* show the Origin column after ASN / provider in recent security events ([#87](https://github.com/paddy73-ch/crowdsec-map/issues/87)) ([154b963](https://github.com/paddy73-ch/crowdsec-map/commit/154b96353ea3cc8db240e0ccb500f64eea3e2088))

## [1.2.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.1.0...v1.2.0) (2026-12-16)


### Features

* confirm changes with a passkey (WebAuthn) as an alternative to the password ([#82](https://github.com/paddy73-ch/crowdsec-map/issues/82)) ([f8082d2](https://github.com/paddy73-ch/crowdsec-map/commit/f8082d2b332168c8074d6d8fcfcd414aaf6ca52d))


### Bug Fixes

* retry the provider (ASN) lookup and log when it fails ([#80](https://github.com/paddy73-ch/crowdsec-map/issues/80)) ([785c675](https://github.com/paddy73-ch/crowdsec-map/commit/785c6753d6dee710994559df976386779757f5e8))

## [1.1.0](https://github.com/paddy73-ch/crowdsec-map/compare/v1.0.1...v1.1.0) (2026-12-16)


### Features

* ask for the login only when changing things (AUTH_SCOPE=actions) ([#75](https://github.com/paddy73-ch/crowdsec-map/issues/75)) ([fb4400f](https://github.com/paddy73-ch/crowdsec-map/commit/fb4400f103c265d11578125082e2691015189e58))
* run the container as a non-root user ([#73](https://github.com/paddy73-ch/crowdsec-map/issues/73)) ([b7996c1](https://github.com/paddy73-ch/crowdsec-map/commit/b7996c1c222399a5ebcab4d6f346832e57023c97))
* setup scripts ask whether to enable the Docker socket ([#77](https://github.com/paddy73-ch/crowdsec-map/issues/77)) ([0c12f35](https://github.com/paddy73-ch/crowdsec-map/commit/0c12f3596557369118831d875238daaa215eecfa))


### Bug Fixes

* cancel runaway regex searches in the Decisions view ([#71](https://github.com/paddy73-ch/crowdsec-map/issues/71)) ([f47e25f](https://github.com/paddy73-ch/crowdsec-map/commit/f47e25f4d08a279679df9ae6ad1c1681e7989f3e))

## [1.0.1](https://github.com/paddy73-ch/crowdsec-map/compare/v1.0.0...v1.0.1) (2026-12-16)


### Bug Fixes

* show version as a link and the update check button on phones ([#69](https://github.com/paddy73-ch/crowdsec-map/issues/69)) ([2225b3b](https://github.com/paddy73-ch/crowdsec-map/commit/2225b3b90403b4a78d86ac1daac6e4dc106d8411))

## [1.0.0](https://github.com/paddy73-ch/crowdsec-map/compare/v0.8.0...v1.0.0) (2026-12-16)


### ⚠ BREAKING CHANGES

* do not mount the Docker socket in Compose files by default ([#50](https://github.com/paddy73-ch/crowdsec-map/issues/50))

### Features

* add a Docker HEALTHCHECK that probes /api/health ([#65](https://github.com/paddy73-ch/crowdsec-map/issues/65)) ([671d173](https://github.com/paddy73-ch/crowdsec-map/commit/671d17352a28f8d69cfbcf0685a9538481ce0103))
* add check-for-updates button and show version on phones ([#63](https://github.com/paddy73-ch/crowdsec-map/issues/63)) ([e0bac71](https://github.com/paddy73-ch/crowdsec-map/commit/e0bac717ae4f918fa22a7b667caa06533795d579))
* add optional login with Basic Auth or token ([#54](https://github.com/paddy73-ch/crowdsec-map/issues/54)) ([fb27b9f](https://github.com/paddy73-ch/crowdsec-map/commit/fb27b9f7f5f239af7b6f75f514d08479ab1934c2))
* look up the provider (ASN) of alerts that CrowdSec gave none ([#67](https://github.com/paddy73-ch/crowdsec-map/issues/67)) ([abe9906](https://github.com/paddy73-ch/crowdsec-map/commit/abe990682bba22b1e10bb8d4cbc669fc6360f7fb))


### Bug Fixes

* do not mount the Docker socket in Compose files by default ([#50](https://github.com/paddy73-ch/crowdsec-map/issues/50)) ([fbffe68](https://github.com/paddy73-ch/crowdsec-map/commit/fbffe6875c3ee6f4365d13fe217776c019f26f70))
* re-login to the LAPI on 401 and never fall back to sample data with an explicit source ([#51](https://github.com/paddy73-ch/crowdsec-map/issues/51)) ([7d4ce2a](https://github.com/paddy73-ch/crowdsec-map/commit/7d4ce2a4d16bbd4c25138ff7807b9e2710ccb21f))
* show Deleted only for bans removed by hand, Expired for bans that ran out ([#68](https://github.com/paddy73-ch/crowdsec-map/issues/68)) ([f8885dd](https://github.com/paddy73-ch/crowdsec-map/commit/f8885dde16bd504698ac3cb4a9ef0f3255ea8e56))
* show lifted or expired bans as such instead of Blocked ([#66](https://github.com/paddy73-ch/crowdsec-map/issues/66)) ([1362ad1](https://github.com/paddy73-ch/crowdsec-map/commit/1362ad1d99cdebc568288ddcfd32780d917b004c))
* update Express to 5 and geoip-lite to 2, move build tools to devDependencies ([#52](https://github.com/paddy73-ch/crowdsec-map/issues/52)) ([1436fde](https://github.com/paddy73-ch/crowdsec-map/commit/1436fdecded86a48514d1e04c44d2382e419a416))

## [0.8.0](https://github.com/paddy73-ch/crowdsec-map/compare/v0.7.1...v0.8.0) (2026-12-14)


### Features

* add an Update now button that triggers Watchtower ([#47](https://github.com/paddy73-ch/crowdsec-map/issues/47)) ([92fdc2c](https://github.com/paddy73-ch/crowdsec-map/commit/92fdc2cbad7d9a31cd94a74f5bd13acf7db3e3ba))

## [0.7.1](https://github.com/paddy73-ch/crowdsec-map/compare/v0.7.0...v0.7.1) (2026-12-14)


### Bug Fixes

* show release date next to each version in the changelog ([#44](https://github.com/paddy73-ch/crowdsec-map/issues/44)) ([2767c8a](https://github.com/paddy73-ch/crowdsec-map/commit/2767c8aad8d02085577762d73a15dba5ba49f525))

## [0.7.0](https://github.com/paddy73-ch/crowdsec-map/compare/v0.6.0...v0.7.0) (2026-12-11)


### Features

* show update-available badge when a newer release exists ([5c74165](https://github.com/paddy73-ch/crowdsec-map/commit/5c74165cf68ac5ffb148658e670e6a752549bdcb))
* show update-available badge when a newer release exists ([9871ba2](https://github.com/paddy73-ch/crowdsec-map/commit/9871ba2585bf39687a8cc7a17613b96b4a1f14ba))


### Bug Fixes

* remove misaligned fade overlay from top-list cards ([0fdb0be](https://github.com/paddy73-ch/crowdsec-map/commit/0fdb0be134315561d870ec9c0af4fb1033041715))
* remove misaligned fade overlay from top-list cards ([cc85e25](https://github.com/paddy73-ch/crowdsec-map/commit/cc85e25165e97572dbc1549230719a7ba266521f))

## [0.6.0](https://github.com/paddy73-ch/crowdsec-map/compare/v0.5.0...v0.6.0) (2026-12-09)


### Features

* animated drawer exit and swipe-to-dismiss with spring settle ([#37](https://github.com/paddy73-ch/crowdsec-map/issues/37)) ([2e21db7](https://github.com/paddy73-ch/crowdsec-map/commit/2e21db7f226289295f34d9868dfea338ab71d4d5))


### Bug Fixes

* create plain vX.Y.Z release tags ([#34](https://github.com/paddy73-ch/crowdsec-map/issues/34)) ([61c719a](https://github.com/paddy73-ch/crowdsec-map/commit/61c719a236e05dacf45d4fa23655c3444d12b0f6))

## [0.5.0](https://github.com/paddy73-ch/crowdsec-map/compare/crowdsec-map-v0.4.0...crowdsec-map-v0.5.0) (2026-12-09)


### Features

* add decision IP source summary ([bd9e968](https://github.com/paddy73-ch/crowdsec-map/commit/bd9e9682186bf3d62678d012ae318129d4f0b70a))
* add demo history and decisions ([683e863](https://github.com/paddy73-ch/crowdsec-map/commit/683e86399225ebeb5cdf014e73cc000cb20a2476))
* add isolated demo snapshot mode ([62fa062](https://github.com/paddy73-ch/crowdsec-map/commit/62fa062dbb9f3ba186949684f5adaaff149771cc))
* add log-based protection dashboard ([731456d](https://github.com/paddy73-ch/crowdsec-map/commit/731456d8040c870659e7f40c2cb1a508906a3776))
* add settings menu with internal IP filter ([a8e9ef7](https://github.com/paddy73-ch/crowdsec-map/commit/a8e9ef73329f53b044f810b92249d5a488737ea8))
* add Unraid template installer ([1e19021](https://github.com/paddy73-ch/crowdsec-map/commit/1e19021d63ed8d4bccd101b2a943e65c1ba344a4))
* auto-detect CrowdSec acquisition logs ([bd3efa9](https://github.com/paddy73-ch/crowdsec-map/commit/bd3efa9381b5e99619dd2c70da6a38f26fc017cc))
* automate Unraid LAPI credentials setup ([6be489a](https://github.com/paddy73-ch/crowdsec-map/commit/6be489a20b0c2ffdeaff0957fb85c239aa6d74ae))
* persist protection metrics in SQLite ([7aeb98d](https://github.com/paddy73-ch/crowdsec-map/commit/7aeb98d0822ba1200e61c8a9826c5252688aa41a))
* protection view, blocked IP summary and decisions auto-refresh ([#4](https://github.com/paddy73-ch/crowdsec-map/issues/4)) ([1ba39cc](https://github.com/paddy73-ch/crowdsec-map/commit/1ba39cce66d179653f5817280a04c9c7f6400a33))
* refresh decisions on live interval ([23d34b1](https://github.com/paddy73-ch/crowdsec-map/commit/23d34b1677fdcdf57efca8d01a2f76793695cf67))
* retain attack IPs in demo snapshots ([dd769a4](https://github.com/paddy73-ch/crowdsec-map/commit/dd769a4d6d82900992dbc79142a26bedbe66bd9e))
* show dev image update status in pi menu ([a0cba7b](https://github.com/paddy73-ch/crowdsec-map/commit/a0cba7b2eff2e22085ffa638915c3cc14c7b85f5))
* show investigation log paths in pi menu ([1c14192](https://github.com/paddy73-ch/crowdsec-map/commit/1c141922a61296493b708d252599d0890f69dd3e))
* show LAPI credentials status in pi menu ([91048d0](https://github.com/paddy73-ch/crowdsec-map/commit/91048d0d7f0c128a338e74535fc56d3919c7e745))
* sortable column headers in History and Live tables ([#3](https://github.com/paddy73-ch/crowdsec-map/issues/3)) ([2995224](https://github.com/paddy73-ch/crowdsec-map/commit/2995224b9ef8283bf5c7390698ccf2353bf71b72))
* sortable column headers in the Protection view ([#5](https://github.com/paddy73-ch/crowdsec-map/issues/5)) ([45330ab](https://github.com/paddy73-ch/crowdsec-map/commit/45330abc56468c8860b5c2cebb8c92f0e0d22a38))
* unify protection and decisions refresh controls ([7834e3f](https://github.com/paddy73-ch/crowdsec-map/commit/7834e3f0949bd4444742e8dc1e069a6b7aa0a549))


### Bug Fixes

* classify proxy 444 responses as blocked ([64b4448](https://github.com/paddy73-ch/crowdsec-map/commit/64b444801945f3fef190139b72b40a4bed06ad30))
* complete install scripts and templates for current features ([#33](https://github.com/paddy73-ch/crowdsec-map/issues/33)) ([20c41e6](https://github.com/paddy73-ch/crowdsec-map/commit/20c41e690c27a471135ecedf83b0ae8423da2d6b))
  * Unraid template installer detects Nginx Proxy Manager and CrowdSec (`--detect`, `--enable-docker-socket`), autosetup joins the CrowdSec Docker network, new step-by-step installation guide (EN/DE) and requirements section
* detect list-style CrowdSec acquisition logs ([76f0672](https://github.com/paddy73-ch/crowdsec-map/commit/76f0672d96cb1b15672f088ea8ba50a3dc270179))
* expose demo container on LAN ([8114b84](https://github.com/paddy73-ch/crowdsec-map/commit/8114b84e8f220cf5cfce9851e297907a80171651))
* keep protection log offsets on line boundaries ([3a47125](https://github.com/paddy73-ch/crowdsec-map/commit/3a4712570f6cd69a31562374b56e71200d08c654))
* keep toolbar layout unchanged, move settings button to sidebar ([#8](https://github.com/paddy73-ch/crowdsec-map/issues/8)) ([8fec684](https://github.com/paddy73-ch/crowdsec-map/commit/8fec684b22e4de9b91b385d4018369400e3a0730))
* parse Zoraxy access log format ([6d3ae43](https://github.com/paddy73-ch/crowdsec-map/commit/6d3ae4371987abf95588da26413d20ce987e1778))
* put source/interval left of the view tabs so the tabs keep one position ([#18](https://github.com/paddy73-ch/crowdsec-map/issues/18)) ([a08aed1](https://github.com/paddy73-ch/crowdsec-map/commit/a08aed16347b3827af6616494152539a89b880ec))
* rebuild protection_hourly when internal column is missing ([d77b022](https://github.com/paddy73-ch/crowdsec-map/commit/d77b0226eee28a424dc9842ed803e86283f1867e))
* rebuild protection_hourly when internal column is missing ([8e5785e](https://github.com/paddy73-ch/crowdsec-map/commit/8e5785eed0a0955f1ced7be381730d4559713c21))
* restore social preview ([69f6a71](https://github.com/paddy73-ch/crowdsec-map/commit/69f6a716ba170090665769f697e9e0cc7c461944))
* restore toolbar order and status on Live, stop view tabs overlapping controls ([6bf34d8](https://github.com/paddy73-ch/crowdsec-map/commit/6bf34d86b4798d9273a1a7dbab751643f64bf237))
* size toolbar status column to content so the interval no longer overlaps refresh ([#10](https://github.com/paddy73-ch/crowdsec-map/issues/10)) ([ec950f8](https://github.com/paddy73-ch/crowdsec-map/commit/ec950f8bdd37d0edbbad59598c848941a82ac959))
* size whitelist cards to their content and scroll the list ([#19](https://github.com/paddy73-ch/crowdsec-map/issues/19)) ([c2ad854](https://github.com/paddy73-ch/crowdsec-map/commit/c2ad8547009c8f0ef267a2034d8bfd13342024c3))


### Performance Improvements

* cache dashboard attack data ([fba8f6f](https://github.com/paddy73-ch/crowdsec-map/commit/fba8f6f0e612a7c2383ebf2e129e84fe96ef379c))
* limit protection log scans to recent data ([40b9187](https://github.com/paddy73-ch/crowdsec-map/commit/40b9187ad46a7b1f5d18affc9906d62a11704031))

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
