import { BAN_DURATIONS, actionError, assertActionsAvailable, banIp, readAllowlists } from "./actions.js";
import { readWaveIps } from "./history.js";
import { assertBanAllowed } from "./mcpWrite.js";
import { readPublicTargetIp } from "./publicIp.js";
import { readActiveBans } from "./sources.js";

// Most addresses one click may ban. A bigger wave is refused, not cut, so nothing is banned half-way unseen.
export const WAVE_BAN_LIMIT = 300;

// Sorts the addresses of a wave: which would be banned, which are already banned, which are protected.
// Protected = internal, this server, the caller, own devices, allowlisted (same rules as a single ban).
export async function planWaveBan(body = {}, context = {}, deps = {}) {
  const wave = await (deps.readWaveIps || readWaveIps)(body);
  if (!wave) throw actionError("This wave is no longer in the history. Refresh the list.", 404);
  if (wave.ips.length > WAVE_BAN_LIMIT) throw actionError(`This wave has ${wave.ips.length} addresses, more than the ${WAVE_BAN_LIMIT} one click may ban.`, 413);

  let banned = new Set();
  try {
    banned = new Set(((await (deps.readActiveBans || readActiveBans)()) || []).map((item) => String(item.value || item.ip || "")));
  } catch {
    // Ban list unreadable: ban everything that is not protected; a repeated ban only extends the decision.
  }
  // Read the target address and the allowlists once, not once per address.
  const target = await (deps.readPublicTargetIp || readPublicTargetIp)();
  let lists = { lists: [] };
  try {
    lists = await (deps.readAllowlists || readAllowlists)();
  } catch {
    // Allowlists unreadable (no Docker socket): banning needs it as well and fails on its own.
  }
  const check = { readPublicTargetIp: async () => target, readAllowlists: async () => lists };

  const toBan = [];
  const alreadyBanned = [];
  const protectedIps = [];
  for (const ip of wave.ips) {
    if (banned.has(ip)) {
      alreadyBanned.push(ip);
      continue;
    }
    try {
      await (deps.assertBanAllowed || assertBanAllowed)(ip, context, check);
      toBan.push(ip);
    } catch (error) {
      if (error.status !== 403) throw error;
      protectedIps.push({ ip, reason: error.message.replace(/^Refused: /, "") });
    }
  }
  return { provider: wave.provider, asNumber: wave.asNumber, scenario: wave.scenario, total: wave.ips.length, toBan, alreadyBanned, protected: protectedIps };
}

// Bans every unprotected address of the wave for a limited time. `dryRun` only returns the plan.
export async function banWave(body = {}, context = {}, deps = {}) {
  assertActionsAvailable();
  const duration = String(body.duration || "");
  if (!BAN_DURATIONS.includes(duration)) throw actionError(`Duration must be one of ${BAN_DURATIONS.join(", ")}`);
  const plan = await planWaveBan(body, context, deps);
  const summary = { provider: plan.provider, scenario: plan.scenario, total: plan.total, alreadyBanned: plan.alreadyBanned.length, protected: plan.protected };
  if (body.dryRun === true) return { ...summary, dryRun: true, wouldBan: plan.toBan.length };

  const reason = `Attack wave: ${plan.provider} / ${plan.scenario}`.slice(0, 120);
  const ban = deps.banIp || banIp;
  let banned = 0;
  const failed = [];
  for (const ip of plan.toBan) {
    try {
      await ban(ip, duration, reason);
      banned += 1;
    } catch (error) {
      // No CrowdSec container configured: every further ban fails the same way.
      if (banned === 0 && failed.length === 0 && error.status === 501) throw error;
      failed.push({ ip, error: error.message });
      if (failed.length >= 5 && banned === 0) break;
    }
  }
  return { ...summary, duration, banned, failed };
}
