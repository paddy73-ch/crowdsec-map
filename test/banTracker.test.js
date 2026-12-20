import assert from "node:assert/strict";
import { test } from "node:test";
import { trackBans, resetBanTrackerForTesting } from "../server/banTracker.js";
import { config } from "../server/config.js";
import { unlink } from "node:fs/promises";

const ban = (ip, duration) => ({ ip, duration });
const TRACKER_FILE = "/tmp/crowdsec-map-ban-tracker-test.json";

async function resetTracker() {
  resetBanTrackerForTesting();
  try {
    await unlink(TRACKER_FILE);
  } catch {
    // file does not exist yet, that is fine
  }
  config.banTrackerFile = TRACKER_FILE;
}

test("trackBans returns ended statuses", async () => {
  await resetTracker();
  const t0 = 1_000_000;
  const result = await trackBans([ban("1.2.3.4", "20s"), ban("5.6.7.8", "20s")], t0);
  assert.deepEqual(result.added, []);
  const gone = await trackBans([], t0 + 45_000);
  assert.equal(gone.ended["1.2.3.4"], "expired");
  assert.equal(gone.ended["5.6.7.8"], "expired");
});

test("first trackBans call seeds without reporting added bans", async () => {
  await resetTracker();
  const t0 = 1_000_000;
  const result = await trackBans([ban("1.2.3.4", "3h")], t0);
  assert.deepEqual(result.added, []);
  assert.equal(Object.keys(result.ended).length, 0);
});

test("newly appearing ban is reported as added", async () => {
  await resetTracker();
  const t0 = 1_000_000;
  await trackBans([ban("1.2.3.4", "3h")], t0);
  const result = await trackBans(
    [ban("1.2.3.4", "3h"), ban("5.6.7.8", "1h")],
    t0 + 30_000
  );
  assert.deepEqual(result.added, [{ ip: "5.6.7.8", duration: "1h" }]);
});

test("still-active ban is not reported again", async () => {
  await resetTracker();
  const t0 = 1_000_000;
  await trackBans([ban("1.2.3.4", "3h")], t0);
  const result = await trackBans([ban("1.2.3.4", "3h")], t0 + 30_000);
  assert.deepEqual(result.added, []);
});

test("ban that ended and comes back is reported as added", async () => {
  await resetTracker();
  const t0 = 1_000_000;
  await trackBans([ban("1.2.3.4", "20s")], t0);
  await trackBans([], t0 + 45_000);
  const result = await trackBans([ban("1.2.3.4", "4h")], t0 + 60_000);
  assert.deepEqual(result.added, [{ ip: "1.2.3.4", duration: "4h" }]);
});

