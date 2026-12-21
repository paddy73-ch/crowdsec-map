import test from "node:test";
import assert from "node:assert/strict";
import { isDefaultColumnPrefs, moveColumn, normalizeColumnPrefs, parseColumnPrefs, toggleColumn, visibleColumnKeys } from "../src/lib/columnPrefs.js";

const KEYS = ["a", "b", "c", "d"];

test("defaults when nothing is stored", () => {
  const prefs = parseColumnPrefs(null, KEYS);
  assert.deepEqual(prefs, { order: KEYS, hidden: [] });
  assert.ok(isDefaultColumnPrefs(prefs, KEYS));
});

test("invalid JSON falls back to defaults", () => {
  assert.deepEqual(parseColumnPrefs("{nope", KEYS), { order: KEYS, hidden: [] });
});

test("unknown keys are dropped and new columns are appended", () => {
  const prefs = normalizeColumnPrefs({ order: ["c", "x", "a", "a"], hidden: ["x", "a"] }, KEYS);
  assert.deepEqual(prefs.order, ["c", "a", "b", "d"]);
  assert.deepEqual(prefs.hidden, ["a"]);
});

test("hiding every column is rejected", () => {
  assert.deepEqual(normalizeColumnPrefs({ order: KEYS, hidden: KEYS }, KEYS).hidden, []);
  let prefs = { order: ["a", "b"], hidden: [] };
  prefs = toggleColumn(prefs, "a");
  assert.deepEqual(toggleColumn(prefs, "b"), prefs);
  assert.deepEqual(visibleColumnKeys(prefs), ["b"]);
  assert.deepEqual(toggleColumn(prefs, "a").hidden, []);
});

test("moveColumn reorders and ignores bad input", () => {
  assert.deepEqual(moveColumn(KEYS, "a", "c"), ["b", "c", "a", "d"]);
  assert.deepEqual(moveColumn(KEYS, "d", "a"), ["d", "a", "b", "c"]);
  assert.equal(moveColumn(KEYS, "a", "zzz"), KEYS);
  assert.equal(moveColumn(KEYS, "a", "a"), KEYS);
});
