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
  globalThis.fetch = async (url) => {
    if (String(url).startsWith("https://ghcr.io/")) return { ok: true, status: 200, json: async () => ({ token: "t" }) };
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

test("an update stays pending until its image is in the registry", async () => {
  const original = globalThis.fetch;
  const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const check = async (name, { manifest, publishedAt }) => {
    // A fresh module copy per case, so the cache of one does not affect the next.
    const { readUpdateStatus } = await import(`../server/updateStatus.js?case=${name}`);
    globalThis.fetch = async (url) => {
      if (String(url).startsWith("https://ghcr.io/token")) return { ok: true, status: 200, json: async () => ({ token: "t" }) };
      if (String(url).startsWith("https://ghcr.io/v2/")) {
        assert.match(String(url), /\/manifests\/99\.0\.0$/);
        if (!manifest) throw new Error("blocked");
        return { ok: manifest === 200, status: manifest };
      }
      return { ok: true, json: async () => ({ tag_name: "v99.0.0", html_url: "https://example.test/r", body: "### Bug Fixes\n\n* example", published_at: publishedAt }) };
    };
    return readUpdateStatus();
  };
  try {
    const missing = await check("missing", { manifest: 404, publishedAt: minutesAgo(2) });
    assert.equal(missing.state, "update_pending");
    assert.equal(missing.latestVersion, "99.0.0");
    assert.match(missing.releaseNotes, /example/);
    assert.equal(missing.imageOverdue, false);
    const overdue = await check("overdue", { manifest: 404, publishedAt: minutesAgo(90) });
    assert.equal(overdue.state, "update_pending");
    assert.equal(overdue.imageOverdue, true);
    const ready = await check("ready", { manifest: 200, publishedAt: minutesAgo(4) });
    assert.equal(ready.state, "update_available");
    assert.match(ready.releaseNotes, /example/);
    assert.equal((await check("blocked-new", { manifest: 0, publishedAt: minutesAgo(2) })).state, "update_pending");
    assert.equal((await check("blocked-old", { manifest: 0, publishedAt: minutesAgo(90) })).state, "update_available");
  } finally {
    globalThis.fetch = original;
  }
});
