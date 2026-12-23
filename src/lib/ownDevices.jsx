import { useSyncExternalStore } from "react";
import { t } from "../i18n/index.js";

// "My devices" (Settings > Settings): own addresses the map marks and warns about before a ban.
// Fetched once and shared by every chip; reloaded after the setting was saved.

let devices = [];
let started = false;
const listeners = new Set();

function parseAddress(text) {
  const value = String(text || "").trim().replace(/^::ffff:/i, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
    const parts = value.split(".").map(Number);
    if (parts.some((part) => part > 255)) return null;
    return { version: 4, bits: 32, value: parts.reduce((sum, part) => (sum << 8n) + BigInt(part), 0n) };
  }
  if (!value.includes(":") || !/^[0-9a-f:]+$/i.test(value) || (value.match(/::/g) || []).length > 1) return null;
  const [head, tail = ""] = value.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const missing = 8 - left.length - right.length;
  if (value.includes("::") ? missing < 1 : missing !== 0) return null;
  const groups = [...left, ...Array(value.includes("::") ? missing : 0).fill("0"), ...right];
  if (groups.some((group) => group.length > 4)) return null;
  return { version: 6, bits: 128, value: groups.reduce((sum, group) => (sum << 16n) + BigInt(parseInt(group, 16)), 0n) };
}

export function toRange(text) {
  const [address, prefixText] = String(text || "").trim().split("/");
  const parsed = parseAddress(address);
  if (!parsed) return null;
  const prefix = prefixText === undefined ? parsed.bits : Number(prefixText);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > parsed.bits) return null;
  const mask = (1n << BigInt(parsed.bits - prefix)) - 1n;
  const start = parsed.value & ~mask;
  return { version: parsed.version, start, end: start | mask };
}

// The own device that the IP or network is, lies in or contains; null for none.
export function findOwnDevice(value, list = devices) {
  const range = toRange(value);
  if (!range) return null;
  return list.find((device) => {
    const own = toRange(device.address);
    return own && own.version === range.version && own.start <= range.end && range.start <= own.end;
  }) || null;
}

export function reloadOwnDevices() {
  return fetch("/api/own-devices")
    .then((response) => (response.ok ? response.json() : { devices: [] }))
    .then((payload) => { devices = payload.devices || []; listeners.forEach((listener) => listener()); })
    .catch(() => {});
}

function subscribe(listener) {
  listeners.add(listener);
  if (!started) { started = true; reloadOwnDevices(); }
  return () => listeners.delete(listener);
}

export function useOwnDevices() {
  return useSyncExternalStore(subscribe, () => devices);
}

export const ownDeviceName = (device) => (device.label ? `${device.label} (${device.address})` : device.address);

// Small mark behind an address that belongs to one of the own devices.
export function OwnDeviceChip({ ip }) {
  const list = useOwnDevices();
  if (!list.length || !ip) return null;
  const device = findOwnDevice(ip, list);
  if (!device) return null;
  return <span className="originChip ownDevice" title={t("Your own device: {name}", { name: ownDeviceName(device) })}>{device.label || t("mine")}</span>;
}
