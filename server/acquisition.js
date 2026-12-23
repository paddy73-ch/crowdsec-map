import { config } from "./config.js";
import { demoAcquisition } from "./demoData.js";
import { DOCKER_HINT, SOCKET_SETUP_HINT, isDockerUnavailable, runCscli } from "./actions.js";

// Field names checked against CrowdSec v1.8.2 (cmd/crowdsec-cli/climetrics/statacquis.go):
// reads, parsed, unparsed, pour, whitelisted; the key is "<datasource type>:<source>".
// Log sources CrowdSec reads, from `cscli metrics show acquisition -o json`:
// per source (file, docker container, journald ...) the lines read, parsed,
// not parsed and poured into scenario buckets. The counters start at zero
// whenever CrowdSec restarts, so low numbers are normal and no error.
// Only logs that the CrowdSec of this map reads show up. A honeypot with its
// own agent keeps its logs there and only reports alerts to the LAPI.

const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

// Accepts {"acquisition": {source: {...}}} or the bare {source: {...}}.
export function normalizeAcquisition(payload) {
  const table = payload && typeof payload === "object" && payload.acquisition && typeof payload.acquisition === "object" ? payload.acquisition : payload;
  if (!table || typeof table !== "object" || Array.isArray(table)) return [];
  return Object.entries(table)
    .filter(([, value]) => value && typeof value === "object")
    .map(([source, value]) => {
      const reads = num(value.reads ?? value.lines_read);
      const parsed = num(value.parsed ?? value.lines_parsed);
      const unparsed = num(value.unparsed ?? value.lines_unparsed);
      const poured = num(value.pour ?? value.poured ?? value.lines_poured_to_bucket);
      const whitelisted = num(value.whitelisted);
      const separator = source.indexOf(":");
      const type = separator > 0 ? source.slice(0, separator) : "";
      const name = separator > 0 ? source.slice(separator + 1) : source;
      let flag = "";
      if (reads === 0) flag = "nothing-read";
      else if (parsed === 0 && whitelisted === 0) flag = "nothing-parsed";
      return { source, type, name, reads, parsed, unparsed, poured, whitelisted, flag };
    })
    .sort((a, b) => b.reads - a.reads || a.source.localeCompare(b.source));
}

export async function readAcquisition() {
  const base = { sources: [], available: false };
  if (config.demoMode) return { ...base, available: true, demoMode: true, sources: normalizeAcquisition(demoAcquisition()) };
  if (!config.crowdsecContainer) return { ...base, warning: `Log sources are not enabled. ${SOCKET_SETUP_HINT}` };
  try {
    const { stdout } = await runCscli(["metrics", "show", "acquisition", "-o", "json"]);
    return { ...base, available: true, sources: normalizeAcquisition(JSON.parse(stdout || "{}")) };
  } catch (error) {
    if (isDockerUnavailable(error)) return { ...base, warning: DOCKER_HINT };
    const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").slice(-1)[0];
    return { ...base, warning: `cscli failed: ${detail}` };
  }
}

export async function checkAcquisition() {
  const info = await readAcquisition();
  if (!info.available) return { status: "info", detail: info.warning || "Not available." };
  if (info.sources.length === 0) return { status: "warn", detail: "CrowdSec reports no log source. Without acquisition (acquis.yaml) it reads nothing and cannot detect attacks. A CrowdSec that has just started may need a minute." };
  const flagged = info.sources.filter((item) => item.flag);
  const lines = info.sources.reduce((sum, item) => sum + item.reads, 0);
  const note = flagged.length
    ? ` ${flagged.length} without ${flagged.some((item) => item.flag === "nothing-read") ? "lines read or " : ""}parsed lines: ${flagged.slice(0, 3).map((item) => item.source).join(", ")}${flagged.length > 3 ? ` and ${flagged.length - 3} more` : ""}. The counters restart with CrowdSec, so quiet logs are normal; a log that is read but never parsed needs a matching parser.`
    : "";
  return { status: flagged.length ? "info" : "ok", detail: `${info.sources.length} log source${info.sources.length === 1 ? "" : "s"}, ${lines.toLocaleString("en-US")} lines read since CrowdSec started.${note}`, sources: info.sources };
}
