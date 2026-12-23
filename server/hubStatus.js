import { config } from "./config.js";
import { demoHub } from "./demoData.js";
import { DOCKER_HINT, SOCKET_SETUP_HINT, isDockerUnavailable, runCscli, runInCrowdsec } from "./actions.js";

// Hub items (collections, parsers, scenarios ...) installed in CrowdSec and whether a newer
// version exists. Display only: the app never installs, upgrades or removes anything.
//
// Field names and values checked against CrowdSec v1.8.2 (cmd/crowdsec-cli/clihub/items.go,
// pkg/cwhub/state.go): `cscli hub list -o json` answers {"<type>": [{name, local_version,
// local_path, description, status, utf8_status}]} with the types parsers, postoverflows,
// scenarios, contexts, appsec-configs, appsec-rules and collections. `status` is a comma
// list: "enabled", plus "local" for items made by the user (not from the hub), "tainted" for
// hub items edited locally, or "update-available" when the hub index has a newer version.
//
// "update-available" is compared with the local copy of the hub index (.index.json), which
// only changes when `cscli hub update` runs (the CrowdSec image does it at start, package
// installs by cron). An old index hides new versions, so its age is reported next to it.

export const STALE_INDEX_DAYS = 7;
const TYPE_ORDER = ["collections", "scenarios", "parsers", "postoverflows", "contexts", "appsec-configs", "appsec-rules"];
const DEFAULT_INDEX_FILE = "/etc/crowdsec/hub/.index.json";

// Single state of one item: modified (tainted) wins over local, like cscli's own status.
export function itemState(status) {
  const tokens = String(status || "").split(",").map((token) => token.trim());
  if (!tokens.includes("enabled")) return "";
  if (tokens.includes("tainted")) return "modified";
  if (tokens.includes("local")) return "local";
  if (tokens.includes("update-available")) return "outdated";
  return "up-to-date";
}

export function normalizeHub(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const types = [...TYPE_ORDER, ...Object.keys(payload).filter((key) => !TYPE_ORDER.includes(key))];
  const items = [];
  for (const type of types) {
    if (!Array.isArray(payload[type])) continue;
    for (const entry of payload[type]) {
      if (!entry || typeof entry !== "object" || !entry.name) continue;
      const state = itemState(entry.status);
      if (!state) continue;
      items.push({ type, name: String(entry.name), version: String(entry.local_version || "").trim(), state });
    }
  }
  return items;
}

const STATE_ORDER = { modified: 0, outdated: 1, local: 2, "up-to-date": 3 };

export function summarizeHub(items) {
  const count = (state) => items.filter((item) => item.state === state).length;
  const byType = {};
  for (const item of items) byType[item.type] = (byType[item.type] || 0) + 1;
  return {
    total: items.length,
    upToDate: count("up-to-date"),
    outdated: count("outdated"),
    modified: count("modified"),
    local: count("local"),
    byType,
    // Only what needs a look: the rest would be a list of hundreds of lines.
    attention: items
      .filter((item) => item.state !== "up-to-date")
      .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
  };
}

// Age in whole days of the hub index file from its modification time (seconds since 1970), or null.
export function indexAgeDays(mtimeSeconds, now = Date.now()) {
  const seconds = Number(mtimeSeconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.max(0, Math.floor((now / 1000 - seconds) / 86400));
}

async function readIndexAge() {
  try {
    let file = DEFAULT_INDEX_FILE;
    try {
      const { stdout } = await runCscli(["config", "show", "--key", "Config.ConfigPaths.HubIndexFile", "-o", "raw"]);
      const value = stdout.trim().split("\n").pop();
      if (value.startsWith("/")) file = value;
    } catch {
      // keep the default path
    }
    const { stdout } = await runInCrowdsec(["stat", "-c", "%Y", file]);
    return indexAgeDays(stdout.trim());
  } catch {
    return null;
  }
}

export async function readHub() {
  const base = { items: [], available: false, indexAgeDays: null };
  if (config.demoMode) return { ...base, available: true, demoMode: true, ...demoHub() };
  if (!config.crowdsecContainer) return { ...base, warning: `The CrowdSec hub is not read. ${SOCKET_SETUP_HINT}` };
  try {
    const { stdout } = await runCscli(["hub", "list", "-o", "json"]);
    const start = stdout.indexOf("{");
    const items = normalizeHub(JSON.parse(start >= 0 ? stdout.slice(start) : "{}"));
    return { ...base, available: true, items, indexAgeDays: await readIndexAge() };
  } catch (error) {
    if (isDockerUnavailable(error)) return { ...base, warning: DOCKER_HINT };
    const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").slice(-1)[0];
    return { ...base, warning: `cscli failed: ${detail}` };
  }
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function describeHub(info) {
  if (!info.available) return { status: "info", detail: info.warning || "Not available." };
  const summary = summarizeHub(info.items);
  if (summary.total === 0) return { status: "warn", detail: "CrowdSec has no hub items installed (no collections, parsers or scenarios). Without them it detects nothing." };
  const age = info.indexAgeDays;
  const stale = age !== null && age >= STALE_INDEX_DAYS;
  const parts = [`${plural(summary.total, "item", "items")} installed (${plural(summary.byType.collections || 0, "collection", "collections")}, ${plural(summary.byType.scenarios || 0, "scenario", "scenarios")}, ${plural(summary.byType.parsers || 0, "parser", "parsers")})`];
  if (summary.outdated) parts.push(`${summary.outdated} with a newer version in the hub index`);
  if (summary.modified) parts.push(`${summary.modified} changed locally (not replaced by an upgrade)`);
  if (summary.local) parts.push(`${summary.local} of your own`);
  let detail = `${parts.join(", ")}.`;
  if (age === null) detail += " The age of the hub index could not be read, so a missing update is not proof that everything is current.";
  else if (stale) detail += ` The hub index is ${age} days old; newer versions are not visible until it is refreshed (cscli hub update).`;
  else detail += ` Hub index ${age === 0 ? "refreshed today" : `${plural(age, "day", "days")} old`}.`;
  if (summary.outdated) detail += " Upgrade with cscli hub upgrade, then reload CrowdSec; the app changes nothing itself.";
  let status = "ok";
  if (summary.outdated) status = "warn";
  else if (stale || age === null || summary.modified) status = "info";
  return { status, detail, hub: summary };
}

export async function checkHub() {
  return describeHub(await readHub());
}
