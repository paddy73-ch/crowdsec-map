import assert from "node:assert/strict";
import { test } from "node:test";
import { describeSilentHosts, findSilentHosts } from "../server/silentHosts.js";

const HOUR = 3600_000;
const now = Date.UTC(2026, 11, 23, 12);
const row = (hostname, hoursAgo, requests = 100) => ({ hostname, lastMs: now - hoursAgo * HOUR, requests });

test("a host silent for longer than the limit is reported while others log", () => {
  const result = findSilentHosts([row("a.example", 1), row("b.example", 60), row("c.example", 10)], { now, silentHours: 48 });
  assert.deepEqual(result.silent.map((item) => [item.hostname, item.hoursAgo]), [["b.example", 60]]);
  assert.equal(describeSilentHosts(result).status, "warn");
});

test("quiet hosts with fewer than 10 requests are ignored", () => {
  const result = findSilentHosts([row("a.example", 1), row("rare.example", 100, 3)], { now });
  assert.equal(result.silent.length, 0);
  assert.equal(describeSilentHosts(result).status, "ok");
});

test("when no host logged recently the message is about the logs as a whole", () => {
  const result = findSilentHosts([row("a.example", 20), row("b.example", 60)], { now });
  const text = describeSilentHosts(result);
  assert.equal(text.status, "warn");
  assert.match(text.detail, /No proxy host has logged/);
});

test("the limit cannot exceed the retention period", () => {
  assert.equal(findSilentHosts([row("a.example", 1)], { now, silentHours: 48, retentionDays: 1 }).hours, 23);
});

test("no host names yet is not a warning", () => {
  assert.equal(describeSilentHosts(findSilentHosts([], { now })).status, "info");
});

test("invented scanner hosts (almost all requests refused) and the ignore list are skipped", () => {
  const rows = [row("a.example", 1), { ...row("scan.example", 100), blocked: 95 }, row("adguard.example", 70), row("old.sub.example", 80)];
  const result = findSilentHosts(rows, { now, ignore: ["adguard.example", "*.sub.example"] });
  assert.equal(result.silent.length, 0);
  assert.deepEqual(findSilentHosts(rows, { now }).silent.map((item) => item.hostname), ["adguard.example", "old.sub.example"]);
});
