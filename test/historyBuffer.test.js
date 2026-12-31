import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";

const folder = await mkdtemp(path.join(tmpdir(), "history-buffer-"));
config.historyDatabaseFile = path.join(folder, "history.sqlite");
config.historyFile = path.join(folder, "history.jsonl");
const { flushHistory, readHistorySummary, readRecorderMark, recordHistory, writeRecorderMark } = await import("../server/history.js");

const alert = (id, ip) => ({ id, ip, createdAt: new Date().toISOString(), scenario: "crowdsecurity/ssh-bf", country: "CH", asName: "AS1 Test", count: 1 });
const rows = () => {
  const database = new DatabaseSync(config.historyDatabaseFile, { readOnly: true });
  try {
    return database.prepare("SELECT COUNT(*) AS n FROM alerts").get().n;
  } finally {
    database.close();
  }
};

test("new alerts wait in memory and are written when the history is read", async () => {
  await flushHistory();
  const before = (await readHistorySummary({ days: 1, groupBy: "ip" })).matchedEvents;
  await recordHistory([alert("buffer-1", "198.51.100.1"), alert("buffer-2", "198.51.100.2")]);
  assert.equal(rows(), before, "nothing written yet");
  const summary = await readHistorySummary({ days: 1, groupBy: "ip" });
  assert.equal(summary.matchedEvents, before + 2, "the view sees them");
  assert.equal(rows(), before + 2, "written by the read");
});

test("an alert handed over twice is written once, and the recorder's mark is written with the alerts", async () => {
  await recordHistory([alert("buffer-3", "198.51.100.3")]);
  await recordHistory([alert("buffer-3", "198.51.100.3")]);
  await writeRecorderMark(1_700_000_000_000);
  assert.equal(await readRecorderMark(), 1_700_000_000_000);
  const database = new DatabaseSync(config.historyDatabaseFile, { readOnly: true });
  assert.equal(database.prepare("SELECT value FROM metadata WHERE key = 'recorder_ok_ms'").get()?.value === "1700000000000", false, "mark not written yet");
  database.close();
  assert.equal(await flushHistory(), 1);
  const after = new DatabaseSync(config.historyDatabaseFile, { readOnly: true });
  assert.equal(after.prepare("SELECT value FROM metadata WHERE key = 'recorder_ok_ms'").get().value, "1700000000000");
  after.close();
});

test.after(async () => { await rm(folder, { recursive: true, force: true }); });
