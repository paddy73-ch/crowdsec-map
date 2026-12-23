import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../server/config.js";
import { banWave, planWaveBan } from "../server/waveBan.js";

const body = { asNumber: "15169", scenario: "http-probing", firstSeen: "2026-12-23T10:00:00.000Z", duration: "24h" };
const wave = { provider: "AS15169 Google", asNumber: "15169", scenario: "http-probing", ips: ["35.1.1.1", "35.1.1.2", "35.1.1.3", "35.1.1.4"] };

function deps(extra = {}) {
  return {
    readWaveIps: async () => wave,
    readActiveBans: async () => [{ value: "35.1.1.2" }],
    readPublicTargetIp: async () => ({ ip: "" }),
    readAllowlists: async () => ({ lists: [] }),
    assertBanAllowed: async (ip) => {
      if (ip === "35.1.1.3") throw Object.assign(new Error("Refused: this address is on an allowlist."), { status: 403 });
    },
    ...extra
  };
}

test("plan skips already banned and protected addresses", async () => {
  const plan = await planWaveBan(body, {}, deps());
  assert.deepEqual(plan.toBan, ["35.1.1.1", "35.1.1.4"]);
  assert.deepEqual(plan.alreadyBanned, ["35.1.1.2"]);
  assert.deepEqual(plan.protected, [{ ip: "35.1.1.3", reason: "this address is on an allowlist." }]);
});

test("a wave that is gone or too big is refused", async () => {
  await assert.rejects(() => planWaveBan(body, {}, deps({ readWaveIps: async () => null })), /no longer in the history/);
  const big = { ...wave, ips: Array.from({ length: 301 }, (_, index) => `35.${Math.floor(index / 250)}.1.${index % 250}`) };
  await assert.rejects(() => planWaveBan(body, {}, deps({ readWaveIps: async () => big })), /more than the 300/);
});

test("dry run bans nothing, a real run bans the planned addresses with the reason", async () => {
  config.demoMode = false;
  config.actionsEnabled = true;
  const calls = [];
  const ban = async (ip, duration, reason) => { calls.push({ ip, duration, reason }); };
  const dry = await banWave({ ...body, dryRun: true }, {}, deps({ banIp: ban }));
  assert.equal(dry.wouldBan, 2);
  assert.equal(calls.length, 0);
  const done = await banWave(body, {}, deps({ banIp: ban }));
  assert.equal(done.banned, 2);
  assert.deepEqual(calls.map((call) => call.ip), ["35.1.1.1", "35.1.1.4"]);
  assert.equal(calls[0].duration, "24h");
  assert.match(calls[0].reason, /Attack wave: AS15169 Google \/ http-probing/);
});

test("wrong duration and missing CrowdSec container are reported", async () => {
  config.demoMode = false;
  config.actionsEnabled = true;
  await assert.rejects(() => banWave({ ...body, duration: "forever" }, {}, deps()), /Duration must be/);
  const noContainer = async () => { throw Object.assign(new Error("Banning is not enabled."), { status: 501 }); };
  await assert.rejects(() => banWave(body, {}, deps({ banIp: noContainer })), /not enabled/);
  const partial = async (ip) => { if (ip === "35.1.1.4") throw new Error("boom"); };
  const result = await banWave(body, {}, deps({ banIp: partial }));
  assert.equal(result.banned, 1);
  assert.equal(result.failed[0].ip, "35.1.1.4");
});
