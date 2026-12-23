import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";
import { readGroupIps, readHistorySummary, readHistoryTrends, recordHistory } from "../server/history.js";

const DAY = 24 * 60 * 60 * 1000;

test("trends bucket alerts per day and week and list countries and ASNs first seen in the window", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "trends-"));
  config.historyDatabaseFile = path.join(dir, "history.sqlite");
  config.historyFile = path.join(dir, "history.jsonl");
  const at = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
  await recordHistory([
    { id: "a", ip: "1.1.1.1", createdAt: at(40), country: "DE", asName: "Old AS", scenario: "x", count: 2 },
    { id: "b", ip: "1.1.1.2", createdAt: at(5), country: "DE", asName: "Old AS", scenario: "x", count: 3 },
    { id: "c", ip: "2.2.2.2", createdAt: at(3), country: "NL", asName: "New AS", scenario: "x", count: 1 },
    { id: "d", ip: "2.2.2.3", createdAt: at(2), country: "NL", asName: "New AS", scenario: "x", count: 1 },
    { id: "e", ip: "3.3.3.3", createdAt: at(1), country: "??", asName: "", scenario: "x", count: 1 }
  ]);

  const daily = await readHistoryTrends({ days: 10, bucket: "day" });
  assert.equal(daily.totals.alerts, 6);
  assert.equal(daily.totals.ips, 4);
  assert.equal(daily.totals.previousAlerts, 0);
  assert.equal(daily.buckets.reduce((sum, item) => sum + item.alerts, 0), 6);
  assert.ok(daily.buckets.length >= 10);
  assert.equal(daily.comparable, true);
  assert.deepEqual(daily.newCountries.map((item) => item.label), ["NL"]);
  assert.deepEqual(daily.newAsns.map((item) => item.label), ["New AS"]);
  assert.equal(daily.newCountries[0].alerts, 2);

  const weekly = await readHistoryTrends({ days: 30, bucket: "week" });
  assert.equal(weekly.buckets.reduce((sum, item) => sum + item.alerts, 0), 6);
  assert.ok(weekly.buckets.every((item) => new Date(`${item.start}T00:00:00Z`).getUTCDay() === 1));
});

test("one provider under several names counts once, grouped by AS number", async () => {
  // The history database is opened once per process, so this adds to the one of the test above.
  const at = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
  await recordHistory([
    { id: "g1", ip: "1.1.1.1", createdAt: at(40), asName: "GOOGLE-CLOUD-PLATFORM", asNumber: "15169", scenario: "x" },
    { id: "g2", ip: "1.1.1.2", createdAt: at(2), asName: "Google LLC", asNumber: "AS15169", scenario: "x" },
    { id: "g3", ip: "2.2.2.2", createdAt: at(1), asName: "AS64500 NEW-NET", scenario: "x" }
  ]);
  const trends = await readHistoryTrends({ days: 10, bucket: "day" });
  const labels = trends.newAsns.map((item) => item.label);
  assert.ok(labels.includes("AS64500 NEW-NET"), JSON.stringify(trends.newAsns));
  assert.ok(!labels.some((label) => label.startsWith("AS15169")));

  const summary = await readHistorySummary({ days: 60, groupBy: "asn" });
  const google = summary.items.filter((item) => item.label.startsWith("AS15169"));
  assert.equal(google.length, 1);
  assert.equal(google[0].ipCount, 2);
  const ips = await readGroupIps({ days: 60, groupBy: "asn", label: google[0].label });
  assert.equal(ips.items.length, 2);
});
