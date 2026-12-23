import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAccessLogLine, parseDurationSeconds } from "../server/investigation.js";

test("parses a JSON access log line and flags blocked statuses", () => {
  const entry = parseAccessLogLine(JSON.stringify({ status: 403, host: "app.example.com", remote_ip: "1.2.3.4", time: "2026-12-08T14:50:01Z" }));
  assert.equal(entry.blocked, true);
  assert.equal(entry.hostname, "app.example.com");
  assert.equal(entry.timestamp, Date.parse("2026-12-08T14:50:01Z"));
});

test("200 responses are not blocked, 429 and 444 are", () => {
  assert.equal(parseAccessLogLine(JSON.stringify({ status: 200, host: "a.example.com" })).blocked, false);
  assert.equal(parseAccessLogLine(JSON.stringify({ status: 429, host: "a.example.com" })).blocked, true);
  assert.equal(parseAccessLogLine(JSON.stringify({ status: 444, host: "a.example.com" })).blocked, true);
});

test("parses the Nginx Proxy Manager format", () => {
  const line = '[08/Dec/2026:14:50:01 +0100] - 403 403 - GET https app.example.com "/admin" [Client 203.0.113.9] [Length 10] [Gzip -] [Sent-to x] "UA" "-"';
  const entry = parseAccessLogLine(line);
  assert.equal(entry.blocked, true);
  assert.equal(entry.hostname, "app.example.com");
  assert.equal(entry.ip, "203.0.113.9");
  assert.equal(entry.timestamp, Date.parse("2026-12-08T14:50:01+01:00"));
});

test("parses the NPMplus access-log format", () => {
  const blocked = parseAccessLogLine('[23/Dec/2026:14:00:00 +0100] app.example.com 203.0.113.9 0.005 "GET /.env HTTP/2.0" 403 146 "-" "curl/8.0" "-" "text/html" TLSv1.3 TLS_AES_128_GCM_SHA256 X25519 -');
  assert.deepEqual(blocked, { hostname: "app.example.com", ip: "203.0.113.9", timestamp: Date.parse("2026-12-23T14:00:00+01:00"), blocked: true });
  const port = parseAccessLogLine('[23/Dec/2026:14:00:01 +0100] app.example.com:8443 2001:db8::5 0.012 "GET / HTTP/2.0" 200 1460 "https://a.example/" "Mozilla/5.0 (X11; Linux x86_64)" "-" "text/html" TLSv1.3 TLS_AES_128_GCM_SHA256 X25519 HIT');
  assert.equal(port.hostname, "app.example.com");
  assert.equal(port.ip, "2001:db8::5");
  assert.equal(port.blocked, false);
});

test("returns null for empty or status-less lines", () => {
  assert.equal(parseAccessLogLine(""), null);
  assert.equal(parseAccessLogLine(null), null);
  assert.equal(parseAccessLogLine("just some text"), null);
  assert.equal(parseAccessLogLine("{broken json"), null);
});

test("parseDurationSeconds understands CrowdSec durations", () => {
  assert.equal(parseDurationSeconds("3h"), 10800);
  assert.equal(parseDurationSeconds("3h59m12s"), 3 * 3600 + 59 * 60 + 12);
  assert.equal(parseDurationSeconds("1d"), 86400);
  assert.ok(Number.isNaN(parseDurationSeconds("")));
  assert.ok(Number.isNaN(parseDurationSeconds("forever")));
});
