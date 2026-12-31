import assert from "node:assert/strict";
import test from "node:test";
import { connectionSummary, readLoadTimings, recordViewLoad, requestTiming, saveLoadTiming } from "../src/lib/loadTimings.js";

function memoryStorage() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test("saveLoadTiming keeps the newest 16 loads, newest first", () => {
  const storage = memoryStorage();
  for (let index = 0; index < 20; index += 1) saveLoadTiming({ at: `t${index}` }, storage);
  const rows = readLoadTimings(storage);
  assert.equal(rows.length, 16);
  assert.equal(rows[0].at, "t19");
  assert.equal(rows[15].at, "t4");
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

test("recordViewLoad notes only the first load of each view", () => {
  const storage = memoryStorage();
  const original = { performance: globalThis.performance, localStorage: globalThis.localStorage, location: globalThis.location };
  const perf = { now: () => 1234, getEntriesByName: () => [{ responseStart: 300, requestStart: 100, duration: 450, encodedBodySize: 2048 }] };
  Object.defineProperty(globalThis, "performance", { value: perf, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  Object.defineProperty(globalThis, "location", { value: { href: "http://localhost/" }, configurable: true });
  try {
    recordViewLoad("history", "/api/history?days=7", "v1.0.0");
    recordViewLoad("history", "/api/history?days=30", "v1.0.0");
    recordViewLoad("protection", "/api/protection?days=1", "v1.0.0");
  } finally {
    for (const [key, value] of Object.entries(original)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  const rows = readLoadTimings(storage);
  assert.deepEqual(rows.map((row) => row.view), ["protection", "history"]);
  assert.equal(rows[1].first.waitMs, 200);
  assert.equal(rows[1].first.shownMs, 450);
  assert.equal(rows[1].version, "v1.0.0");
});
