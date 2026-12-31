function clampHour(value, fallback) {
  const hour = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : fallback;
}

function clampWeekday(value, fallback) {
  const day = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(day) && day >= 1 && day <= 7 ? day : fallback;
}

export const DEFAULT_TRUSTED_PROXIES = "loopback, linklocal, uniquelocal, 100.64.0.0/10";

export const config = {
  port: Number(process.env.PORT || 8088),
  dataSource: process.env.DATA_SOURCE || "auto",
  demoMode: parseBoolean(process.env.DEMO_MODE, false),
  updateCheckEnabled: parseBoolean(process.env.UPDATE_CHECK, true),
  metricsEnabled: parseBoolean(process.env.METRICS_ENABLED, true),
  actionsEnabled: parseBoolean(process.env.ACTIONS_ENABLED, false),
  // Optional login for the whole app, see server/auth.js. Off unless set.
  authToken: process.env.AUTH_TOKEN || "",
  authUser: process.env.AUTH_USER || "",
  authPassword: process.env.AUTH_PASSWORD || "",
  // "all" (default): login for everything. "actions": reading stays open, only changes need the login.
  // Passkeys (WebAuthn) as a second way to log in, see server/passkeys.js.
  // RP ID and origin are taken from the request unless set here.
  passkeyFile: process.env.PASSKEY_FILE || "data/passkeys.json",
  usersFile: process.env.USERS_FILE || "data/users.json",
  webauthnRpId: process.env.WEBAUTHN_RP_ID || "",
  webauthnOrigin: process.env.WEBAUTHN_ORIGIN || "",
  authScope: process.env.AUTH_SCOPE === "actions" ? "actions" : "all",
  // Single sign-on through an OpenID Connect provider (Authelia, Authentik, Keycloak ...), see server/oidc.js.
  // Off unless issuer, client and at least one group list are set.
  oidcIssuer: process.env.OIDC_ISSUER || "",
  oidcClientId: process.env.OIDC_CLIENT_ID || "",
  oidcClientSecret: process.env.OIDC_CLIENT_SECRET || "",
  oidcRedirectUrl: process.env.OIDC_REDIRECT_URL || "",
  oidcScopes: process.env.OIDC_SCOPES || "openid profile email groups",
  oidcGroupsClaim: process.env.OIDC_GROUPS_CLAIM || "groups",
  oidcAdminGroups: parseList(process.env.OIDC_ADMIN_GROUPS || ""),
  oidcOperatorGroups: parseList(process.env.OIDC_OPERATOR_GROUPS || ""),
  oidcViewerGroups: parseList(process.env.OIDC_VIEWER_GROUPS || ""),
  oidcButtonLabel: (process.env.OIDC_BUTTON_LABEL || "").slice(0, 40),
  oidcAllowHttp: parseBoolean(process.env.OIDC_ALLOW_HTTP, false),
  // MCP server for AI assistants (read tools; write tools only with the switches and token level), see server/mcp.js. Switched on in Settings > AI access (MCP).
  mcpFile: process.env.MCP_FILE || "data/mcp.json",
  // OAuth for the MCP endpoint (Claude app as connector). Extra allowed return addresses, comma separated.
  mcpOauth: parseBoolean(process.env.MCP_OAUTH, true),
  mcpOauthRedirects: process.env.MCP_OAUTH_REDIRECTS || "",
  settingsFile: process.env.SETTINGS_FILE || "data/settings.json",
  mcpAuditFile: process.env.MCP_AUDIT_FILE || "data/mcp-audit.jsonl",
  // Optional Gotify message when a newer release appears (needs UPDATE_CHECK).
  gotifyUrl: trimTrailingSlash(process.env.GOTIFY_URL || ""),
  gotifyToken: process.env.GOTIFY_TOKEN || "",
  appUrl: trimTrailingSlash(process.env.APP_URL || ""),
  updateNotifiedFile: process.env.UPDATE_NOTIFIED_FILE || "data/update-notified.json",
  watchtowerUrl: trimTrailingSlash(process.env.WATCHTOWER_URL || ""),
  watchtowerToken: process.env.WATCHTOWER_TOKEN || "",
  // Warn when a bouncer has not pulled from the LAPI for this many minutes (0 = no warning).
  bouncerStaleMinutes: parseMinutes(process.env.BOUNCER_STALE_MINUTES, 10),
  // After a start, removes the old "crowdsec-map@<ip>" bouncer entries of earlier containers (only the app's own, see server/bouncers.js).
  bouncerCleanup: parseBoolean(process.env.BOUNCER_CLEANUP, true),
  // Name parts (comma list, case-insensitive) of bouncers that never pull decisions on purpose,
  // e.g. the key of a reverse proxy that only talks to the AppSec component. Only a bouncer that
  // has never pulled is shown neutrally; one that pulled before and stopped is still flagged.
  bouncerIgnore: String(process.env.BOUNCER_IGNORE ?? "appsec").split(",").map((part) => part.trim().toLowerCase()).filter(Boolean),
  // Removes leftover "crowdsec-map@<ip>" bouncer entries of this app at startup (needs CROWDSEC_CONTAINER).
  // IP geolocation: monthly download of DB-IP Lite (CC BY 4.0) into this folder; geoip-lite is the fallback.
  geoipUpdate: parseBoolean(process.env.GEOIP_UPDATE, true),
  geoipDir: process.env.GEOIP_DIR || "data/geoip",
  // Protection view: flag requests whose user agent claims to be Google, Bing, OpenAI or Perplexity but whose IP is outside the operator's published ranges (display only).
  // The lists are downloaded every 12 hours into this folder; FAKE_CRAWLER_CHECK=false turns the check and the downloads off.
  fakeCrawlerCheck: parseBoolean(process.env.FAKE_CRAWLER_CHECK, true),
  crawlerRangesDir: process.env.CRAWLER_RANGES_DIR || "data/crawler-ranges",
  attacksCacheSeconds: Number(process.env.ATTACKS_CACHE_SECONDS || 60),
  decisionsGroupable: parseBoolean(process.env.DECISIONS_GROUPABLE, true),
  decisionsGroupableOrigins: parseList(process.env.DECISIONS_GROUPABLE_ORIGINS || ""),
  demoSnapshotFile: process.env.DEMO_SNAPSHOT_FILE || "data/demo-snapshot.json",
  refreshSeconds: Number(process.env.REFRESH_SECONDS || 30),
  cscliCommand: process.env.CSCLI_COMMAND || "cscli alerts list -o json --limit 0",
  crowdsecContainer: process.env.CROWDSEC_CONTAINER || "",
  lapiUrl: trimTrailingSlash(process.env.LAPI_URL || "http://127.0.0.1:8080"),
  lapiLogin: process.env.LAPI_LOGIN || "",
  lapiPassword: process.env.LAPI_PASSWORD || "",
  lapiApiKey: process.env.LAPI_API_KEY || "",
  lapiCredentialsFile: process.env.LAPI_CREDENTIALS_FILE || "data/lapi-credentials.json",
  lapiAutoSetup: parseBoolean(process.env.LAPI_AUTO_SETUP, false),
  lapiAutoSetupDecisions: parseBoolean(process.env.LAPI_AUTO_SETUP_DECISIONS, false),
  lapiLimit: Number(process.env.LAPI_LIMIT || 0),
  publicTargetIp: process.env.PUBLIC_TARGET_IP || "",
  publicTargetIpAuto: parseBoolean(process.env.PUBLIC_TARGET_IP_AUTO, true),
  publicTargetIpRefreshMinutes: Number(process.env.PUBLIC_TARGET_IP_REFRESH_MINUTES || 60),
  // Looks up the AS of alerts that CrowdSec gave none (e.g. injected via the LAPI).
  banTrackerFile: process.env.BAN_TRACKER_FILE || "data/ban-tracker.json",
  // The alert list at hand, kept in a file so a restart does not wait for the full load (empty = off).
  alertListFile: process.env.ALERT_LIST_FILE ?? "data/alert-list.json",
  asnLookupEnabled: parseBoolean(process.env.ASN_LOOKUP, true),
  // Ban-Benachrichtigungen bei neuen eigenen Bans (Origin crowdsec, nicht CAPI).
  banNotifyEnabled: parseBoolean(process.env.BAN_NOTIFY_ENABLED, false),
  banNotifyWebhookUrl: trimTrailingSlash(process.env.BAN_NOTIFY_WEBHOOK_URL || ""),
  banNotifyGotifyUrl: trimTrailingSlash(process.env.BAN_NOTIFY_GOTIFY_URL || ""),
  banNotifyGotifyToken: process.env.BAN_NOTIFY_GOTIFY_TOKEN || "",
  // More channels, all optional and all set in the env file only (never through MCP or the UI).
  banNotifyNtfyUrl: trimTrailingSlash(process.env.BAN_NOTIFY_NTFY_URL || ""),
  banNotifyNtfyToken: process.env.BAN_NOTIFY_NTFY_TOKEN || "",
  banNotifyAppriseUrl: trimTrailingSlash(process.env.BAN_NOTIFY_APPRISE_URL || ""),
  banNotifyAppriseTag: process.env.BAN_NOTIFY_APPRISE_TAG || "",
  banNotifyMqttUrl: process.env.BAN_NOTIFY_MQTT_URL || "",
  banNotifyMqttUser: process.env.BAN_NOTIFY_MQTT_USER || "",
  banNotifyMqttPassword: process.env.BAN_NOTIFY_MQTT_PASSWORD || "",
  banNotifyMqttTopic: process.env.BAN_NOTIFY_MQTT_TOPIC || "crowdsec-map/events",
  // Home Assistant sensors through MQTT Discovery. Uses the broker of BAN_NOTIFY_MQTT_URL.
  haMqttEnabled: parseBoolean(process.env.HA_MQTT_ENABLED, false),
  haMqttDiscoveryPrefix: process.env.HA_MQTT_DISCOVERY_PREFIX || "homeassistant",
  haMqttBaseTopic: process.env.HA_MQTT_BASE_TOPIC || "crowdsec-map",
  haMqttIntervalSeconds: Number(process.env.HA_MQTT_INTERVAL_SECONDS) > 0 ? Number(process.env.HA_MQTT_INTERVAL_SECONDS) : 60,
  banNotifySmtpHost: process.env.BAN_NOTIFY_SMTP_HOST || "",
  banNotifySmtpPort: Number(process.env.BAN_NOTIFY_SMTP_PORT || 587),
  banNotifySmtpSecure: process.env.BAN_NOTIFY_SMTP_SECURE ? parseBoolean(process.env.BAN_NOTIFY_SMTP_SECURE, false) : undefined,
  banNotifySmtpUser: process.env.BAN_NOTIFY_SMTP_USER || "",
  banNotifySmtpPassword: process.env.BAN_NOTIFY_SMTP_PASSWORD || "",
  banNotifyEmailFrom: process.env.BAN_NOTIFY_EMAIL_FROM || "",
  banNotifyEmailTo: parseList(process.env.BAN_NOTIFY_EMAIL_TO || ""),
  banNotifyScenarios: parseList(process.env.BAN_NOTIFY_SCENARIOS || ""),
  banNotifyExcludedScenarios: parseList(process.env.BAN_NOTIFY_EXCLUDED_SCENARIOS || ""),
  // Own message when a request behind an alert was answered with 2xx (independent of the two lists above).
  banNotifySuccess: parseBoolean(process.env.BAN_NOTIFY_SUCCESS, true),
  banNotifySuccessIgnoredScenarios: parseList(process.env.BAN_NOTIFY_SUCCESS_IGNORED_SCENARIOS ?? "http-crawl-non_statics,http-bad-user-agent"),
  successNotifyFile: process.env.SUCCESS_NOTIFY_FILE || "data/success-notify.json",
  // One summary message per day (last 24 h) at this hour, local time of the container (TZ).
  banNotifyDigest: parseBoolean(process.env.BAN_NOTIFY_DIGEST, false),
  banNotifyDigestHour: clampHour(process.env.BAN_NOTIFY_DIGEST_HOUR, 7),
  digestFile: process.env.DIGEST_FILE || "data/digest.json",
  // Weekly report (last 7 days, from the stored history) on this weekday (1 = Monday ... 7 = Sunday), at the digest hour.
  banNotifyWeekly: parseBoolean(process.env.BAN_NOTIFY_WEEKLY, false),
  banNotifyWeeklyDay: clampWeekday(process.env.BAN_NOTIFY_WEEKLY_DAY, 1),
  weeklyFile: process.env.WEEKLY_FILE || "data/weekly.json",
  // A message when the LAPI does not answer or a bouncer stops pulling (and another when it is over). Same channels as ban messages.
  banNotifyOutage: parseBoolean(process.env.BAN_NOTIFY_OUTAGE, true),
  outageStateFile: process.env.OUTAGE_STATE_FILE || "data/outage-state.json",
  // Regular ping (GET) to an external service such as healthchecks.io or an Uptime Kuma push monitor, so a total outage of this server is noticed. Off while empty. The URL is a secret.
  heartbeatUrl: (process.env.HEARTBEAT_URL || "").trim(),
  heartbeatIntervalSeconds: Number(process.env.HEARTBEAT_INTERVAL_SECONDS) > 0 ? Number(process.env.HEARTBEAT_INTERVAL_SECONDS) : 60,
  // Origins whose new bans trigger a notification (default: crowdsec only).
  banNotifyOrigins: parseList(process.env.BAN_NOTIFY_ORIGINS || "crowdsec"),
  // Alerts and decisions of own honeypot scenarios (name contains one of these, case-insensitive) get the origin "honeypot".
  honeypotScenarios: parseList(process.env.HONEYPOT_SCENARIOS ?? "honeypot"),
  // Own addresses ("203.0.113.7 Home, 198.51.100.0/24 Phone"): marked in the map, warned about before a ban.
  ownDevices: parseList(process.env.OWN_DEVICES ?? ""),
  // Machine name(s) or IP address(es) of the honeypot's CrowdSec agent on the LAPI. Empty: no agent check in Diagnostics.
  honeypotMachine: parseList(process.env.HONEYPOT_MACHINE || ""),
  honeypotStaleMinutes: parseMinutes(process.env.HONEYPOT_STALE_MINUTES, 30),
  // Honeypot sessions view: folder with the Cowrie JSON logs (read-only is enough). Empty = off.
  honeypotLogDir: process.env.HONEYPOT_LOG_DIR || "",
  honeypotDatabaseFile: process.env.HONEYPOT_DATABASE_FILE || "data/honeypot.sqlite",
  honeypotRetentionDays: Number(process.env.HONEYPOT_RETENTION_DAYS || 90),
  // Optional manual override for the home pin. Both values must be valid.
  home: parseHome(process.env.HOME_LAT, process.env.HOME_LON),
  historyFile: process.env.HISTORY_FILE || "data/history.jsonl",
  historyDatabaseFile: process.env.HISTORY_DATABASE_FILE || "data/history.sqlite",
  historyRetentionDays: Number(process.env.HISTORY_RETENTION_DAYS || 90),
  ctiApiKey: process.env.CTI_API_KEY || "",
  ctiApiUrl: trimTrailingSlash(process.env.CTI_API_URL || "https://cti.api.crowdsec.net/v2"),
  ctiCacheFile: process.env.CTI_CACHE_FILE || "data/cti-cache.json",
  ctiCacheHours: Number(process.env.CTI_CACHE_HOURS || 72),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  accessLogEnabled: parseBoolean(process.env.ACCESS_LOG_ENABLED, false),
  accessLogFile: process.env.ACCESS_LOG_FILE || "data/access-log.jsonl",
  accessLogRetentionDays: Number(process.env.ACCESS_LOG_RETENTION_DAYS || 30),
  investigationLogPaths: parseList(process.env.INVESTIGATION_LOG_PATHS || [
    "/opt/security-stack/zoraxy/config/log/*.log",
    "/opt/security-stack/authelia/config/authelia.log",
    "/var/log/pveproxy/access.log"
  ].join(",")),
  protectionLogPaths: parseList(process.env.PROTECTION_LOG_PATHS || "/opt/security-stack/zoraxy/config/log/*.log"),
  protectionDatabaseFile: process.env.PROTECTION_DATABASE_FILE || "data/protection.sqlite",
  protectionRetentionDays: Number(process.env.PROTECTION_RETENTION_DAYS || 7),
  // Host names (or *.example.com patterns) the "Proxy hosts delivering logs" check skips.
  proxySilentIgnore: String(process.env.PROXY_SILENT_IGNORE ?? "").split(",").map((part) => part.trim().toLowerCase()).filter(Boolean),
  proxySilentHours: Number(process.env.PROXY_SILENT_HOURS ?? 48),
  // Optional, read-only: the nginx/proxy_host folder of Nginx Proxy Manager (host files, nothing else of NPM).
  // Optional, read-only: Zoraxy conf/proxy folder (only host names, Disabled and the logging switches are read).
  zoraxyProxyConfDir: process.env.ZORAXY_PROXY_CONF_DIR ?? "/zoraxy-proxy-conf",
  npmProxyHostDir: process.env.NPM_PROXY_HOST_DIR ?? "/npm-proxy-host",
  investigationAutoDetect: parseBoolean(process.env.INVESTIGATION_AUTO_DETECT, true),
  investigationMaxLines: Number(process.env.INVESTIGATION_MAX_LINES || 50),
  investigationTimeoutMs: Number(process.env.INVESTIGATION_TIMEOUT_MS || 8000),
  staticDir: process.env.STATIC_DIR || "dist"
};

function trimTrailingSlash(value) {
  return value.replace(/\/+$/, "");
}

// TRUST_PROXY: which hops may tell us the visitor's address (X-Forwarded-For).
//   true / unset  only proxies on a private, loopback or VPN address (default). Express then takes the
//                 first address from the right that is not such a proxy, so a header the visitor
//                 forged does not count.
//   false         never; the address of the connection is used (no reverse proxy in front).
//   anything else a list of addresses or networks (CIDR) of the proxies, e.g. "172.18.0.2, 10.0.0.0/8".

export function parseTrustProxy(value) {
  const text = String(value ?? "").trim();
  if (!text) return DEFAULT_TRUSTED_PROXIES;
  const lower = text.toLowerCase();
  if (["1", "true", "yes", "on"].includes(lower)) return DEFAULT_TRUSTED_PROXIES;
  if (["false", "no", "off", "0"].includes(lower)) return false;
  return text;
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === "") {
    return fallback;
  }
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function parseMinutes(value, fallback) {
  const number = Number(value);
  return value === undefined || value === "" || !Number.isFinite(number) || number < 0 ? fallback : number;
}

function parseList(value) {
  return String(value || "")
    .split(/[\n,;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseHome(latValue, lonValue) {
  if (latValue === undefined || lonValue === undefined || String(latValue).trim() === "" || String(lonValue).trim() === "") {
    return null;
  }
  const latitude = Number(latValue);
  const longitude = Number(lonValue);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    console.warn("Ignoring HOME_LAT/HOME_LON: expected latitude -90..90 and longitude -180..180.");
    return null;
  }
  return { latitude, longitude };
}
