import { open, stat } from "node:fs/promises";
import { config } from "./config.js";
import { expandLogFiles } from "./investigation.js";

// Traefik JSON access logs only give the Protection view a website name if the line
// has "RequestHost". Pangolin's CrowdSec template drops that field
// (fields.defaultMode: drop), so every request lands under "unknown host".
// This check looks at the end of each protection log and says so.

const TAIL_BYTES = 64 * 1024;

// Counts Traefik JSON lines with and without RequestHost in a block of log text.
export function countTraefikHostFields(text) {
  let withHost = 0;
  let withoutHost = 0;
  for (const line of String(text || "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    let record;
    try { record = JSON.parse(trimmed); } catch { continue; } // also skips a line cut off at the start of the tail
    if (!record || record.DownstreamStatus === undefined) continue; // not a Traefik access log line
    if (record.RequestHost) withHost += 1;
    else withoutHost += 1;
  }
  return { withHost, withoutHost };
}

export function describeTraefikHosts({ withHost, withoutHost }) {
  if (withoutHost === 0) return null;
  if (withHost > 0) return null; // mixed: at least some lines carry the host, nothing to fix in the config
  return {
    status: "warn",
    detail: "The Traefik access log has no RequestHost field, so all requests are listed under \"unknown host\" in the Protection view. Pangolin's CrowdSec template drops it. Add \"RequestHost: keep\" under accessLog.fields.names in traefik_config.yml and restart Traefik (docs/reverse-proxies.md)."
  };
}

async function readTail(file) {
  const handle = await open(file, "r");
  try {
    const { size } = await stat(file);
    const length = Math.min(size, TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    return buffer.toString("utf8");
  } finally {
    await handle.close();
  }
}

export async function checkTraefikHosts(deps = {}) {
  if (config.demoMode) return null;
  if (config.protectionLogPaths.length === 0) return null;
  const files = await (deps.expandLogFiles || expandLogFiles)(config.protectionLogPaths);
  const total = { withHost: 0, withoutHost: 0 };
  for (const source of files) {
    let text;
    try { text = await (deps.readTail || readTail)(source.file); } catch { continue; }
    const counts = countTraefikHostFields(text);
    total.withHost += counts.withHost;
    total.withoutHost += counts.withoutHost;
  }
  return describeTraefikHosts(total);
}
