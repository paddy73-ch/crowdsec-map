import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";
import { readAttackWaves, readGroupIps, readHistorySummary, readHistoryTrends, recordHistory } from "../server/history.js";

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

test("attack waves group many IPs of one provider and scenario and split on long pauses", async () => {
  const now = Date.now();
  const HOUR = 60 * 60 * 1000;
  const at = (hoursAgo) => new Date(now - hoursAgo * HOUR).toISOString();
  const wave = [];
  for (let index = 0; index < 6; index += 1) {
    wave.push({ id: `w${index}`, ip: `35.1.1.${index + 1}`, createdAt: at(2 + index * 0.1), asName: index % 2 ? "Google LLC" : "GOOGLE-CLOUD-PLATFORM", asNumber: "15169", scenario: "http-probing", country: "US" });
  }
  // A second burst of the same provider two days earlier is its own wave.
  for (let index = 0; index < 5; index += 1) {
    wave.push({ id: `v${index}`, ip: `35.2.2.${index + 1}`, createdAt: at(50 + index * 0.1), asName: "Google LLC", asNumber: "15169", scenario: "http-probing", country: "US" });
  }
  // Too few IPs, and another scenario: no wave.
  wave.push({ id: "x1", ip: "9.9.9.1", createdAt: at(1), asNumber: "64501", scenario: "ssh-bf" }, { id: "x2", ip: "9.9.9.2", createdAt: at(1), asNumber: "64501", scenario: "ssh-bf" });
  wave.push({ id: "y1", ip: "35.1.1.1", createdAt: at(1), asNumber: "15169", scenario: "ssh-bf" });
  await recordHistory(wave);

  const result = await readAttackWaves({ days: 7, now });
  const probing = result.items.filter((item) => item.scenario === "http-probing");
  assert.equal(probing.length, 2);
  assert.equal(probing[0].ips, 6);
  assert.equal(probing[0].active, true);
  assert.equal(probing[1].ips, 5);
  assert.equal(probing[1].active, false);
  assert.ok(probing[0].provider.startsWith("AS15169"));
  assert.ok(!result.items.some((item) => item.scenario === "ssh-bf"));

  const strict = await readAttackWaves({ days: 7, minIps: 6, now });
  assert.equal(strict.items.filter((item) => item.scenario === "http-probing").length, 1);
});

test("a wave is found again by provider, scenario and first sighting and lists its addresses", async () => {
  const { readWaveIps } = await import("../server/history.js");
  const result = await readAttackWaves({ days: 7 });
  const wave = result.items.find((item) => item.scenario === "http-probing" && item.ips === 6);
  const found = await readWaveIps({ asNumber: wave.asNumber, scenario: wave.scenario, firstSeen: wave.firstSeen });
  assert.equal(found.ips.length, 6);
  assert.ok(found.ips.every((ip) => ip.startsWith("35.1.1.")));
  assert.equal(await readWaveIps({ asNumber: wave.asNumber, scenario: wave.scenario, firstSeen: "2020-01-01T00:00:00Z" }), null);
  await assert.rejects(() => readWaveIps({ scenario: "x" }), /required/);
});
