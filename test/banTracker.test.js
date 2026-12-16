import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRemainingMs, updateBanState } from "../server/banTracker.js";

const empty = { active: {}, ended: {} };
const ban = (ip, duration) => ({ ip, duration });

test("parses remaining durations", () => {
  assert.equal(parseRemainingMs("3h59m12.5s"), (3 * 3600 + 59 * 60 + 12.5) * 1000);
  assert.equal(parseRemainingMs("1d2h"), 26 * 3600 * 1000);
  assert.equal(parseRemainingMs(""), null);
  assert.equal(parseRemainingMs("soon"), null);
});

test("a ban removed by this app is deleted, any other early removal is ended", () => {
  const t0 = 1_000_000;
  const seen = updateBanState(empty, [ban("1.2.3.4", "3h"), ban("5.6.7.8", "3h")], t0);
  const gone = updateBanState(seen, [], t0 + 30_000, new Set(["1.2.3.4"]));
  assert.equal(gone.ended["1.2.3.4"].status, "deleted");
  assert.equal(gone.ended["5.6.7.8"].status, "ended");
  assert.deepEqual(gone.active, {});
});

test("a ban that vanishes at its expiry expired", () => {
  const t0 = 1_000_000;
  const seen = updateBanState(empty, [ban("1.2.3.4", "20s")], t0);
  const gone = updateBanState(seen, [], t0 + 45_000);
  assert.equal(gone.ended["1.2.3.4"].status, "expired");
});

test("a ban that comes back is no longer ended", () => {
  const t0 = 1_000_000;
  let state = updateBanState(empty, [ban("1.2.3.4", "3h")], t0);
  state = updateBanState(state, [], t0 + 30_000);
  state = updateBanState(state, [ban("1.2.3.4", "4h")], t0 + 60_000);
  assert.equal(state.ended["1.2.3.4"], undefined);
});

test("old ended entries are dropped", () => {
  const state = { active: {}, ended: { "9.9.9.9": { status: "deleted", at: 0 } } };
  assert.deepEqual(updateBanState(state, [], 31 * 24 * 3600 * 1000).ended, {});
});
