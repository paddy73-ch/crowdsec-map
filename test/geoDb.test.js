import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import test from "node:test";
import { downloadUrl, geoMonth, geoDbStatus, loadGeoDb, lookupGeo, previousMonth, updateGeoDb } from "../server/geoDb.js";

const okResponse = () => new Response(gzipSync(Buffer.from("fake mmdb")), { status: 200 });
const fakeOpen = async () => ({ get: (ip) => (ip === "45.148.10.74" ? { country: { iso_code: "NL" }, city: { names: { en: "Amsterdam" } }, location: { latitude: 52.3, longitude: 4.9 } } : null) });

test("month helpers", () => {
  assert.equal(geoMonth(new Date("2026-12-18T10:00:00Z")), "2026-12");
  assert.equal(previousMonth("2026-01"), "2025-12");
  assert.equal(previousMonth("2026-12"), "2026-11");
  assert.equal(downloadUrl("2026-12"), "https://download.db-ip.com/free/dbip-city-lite-2026-12.mmdb.gz");
});

test("falls back to the previous month while the new one is not published, then uses the downloaded database", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "geodb-"));
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    return url.includes("2026-12") ? new Response("", { status: 404 }) : okResponse();
  };
  const result = await updateGeoDb({ dir, now: new Date("2026-12-02T00:00:00Z"), fetchImpl, open: fakeOpen });
  assert.equal(result, "updated");
  assert.equal(urls.length, 2);
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, "dbip-city-lite.json"), "utf8")).month, "2026-11");
  assert.equal(geoDbStatus().source, "dbip-lite");
  assert.deepEqual(lookupGeo("45.148.10.74"), { country: "NL", city: "Amsterdam", ll: [52.3, 4.9] });
  // The December file is still unpublished: the November file counts as current, nothing is downloaded again.
  urls.length = 0;
  assert.equal(await updateGeoDb({ dir, now: new Date("2026-12-03T00:00:00Z"), fetchImpl, open: fakeOpen }), "current");
  assert.equal(urls.length, 1);
  assert.equal(await updateGeoDb({ dir, now: new Date("2026-11-20T00:00:00Z"), fetchImpl, open: fakeOpen }), "current");
  assert.equal(urls.length, 1);
});

test("a broken download keeps the old database and reports the error", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "geodb-"));
  const result = await updateGeoDb({ dir, now: new Date("2026-12-02T00:00:00Z"), fetchImpl: async () => okResponse(), open: async () => { throw new Error("bad file"); } });
  assert.equal(result, "failed");
  assert.match(geoDbStatus().error, /bad file/);
  await assert.rejects(fs.access(path.join(dir, "dbip-city-lite.mmdb")));
});

test("loading a new database clears the lookup cache", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "geodb-"));
  await fs.writeFile(path.join(dir, "dbip-city-lite.mmdb"), Buffer.from("fake"));
  await loadGeoDb(dir, fakeOpen);
  assert.equal(lookupGeo("45.148.10.74").country, "NL");
  await loadGeoDb(dir, async () => ({ get: (ip) => (ip === "45.148.10.74" ? { country: { iso_code: "DE" } } : null) }));
  assert.equal(lookupGeo("45.148.10.74").country, "DE");
});

test("loadGeoDb without a downloaded file keeps working and lookups use geoip-lite", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "geodb-"));
  await loadGeoDb(dir, fakeOpen);
  assert.equal(lookupGeo("8.8.8.8").country, "US");
  assert.equal(lookupGeo(""), null);
});
