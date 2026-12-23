import { isIP } from "node:net";
import { ALLOWLIST_NAME, BAN_DURATIONS, SOCKET_SETUP_HINT, actionError, addToAllowlist, cscliError, readAllowlists, runCscli } from "./actions.js";
import { config } from "./config.js";
import { readPublicTargetIp } from "./publicIp.js";
import { invalidateDecisionCache } from "./sources.js";

// Network (CIDR range) bans. A range ban blocks many addresses at once, so the rules are strict:
// only IPv4 /16 to /31 and IPv6 /48 to /127, and never a range that contains an internal
// address, the caller's address, this server's public address or anything on an allowlist.

export const MIN_PREFIX = { 4: 16, 6: 48 };
const MAX_PREFIX = { 4: 31, 6: 127 };
const BITS = { 4: 32, 6: 128 };

function parseIpv4(text) {
  return text.split(".").reduce((value, part) => (value << 8n) + BigInt(part), 0n);
}

function parseIpv6(text) {
  let address = text.toLowerCase().replace(/%.*$/, "");
  const embedded = address.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (embedded) {
    const v4 = parseIpv4(embedded[2]);
    address = `${embedded[1]}${(v4 >> 16n).toString(16)}:${(v4 & 0xffffn).toString(16)}`;
  }
  const [head, tail, ...rest] = address.split("::");
  if (rest.length) return null;
  const left = head ? head.split(":") : [];
  const right = tail === undefined ? [] : tail ? tail.split(":") : [];
  const fill = tail === undefined ? 0 : 8 - left.length - right.length;
  if (fill < 0 || (tail === undefined && left.length !== 8)) return null;
  const groups = [...left, ...Array(fill).fill("0"), ...right];
  if (groups.length !== 8) return null;
  return groups.reduce((value, group) => (value << 16n) + BigInt(`0x${group}`), 0n);
}

function parseAddress(text) {
  const version = isIP(text);
  if (!version) return null;
  return { version, value: version === 4 ? parseIpv4(text) : parseIpv6(text) };
}

function formatAddress(version, value) {
  if (version === 4) return [24n, 16n, 8n, 0n].map((shift) => String((value >> shift) & 255n)).join(".");
  const groups = Array.from({ length: 8 }, (_, index) => Number((value >> BigInt((7 - index) * 16)) & 0xffffn).toString(16));
  // Compress the longest run of zero groups (two or more).
  let best = { start: -1, length: 0 };
  for (let index = 0; index < 8;) {
    if (groups[index] !== "0") { index += 1; continue; }
    let end = index;
    while (end < 8 && groups[end] === "0") end += 1;
    if (end - index > best.length) best = { start: index, length: end - index };
    index = end;
  }
  if (best.length < 2) return groups.join(":");
  return `${groups.slice(0, best.start).join(":")}::${groups.slice(best.start + best.length).join(":")}`;
}

// "203.0.113.0/24" to { version, prefix, start, end, text }. Throws a 400 error for anything else.
// Host bits must be zero, so a typo like 203.0.113.5/24 is not silently widened.
export function parseNetwork(value) {
  const text = String(value || "").trim();
  const [address, prefixText, ...rest] = text.split("/");
  const parsed = parseAddress(address);
  if (!parsed || rest.length || !/^\d{1,3}$/.test(prefixText || "")) throw actionError("A network like 203.0.113.0/24 is required");
  const prefix = Number(prefixText);
  const { version } = parsed;
  if (prefix < MIN_PREFIX[version] || prefix > MAX_PREFIX[version]) {
    throw actionError(`Refused: ${version === 4 ? "IPv4 networks must be between /16 and /31" : "IPv6 networks must be between /48 and /127"}. Larger networks would block too many addresses.`, 403);
  }
  const hostBits = BigInt(BITS[version] - prefix);
  const mask = ((1n << hostBits) - 1n);
  const start = parsed.value & ~mask;
  if (start !== parsed.value) throw actionError(`The address has bits set outside the network. Did you mean ${formatAddress(version, start)}/${prefix}?`);
  return { version, prefix, start, end: start | mask, text: `${formatAddress(version, start)}/${prefix}` };
}

// An IP or CIDR as range, without the size limits (used for the allowlists and protected ranges).
export function toRange(value) {
  const text = String(value || "").trim();
  const [address, prefixText] = text.split("/");
  const parsed = parseAddress(address);
  if (!parsed) return null;
  const bits = BITS[parsed.version];
  const prefix = prefixText === undefined ? bits : Number(prefixText);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) return null;
  const mask = (1n << BigInt(bits - prefix)) - 1n;
  const start = parsed.value & ~mask;
  return { version: parsed.version, start, end: start | mask };
}

export const overlaps = (a, b) => a.version === b.version && a.start <= b.end && b.start <= a.end;

// Never to be covered by a ban: private, loopback, link-local, CGNAT and IPv6 unique-local space.
const PROTECTED_RANGES = ["10.0.0.0/8", "127.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "100.64.0.0/10", "::1/128", "fc00::/7", "fe80::/10"].map(toRange);

export function touchesInternalSpace(range) {
  return PROTECTED_RANGES.some((item) => overlaps(range, item));
}

// Throws when the network must not be banned. Same reasons as for a single IP, but "touches" instead of "is".
export async function assertNetworkBanAllowed(network, context = {}, deps = {}) {
  const range = typeof network === "string" ? parseNetwork(network) : network;
  if (touchesInternalSpace(range)) throw actionError("Refused: this network contains internal addresses (LAN, loopback, VPN).", 403);
  const caller = toRange(String(context.ip || "").replace(/^::ffff:/, ""));
  if (caller && overlaps(range, caller)) throw actionError("Refused: this network contains the address the request came from.", 403);
  const target = deps.publicTargetIp ? toRange(deps.publicTargetIp) : null;
  if (target && overlaps(range, target)) throw actionError("Refused: this network contains this server's own public address.", 403);
  for (const list of deps.allowlists || []) {
    for (const item of list.items || []) {
      const entry = toRange(item.value);
      if (entry && overlaps(range, entry)) throw actionError(`Refused: this network overlaps the allowlist entry ${item.value}.`, 403);
    }
  }
  return range;
}

// Suggestions: networks with several different attackers banned by CrowdSec itself.
// IPv4 per /24, IPv6 per /64. Community and list bans (CAPI, lists) are not counted: they are
// large, shared lists. Networks already banned as a range, internal networks and networks on an
// allowlist are left out.
export const SUGGEST_MIN_IPS = 3;
const SUGGEST_PREFIX = { 4: 24, 6: 64 };
const SKIP_ORIGINS = new Set(["capi", "lists"]);

export function suggestNetworks(decisions, { allowlists = [], minIps = SUGGEST_MIN_IPS, limit = 5 } = {}) {
  const groups = new Map();
  const banned = [];
  for (const item of decisions || []) {
    const value = String(item?.ip || item?.value || "").trim();
    const scope = String(item?.scope || "ip").toLowerCase();
    if (scope === "range") {
      const range = toRange(value);
      if (range) banned.push(range);
      continue;
    }
    if (scope !== "ip" || SKIP_ORIGINS.has(String(item?.origin || "").trim().toLowerCase())) continue;
    const parsed = parseAddress(value);
    if (!parsed) continue;
    const prefix = SUGGEST_PREFIX[parsed.version];
    const mask = (1n << BigInt(BITS[parsed.version] - prefix)) - 1n;
    const start = parsed.value & ~mask;
    const key = `${parsed.version}|${start}`;
    const group = groups.get(key) || { version: parsed.version, start, end: start | mask, prefix, ips: new Set(), scenarios: new Map() };
    group.ips.add(value);
    const scenario = String(item.scenario || "").replace(/^crowdsecurity\//, "");
    if (scenario) group.scenarios.set(scenario, (group.scenarios.get(scenario) || 0) + 1);
    groups.set(key, group);
  }
  const allowed = allowlists.flatMap((list) => (list.items || []).map((item) => toRange(item.value)).filter(Boolean));
  return [...groups.values()]
    .filter((group) => group.ips.size >= minIps && !touchesInternalSpace(group) && !banned.some((range) => overlaps(range, group)) && !allowed.some((range) => overlaps(range, group)))
    .sort((a, b) => b.ips.size - a.ips.size || (a.start < b.start ? -1 : 1))
    .slice(0, limit)
    .map((group) => ({
      network: `${formatAddress(group.version, group.start)}/${group.prefix}`,
      ips: group.ips.size,
      examples: [...group.ips].sort().slice(0, 3),
      scenario: [...group.scenarios].sort((a, b) => b[1] - a[1])[0]?.[0] || ""
    }));
}

// Reads the protected addresses (own public address, allowlists) and checks the network.
export async function checkNetworkBan(value, context = {}, deps = {}) {
  const range = parseNetwork(value);
  const target = (await (deps.readPublicTargetIp || readPublicTargetIp)()).ip;
  let allowlists = [];
  try {
    allowlists = (await (deps.readAllowlists || readAllowlists)()).lists || [];
  } catch {
    // Allowlists unreadable (no Docker socket): the ban needs cscli anyway and fails on its own.
  }
  return assertNetworkBanAllowed(range, context, { publicTargetIp: target, allowlists });
}

// Bans a whole network for a limited time (cscli decisions add --range). Needs the CrowdSec container.
export async function banNetwork(range, duration, reason) {
  const length = String(duration || "").trim();
  if (!BAN_DURATIONS.includes(length)) throw actionError(`Duration must be one of ${BAN_DURATIONS.join(", ")}`);
  if (!config.crowdsecContainer) throw actionError(`Banning is not enabled. ${SOCKET_SETUP_HINT}`, 501);
  const note = String(reason || "").replace(/[\r\n]/g, " ").trim().slice(0, 120) || "Network added from CrowdSec Map";
  try {
    const { stdout, stderr } = await runCscli(["decisions", "add", "--range", range.text, "--duration", length, "--type", "ban", "--reason", note]);
    invalidateDecisionCache();
    return { ip: range.text, network: range.text, duration: length, message: `${stdout}${stderr}`.trim() };
  } catch (error) {
    throw cscliError(error);
  }
}

// Lifts a ban of exactly this network (cscli decisions delete --range). Single IP bans inside it stay.
export async function deleteNetworkDecisions(value) {
  const range = parseNetwork(value);
  if (!config.crowdsecContainer) throw actionError(`Removing a network ban is not enabled. ${SOCKET_SETUP_HINT}`, 501);
  try {
    const { stdout, stderr } = await runCscli(["decisions", "delete", "--range", range.text]);
    invalidateDecisionCache();
    return { ip: range.text, network: range.text, method: "cscli", message: `${stdout}${stderr}`.trim() };
  } catch (error) {
    throw cscliError(error);
  }
}

// Temporary allowlist for a whole network (a phone changes its address inside the provider's network).
// Same size limits as network bans, but always with a time limit.
export const NETWORK_ALLOW_DURATIONS = ["15m", "1h", "24h"];

export function networkSize(range) {
  return range.end - range.start + 1n;
}

export function parseNetworkAllowDuration(value) {
  const length = String(value || "").trim();
  if (!NETWORK_ALLOW_DURATIONS.includes(length)) throw actionError(`A network can only be allowed for a limited time: ${NETWORK_ALLOW_DURATIONS.join(", ")}`);
  return length;
}

// Adds the network to the allowlist with an expiration and removes the decisions inside it
// (an allowlist only affects new decisions). A ban of a larger network containing it stays.
export async function allowlistNetwork(value, duration) {
  const range = parseNetwork(value);
  const expiration = parseNetworkAllowDuration(duration);
  if (!config.crowdsecContainer) throw actionError(`Allowlisting is not enabled. ${SOCKET_SETUP_HINT}`, 501);
  await addToAllowlist(range.text, expiration);
  let message = "";
  try {
    const { stdout, stderr } = await runCscli(["decisions", "delete", "--range", range.text, "--contained"]);
    message = `${stdout}${stderr}`.trim();
  } catch (error) {
    throw cscliError(error);
  } finally {
    invalidateDecisionCache();
  }
  return { ip: range.text, network: range.text, addresses: networkSize(range).toString(), allowlist: ALLOWLIST_NAME, expiration, decisionsMessage: message };
}
