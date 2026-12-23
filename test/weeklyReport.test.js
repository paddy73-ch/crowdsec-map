import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";
import { recordHistory, readWeeklyHistory } from "../server/history.js";
import { formatWeeklyReport, maybeSendWeeklyReport } from "../server/weeklyReport.js";

const dir = mkdtempSync(path.join(tmpdir(), "weekly-"));
config.historyDatabaseFile = path.join(dir, "history.sqlite");
config.historyFile = path.join(dir, "history.jsonl");
config.weeklyFile = path.join(dir, "weekly.json");

const NOW = new Date("2026-12-28T08:00:00Z").getTime();
const day = 86400000;
const at = (daysAgo) => new Date(NOW - daysAgo * day).toISOString();

test("the weekly history counts attacks, bans, providers and new providers from the stored alerts", async () => {
  await recordHistory([
    // old data so the window is comparable; AS100 is known before the week
    { id: "o1", ip: "9.9.9.9", scenario: "http-probing", country: "US", asName: "AS100 Old Host", createdAt: at(20), decisionType: "ban", origin: "crowdsec" },
    { id: "p1", ip: "9.9.9.8", scenario: "http-probing", country: "US", asName: "AS100 Old Host", createdAt: at(10), decisionType: "ban", origin: "crowdsec" },
    { id: "a1", ip: "1.1.1.1", scenario: "http-probing", country: "US", asName: "AS100 Old Host", createdAt: at(1), decisionType: "ban", origin: "crowdsec" },
    { id: "a2", ip: "1.1.1.2", scenario: "ssh-bf", country: "NL", asName: "AS200 New Host", createdAt: at(2), decisionType: "ban", origin: "crowdsec" },
    { id: "a3", ip: "1.1.1.3", scenario: "ssh-bf", country: "NL", asName: "Other name of AS200", asNumber: "200", createdAt: at(2), decisionType: "alert", origin: "crowdsec" },
    { id: "a4", ip: "198.51.100.5", scenario: "manual ban", country: "NL", createdAt: at(1), decisionType: "ban", origin: "cscli" }
  ]);
  const report = await readWeeklyHistory({ days: 7, now: NOW });
  assert.equal(report.alerts, 3);
  assert.equal(report.ips, 3);
  assert.equal(report.bannedIps, 2);
  assert.equal(report.bansComplete, true);
  assert.equal(report.previousAlerts, 1);
  assert.equal(report.comparable, true);
  assert.deepEqual(report.scenarios.map((item) => [item.scenario, item.alerts]), [["http-probing", 1], ["ssh-bf", 2]].sort((a, b) => b[1] - a[1]));
  assert.equal(report.providers[0].provider.startsWith("AS200"), true);
  assert.equal(report.providers[0].ips, 2);
  assert.deepEqual(report.newProviders.map((item) => item.label.split(" ")[0]), ["AS200"]);
  const text = formatWeeklyReport(report);
  assert.match(text, /3 attacks from 3 IPs \(last week 1, \+200%\)/);
  assert.match(text, /2 IPs banned\./);
  assert.match(text, /New providers:\n {2}AS200/);
});

test("the weekly report is sent once, on its weekday and not before the hour", async () => {
  const saved = { ...config };
  Object.assign(config, { demoMode: false, banNotifyEnabled: true, banNotifyWebhookUrl: "http://hook.example/x", banNotifyWeekly: true, banNotifyWeeklyDay: 1, banNotifyDigestHour: 7 });
  try {
    const sent = [];
    const local = (d, h) => () => new Date(2026, 11, d, h); // 28 Dec 2026 is a Monday
    const deps = (d, h) => ({ now: local(d, h), readHistory: async () => ({ alerts: 5 }), send: async (report) => { sent.push(report.alerts); } });
    assert.equal(await maybeSendWeeklyReport(deps(28, 6)), null);
    assert.equal(await maybeSendWeeklyReport(deps(29, 9)), null);
    assert.equal((await maybeSendWeeklyReport(deps(28, 7))).alerts, 5);
    assert.equal(await maybeSendWeeklyReport(deps(28, 20)), null);
    assert.equal((await maybeSendWeeklyReport(deps(35, 8))).alerts, 5); // the next Monday
    assert.equal(sent.length, 2);
  } finally {
    Object.assign(config, saved);
  }
});
