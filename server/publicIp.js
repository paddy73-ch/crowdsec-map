import { config } from "./config.js";
import { userAgent } from "./version.js";

const PROVIDERS = [
  "https://api.ipify.org",
  "https://icanhazip.com",
  "https://ifconfig.me/ip"
];

let cache = {
  ip: "",
  source: "none",
  checkedAt: 0,
  warning: ""
};

function fixedResult() {
  if (config.publicTargetIp) {
    return { ip: config.publicTargetIp, source: "env", warning: "" };
  }
  if (!config.publicTargetIpAuto) {
    return { ip: "", source: "disabled", warning: "" };
  }
  return null;
}

function cachedResult() {
  return { ip: cache.ip, source: cache.source, warning: cache.warning };
}

function cacheIsFresh() {
  const maxAgeMs = Math.max(1, config.publicTargetIpRefreshMinutes) * 60 * 1000;
  return Boolean(cache.ip) && Date.now() - cache.checkedAt < maxAgeMs;
}

// One lookup at a time: callers that arrive while it runs share it. Each provider may take up to 5 seconds.
let refreshing = null;

function refreshPublicIp() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const errors = [];
    for (const provider of PROVIDERS) {
      try {
        const ip = await fetchPublicIp(provider);
        cache = { ip, source: "auto", checkedAt: Date.now(), warning: "" };
        return cachedResult();
      } catch (error) {
        errors.push(`${new URL(provider).hostname}: ${error.message}`);
      }
    }
    cache = { ip: cache.ip, source: cache.ip ? "cached" : "unavailable", checkedAt: Date.now(), warning: errors.join(" | ") };
    return cachedResult();
  })().finally(() => { refreshing = null; });
  return refreshing;
}

// For the ban protection: waits for a fresh answer when the stored one is too old.
export async function readPublicTargetIp() {
  const fixed = fixedResult();
  if (fixed) return fixed;
  if (cacheIsFresh()) return cachedResult();
  return refreshPublicIp();
}

// For the dashboard: answers at once with what is known. A stale or missing address is looked up in the
// background, so the map never waits for an outside service (three providers, up to 15 seconds).
export function peekPublicTargetIp() {
  const fixed = fixedResult();
  if (fixed) return fixed;
  if (!cacheIsFresh()) refreshPublicIp().catch(() => {});
  return cache.ip || cache.checkedAt ? cachedResult() : { ip: "", source: "pending", warning: "" };
}

async function fetchPublicIp(provider) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(provider, {
      headers: { "User-Agent": userAgent },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const ip = (await response.text()).trim();
    if (!isPublicIpText(ip)) {
      throw new Error("invalid IP response");
    }
    return ip;
  } finally {
    clearTimeout(timeout);
  }
}

function isPublicIpText(value) {
  return isIpv4(value) || isIpv6(value);
}

function isIpv4(value) {
  const parts = String(value || "").split(".");
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

function isIpv6(value) {
  return /^[0-9a-f:]+$/i.test(value) && value.includes(":") && value.length <= 45;
}
