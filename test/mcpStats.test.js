import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";
import { recordHistory } from "../server/history.js";
import { readStats } from "../server/mcp.js";
import { wrapUntrusted } from "../server/mcpUntrusted.js";
import { alertKind } from "../server/normalize.js";

const DAY = 24 * 60 * 60 * 1000;
const at = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();

test("alerts are told apart as detected, manual or test", () => {
  assert.equal(alertKind({ ip: "1.2.3.4", origin: "crowdsec", scenario: "ssh-bf" }), "detected");
  assert.equal(alertKind({ ip: "1.2.3.4", origin: "honeypot", scenario: "cowrie" }), "detected");
  assert.equal(alertKind({ ip: "1.2.3.4", origin: "cscli", scenario: "manual 'ban' from 'localhost'" }), "manual");
  assert.equal(alertKind({ ip: "1.2.3.4", origin: "", scenario: "manual 'ban' from 'x'" }), "manual");
  assert.equal(alertKind({ ip: "1.2.3.4", origin: "cscli", scenario: "test ban" }), "test");
  assert.equal(alertKind({ ip: "203.0.113.5", origin: "crowdsec", scenario: "ssh-bf" }), "test");
});

test("get_stats names its period and counts manual bans and tests apart (live list)", async () => {
  const alerts = [
    { ip: "1.1.1.1", country: "DE", scenario: "ssh-bf", origin: "crowdsec", createdAt: at(2), decisionType: "ban" },
    { ip: "1.1.1.2", country: "NL", scenario: "ssh-bf", origin: "crowdsec", createdAt: at(1), decisionType: "ban" },
    { ip: "1.1.1.3", country: "CH", scenario: "manual 'ban' from 'localhost'", origin: "cscli", createdAt: at(1), decisionType: "ban" },
    { ip: "203.0.113.9", country: "??", scenario: "ssh-bf", origin: "cscli", createdAt: at(0), decisionType: "ban" }
  ];
  const stats = await readStats({}, async () => ({ source: "lapi", generatedAt: "now", alerts }));
  assert.deepEqual(stats.counts, { detected: 2, manual: 1, test: 1 });
  assert.equal(stats.totals.alerts, 2);
  // The scenario label comes straight from attacker-triggered alert data, so get_stats hands it to
  // the model only wrapped as untrusted external data (see server/mcpUntrusted.js).
  assert.equal(stats.topScenarios[0].label, wrapUntrusted("ssh-bf"));
  assert.equal(stats.topScenarios[0].count, 2);
  assert.equal(stats.period.from, alerts[0].createdAt);
  assert.equal(stats.period.to, alerts[3].createdAt);
});

test("get_stats with days reads the stored history", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "stats-"));
  config.historyDatabaseFile = path.join(dir, "history.sqlite");
  config.historyFile = path.join(dir, "history.jsonl");
  await recordHistory([
    { id: "a", ip: "1.1.1.1", createdAt: at(20), country: "DE", scenario: "ssh-bf", origin: "crowdsec" },
    { id: "b", ip: "1.1.1.2", createdAt: at(3), country: "NL", scenario: "ssh-bf", origin: "crowdsec" },
    { id: "c", ip: "1.1.1.3", createdAt: at(2), country: "CH", scenario: "manual 'ban' from 'localhost'", origin: "cscli" },
    { id: "d", ip: "1.1.1.4", createdAt: at(1), country: "CH", scenario: "test", origin: "cscli" }
  ]);
  const week = await readStats({ days: 7 });
  assert.equal(week.source, "history");
  assert.deepEqual(week.counts, { detected: 1, manual: 1, test: 1 });
  assert.equal(week.period.days, 7);
  const month = await readStats({ days: 30 });
  assert.deepEqual(month.counts, { detected: 2, manual: 1, test: 1 });
  assert.equal(month.totals.ips, 2);
  assert.deepEqual(month.topCountries.map((item) => item.label).sort(), ["DE", "NL"]);
});
