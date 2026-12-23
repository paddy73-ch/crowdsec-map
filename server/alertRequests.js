// The HTTP requests behind an alert, taken from what CrowdSec sends with it:
// the meta of each event (filled by the log parser, the HTTP scenarios need it)
// and, if there are no events, the alert context ("meta" on the alert itself).
// Nothing is read from log files here.

export const MAX_REQUESTS_PER_ALERT = 10;
const MAX_TEXT = 300;

function text(value) {
  const result = String(value ?? "").trim();
  return result.length > MAX_TEXT ? `${result.slice(0, MAX_TEXT)}…` : result;
}

function statusOf(value) {
  const status = Number.parseInt(String(value ?? ""), 10);
  return status >= 100 && status <= 599 ? status : null;
}

// Size of the answer in bytes, when the log parser provides it (key names differ per parser).
const SIZE_KEYS = ["http_response_size", "body_bytes_sent", "bytes_sent", "response_size", "http_bytes", "size"];

function sizeOf(map) {
  for (const key of SIZE_KEYS) {
    if (!map.has(key)) continue;
    const size = Number.parseInt(String(map.get(key) ?? ""), 10);
    if (size >= 0) return size;
  }
  return null;
}

function metaMap(meta) {
  const map = new Map();
  for (const entry of Array.isArray(meta) ? meta : []) {
    if (entry && entry.key) map.set(String(entry.key), entry.value);
  }
  return map;
}

function fromEvent(event) {
  const meta = metaMap(event?.meta);
  const request = {
    time: text(meta.get("timestamp") || event?.timestamp),
    method: text(meta.get("http_verb")),
    host: text(meta.get("target_fqdn") || meta.get("http_host")),
    path: text(meta.get("http_path") || meta.get("target_uri")),
    status: statusOf(meta.get("http_status"))
  };
  const size = sizeOf(meta);
  if (size !== null) request.size = size;
  return request.path || request.status ? request : null;
}

// Alert context values are JSON lists as text, for example "[\"/admin\",\"/.env\"]".
function contextValues(value) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [String(parsed)];
  } catch {
    return value ? [String(value)] : [];
  }
}

function fromContext(meta) {
  const map = metaMap(meta);
  const paths = contextValues(map.get("target_uri") || map.get("http_path"));
  if (!paths.length) return [];
  const host = contextValues(map.get("target_fqdn"))[0] || "";
  const method = contextValues(map.get("method") || map.get("http_verb"))[0] || "";
  const statuses = contextValues(map.get("status") || map.get("http_status")).map(statusOf).filter(Boolean);
  // The context lists values, not requests: a status is only known when there is exactly one.
  const status = new Set(statuses).size === 1 ? statuses[0] : null;
  return paths.map((path) => ({ time: "", method: text(method), host: text(host), path: text(path), status }));
}

export function extractAlertRequests(item) {
  const events = Array.isArray(item?.events) ? item.events : [];
  const requests = events.map(fromEvent).filter(Boolean);
  const list = requests.length ? requests : fromContext(item?.meta);
  const seen = new Set();
  const unique = [];
  for (const request of list) {
    const key = `${request.method}|${request.host}|${request.path}|${request.status}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(request);
    if (unique.length >= MAX_REQUESTS_PER_ALERT) break;
  }
  return unique;
}
