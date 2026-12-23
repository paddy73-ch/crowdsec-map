# Scenarios in simulation mode

In simulation mode CrowdSec still detects an attack and raises the alert, but the decision is marked "simulated" and bouncers do not block it. It is the safe way to try a new or noisy scenario, for example a rule for Pocket ID, before it bans anyone.

Settings > Diagnostics has the line **Scenarios in simulation mode**:

- It lists the scenarios that are in simulation mode. The line is yellow as long as there is one, because protection is reduced for it.
- **Admins** can enter an installed scenario (the field suggests them) and press **Simulate**, or press **Block again** next to a listed one. Both ask for confirmation first.
- Global simulation (every scenario) is only shown, with a warning and the command to turn it off. The app never switches it.

Operators and viewers cannot change it. It also needs `ACTIONS_ENABLED=true`, `CROWDSEC_CONTAINER` and the Docker socket (`cscli simulation enable|disable`). It is not available through the AI (MCP) interface.

## It is not active until CrowdSec restarts

The app only edits `simulation.yaml` through `cscli`. **CrowdSec reads that file when it starts or reloads**, and the app does not restart CrowdSec for you. Until then bans continue as before.

The line makes that visible. It compares the time the file changed with the start of the CrowdSec container:

- file newer than the start: "**NOT active yet**" and the command to restart (`docker restart <container>`);
- file older than the start: CrowdSec has loaded the current file;
- time not readable: the line says that it cannot tell.

If you reload CrowdSec with `SIGHUP` instead of restarting it, the line can still say "not active yet", because it only knows the container start.

## Good to know

- `cscli simulation status` has no JSON output, so the app reads its text. Checked against CrowdSec v1.8.2.
- A simulated alert shows up in the map like any other; its decision just does not block.
- If you use a `simulation.yaml.local` override file, `cscli` shows the merged result but writes only the main file.
