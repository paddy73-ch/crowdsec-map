import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDemoHistory, buildDemoProtection, buildDemoHoneypot, demoBouncerPayload, demoDiagnostics, demoMcpStatus } from "../server/demoData.js";
import { normalizeBouncers } from "../server/bouncers.js";
import { isInternalIp } from "../server/internalIp.js";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const EXAMPLE_RANGES = [/^198\.18\./, /^198\.51\.100\./, /^203\.0\.113\./, /^192\.0\.2\./];

test("demo history is deterministic and spans 60 days", () => {
  const first = buildDemoHistory(NOW);
  const second = buildDemoHistory(NOW);
  assert.deepEqual(first, second);
  assert.equal(new Set(first.map((alert) => alert.id)).size, first.length);
  const days = new Set(first.map((alert) => alert.createdAt.slice(0, 10)));
  assert.equal(days.size, 60);
  assert.ok(first.every((alert) => alert.createdAt <= new Date(NOW).toISOString()));
});

test("demo data only uses reserved example addresses", () => {
  const ips = new Set([...buildDemoHistory(NOW).map((alert) => alert.ip), ...buildDemoHoneypot(NOW).map((row) => row.ip)]);
  for (const ip of ips) assert.ok(EXAMPLE_RANGES.some((range) => range.test(ip)), ip);
  for (const item of demoBouncerPayload(NOW)) assert.ok(EXAMPLE_RANGES.some((range) => range.test(item.ip_address)), item.ip_address);
  assert.ok([...ips].every((ip) => !isInternalIp(ip) || /^(192\.0\.2|198\.18)/.test(ip)));
});

test("demo honeypot has sessions with logins, commands and a download", () => {
  const rows = buildDemoHoneypot(NOW);
  const kinds = new Set(rows.map((row) => row.kind));
  for (const kind of ["client", "login", "command", "download", "closed"]) assert.ok(kinds.has(kind), kind);
  assert.equal(new Set(rows.map((row) => row.key)).size, rows.length);
  assert.ok(rows.some((row) => row.kind === "login" && row.success === 1));
  assert.ok(rows.every((row) => row.tsMs <= NOW));
});

test("demo bouncers include one stale entry and the app's own idle entry", () => {
  const list = normalizeBouncers(demoBouncerPayload(NOW), 10, NOW);
  const status = Object.fromEntries(list.map((item) => [item.name, item.status]));
  assert.equal(status["firewall-bouncer"], "ok");
  assert.equal(status["old-test-bouncer"], "stale");
  assert.equal(status["crowdsec-map"], "idle");
});

test("demo diagnostics and AI access are example data", () => {
  const diagnostics = demoDiagnostics("1.2.3");
  assert.equal(diagnostics.checks.length, 21);
  assert.equal(diagnostics.summary.fail, 0);
  const status = demoMcpStatus(["ban_ip"], [{ id: "honeypot" }], ["get_stats"], NOW);
  assert.equal(status.demoMode, true);
  assert.equal(status.write.enabled, false);
  assert.ok(status.tokens.every((token) => !("token" in token) && !("hash" in token)));
});

test("demo protection data has hourly counts for five example hostnames", () => {
  const { hostRows, ipRows, crawlerRows } = buildDemoProtection(NOW);
  assert.equal(new Set(hostRows.map((row) => row.hostname)).size, 5);
  assert.ok(hostRows.every((row) => row.hostname.endsWith(".example.net") && row.blocked <= row.processed && row.hourMs <= NOW));
  assert.ok(ipRows.length > 0);
  assert.ok(ipRows.every((row) => EXAMPLE_RANGES.some((range) => range.test(row.ip))));
  assert.deepEqual(crawlerRows.map((row) => row.crawler).sort(), ["GPTBot", "Googlebot"].flatMap((name) => Array(6).fill(name)).sort());
  assert.deepEqual(buildDemoProtection(NOW), { hostRows, ipRows, crawlerRows });
});
