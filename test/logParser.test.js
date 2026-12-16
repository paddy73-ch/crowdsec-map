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
