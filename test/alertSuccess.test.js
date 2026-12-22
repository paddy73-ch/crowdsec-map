import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";
import { checkAlertSuccess, resetAlertSuccessState, successSummary, successfulRequests } from "../server/alertSuccess.js";
import { readAlerts } from "../server/mcp.js";

const ok = { time: "", method: "GET", host: "a.example.test", path: "/.env", status: 200 };
const missing = { time: "", method: "GET", host: "a.example.test", path: "/.git/config", status: 404 };
const alert = (id, scenario, requests, extra = {}) => ({ id, ip: `10.0.0.${id}`, scenario, origin: "crowdsec", createdAt: new Date().toISOString(), requests, ...extra });

function setup() {
  const saved = { ...config };
  Object.assign(config, {
    demoMode: false, banNotifyEnabled: true, banNotifySuccess: true, banNotifyWebhookUrl: "http://hook.example/x",
    banNotifyGotifyUrl: "", banNotifyGotifyToken: "", banNotifySuccessIgnoredScenarios: ["http-crawl-non_statics", "http-bad-user-agent"],
    banNotifyExcludedScenarios: ["http-sensitive-files"],
    successNotifyFile: path.join(mkdtempSync(path.join(tmpdir(), "success-")), "success.json")
  });
  resetAlertSuccessState();
  return () => { Object.assign(config, saved); resetAlertSuccessState(); };
}

test("only 2xx answers count, and not for ignored scenarios or honeypots", () => {
  const restore = setup();
  try {
    assert.deepEqual(successfulRequests(alert(1, "http-sensitive-files", [ok, missing])), [ok]);
    assert.deepEqual(successfulRequests(alert(2, "http-sensitive-files", [missing])), []);
    assert.deepEqual(successfulRequests(alert(3, "crowdsecurity/http-crawl-non_statics", [ok])), []);
    assert.deepEqual(successfulRequests(alert(4, "paddy73/honeypot-http-8080", [ok], { origin: "honeypot" })), []);
    assert.deepEqual(successfulRequests(alert(5, "http-probing", [])), []);
    config.banNotifySuccessIgnoredScenarios = ["http-*"];
    assert.deepEqual(successfulRequests(alert(6, "http-sensitive-files", [ok])), []);
    assert.deepEqual(successSummary(alert(7, "CVE-2017-9841", [ok, ok, ok, ok])).succeededCount, 4);
    assert.equal(successSummary(alert(7, "CVE-2017-9841", [ok, ok, ok, ok])).succeeded.length, 3);
    assert.deepEqual(successSummary(alert(8, "CVE-2017-9841", [missing])), {});
  } finally {
    restore();
  }
});

test("each alert is reported once, even after a restart, and also when its scenario is excluded from ban messages", async () => {
  const restore = setup();
  try {
    const sent = [];
    const deps = { readAlerts: async () => [alert(1, "http-sensitive-files", [ok]), alert(2, "http-probing", [missing])], send: async (item, requests) => { sent.push([item.id, requests.length]); } };
    assert.deepEqual((await checkAlertSuccess(deps)).map((item) => item.id), [1]);
    assert.deepEqual(sent, [[1, 1]]);
    assert.deepEqual(await checkAlertSuccess(deps), []);
    resetAlertSuccessState();
    assert.deepEqual(await checkAlertSuccess(deps), []);
    assert.equal(sent.length, 1);
    config.banNotifySuccess = false;
    assert.deepEqual(await checkAlertSuccess({ ...deps, readAlerts: async () => [alert(9, "CVE-2017-9841", [ok])] }), []);
  } finally {
    restore();
  }
});

test("the Gotify message lists the requests answered with 2xx", async () => {
  const restore = setup();
  const original = globalThis.fetch;
  const bodies = [];
  globalThis.fetch = async (url, init) => { bodies.push([String(url), JSON.parse(init.body)]); return { ok: true, status: 200 }; };
  try {
    Object.assign(config, { banNotifyWebhookUrl: "", banNotifyGotifyUrl: "http://gotify.example", banNotifyGotifyToken: "t" });
    await checkAlertSuccess({ readAlerts: async () => [alert(3, "http-path-traversal-probing", [ok])] });
    assert.equal(bodies[0][0], "http://gotify.example/message");
    assert.equal(bodies[0][1].title, "Possible successful request: 10.0.0.3");
    assert.match(bodies[0][1].message, /200 GET a\.example\.test\/\.env/);
  } finally {
    globalThis.fetch = original;
    restore();
  }
});

test("get_alerts marks and filters possibly successful alerts", async () => {
  const restore = setup();
  try {
    const loader = async () => ({ source: "test", alerts: [alert(1, "http-sensitive-files", [ok]), alert(2, "http-crawl-non_statics", [ok])] });
    const all = await readAlerts({}, loader);
    assert.deepEqual(all.alerts.map((item) => [item.id, item.possiblySucceeded]).sort(), [[1, true], [2, false]]);
    assert.deepEqual((await readAlerts({ possiblySucceeded: true }, loader)).alerts.map((item) => item.id), [1]);
  } finally {
    restore();
  }
});
