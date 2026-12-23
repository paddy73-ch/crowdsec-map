import assert from "node:assert/strict";
import { test } from "node:test";
import { recorderWindow, runHistoryRecorder } from "../server/historyRecorder.js";

const MIN = 60 * 1000;
const now = Date.UTC(2026, 11, 23, 12, 0, 0);

test("normal runs ask for the short window only", () => {
  assert.deepEqual(recorderWindow(now - MIN, now), { since: "15m", catchUp: false });
  assert.deepEqual(recorderWindow(0, now), { since: "15m", catchUp: false });
});

test("after a gap one bounded catch-up covers the missed time", () => {
  assert.deepEqual(recorderWindow(now - 60 * MIN, now), { since: "62m", catchUp: true });
  assert.equal(recorderWindow(now - 10 * 24 * 60 * MIN, now).since, "1442m");
});

test("a run records the alerts and moves the mark; a failure leaves the mark", async () => {
  const calls = [];
  const alerts = [{ id: "1", ip: "203.0.113.5" }];
  const deps = {
    active: true, now, readMark: async () => now - MIN,
    readRecent: async (since) => { calls.push(["recent", since]); return alerts; },
    enrich: async () => {}, record: async (a) => calls.push(["record", a.length]), writeMark: async (ms) => calls.push(["mark", ms])
  };
  assert.equal(await runHistoryRecorder(deps), 1);
  assert.deepEqual(calls, [["recent", "15m"], ["record", 1], ["mark", now]]);

  calls.length = 0;
  await assert.rejects(runHistoryRecorder({ ...deps, readRecent: async () => { throw new Error("down"); } }), /down/);
  assert.deepEqual(calls, []);
});

test("a gap uses the catch-up read, and demo/inactive does nothing", async () => {
  const calls = [];
  const deps = {
    active: true, now, readMark: async () => now - 3 * 60 * MIN,
    readCatchUp: async (since) => { calls.push(since); return []; }, readRecent: async () => assert.fail("not shared"),
    enrich: async () => {}, record: async () => {}, writeMark: async () => {}
  };
  assert.equal(await runHistoryRecorder(deps), 0);
  assert.deepEqual(calls, ["182m"]);
  assert.equal(await runHistoryRecorder({ ...deps, active: false }), null);
});
