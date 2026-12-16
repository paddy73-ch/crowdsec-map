import assert from "node:assert/strict";
import { test } from "node:test";
import { isNewer, parseVersion } from "../server/updateStatus.js";

test("parseVersion reads plain and v-prefixed versions", () => {
  assert.deepEqual(parseVersion("0.7.1"), [0, 7, 1]);
  assert.deepEqual(parseVersion("v1.20.3"), [1, 20, 3]);
  assert.deepEqual(parseVersion(" v2.0.0-rc.1 "), [2, 0, 0]);
});

test("parseVersion rejects anything that is not x.y.z", () => {
  for (const value of ["", null, undefined, "latest", "1.2", "1.2.x", "sha-abc123"]) {
    assert.equal(parseVersion(value), null, String(value));
  }
});

test("isNewer compares numerically, not as strings", () => {
  assert.equal(isNewer("0.7.2", "0.7.1"), true);
  assert.equal(isNewer("0.10.0", "0.9.9"), true);
  assert.equal(isNewer("1.0.0", "0.99.99"), true);
  assert.equal(isNewer("v0.8.0", "0.7.1"), true);
});

test("isNewer is false for equal, older or unparsable versions", () => {
  assert.equal(isNewer("0.7.1", "0.7.1"), false);
  assert.equal(isNewer("0.7.0", "0.7.1"), false);
  assert.equal(isNewer("garbage", "0.7.1"), false);
  assert.equal(isNewer("0.7.1", ""), false);
});
