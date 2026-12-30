// Marks attacker- or honeypot-influenced text (CrowdSec scenario names, raw HTTP request
// host/path/method, ...) before it is handed to an AI assistant as MCP tool output, so the
// model can tell it apart from the operator's own instructions. The text itself may contain
// anything an attacker chose to send, including a forged copy of the delimiter below, so every
// character the delimiter is built from is backslash-escaped inside the wrapped value first.
// That makes the raw, un-escaped delimiter impossible to produce from inside attacker data.

const OPEN_MARKER = "<<UNTRUSTED-EXTERNAL-DATA>>";
const CLOSE_MARKER = "<<END-UNTRUSTED-EXTERNAL-DATA>>";

// Characters the delimiter is built from (or that otherwise have special meaning to a model,
// such as markdown/XML-ish tags): escaped individually so they can never reassemble into
// something that looks like the delimiter.
const ESCAPE_PATTERN = /[<>{}|`]/g;
const UNESCAPE_PATTERN = /\\([<>{}|`])/g;

// Wraps a non-empty string in an explicit "untrusted external data" marker pair after
// backslash-escaping every character the markers are made of. Anything else (undefined, null,
// empty string, non-string) is returned unchanged.
export function wrapUntrusted(value) {
  if (typeof value !== "string" || value === "") return value;
  const defused = value.replace(ESCAPE_PATTERN, (char) => `\\${char}`);
  return `${OPEN_MARKER}${defused}${CLOSE_MARKER}`;
}

// The inverse of wrapUntrusted: strips the marker pair and reverses the escaping to recover the
// original raw text. Safe to call on a value that was never wrapped (no markers present) or that
// is not a string: it is returned unchanged, so callers that already have a raw value still work.
export function unwrapUntrusted(value) {
  if (typeof value !== "string") return value;
  if (value.length < OPEN_MARKER.length + CLOSE_MARKER.length) return value;
  if (!value.startsWith(OPEN_MARKER) || !value.endsWith(CLOSE_MARKER)) return value;
  const inner = value.slice(OPEN_MARKER.length, value.length - CLOSE_MARKER.length);
  return inner.replace(UNESCAPE_PATTERN, "$1");
}
