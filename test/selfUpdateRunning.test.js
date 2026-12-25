import assert from "node:assert/strict";
import { test } from "node:test";
import { markSelfUpdateStarted, selfUpdateRunning } from "../server/selfUpdate.js";

test("a started update counts as running for three minutes, then not any more", (t) => {
  assert.equal(selfUpdateRunning(), false);
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  markSelfUpdateStarted();
  assert.equal(selfUpdateRunning(), true);
  t.mock.timers.tick(2 * 60 * 1000);
  assert.equal(selfUpdateRunning(), true);
  t.mock.timers.tick(61 * 1000);
  assert.equal(selfUpdateRunning(), false);
});
