import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";
import { buildDigest, formatDigest, maybeSendDigest } from "../server/digest.js";

const ok = { method: "GET", host: "a.example.test", path: "/.env", status: 200 };
const alerts = [
  { id: 1, ip: "1.1.1.1", scenario: "http-probing", country: "US", decisionType: "ban", origin: "crowdsec", requests: [] },
  { id: 2, ip: "1.1.1.2", scenario: "http-probing", country: "US", decisionType: "ban", origin: "crowdsec", requests: [] },
  { id: 3, ip: "1.1.1.2", scenario: "http-sensitive-files", country: "NL", decisionType: "ban", origin: "crowdsec", requests: [ok] },
  { id: 4, ip: "2.2.2.2", scenario: "paddy73/honeypot-ssh", country: "RO", decisionType: "alert", origin: "honeypot", requests: [] }
];

function setup() {
  const saved = { ...config };
  Object.assign(config, {
    demoMode: false, banNotifyEnabled: true, banNotifyWebhookUrl: "http://hook.example/x", banNotifyGotifyUrl: "", banNotifyGotifyToken: "",
    banNotifyDigest: true, banNotifyDigestHour: 7, banNotifyExcludedScenarios: ["http-probing", "*honeypot*"], banNotifySuccessIgnoredScenarios: [],
    digestFile: path.join(mkdtempSync(path.join(tmpdir(), "digest-")), "digest.json")
  });
  return () => Object.assign(config, saved);
}

test("the digest counts every alert, also silenced ones, and the possibly successful ones", () => {
  const restore = setup();
  try {
    const digest = buildDigest(alerts, new Date("2026-12-22T07:00:00Z"));
    assert.equal(digest.alerts, 4);
    assert.equal(digest.ips, 3);
    assert.equal(digest.bans, 3);
    assert.equal(digest.silenced, 3);
    assert.equal(digest.possiblySucceeded, 1);
    assert.deepEqual(digest.scenarios[0], { scenario: "http-probing", alerts: 2, ips: 2 });
    assert.deepEqual(digest.topCountries[0], { country: "US", count: 2 });
    const text = formatDigest(digest);
    assert.match(text, /4 alerts from 3 IPs, 3 bans\./);
    assert.match(text, /Possibly successful \(2xx\): 1 alert,/);
    assert.match(text, /3 of them from scenarios excluded/);
    assert.match(text, /2× http-probing \(2 IPs\)/);
    assert.match(formatDigest(buildDigest([])), /0 alerts from 0 IPs, 0 bans\.\nPossibly successful \(2xx\): none\.\n\nScenarios:/);
  } finally {
    restore();
  }
});

test("the digest is sent once a day, not before the configured hour", async () => {
  const restore = setup();
  try {
    const sent = [];
    const deps = (iso) => ({ now: () => new Date(iso), readAlerts: async () => alerts, send: async (digest) => { sent.push(digest.alerts); } });
    const local = (hour, day = 22) => new Date(2026, 11, day, hour, 5).toISOString();
    assert.equal(await maybeSendDigest(deps(local(6))), null);
    assert.equal((await maybeSendDigest(deps(local(7)))).alerts, 4);
    assert.equal(await maybeSendDigest(deps(local(20))), null);
    assert.equal((await maybeSendDigest(deps(local(9, 23)))).alerts, 4);
    assert.deepEqual(sent, [4, 4]);
    config.banNotifyDigest = false;
    assert.equal(await maybeSendDigest(deps(local(9, 24))), null);
  } finally {
    restore();
  }
});

test("the digest goes to Gotify with its own title", async () => {
  const restore = setup();
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push([String(url), JSON.parse(init.body)]); return { ok: true, status: 200 }; };
  try {
    Object.assign(config, { banNotifyWebhookUrl: "", banNotifyGotifyUrl: "http://gotify.example", banNotifyGotifyToken: "t" });
    await maybeSendDigest({ now: () => new Date(2026, 11, 22, 8), readAlerts: async () => alerts });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][1].title, "CrowdSec daily summary: 4 alerts, 3 bans");
    assert.equal(calls[0][1].priority, 6);
  } finally {
    globalThis.fetch = original;
    restore();
  }
});
