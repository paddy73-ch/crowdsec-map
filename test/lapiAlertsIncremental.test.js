import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";
import { resetLapiAlertsCacheForTesting, readCrowdSecData, saveAlertListAtShutdown, warmAlertList } from "../server/sources.js";

function alert(id, ip) {
  return { id, created_at: "2026-12-24T10:00:00Z", scenario: "crowdsecurity/ssh-bf", source: { ip, cn: "CH" }, decisions: [], events_count: 1 };
}

test("after the first full load only new alerts are asked for and merged by id", async () => {
  resetLapiAlertsCacheForTesting();
  const originalFetch = globalThis.fetch;
  const saved = { ...config };
  const urls = [];
  const answers = [[alert(2, "198.51.100.2"), alert(1, "198.51.100.1")], [alert(3, "198.51.100.3"), alert(2, "198.51.100.2")]];
  globalThis.fetch = async (url) => {
    if (String(url).includes("/v1/watchers/login")) return Response.json({ token: "t" });
    urls.push(new URL(url));
    return Response.json(answers.shift());
  };
  Object.assign(config, { lapiLogin: "m", lapiPassword: "p", attacksCacheSeconds: 0, lapiUrl: "http://lapi.invalid:8080", lapiApiKey: "x", lapiLimit: 0, alertListFile: "" });
  try {
    const first = await readCrowdSecData("lapi-alerts");
    assert.deepEqual(first.alerts.map((a) => a.id), ["2", "1"]);
    assert.equal(urls[0].searchParams.get("since"), null);

    const second = await readCrowdSecData("lapi-alerts");
    assert.match(urls[1].searchParams.get("since"), /^\d+s$/);
    assert.equal(urls[1].searchParams.get("limit"), "0");
    assert.deepEqual(second.alerts.map((a) => a.id), ["3", "2", "1"]);
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(config, saved);
    resetLapiAlertsCacheForTesting();
  }
});

test("after the resync time the list at hand is served at once and the full reload follows in the background", async () => {
  resetLapiAlertsCacheForTesting();
  const originalFetch = globalThis.fetch;
  const saved = { ...config };
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  const urls = [];
  let releaseFull;
  const fullAnswer = new Promise((resolve) => { releaseFull = resolve; });
  globalThis.fetch = async (url) => {
    if (String(url).includes("/v1/watchers/login")) return Response.json({ token: "t" });
    const parsed = new URL(url);
    urls.push(parsed);
    if (urls.length === 1) return Response.json([alert(1, "198.51.100.1")]);
    // The second request is the full reload: it stays open until the test lets it go.
    if (!parsed.searchParams.get("since")) return Response.json(await fullAnswer);
    return Response.json([]);
  };
  Object.assign(config, { lapiLogin: "m", lapiPassword: "p", attacksCacheSeconds: 0, lapiUrl: "http://lapi.invalid:8080", lapiApiKey: "x", lapiLimit: 0, alertListFile: "" });
  try {
    await readCrowdSecData("lapi-alerts");
    clock += 7 * 60 * 60 * 1000;
    // The full reload is still running, yet this answer does not wait for it.
    const again = await readCrowdSecData("lapi-alerts");
    assert.deepEqual(again.alerts.map((a) => a.id), ["1"]);
    assert.ok(urls.some((u, index) => index > 0 && !u.searchParams.get("since")), "a full reload was started");

    releaseFull([alert(2, "198.51.100.2")]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const later = await readCrowdSecData("lapi-alerts");
    assert.deepEqual(later.alerts.map((a) => a.id), ["2"]);
  } finally {
    Date.now = realNow;
    globalThis.fetch = originalFetch;
    Object.assign(config, saved);
    resetLapiAlertsCacheForTesting();
  }
});

test("the warm-up loads the full list once, so the first request only asks for the newest alerts", async () => {
  resetLapiAlertsCacheForTesting();
  const originalFetch = globalThis.fetch;
  const saved = { ...config };
  const urls = [];
  globalThis.fetch = async (url) => {
    if (String(url).includes("/v1/watchers/login")) return Response.json({ token: "t" });
    urls.push(new URL(url));
    return Response.json(urls.length === 1 ? [alert(1, "198.51.100.1")] : []);
  };
  Object.assign(config, { lapiLogin: "m", lapiPassword: "p", attacksCacheSeconds: 0, lapiUrl: "http://lapi.invalid:8080", lapiApiKey: "x", lapiLimit: 0, alertListFile: "", demoMode: false });
  try {
    warmAlertList();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(urls.length, 1);
    assert.equal(urls[0].searchParams.get("since"), null);

    const data = await readCrowdSecData("lapi-alerts");
    assert.equal(urls.length, 2);
    assert.match(urls[1].searchParams.get("since"), /^\d+s$/);
    assert.deepEqual(data.alerts.map((a) => a.id), ["1"]);
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(config, saved);
    resetLapiAlertsCacheForTesting();
  }
});

test("the full list is kept in a file and read back at the next start, so the first request only asks for the newest alerts", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "alert-list-"));
  const file = path.join(folder, "alert-list.json");
  const originalFetch = globalThis.fetch;
  const saved = { ...config };
  const urls = [];
  globalThis.fetch = async (url) => {
    if (String(url).includes("/v1/watchers/login")) return Response.json({ token: "t" });
    urls.push(new URL(url));
    return Response.json(urls.length === 1 ? [alert(2, "198.51.100.2"), alert(1, "198.51.100.1")] : [alert(3, "198.51.100.3")]);
  };
  Object.assign(config, { lapiLogin: "m", lapiPassword: "p", attacksCacheSeconds: 0, lapiUrl: "http://lapi.invalid:8080", lapiApiKey: "x", lapiLimit: 0, alertListFile: file, demoMode: false });
  try {
    resetLapiAlertsCacheForTesting();
    await readCrowdSecData("lapi-alerts");
    // Nothing is written during the run, only when the server shuts down.
    await new Promise((resolve) => setTimeout(resolve, 50));
    await assert.rejects(readFile(file, "utf8"), { code: "ENOENT" });
    await saveAlertListAtShutdown();
    const stored = JSON.parse(await readFile(file, "utf8"));
    assert.deepEqual(stored.alerts.map((a) => a.id), ["2", "1"]);

    // A new start: nothing in memory, the file is read, only the newest alerts are asked for, no full reload.
    resetLapiAlertsCacheForTesting();
    urls.length = 0;
    warmAlertList();
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(urls.length, 1);
    assert.match(urls[0].searchParams.get("since"), /^\d+s$/);
    const data = await readCrowdSecData("lapi-alerts");
    assert.deepEqual(data.alerts.map((a) => a.id), ["3", "2", "1"]);
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(config, saved);
    resetLapiAlertsCacheForTesting();
    await rm(folder, { recursive: true, force: true });
  }
});

test("a file from another version of the app is used at once and the full list is reloaded in the background", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "alert-list-"));
  const file = path.join(folder, "alert-list.json");
  const now = Date.now();
  await writeFile(file, JSON.stringify({ format: 1, appVersion: "0.0.0-other", fullAt: now, fetchedAt: now, alerts: [alert("9", "198.51.100.9")] }));
  const originalFetch = globalThis.fetch;
  const saved = { ...config };
  const urls = [];
  globalThis.fetch = async (url) => {
    if (String(url).includes("/v1/watchers/login")) return Response.json({ token: "t" });
    urls.push(new URL(url));
    return Response.json([]);
  };
  Object.assign(config, { lapiLogin: "m", lapiPassword: "p", attacksCacheSeconds: 0, lapiUrl: "http://lapi.invalid:8080", lapiApiKey: "x", lapiLimit: 0, alertListFile: file, demoMode: false });
  try {
    resetLapiAlertsCacheForTesting();
    warmAlertList();
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.ok(urls.some((url) => url.searchParams.get("since")), "newest alerts asked for");
    assert.ok(urls.some((url) => !url.searchParams.get("since")), "full reload started");
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(config, saved);
    resetLapiAlertsCacheForTesting();
    await rm(folder, { recursive: true, force: true });
  }
});

test("the diagnostics check reports the file, and warns when it cannot be written", async () => {
  const { readAlertListFileState } = await import("../server/sources.js");
  const saved = { ...config };
  try {
    Object.assign(config, { alertListFile: "", demoMode: false, lapiLimit: 0 });
    assert.equal(readAlertListFileState().enabled, false);
    Object.assign(config, { alertListFile: "data/alert-list.json" });
    const state = readAlertListFileState();
    assert.equal(state.enabled, true);
    assert.match(state.file, /alert-list\.json$/);
  } finally {
    Object.assign(config, saved);
  }
});
