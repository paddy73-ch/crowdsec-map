import { HISTORY_GROUP_OPTIONS } from "./constants.js";
import { activeLocale, t } from "../i18n/index.js";

export function formatChangelogDate(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(activeLocale(), { year: "numeric", month: "long", day: "numeric" });
}

export function formatYearMonth(value) {
  return `${value.year}-${String(value.month).padStart(2, "0")}`;
}

export function formatBanSince(value) {
  return formatBanSinceCompact(value);
}

function formatBanSinceCompact(value) {
  if (!value) {
    return "none";
  }

  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) {
    return value;
  }

  const totalMinutes = Math.max(0, Math.round((Date.now() - timestamp) / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return t("{hours}h {value}m ago", { hours, value: pad2(minutes) });
  }
  return t("{minutes}m ago", { minutes });
}

export function formatBanSinceExact(value) {
  if (!value) {
    return "none";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate())
  ].join("-") + ` ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatBanRemaining(value) {
  const seconds = parseDurationSeconds(value);
  if (!Number.isFinite(seconds)) {
    return value ? t("{value} left", { value }) : "none";
  }

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return t("{hours}h {value}m left", { hours, value: pad2(minutes) });
}

export function buildActiveBanTitle(activeBans) {
  if (activeBans?.warning) {
    return t("Active ban lookup failed: {warning}", { warning: activeBans.warning });
  }
  if (!activeBans?.items?.length) {
    return t("No active ban for this IP.");
  }
  return activeBans.items
    .map((ban) => [
      `ID ${ban.id}`,
      ban.scenario,
      ban.origin && t("origin {origin}", { origin: ban.origin }),
      ban.createdAt && t("since {value} ({createdAt})", { value: formatBanSinceExact(ban.createdAt), createdAt: ban.createdAt }),
      ban.duration && t("remaining {value} ({duration})", { value: formatBanRemaining(ban.duration), duration: ban.duration }),
      ban.until && t("until {until}", { until: ban.until })
    ].filter(Boolean).join(" · "))
    .join("\n");
}

function parseDurationSeconds(value) {
  const text = String(value || "");
  if (!text) {
    return NaN;
  }

  let seconds = 0;
  const regex = /(\d+)\s*(d|h|m|s)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const amount = Number(match[1]);
    if (match[2] === "d") {
      seconds += amount * 86400;
    } else if (match[2] === "h") {
      seconds += amount * 3600;
    } else if (match[2] === "m") {
      seconds += amount * 60;
    } else {
      seconds += amount;
    }
  }
  return seconds || NaN;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

export function formatTime(value) {
  if (!value) {
    return "...";
  }
  return new Intl.DateTimeFormat("de-CH", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(value));
}

export function formatRefreshInterval(seconds) {
  if (seconds < 60) {
    return `${seconds}s`;
  }
  return `${seconds / 60}min`;
}

export function getHistoryGroupLabel(groupBy) {
  return HISTORY_GROUP_OPTIONS.find(([value]) => value === groupBy)?.[1] || t("Group");
}

export function formatRelativeTime(value) {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) {
    return "...";
  }

  const diffMinutes = Math.max(0, Math.round((Date.now() - timestamp) / 60000));
  if (diffMinutes < 60) {
    return t("{diffMinutes}m ago", { diffMinutes });
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 48) {
    return t("{diffHours}h ago", { diffHours });
  }
  return t("{value}d ago", { value: Math.round(diffHours / 24) });
}

export function formatCtiScore(value, scale) {
  if (value === null || value === undefined || value === "") {
    return "n/a";
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return "n/a";
  }
  if (scale === "percent") {
    return `${Math.round(number * 100)}%`;
  }
  return `${number}/10`;
}

export function isIpv4(value) {
  const parts = String(value || "").split(".");
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

// Number of addresses in a CIDR network like 203.0.113.0/24 (null when the value is not one).
export function networkAddressCount(value) {
  const [address, prefixText, ...rest] = String(value || "").trim().split("/");
  if (rest.length || !/^\d{1,3}$/.test(prefixText || "")) return null;
  const bits = address.includes(":") ? 128 : 32;
  const prefix = Number(prefixText);
  if (prefix > bits) return null;
  return 2n ** BigInt(bits - prefix);
}
