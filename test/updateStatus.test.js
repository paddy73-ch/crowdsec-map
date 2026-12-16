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

test("readUpdateStatus force skips the cache but is rate-limited", async () => {
  const { readUpdateStatus } = await import("../server/updateStatus.js");
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return { ok: true, json: async () => ({ tag_name: "v99.0.0", html_url: "https://example.test/r" }) };
  };
  try {
    const first = await readUpdateStatus();
    assert.equal(first.state, "update_available");
    await readUpdateStatus();
    assert.equal(calls, 1, "normal reads use the cache");
    await readUpdateStatus({ force: true });
    assert.equal(calls, 1, "forced reads within 15 s reuse the cache");
  } finally {
    globalThis.fetch = original;
  }
});
