import { BlockList, isIP } from "node:net";
import { BAN_DURATIONS, actionError, allowlistIp, banIp, deleteDecisionsForIp, readAllowlists, removeFromAllowlist, validateIp } from "./actions.js";
import { config } from "./config.js";
import { isInternalIp } from "./internalIp.js";
import { findOwnDevice, ownDeviceWarning } from "./ownDevices.js";
import { readPublicTargetIp } from "./publicIp.js";
import { getWriteSettings } from "./mcpStore.js";
import { MCP_SETTING_KEYS, SETTING_DEFS, SETTING_GROUPS, listRuntimeSettings, updateRuntimeSettings } from "./runtimeSettings.js";
import { correctScenarioLists } from "./settingsSync.js";
import { banWave } from "./waveBan.js";
import { unwrapUntrusted, wrapUntrusted } from "./mcpUntrusted.js";

// Write tools of the MCP server. Each one only runs when ALL of these hold:
//   1. ACTIONS_ENABLED=true (the same switch as the buttons in the app) and not demo mode
//   2. Settings > AI access: "Allow actions" master switch is on
//   3. the switch of this one tool is on
//   4. the token has the level "read + actions"
// Banning and allowlisting also refuse addresses that would lock you out or are protected.

const MAX_WRITES_PER_HOUR = 20;
const writeLog = new Map();
let afterWrite = () => {};

// index.js registers a function that drops the dashboard caches after a change.
export function onMcpWrite(callback) {
  afterWrite = callback;
}

export function resetWriteLimits() {
  writeLog.clear();
}

function takeRateSlot(tokenId, now = Date.now()) {
  const recent = (writeLog.get(tokenId) || []).filter((time) => now - time < 3_600_000);
  if (recent.length >= MAX_WRITES_PER_HOUR) {
    throw actionError(`Rate limit: at most ${MAX_WRITES_PER_HOUR} changes per hour per token. Try again later.`, 429);
  }
  recent.push(now);
  writeLog.set(tokenId, recent);
}

function inAllowlists(ip, lists) {
  const blocks = new BlockList();
  for (const list of lists) {
    for (const item of list.items || []) {
      const [address, prefix] = String(item.value).split("/");
      const family = isIP(address) === 6 ? "ipv6" : "ipv4";
      if (!isIP(address)) continue;
      if (prefix === undefined) blocks.addAddress(address, family);
      else blocks.addSubnet(address, Number(prefix), family);
    }
  }
  return blocks.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");
}

// Addresses that must never be banned through the AI. Throws with the reason.
export async function assertBanAllowed(ip, context = {}, deps = {}) {
  if (isInternalIp(ip)) throw actionError("Refused: internal addresses (LAN, loopback, VPN) are protected.", 403);
  const caller = String(context.ip || "").replace(/^::ffff:/, "");
  if (caller && caller === ip) throw actionError("Refused: this is the address the request came from.", 403);
  const own = findOwnDevice(ip);
  if (own) throw actionError(`Refused: ${ownDeviceWarning(own)}`, 403);
  const target = (await (deps.readPublicTargetIp || readPublicTargetIp)()).ip;
  if (target && target === ip) throw actionError("Refused: this is this server's own public address.", 403);
  try {
    const lists = (await (deps.readAllowlists || readAllowlists)()).lists || [];
    if (inAllowlists(ip, lists)) throw actionError("Refused: this address is on an allowlist.", 403);
  } catch (error) {
    if (error.status === 403) throw error;
    // Allowlists unreadable (no Docker socket): ban needs cscli anyway and fails on its own.
  }
}

function ipSchema() {
  return { type: "string", description: "IPv4 or IPv6 address" };
}

export const WRITE_TOOL_DEFS = [
  {
    name: "ban_ip",
    description: "Ban one IP for a limited time (15m, 1h, 4h, 24h or 7d; never permanent). Refuses internal addresses, this server's own address, the caller's address and anything on an allowlist.",
    inputSchema: {
      type: "object",
      properties: { ip: ipSchema(), duration: { type: "string", enum: BAN_DURATIONS }, reason: { type: "string", description: "Short reason, shown in CrowdSec" } },
      required: ["ip", "duration"]
    },
    run: async (args, context) => {
      const ip = validateIp(args.ip);
      await assertBanAllowed(ip, context);
      return banIp(ip, args.duration, args.reason ? `MCP: ${args.reason}` : "MCP: banned by AI assistant");
    }
  },
  {
    name: "delete_decisions",
    description: "Remove every active decision (ban) of one IP. The IP can be banned again if it keeps attacking.",
    inputSchema: { type: "object", properties: { ip: ipSchema() }, required: ["ip"] },
    run: async (args) => deleteDecisionsForIp(args.ip)
  },
  {
    name: "allowlist_ip",
    description: "Put one IP on the allowlist for 15m, 1h or 24h (it is also unbanned). The entry expires by itself.",
    inputSchema: { type: "object", properties: { ip: ipSchema(), duration: { type: "string", enum: ["15m", "1h", "24h"] } }, required: ["ip", "duration"] },
    run: async (args) => {
      if (!["15m", "1h", "24h"].includes(args.duration)) throw actionError("Duration must be 15m, 1h or 24h. Permanent allowlisting uses allowlist_permanent.");
      return allowlistIp(args.ip, args.duration);
    }
  },
  {
    name: "allowlist_permanent",
    description: "Put one IP on the allowlist permanently (it is also unbanned). Stays until someone removes it.",
    inputSchema: { type: "object", properties: { ip: ipSchema() }, required: ["ip"] },
    run: async (args) => allowlistIp(args.ip, "permanent")
  },
  {
    name: "allowlist_remove",
    description: "Remove one entry (IP or CIDR range) from an allowlist.",
    inputSchema: { type: "object", properties: { list: { type: "string", description: "Allowlist name" }, value: { type: "string", description: "IP or CIDR range" } }, required: ["list", "value"] },
    run: async (args) => removeFromAllowlist(args.list, args.value)
  },
  {
    name: "ban_wave",
    description: "Ban every address of one attack wave (see get_waves) for a limited time (15m, 1h, 4h, 24h or 7d; never permanent). Internal, own, allowlisted and already banned addresses are skipped, and a wave of more than 300 addresses is refused. dryRun defaults to true and only reports what would be banned: show that to the user, and call again with dryRun false only after the user agreed to exactly that wave and duration.",
    inputSchema: {
      type: "object",
      properties: {
        asNumber: { description: "AS number of the wave, from get_waves" },
        scenario: { type: "string", description: "Scenario of the wave, from get_waves" },
        firstSeen: { type: "string", description: "firstSeen of the wave, from get_waves" },
        duration: { type: "string", enum: BAN_DURATIONS },
        dryRun: { type: "boolean", description: "Default true: only preview. false really bans." }
      },
      required: ["asNumber", "scenario", "firstSeen", "duration"]
    },
    run: async (args, context) => {
      // get_waves hands the model a wrapped scenario value (see mcpUntrusted.js); unwrap it back to the
      // raw text before it is used to look the wave up again, since that lookup is an exact match against
      // the unwrapped text stored in the history database, never re-rendered as an instruction.
      const scenario = unwrapUntrusted(args.scenario);
      const result = await banWave({ asNumber: args.asNumber, scenario, firstSeen: args.firstSeen, duration: args.duration, dryRun: args.dryRun !== false }, context);
      return { ...result, scenario: wrapUntrusted(result.scenario) };
    }
  },
  {
    name: "set_config",
    description: `Change settings of this instance while it runs. Only these can be changed: ${MCP_SETTING_KEYS.join(", ")}. Login, tokens, passwords, webhook and Gotify URLs, API keys and the MCP switches can never be changed here. The settings are in groups and every group has its own switch in Settings > AI access; a setting of a switched-off group is refused. A value of null goes back to the value of the env file. Call get_config first to see the current values and which groups are switched on.`,
    inputSchema: {
      type: "object",
      properties: { settings: { type: "object", description: "Setting name to new value, for example {\"banNotifyOrigins\": [\"crowdsec\", \"CAPI\"]}", additionalProperties: true } },
      required: ["settings"]
    },
    run: async (args) => {
      if (!args.settings || typeof args.settings !== "object" || Array.isArray(args.settings)) throw actionError("settings must be an object");
      // Only settings of groups that are switched on in Settings > AI access. One blocked key changes nothing.
      const write = await getWriteSettings();
      const blocked = Object.keys(args.settings).filter((key) => SETTING_DEFS[key]?.group && !write.settingGroups[SETTING_DEFS[key].group]);
      if (blocked.length > 0) {
        const names = [...new Set(blocked.map((key) => SETTING_GROUPS[SETTING_DEFS[key].group].label))].join(", ");
        throw actionError(`Changing ${blocked.join(", ")} is switched off: the settings group "${names}" has its own switch in Settings > AI access. Nothing was changed.`, 403);
      }
      await updateRuntimeSettings(args.settings, undefined, { mcp: true });
      const corrected = await correctScenarioLists();
      return { settings: listRuntimeSettings(), ...(corrected.length ? { corrected: corrected.map((item) => ({ key: item.key, fixed: item.fixed })) } : {}) };
    }
  }
];

// Why this write tool may not run right now (null = allowed).
export async function writeBlockReason(name, token) {
  if (config.demoMode) return "Actions are disabled in demo mode.";
  // Changing settings does not touch CrowdSec, so it does not need ACTIONS_ENABLED.
  if (name !== "set_config" && !config.actionsEnabled) return "Actions are off. Set ACTIONS_ENABLED=true on the server.";
  const write = await getWriteSettings();
  if (!write.enabled) return "Write access is switched off in Settings > AI access.";
  if (!write.tools[name]) return `The function ${name} is switched off in Settings > AI access.`;
  if (token?.level !== "actions") return "This token is read only. Create a token with \"read + actions\".";
  return null;
}

export async function runWriteTool(tool, args, token, context) {
  const reason = await writeBlockReason(tool.name, token);
  if (reason) throw actionError(reason, 403);
  takeRateSlot(token.id);
  const result = await tool.run(args, context);
  afterWrite();
  return { ok: true, ...result };
}
