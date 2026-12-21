import { config } from "./config.js";

// Origins that a honeypot scenario may override. CAPI, lists and manual bans keep their own origin.
const OVERRIDABLE_ORIGINS = new Set(["", "crowdsec"]);

export function isHoneypotScenario(scenario, patterns = config.honeypotScenarios) {
  const name = String(scenario || "").toLowerCase();
  return Boolean(name) && patterns.some((pattern) => pattern && name.includes(String(pattern).toLowerCase()));
}

// CrowdSec reports honeypot hits as origin "crowdsec"; the scenario name tells them apart.
export function resolveOrigin(origin, scenario, patterns = config.honeypotScenarios) {
  const current = String(origin || "").trim();
  if (OVERRIDABLE_ORIGINS.has(current.toLowerCase()) && isHoneypotScenario(scenario, patterns)) return "honeypot";
  return current;
}
