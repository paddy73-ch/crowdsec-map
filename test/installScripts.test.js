import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const grabFunction = (file, name) => {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const match = text.match(new RegExp(`^${name}\\(\\) \\{[\\s\\S]*?^\\}`, "m"));
  assert.ok(match, `${name} not found`);
  return match[0];
};
const bash = (script) => execFileSync("bash", ["-c", script], { encoding: "utf8" });

const npmDataSource = grabFunction("packaging/unraid/install-template.sh", "npm_data_source");

test("NPM data folder comes from /data (original) or /config (jlesage image)", () => {
  const run = (mounts) => bash(`${npmDataSource}\nprintf '${mounts}' | npm_data_source`);
  assert.equal(run("/data\\t/mnt/user/appdata/npm/data\\n/etc/letsencrypt\\t/x\\n"), "/mnt/user/appdata/npm/data");
  assert.equal(run("/config\\t/mnt/user/appdata/NginxProxyManager\\n"), "/mnt/user/appdata/NginxProxyManager");
  assert.equal(run("/config\\t/c\\n/data\\t/d\\n"), "/d");
  assert.equal(run("/other\\t/o\\n"), "");
});

test("setup hint names the second NPM log folder CrowdSec does not read", () => {
  const root = mkdtempSync(path.join(tmpdir(), "npmhint-"));
  for (const dir of ["log", "logs"]) mkdirSync(path.join(root, dir));
  writeFileSync(path.join(root, "logs", "proxy-host-3_access.log"), "x\n");
  const fn = grabFunction("scripts/autosetup-crowdsec-map.sh", "hint_sibling_log_folders");
  const out = bash(`${fn}\nLOG_SOURCES=("${root}/log")\nhint_sibling_log_folders`);
  assert.match(out, /also holds access logs/);
  assert.ok(out.includes(`${root}/logs`));
  assert.equal(bash(`${fn}\nLOG_SOURCES=("${root}/log" "${root}/logs")\nhint_sibling_log_folders`), "");
  mkdirSync(path.join(root, "x"));
  assert.equal(bash(`${fn}\nLOG_SOURCES=("${root}/x")\nhint_sibling_log_folders`), "");
});
