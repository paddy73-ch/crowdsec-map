// IPv4 / IPv6 checks for the browser (no dependencies, also used by the tests).
export function isIpv4(value) {
  const parts = String(value || "").split(".");
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

// IPv4 or IPv6 (a bare address, no network and no port).
export function isIpAddress(value) {
  const text = String(value || "").trim();
  if (isIpv4(text)) return true;
  if (!text.includes(":") || !/^[0-9a-f:.]+$/i.test(text) || (text.match(/::/g) || []).length > 1) return false;
  let rest = text;
  const tailV4 = rest.match(/:(\d+\.\d+\.\d+\.\d+)$/);
  if (tailV4) {
    if (!isIpv4(tailV4[1])) return false;
    rest = rest.slice(0, -tailV4[1].length) + "0:0";
  }
  const [head, tail = ""] = rest.split("::");
  const groups = [...(head ? head.split(":") : []), ...(tail ? tail.split(":") : [])];
  if (groups.some((group) => !/^[0-9a-f]{1,4}$/i.test(group))) return false;
  return rest.includes("::") ? groups.length <= 7 : groups.length === 8;
}
