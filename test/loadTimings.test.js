import assert from "node:assert/strict";
import test from "node:test";
import { connectionSummary, readLoadTimings, requestTiming, saveLoadTiming } from "../src/lib/loadTimings.js";

function memoryStorage() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test("saveLoadTiming keeps the newest eight loads, newest first", () => {
  const storage = memoryStorage();
  for (let index = 0; index < 10; index += 1) saveLoadTiming({ at: `t${index}` }, storage);
  const rows = readLoadTimings(storage);
  assert.equal(rows.length, 8);
  assert.equal(rows[0].at, "t9");
  assert.equal(rows[7].at, "t2");
});

test("readLoadTimings survives broken storage content", () => {
  const storage = { getItem: () => "{not json", setItem() {} };
  assert.deepEqual(readLoadTimings(storage), []);
});

test("requestTiming reads wait, total and size of the latest matching request", () => {
  const perf = {
    getEntriesByName: (name) => (name === "http://x.test/api/attacks?source=auto"
      ? [{ requestStart: 10, responseStart: 20, duration: 50, encodedBodySize: 1000 }, { requestStart: 100, responseStart: 340.4, duration: 900.6, encodedBodySize: 105533 }]
      : [])
  };
  globalThis.location = { href: "http://x.test/" };
  assert.deepEqual(requestTiming("/api/attacks?source=auto", perf), { waitMs: 240, totalMs: 901, bytes: 105533 });
  assert.equal(requestTiming("/api/other", perf), null);
});

test("connectionSummary lists the values the browser knows", () => {
  assert.equal(connectionSummary({ effectiveType: "4g", rtt: 150, downlink: 1.4 }), "4g, 150 ms, 1.4 Mbit/s");
  assert.equal(connectionSummary(undefined), "");
});
