import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import geoip from "geoip-lite";
import { Reader } from "maxmind";
import { config } from "./config.js";

// IP geolocation. The bundled geoip-lite database is frozen at release time and misses newer ranges, so the app
// also downloads the free "IP to City Lite" database from DB-IP.com (CC BY 4.0) once a month into the data folder
// and prefers it. geoip-lite stays as the fallback (no download yet, download disabled or failed).
const FILE_NAME = "dbip-city-lite.mmdb";
const META_NAME = "dbip-city-lite.json";
const MAX_DOWNLOAD_BYTES = 400 * 1024 * 1024;
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 20 * 1000;

let reader = null;
let status = { source: "geoip-lite", month: "", error: "", checkedAt: "" };

// Lookup results are cached per IP: the same IPs are looked up on every
// dashboard rebuild (each /api/attacks response is rebuilt when its cache
// expires), and a maxmind lookup is far more expensive than a memory hit.
// The database only changes when a new month is downloaded, so the cache is
// cleared then.
const LOOKUP_CACHE_MAX = 10000;
const lookupCache = new Map();

function computeLookupGeo(value) {
  if (reader) {
    try {
      const record = reader.get(value);
      const country = record?.country?.iso_code;
      if (country) {
        const latitude = record.location?.latitude;
        const longitude = record.location?.longitude;
        return {
          country,
          city: record.city?.names?.en || "",
          ll: Number.isFinite(latitude) && Number.isFinite(longitude) ? [latitude, longitude] : undefined
        };
      }
    } catch {
      // Not an IP address or not in the database: fall through to geoip-lite.
    }
  }
  try {
    return geoip.lookup(value);
  } catch {
    return null;
  }
}

export function lookupGeo(ip) {
  if (!ip) return null;
  const value = String(ip);
  if (lookupCache.has(value)) return lookupCache.get(value);
  const result = computeLookupGeo(value);
  // Bounded: drop the oldest entry when full, so scanner noise cannot grow memory without limit.
  if (lookupCache.size >= LOOKUP_CACHE_MAX) lookupCache.delete(lookupCache.keys().next().value);
  lookupCache.set(value, result);
  return result;
}

export function geoDbStatus() {
  return { ...status };
}

export function geoMonth(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function previousMonth(month) {
  const [year, number] = month.split("-").map(Number);
  return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, "0")}`;
}

export function downloadUrl(month) {
  return `https://download.db-ip.com/free/dbip-city-lite-${month}.mmdb.gz`;
}

async function readMeta(dir) {
  try {
    return JSON.parse(await fs.readFile(path.join(dir, META_NAME), "utf8"));
  } catch {
    return {};
  }
}

async function openReader(file) {
  return new Reader(await fs.readFile(file));
}

// Loads the downloaded database if there is one. Never throws.
export async function loadGeoDb(dir = config.geoipDir, open = openReader) {
  try {
    const file = path.join(dir, FILE_NAME);
    await fs.access(file);
    reader = await open(file);
    lookupCache.clear();
    status = { ...status, source: "dbip-lite", month: (await readMeta(dir)).month || "", error: "" };
  } catch (error) {
    if (error?.code !== "ENOENT") status = { ...status, error: `load failed: ${error.message}` };
  }
  return status;
}

async function download(month, dir, fetchImpl, open) {
  const response = await fetchImpl(downloadUrl(month), { signal: AbortSignal.timeout(10 * 60 * 1000) });
  if (response.status === 404) return false;
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  await fs.mkdir(dir, { recursive: true });
  const temp = path.join(dir, `${FILE_NAME}.${process.pid}.tmp`);
  try {
    let bytes = 0;
    const limit = async function* limited(source) {
      for await (const chunk of source) {
        bytes += chunk.length;
        if (bytes > MAX_DOWNLOAD_BYTES) throw new Error("download too large");
        yield chunk;
      }
    };
    await pipeline(Readable.fromWeb(response.body), createGunzip(), limit, createWriteStream(temp));
    const fresh = await open(temp); // refuses a broken or truncated file
    await fs.rename(temp, path.join(dir, FILE_NAME));
    await fs.writeFile(path.join(dir, META_NAME), JSON.stringify({ month, downloadedAt: new Date().toISOString() }));
    reader = fresh;
    lookupCache.clear();
    status = { source: "dbip-lite", month, error: "", checkedAt: new Date().toISOString() };
    return true;
  } finally {
    await fs.rm(temp, { force: true });
  }
}

// Downloads the database of the current month (or the previous one while DB-IP has not published the new one yet).
// Does nothing when the local file is already that recent. Never throws; the old database stays in use on errors.
export async function updateGeoDb({ dir = config.geoipDir, now = new Date(), fetchImpl = fetch, open = openReader } = {}) {
  const checkedAt = new Date().toISOString();
  try {
    const local = (await readMeta(dir)).month || "";
    const current = geoMonth(now);
    for (const month of [current, previousMonth(current)]) {
      if (local >= month) {
        status = { ...status, checkedAt, error: "" };
        return "current";
      }
      if (await download(month, dir, fetchImpl, open)) return "updated";
    }
    status = { ...status, checkedAt, error: "no database published for this or the previous month" };
    return "unavailable";
  } catch (error) {
    status = { ...status, checkedAt, error: `update failed: ${error.message}` };
    console.warn(`GeoIP update failed: ${error.message}`);
    return "failed";
  }
}

export function startGeoDbUpdater() {
  loadGeoDb().then(() => {
    if (status.source === "dbip-lite") console.log(`GeoIP: using DB-IP Lite ${status.month || ""}`.trim());
  });
  if (config.demoMode) return;
  // GEOIP_UPDATE can change while the app runs (Settings), so it is checked on every run.
  const run = () => (config.geoipUpdate ? updateGeoDb() : Promise.resolve("off")).then((result) => {
    if (result === "updated") console.log(`GeoIP: downloaded DB-IP Lite ${status.month}`);
  });
  setTimeout(run, FIRST_CHECK_DELAY_MS).unref();
  setInterval(run, CHECK_INTERVAL_MS).unref();
}
