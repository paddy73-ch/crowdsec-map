import { config } from "./config.js";
import { overlaps, toRange } from "./networks.js";

// "My devices": own public addresses (home, phone, office) the map marks and warns about before a ban.
// One entry is an IP or a network, optionally followed by a name: "203.0.113.7 Home" or "198.51.100.0/24 Phone".

export function parseOwnDevice(entry) {
  const text = String(entry || "").trim();
  const match = text.match(/^(\S+)(?:\s+(.+))?$/);
  if (!match) return null;
  const range = toRange(match[1]);
  if (!range) return null;
  return { address: match[1], label: (match[2] || "").trim(), range };
}

export function parseOwnDevices(entries) {
  return (entries || []).map(parseOwnDevice).filter(Boolean);
}

// Throws with a readable message when an entry is not an address (used when saving the setting).
export function assertOwnDeviceEntry(entry) {
  if (!parseOwnDevice(entry)) throw new Error(`"${entry}" is not valid. Write an IP or network, then an optional name, e.g. 203.0.113.7 Home or 198.51.100.0/24 Phone.`);
}

// The own device that an IP or network (text or range) is, or contains, or lies inside. Null when none.
export function findOwnDevice(value, entries = config.ownDevices) {
  const range = typeof value === "string" ? toRange(value.replace(/^::ffff:/, "")) : value;
  if (!range) return null;
  const hit = parseOwnDevices(entries).find((device) => overlaps(range, device.range));
  return hit ? { address: hit.address, label: hit.label } : null;
}

export function listOwnDevices(entries = config.ownDevices) {
  return parseOwnDevices(entries).map(({ address, label }) => ({ address, label }));
}

export function ownDeviceWarning(device) {
  return `${device.label ? `${device.label} (${device.address})` : device.address} is one of your own devices.`;
}

// Manual bans: one of the owner's own devices needs an explicit confirmation (body.confirmOwnDevice).
// The answer is 409 with the device, so the app can ask "Ban anyway?".
export function assertOwnDeviceConfirmed(target, body = {}) {
  const device = findOwnDevice(target);
  if (device && body?.confirmOwnDevice !== true) {
    throw Object.assign(new Error(`Warning: ${ownDeviceWarning(device)} Ban it anyway?`), { status: 409, ownDevice: device });
  }
}
