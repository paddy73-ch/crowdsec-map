import { config } from "./config.js";
import { isAuthEnabled } from "./auth.js";
import { banNotificationsConfigured } from "./banNotify.js";
import { expandLogFiles } from "./investigation.js";

// Diagnostics line "Setup steps": which first-run settings are done and which are missing.
// The app never runs these commands itself (it has no rights on the server); it only shows the
// finished command for the Docker script and the variables for the Unraid template.
// Commands contain placeholders only, never a value taken from the running config.
// Without "sudo": it fails as root on minimal systems (LXC) where sudo is not installed.
const SCRIPT = "scripts/autosetup-crowdsec-map.sh";

// proxyLogsFound: readable access logs were found at the configured paths (also the Zoraxy default path).
export function setupSteps(env = process.env, { proxyLogsFound = false } = {}) {
  const socket = Boolean(config.crowdsecContainer);
  return [
    {
      id: "login",
      done: isAuthEnabled(),
      commands: { docker: `${SCRIPT} --auth yes`, unraid: "AUTH_USER=admin\nAUTH_PASSWORD=<choose a long password>\nAUTH_SCOPE=actions", compose: "AUTH_USER=admin\nAUTH_PASSWORD=<choose a long password>\nAUTH_SCOPE=actions" }
    },
    {
      id: "actions",
      done: config.actionsEnabled && socket,
      commands: { docker: `${SCRIPT} --actions yes`, unraid: "ACTIONS_ENABLED=true\nCROWDSEC_CONTAINER=crowdsec  # name of your CrowdSec container, plus the Docker Socket path in the template", compose: "ACTIONS_ENABLED=true\nCROWDSEC_CONTAINER=crowdsec  # name of your CrowdSec container, plus mount /var/run/docker.sock into the service" }
    },
    {
      id: "proxyLogs",
      done: Boolean(env.PROTECTION_LOG_PATHS) || proxyLogsFound,
      commands: { docker: SCRIPT, unraid: "bash /tmp/crowdsec-map-template.sh main --detect  # Nginx Proxy Manager\nPROTECTION_LOG_PATHS=/host-logs/*.log  # other proxies: mount the log folder read-only first", compose: "PROTECTION_LOG_PATHS=/host-logs/*.log  # mount the proxy log folder read-only into the service first" }
    },
    {
      id: "notifications",
      done: config.banNotifyEnabled && banNotificationsConfigured(),
      commands: { docker: `printf '%s\\n' "$GOTIFY_APP_TOKEN" | ${SCRIPT} --notify gotify --notify-url http://gotify:80 --notify-token-stdin --app-url http://<server>:8088`, unraid: "BAN_NOTIFY_ENABLED=true\nBAN_NOTIFY_GOTIFY_URL=http://<gotify>\nBAN_NOTIFY_GOTIFY_TOKEN=<token>  # or another channel, see docs/notifications.md\nAPP_URL=http://<server>:8088", compose: "BAN_NOTIFY_ENABLED=true\nBAN_NOTIFY_GOTIFY_URL=http://<gotify>\nBAN_NOTIFY_GOTIFY_TOKEN=<token>  # or another channel, see docs/notifications.md\nAPP_URL=http://<server>:8088" }
    },
    {
      id: "timezone",
      done: Boolean(env.TZ) && env.TZ !== "UTC",
      commands: { docker: `${SCRIPT}  # takes TZ from the host`, unraid: "TZ=Europe/Zurich", compose: "TZ=Europe/Zurich" }
    }
  ];
}

export async function checkSetup() {
  if (config.demoMode) return { status: "info", detail: "Demo mode: nothing to set up." };
  const proxyLogsFound = (await expandLogFiles(config.protectionLogPaths).catch(() => [])).length > 0;
  const steps = setupSteps(process.env, { proxyLogsFound });
  const missing = steps.filter((step) => !step.done);
  if (missing.length === 0) return { status: "ok", detail: "Login, actions, proxy logs, notifications and time zone are set up.", setup: steps };
  const names = { login: "login", actions: "actions", proxyLogs: "proxy logs", notifications: "notifications", timezone: "time zone" };
  return { status: "info", detail: `Not set up yet: ${missing.map((step) => names[step.id]).join(", ")}. The app does not run the scripts itself: copy the command and run it on the server.`, setup: steps };
}
