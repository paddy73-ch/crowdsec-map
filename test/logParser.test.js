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

test("parses Traefik JSON access logs", () => {
  const line = JSON.stringify({ ClientAddr: "203.0.113.9:51234", ClientHost: "203.0.113.9", RequestHost: "app.example.com", RequestMethod: "GET", DownstreamStatus: 403, OriginStatus: 0, StartUTC: "2026-12-23T14:00:00.123456789Z", RouterName: "app@docker" });
  assert.deepEqual(parseAccessLogLine(line), { hostname: "app.example.com", ip: "203.0.113.9", timestamp: Date.parse("2026-12-23T14:00:00.123Z"), blocked: true });
  const forwarded = JSON.parse(line);
  forwarded.ClientHost = "198.51.100.7, 10.0.0.1";
  forwarded.DownstreamStatus = 200;
  const entry = parseAccessLogLine(JSON.stringify(forwarded));
  assert.equal(entry.ip, "198.51.100.7");
  assert.equal(entry.blocked, false);
});

test("parses Caddy JSON access logs with Unix-seconds timestamps", () => {
  const line = JSON.stringify({ level: "info", ts: 1798034400.5, logger: "http.log.access.log0", msg: "handled request", request: { remote_ip: "10.0.0.2", remote_port: "4000", client_ip: "203.0.113.9", proto: "HTTP/2.0", method: "GET", host: "App.Example.com", uri: "/.env" }, status: 403 });
  const entry = parseAccessLogLine(line);
  assert.equal(entry.hostname, "app.example.com");
  assert.equal(entry.ip, "203.0.113.9");
  assert.equal(entry.timestamp, 1798034400500);
  assert.equal(entry.blocked, true);
  const direct = parseAccessLogLine(JSON.stringify({ ts: "2026-12-23T14:00:00Z", request: { remote_ip: "2001:db8::5", host: "a.example.com" }, status: 200 }));
  assert.equal(direct.ip, "2001:db8::5");
  assert.equal(direct.timestamp, Date.parse("2026-12-23T14:00:00Z"));
});

test("parses the Traefik CLF and the Nginx/Apache combined format (no host name)", () => {
  const traefik = parseAccessLogLine('203.0.113.9 - - [23/Dec/2026:14:00:00 +0000] "GET /.env HTTP/1.1" 403 12 "-" "curl/8.0" 42 "app@docker" "http://10.0.0.5:80" 3ms');
  assert.deepEqual(traefik, { hostname: "", ip: "203.0.113.9", timestamp: Date.parse("2026-12-23T14:00:00Z"), blocked: true });
  const combined = parseAccessLogLine('2001:db8::5 - bob [23/Dec/2026:15:00:00 +0100] "GET / HTTP/2.0" 200 1460 "https://a.example/" "Mozilla/5.0 (X11; Linux x86_64)"');
  assert.deepEqual(combined, { hostname: "", ip: "2001:db8::5", timestamp: Date.parse("2026-12-23T15:00:00+01:00"), blocked: false });
});
