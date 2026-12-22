import { MAX_TIMELINE_COLUMNS, MAX_TIMELINE_ROWS } from "./constants.js";
import { activeLocale, t } from "../i18n/index.js";

// Active bans are only a reliable reference when the server could read them.
// In demo mode or after a failed lookup the list is empty, so alerts must keep
// the status of their own decision instead of looking "deleted".
export function activeBansKnown(data) {
  return Boolean(data) && !data.demoMode && !String(data.warning || "").includes("active-bans:");
}

// An alert keeps its original decision type forever. If the ban is no longer
// among the active bans, it was deleted (cscli decisions delete) or ran out.
export function getEventStatus(item, banned, bansKnown, endedBans) {
  if (banned.has(item.ip)) return { key: "blocked", label: t("Blocked") };
  if (item.decisionType !== "ban") return { key: "observed", label: t("Observed") };
  // The server watches the active bans: "deleted" = removed with this app, "expired" = ran out, otherwise removed some other way or before the app saw it.
  const ended = endedBans?.[item.ip];
  if (!bansKnown && !ended) return { key: "blocked", label: t("Blocked") };
  if (ended === "deleted") return { key: "deleted", label: t("Deleted") };
  if (ended === "expired") return { key: "expired", label: t("Expired") };
  return { key: "expired", label: t("Ended") };
}

export function groupEventSources(attacks) {
  const sources = new Map();
  for (const attack of attacks) {
    const ip = attack.ip || "unknown";
    const current = sources.get(ip) || { ip, country: attack.country, asn: attack.asn || attack.asName, attempts: 0, scenarios: new Set() };
    current.attempts += Number(attack.count) || 1;
    if (attack.scenario) current.scenarios.add(readableScenario(attack.scenario));
    sources.set(ip, current);
  }
  return [...sources.values()].map((source) => ({ ...source, scenarios: [...source.scenarios].slice(0, 3) })).sort((a, b) => b.attempts - a.attempts);
}

export function buildTrendBuckets(attacks, bucketCount) {
  if (!attacks.length) return Array.from({ length: bucketCount }, (_, index) => ({ key: index, label: "—", count: 0, attacks: [] }));
  let newest = 0;
  let oldest = Number.POSITIVE_INFINITY;
  for (const item of attacks) {
    const timestamp = new Date(item.createdAt).getTime();
    if (!Number.isFinite(timestamp)) continue;
    newest = Math.max(newest, timestamp);
    oldest = Math.min(oldest, timestamp);
  }
  if (!Number.isFinite(oldest) || newest <= oldest) oldest = newest - 3600000;
  const rawStep = Math.max(60000, (newest - oldest) / bucketCount);
  const steps = [60000, 300000, 900000, 1800000, 3600000, 7200000, 10800000, 21600000, 43200000, 86400000];
  const step = steps.find((value) => value >= rawStep) || Math.ceil(rawStep / 86400000) * 86400000;
  const rangeEnd = Math.ceil(newest / step) * step;
  const rangeStart = rangeEnd - bucketCount * step;
  const spansMultipleDays = new Date(rangeStart).toDateString() !== new Date(rangeEnd - 1).toDateString();
  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    const timestamp = rangeStart + index * step;
    const date = new Date(timestamp);
    return {
      key: timestamp,
      label: date.toLocaleTimeString(activeLocale(), { hour: "2-digit", minute: "2-digit" }),
      dateLabel: spansMultipleDays ? date.toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit" }) : "",
      count: 0,
      attacks: []
    };
  });
  for (const item of attacks) {
    const timestamp = new Date(item.createdAt).getTime();
    if (!Number.isFinite(timestamp)) continue;
    const index = Math.min(bucketCount - 1, Math.max(0, Math.floor((timestamp - rangeStart) / step)));
    buckets[index].count += Number(item.count) || 1;
    buckets[index].attacks.push(item);
  }
  return buckets.reverse();
}

// Decision origin of an alert (crowdsec, cscli, CAPI, lists, ...). Alerts without any decision (status "Observed") were
// detected by the local CrowdSec engine, so they count as "crowdsec".
export function alertOrigin(item) {
  return String(item.origin || "").trim() || "crowdsec";
}

export function buildFilterOptions(attacks) {
  const countriesSet = new Set();
  const scenariosSet = new Set();
  const originsSet = new Set();
  for (const item of attacks) {
    if (item.country) countriesSet.add(item.country);
    if (item.scenario) scenariosSet.add(item.scenario);
    originsSet.add(alertOrigin(item));
  }
  return { countries: [...countriesSet].sort(), scenarios: [...scenariosSet].sort(), origins: [...originsSet].sort() };
}

export function filterAttacks(attacks, filters) {
  const needle = filters.query.trim().toLowerCase();
  const ageMs = filters.age === "15m" ? 900000 : filters.age === "1h" ? 3600000 : filters.age === "24h" ? 86400000 : 0;
  const now = Date.now();
  return attacks.filter((item) => {
    if (filters.country !== "all" && item.country !== filters.country) return false;
    if (filters.scenario !== "all" && item.scenario !== filters.scenario) return false;
    if (filters.origin && filters.origin !== "all" && alertOrigin(item) !== filters.origin) return false;
    if (ageMs && now - new Date(item.createdAt).getTime() > ageMs) return false;
    if (!needle) return true;
    return [item.ip, item.country, item.scenario, item.asn, item.asName].some((value) => String(value || "").toLowerCase().includes(needle));
  });
}

export function buildAnomaly(attacks) {
  if (attacks.length < 8) return "";
  const scenarios = groupCounts(attacks, "scenario");
  const top = scenarios[0];
  const totalAttempts = attacks.reduce((total, item) => total + Number(item.count || 1), 0);
  if (!top || !totalAttempts || top.count / totalAttempts < 0.45) return "";
  return t("{scenario} accounts for {percent}% of the filtered attempts.", { scenario: readableScenario(top.label), percent: Math.round((top.count / totalAttempts) * 100) });
}

export function readableScenario(value) {
  return String(value || t("Unknown")).replace(/^crowdsecurity\//, "").replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function buildRankings(attacks, activeBans) {
  return {
    countries: groupCounts(attacks, "country"),
    ips: groupCounts(attacks, "ip"),
    scenarios: groupCounts(attacks, "scenario"),
    bans: activeBans.map((ban) => ({
      label: ban.ip,
      count: 1,
      meta: ban.duration || "active",
      detail: [ban.country, ban.scenario].filter(Boolean).join(" · ")
    }))
  };
}

export function groupCounts(items, field) {
  const counts = new Map();
  for (const item of items) {
    const key = item[field] || "unknown";
    counts.set(key, (counts.get(key) || 0) + Number(item.count || 1));
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => {
      if (b.count !== a.count) {
        return b.count - a.count;
      }
      return a.label.localeCompare(b.label);
    });
}

export function compactTimelineAttacks(attacks) {
  const groups = new Map();

  for (const attack of attacks) {
    const minute = getMinuteKey(attack.createdAt);
    const ip = attack.ip || "unknown";
    const key = `${ip}|${minute}`;
    const count = Number(attack.count || 1);
    const existing = groups.get(key);

    if (existing) {
      existing.totalCount += count;
      existing.attacks.push(attack);
      existing.scenarioCounts.set(attack.scenario, (existing.scenarioCounts.get(attack.scenario) || 0) + count);
      if (new Date(attack.createdAt) > new Date(existing.createdAt)) {
        existing.createdAt = attack.createdAt;
        existing.country = attack.country || existing.country;
      }
      existing.scenario = getTopScenario(existing.scenarioCounts);
      continue;
    }

    groups.set(key, {
      ...attack,
      id: `timeline-${key}`,
      ip,
      totalCount: count,
      attacks: [attack],
      scenarioCounts: new Map([[attack.scenario, count]])
    });
  }

  return [...groups.values()]
    .map(({ scenarioCounts, ...attack }) => ({
      ...attack,
      scenario: getTopScenario(scenarioCounts)
    }))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, MAX_TIMELINE_COLUMNS * MAX_TIMELINE_ROWS);
}

function getMinuteKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "unknown";
  }
  date.setSeconds(0, 0);
  return date.toISOString();
}

function getTopScenario(counts) {
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "unknown";
}
