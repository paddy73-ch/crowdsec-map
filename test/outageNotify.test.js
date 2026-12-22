import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { config } from "../server/config.js";
import { checkOutages, planOutageMessages, problemBouncers, resetOutageFailures } from "../server/outageNotify.js";

const lapiUp = { up: true };
const lapiDown = { up: false, reason: "connection refused or not reachable" };
const stale = { name: "zoraxy", type: "zoraxy", status: "stale", lastPull: "2026-12-22T09:00:00Z", ageSeconds: 3600, own: false };
const fine = { name: "zoraxy", status: "ok", own: false };

function setup() {
  const saved = { ...config };
  Object.assign(config, {
    demoMode: false, banNotifyEnabled: true, banNotifyOutage: true, banNotifyWebhookUrl: "http://hook.example/x", banNotifyGotifyUrl: "", banNotifyGotifyToken: "",
    outageStateFile: path.join(mkdtempSync(path.join(tmpdir(), "outage-")), "state.json")
  });
  resetOutageFailures();
  return () => Object.assign(config, saved);
}

test("only stale or never-pulled bouncers of others count as a problem", () => {
  const result = { available: true, bouncers: [stale, { name: "a", status: "never" }, { name: "crowdsec-map", own: true, status: "stale" }, { name: "b", status: "idle" }, { name: "c", status: "revoked" }] };
  assert.deepEqual(problemBouncers(result).map((item) => item.name), ["zoraxy", "a"]);
  assert.equal(problemBouncers({ available: false, bouncers: [] }), null);
});

test("the LAPI needs two failed checks before a message, then reports recovery once", () => {
  const empty = { lapiDownSince: null, bouncers: {} };
  assert.equal(planOutageMessages(empty, { lapi: lapiDown, failures: 1, problems: null, all: [] }).messages.length, 0);
  const down = planOutageMessages(empty, { lapi: lapiDown, failures: 2, problems: null, all: [], now: Date.parse("2026-12-22T10:00:00Z") });
  assert.equal(down.messages.length, 1);
  assert.deepEqual([down.messages[0].kind, down.messages[0].state], ["lapi", "down"]);
  assert.equal(down.next.lapiDownSince, "2026-12-22T10:00:00.000Z");
  // Still down: no second message.
  assert.equal(planOutageMessages(down.next, { lapi: lapiDown, failures: 3, problems: null, all: [] }).messages.length, 0);
  const back = planOutageMessages(down.next, { lapi: lapiUp, failures: 0, problems: [], all: [], now: Date.parse("2026-12-22T10:12:00Z") });
  assert.deepEqual([back.messages[0].kind, back.messages[0].state], ["lapi", "recovered"]);
  assert.match(back.messages[0].message, /12 min/);
  assert.equal(back.next.lapiDownSince, null);
});

test("a stale bouncer is reported once and again when it pulls again", () => {
  const empty = { lapiDownSince: null, bouncers: {} };
  const first = planOutageMessages(empty, { lapi: lapiUp, failures: 0, problems: [stale], all: [stale] });
  assert.equal(first.messages.length, 1);
  assert.match(first.messages[0].title, /zoraxy stopped pulling/);
  assert.match(first.messages[0].message, /last pull 1 h 0 min ago/);
  assert.equal(planOutageMessages(first.next, { lapi: lapiUp, failures: 0, problems: [stale], all: [stale] }).messages.length, 0);
  const back = planOutageMessages(first.next, { lapi: lapiUp, failures: 0, problems: [], all: [fine] });
  assert.equal(back.messages[0].state, "recovered");
  assert.deepEqual(back.next.bouncers, {});
  // A deleted bouncer is dropped without a message.
  const gone = planOutageMessages(first.next, { lapi: lapiUp, failures: 0, problems: [], all: [] });
  assert.equal(gone.messages.length, 0);
  assert.deepEqual(gone.next.bouncers, {});
});

test("bouncers are not judged while the LAPI is down or in the check right after it came back", () => {
  assert.equal(planOutageMessages({ lapiDownSince: null, bouncers: {} }, { lapi: lapiDown, failures: 1, problems: [stale], all: [stale] }).messages.length, 0);
  const afterOutage = planOutageMessages({ lapiDownSince: "2026-12-22T10:00:00.000Z", bouncers: {} }, { lapi: lapiUp, failures: 0, problems: [stale], all: [stale] });
  assert.deepEqual(afterOutage.messages.map((item) => item.kind), ["lapi"]);
});

test("checkOutages keeps the state in a file and retries a message no channel took", async () => {
  const restore = setup();
  try {
    const sent = [];
    const deps = (lapi, extra = {}) => ({ checkLapi: async () => lapi, readBouncers: async () => ({ available: false, bouncers: [] }), send: async (item) => { sent.push(item.title); }, ...extra });
    await checkOutages(deps(lapiDown));
    assert.equal(sent.length, 0);
    // Delivery fails: nothing is remembered, the next check tries again.
    await checkOutages(deps(lapiDown, { send: async () => { throw new Error("gotify returned HTTP 500"); } }));
    assert.throws(() => readFileSync(config.outageStateFile, "utf8"), /ENOENT/);
    await checkOutages(deps(lapiDown));
    assert.deepEqual(sent, ["CrowdSec is not reachable"]);
    assert.ok(JSON.parse(readFileSync(config.outageStateFile, "utf8")).lapiDownSince);
    await checkOutages(deps(lapiDown));
    assert.equal(sent.length, 1);
    await checkOutages(deps(lapiUp));
    assert.deepEqual(sent, ["CrowdSec is not reachable", "CrowdSec is reachable again"]);
  } finally {
    restore();
  }
});

test("nothing is checked when outage messages are off, no channel is set or in demo mode", async () => {
  const restore = setup();
  try {
    const deps = { checkLapi: async () => assert.fail("must not check"), send: async () => assert.fail("must not send") };
    config.banNotifyOutage = false;
    assert.equal(await checkOutages(deps), null);
    config.banNotifyOutage = true;
    config.banNotifyWebhookUrl = "";
    assert.equal(await checkOutages(deps), null);
    config.banNotifyWebhookUrl = "http://hook.example/x";
    config.demoMode = true;
    assert.equal(await checkOutages(deps), null);
  } finally {
    restore();
  }
});
