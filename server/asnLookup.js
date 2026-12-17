import { Resolver } from "node:dns/promises";
import net from "node:net";
import { config } from "./config.js";
import { isInternalIp } from "./internalIp.js";

// CrowdSec adds the AS name to alerts it detects itself. Alerts that were
// injected through the LAPI (for example by the Home Assistant login-ban
// script) carry none. For those the AS is looked up here through the free
// Team Cymru IP-to-ASN DNS service. Results are cached in memory.
const POSITIVE_TTL_MS = 24 * 60 * 60 * 1000;
// A failed lookup is only remembered briefly, so a single DNS hiccup does not
// hide the provider for long. "No such AS" answers are final for longer.
const NEGATIVE_TTL_MS = 60 * 1000;
const NOT_FOUND_TTL_MS = 60 * 60 * 1000;
const WARN_INTERVAL_MS = 10 * 60 * 1000;
const MAX_LOOKUPS_PER_CALL = 40;
const CONCURRENCY = 6;
const MAX_CACHE_ENTRIES = 5000;

const cache = new Map();
let resolver = null;
let lastWarnAt = 0;

export function parseOriginTxt(record) {
  const parts = String(record || "").split("|").map((part) => part.trim());
  const asn = parts[0]?.split(/\s+/)[0] || "";
  if (!/^\d+$/.test(asn)) return null;
  return { asn, country: /^[A-Za-z]{2}$/.test(parts[2] || "") ? parts[2].toUpperCase() : "" };
}

export function parseAsNameTxt(record) {
  const name = String(record || "").split("|")[4]?.trim() || "";
  return name.replace(/,\s*[A-Z]{2}$/, "");
}

export function originQueryName(ip) {
  if (net.isIPv4(ip)) {
    return `${ip.split(".").reverse().join(".")}.origin.asn.cymru.com`;
  }
  if (net.isIPv6(ip)) {
    const [head, tail = ""] = ip.toLowerCase().split("::");
    const headGroups = head ? head.split(":") : [];
    const tailGroups = tail ? tail.split(":") : [];
    if (ip.includes(".")) return "";
    const groups = ip.includes("::")
      ? [...headGroups, ...Array(8 - headGroups.length - tailGroups.length).fill("0"), ...tailGroups]
      : headGroups;
    const nibbles = groups.map((group) => group.padStart(4, "0")).join("");
    return `${nibbles.split("").reverse().join(".")}.origin6.asn.cymru.com`;
  }
  return "";
}

function defaultResolveTxt(name) {
  resolver ||= new Resolver({ timeout: 3000, tries: 2 });
  return resolver.resolveTxt(name).then((records) => records.map((chunks) => chunks.join("")));
}

export async function lookupAsn(ip, resolveTxt = defaultResolveTxt) {
  const queryName = originQueryName(ip);
  if (!queryName) return null;
  const origin = parseOriginTxt((await resolveTxt(queryName))[0]);
  if (!origin) return null;
  let name = "";
  try {
    name = parseAsNameTxt((await resolveTxt(`AS${origin.asn}.asn.cymru.com`))[0]);
  } catch {
    // The number alone is still useful.
  }
  return { asName: name ? `AS${origin.asn} ${name}` : `AS${origin.asn}`, country: origin.country };
}

async function cachedLookup(ip, resolveTxt, now) {
  const hit = cache.get(ip);
  if (hit && hit.expiresAt > now) return hit.value;
  let value = null;
  let failed = false;
  // One retry: a single dropped UDP packet should not leave the AS blank.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      value = await lookupAsn(ip, resolveTxt);
      failed = false;
      break;
    } catch (error) {
      failed = true;
      // ENOTFOUND / ENODATA mean "no record", which a retry will not change.
      if (error?.code === "ENOTFOUND" || error?.code === "ENODATA") {
        failed = false;
        break;
      }
      if (Date.now() - lastWarnAt > WARN_INTERVAL_MS && attempt === 1) {
        lastWarnAt = Date.now();
        console.warn(`ASN lookup for ${ip} failed: ${error?.code || error?.message}`);
      }
    }
  }
  const ttl = value ? POSITIVE_TTL_MS : failed ? NEGATIVE_TTL_MS : NOT_FOUND_TTL_MS;
  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(ip, { value, expiresAt: now + ttl });
  return value;
}

// Fills asName (and a missing country) of alerts that have none. Never throws:
// a failing DNS lookup just leaves the alert as it was.
export async function enrichAsn(alerts, options = {}) {
  const enabled = options.enabled ?? (config.asnLookupEnabled && !config.demoMode);
  if (!enabled) return alerts;
  const resolveTxt = options.resolveTxt || defaultResolveTxt;
  const now = options.now ?? Date.now();

  const missing = alerts.filter((alert) => alert.ip && !alert.asName && !isInternalIp(alert.ip) && originQueryName(alert.ip));
  const ips = [...new Set(missing.map((alert) => alert.ip))];
  const fresh = ips.filter((ip) => !(cache.get(ip)?.expiresAt > now)).slice(0, MAX_LOOKUPS_PER_CALL);
  const allowed = new Set(ips.filter((ip) => cache.get(ip)?.expiresAt > now || fresh.includes(ip)));

  // Lookups that are still running after the budget finish in the background
  // and are cached, so the dashboard never waits long for a slow resolver.
  const queue = [...fresh];
  const workers = Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    while (queue.length) await cachedLookup(queue.shift(), resolveTxt, now);
  }));
  await Promise.race([workers, new Promise((resolve) => setTimeout(resolve, options.budgetMs ?? 3000).unref())]);

  for (const alert of missing) {
    if (!allowed.has(alert.ip)) continue;
    const found = cache.get(alert.ip)?.value;
    if (!found) continue;
    alert.asName = found.asName;
    if (!alert.country && found.country) alert.country = found.country;
  }
  return alerts;
}

// How many AS names are cached: proof that lookups work in this container.
export function asnCacheStats() {
  let found = 0;
  for (const entry of cache.values()) if (entry.value) found += 1;
  return { found, total: cache.size };
}

export function clearAsnCache() {
  cache.clear();
}
