import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { t, tp } from "../src/i18n/index.js";
import { resolveLanguage } from "../src/i18n/index.js";

const SRC = path.join(import.meta.dirname, "..", "src");
const de = JSON.parse(fs.readFileSync(path.join(SRC, "i18n", "de.json"), "utf8"));

// Texts that read the same in German on purpose (names, units, abbreviations).
// Texts the server sends (labels of the MCP setting groups); the interface translates them at run time.
const FROM_SERVER = new Set([
  "Ban messages, outage message, daily summary and their filters",
  "Which scenarios count as honeypot and when the honeypot agent counts as stale",
  "Display and cache",
  "Decision grouping and how long dashboard answers are cached",
  "Features",
  "Bouncer stale time, update check, ASN lookup and GeoIP download"
]);

const SAME_IN_GERMAN = new Set(["2xx", "AbuseIPDB", "Shodan.io", "CrowdSec Map"]);

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.jsx?$/.test(entry.name) && !full.includes(`${path.sep}i18n${path.sep}`) ? [full] : [];
  });
}

function usedKeys() {
  const keys = new Set();
  const literal = '"((?:[^"\\\\]|\\\\.)*)"';
  const one = new RegExp(`(?<![\\w.])t\\(${literal}`, "g");
  const plural = new RegExp(`(?<![\\w.])tp\\(${literal},\\s*${literal}`, "g");
  for (const file of sourceFiles(SRC)) {
    const code = fs.readFileSync(file, "utf8");
    for (const match of code.matchAll(one)) keys.add(JSON.parse(`"${match[1]}"`));
    for (const match of code.matchAll(plural)) { keys.add(JSON.parse(`"${match[1]}"`)); keys.add(JSON.parse(`"${match[2]}"`)); }
  }
  return keys;
}

const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort().join(",");

test("every text of the interface has a German translation", () => {
  const missing = [...usedKeys()].filter((key) => !(key in de) && !SAME_IN_GERMAN.has(key));
  assert.deepEqual(missing, []);
});

test("de.json has no texts the code no longer uses", () => {
  const used = usedKeys();
  assert.deepEqual(Object.keys(de).filter((key) => !used.has(key) && !FROM_SERVER.has(key)), []);
});

test("translations keep the {placeholders} of the English text", () => {
  const broken = Object.entries(de).filter(([key, value]) => placeholders(key) !== placeholders(value)).map(([key]) => key);
  assert.deepEqual(broken, []);
});

test("t fills placeholders and falls back to the English text", () => {
  assert.equal(t("{count} attempts", { count: 3 }), "3 attempts");
  assert.equal(t("Not in any dictionary"), "Not in any dictionary");
  assert.equal(tp("{count} source", "{count} sources", 1), "1 source");
  assert.equal(tp("{count} source", "{count} sources", 2), "2 sources");
});

test("the language follows the choice, else the browser", () => {
  assert.equal(resolveLanguage("de", []), "de");
  assert.equal(resolveLanguage("en", ["de-CH"]), "en");
  assert.equal(resolveLanguage("auto", ["de-CH", "en"]), "de");
  assert.equal(resolveLanguage("auto", ["fr-CH", "en"]), "en");
  assert.equal(resolveLanguage("auto", []), "en");
  assert.equal(resolveLanguage("xx", []), "en");
});
