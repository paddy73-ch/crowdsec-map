import packageInfo from "../../package.json";
import { t } from "../i18n/index.js";

// __APP_COMMIT__ is injected at build time (short git SHA, empty for local builds).
export const APP_VERSION = __APP_COMMIT__ ? `v${packageInfo.version} · ${__APP_COMMIT__}` : `v${packageInfo.version}`;

export const DEFAULT_HOME = { latitude: 47.4426, longitude: 9.5329 };

export const REFRESH_OPTIONS = [
  [30, "30s"],
  [60, "1min"],
  [300, "5min"],
  [1800, "30min"]
];

export const REFRESH_STORAGE_KEY = "crowdsec-map-refresh-seconds";

export const MAX_TIMELINE_COLUMNS = 9;

export const MAX_TIMELINE_ROWS = 3;

export const RANK_MODES = [
  ["countries", t("Countries")],
  ["ips", "IPs"],
  ["scenarios", t("Scenarios")],
  ["bans", t("Bans")]
];

export const EMPTY_RANK_ITEMS = [];

export const RANK_MODE_STORAGE_PREFIX = "crowdsec-map-rank-mode";

export const TIMELINE_ROWS_STORAGE_KEY = "crowdsec-map-timeline-rows";

export const THEME_STORAGE_KEY = "crowdsec-map-theme";

export const HOME_STORAGE_KEY = "crowdsec-map-home-location";

export const HONEYPOT_MODE_STORAGE_KEY = "crowdsec-map:honeypot-mode";
export const HIDE_INTERNAL_STORAGE_KEY = "crowdsec-map-hide-internal-ips";

export const HISTORY_GROUP_OPTIONS = [
  ["cidr24", "CIDR /24"],
  ["asn", "ASN"],
  ["ip", "IP"],
  ["scenario", t("Scenario")],
  ["country", t("Country")]
];

export const DECISIONS_FILTER_STORAGE_KEY = "crowdsec-map-decisions-filter";
export const DECISIONS_LIMIT_STORAGE_KEY = "crowdsec-map-decisions-limit";
export const DECISIONS_LIMIT_OPTIONS = [25, 50, 100, 200];

// Saved and recent Decisions searches (part of the browser settings in the backup).
export const SAVED_SEARCHES_STORAGE_KEY = "crowdsec-map-saved-searches";
