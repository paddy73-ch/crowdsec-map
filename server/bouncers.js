import { config } from "./config.js";
import { DOCKER_HINT, SOCKET_SETUP_HINT, isDockerUnavailable, runCscli } from "./actions.js";

// Bouncer status like `cscli bouncers list`: name, type, version, last API pull.
// The LAPI has no public endpoint for this, so it is read with cscli through
// the CrowdSec container (needs CROWDSEC_CONTAINER and the Docker socket).
// A bouncer that stopped pulling keeps its entry, so the app flags it as
// stale after BOUNCER_STALE_MINUTES.

export async function readBouncers(now = Date.now()) {
  const base = { generatedAt: new Date(now).toISOString(), staleMinutes: config.bouncerStaleMinutes, bouncers: [], available: false, problems: 0 };
  if (config.demoMode) return { ...base, warning: "Not available in demo mode" };
  if (!config.crowdsecContainer) return { ...base, warning: `Bouncer status is not enabled. ${SOCKET_SETUP_HINT}` };

  let parsed;
  try {
    const { stdout } = await runCscli(["bouncers", "list", "-o", "json"]);
    parsed = JSON.parse(stdout || "[]");
  } catch (error) {
    if (isDockerUnavailable(error)) return { ...base, warning: DOCKER_HINT };
    const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").slice(-1)[0];
    return { ...base, warning: `cscli failed: ${detail}` };
  }

  const bouncers = normalizeBouncers(parsed, config.bouncerStaleMinutes, now);
  return { ...base, bouncers, available: true, problems: bouncers.filter((item) => item.status !== "ok" && item.status !== "idle").length };
}

const OWN_BOUNCER = /^crowdsec-map(@.+)?$/;

// Never passes api keys on: only the fields shown in the UI.
export function normalizeBouncers(payload, staleMinutes, now = Date.now()) {
  const items = Array.isArray(payload) ? payload : [];
  return items.filter((item) => item && item.name).map((item) => {
    const lastPullTime = Date.parse(item.last_pull || "");
    const lastPull = Number.isFinite(lastPullTime) && lastPullTime > 0 && !String(item.last_pull).startsWith("0001") ? lastPullTime : null;
    const ageSeconds = lastPull === null ? null : Math.max(0, Math.round((now - lastPull) / 1000));
    const revoked = Boolean(item.revoked) || item.valid === false;
    let status = "ok";
    if (revoked) status = "revoked";
    else if (lastPull === null) status = "never";
    else if (staleMinutes > 0 && ageSeconds > staleMinutes * 60) status = "stale";
    // crowdsec-map's own key asks for decisions on demand (Decisions view), so
    // a long pause is normal. Recreating the container also registers the key
    // again as "crowdsec-map@<ip>"; those leftovers never pull either.
    const own = OWN_BOUNCER.test(String(item.name));
    if (own && (status === "stale" || status === "never")) status = "idle";
    return {
      own,
      name: String(item.name),
      type: String(item.type || ""),
      version: String(item.version || ""),
      ip: String(item.ip_address || item.ip || ""),
      lastPull: lastPull === null ? "" : new Date(lastPull).toISOString(),
      ageSeconds,
      revoked,
      status
    };
  }).sort((left, right) => left.name.localeCompare(right.name));
}
