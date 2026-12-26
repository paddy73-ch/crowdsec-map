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

test("the map also mounts the second NPM log folder that CrowdSec does not read", () => {
  const root = mkdtempSync(path.join(tmpdir(), "npmhint-"));
  for (const dir of ["log", "logs"]) mkdirSync(path.join(root, dir));
  writeFileSync(path.join(root, "logs", "proxy-host-3_access.log"), "x\n");
  const fn = grabFunction("scripts/autosetup-crowdsec-map.sh", "add_sibling_log_folders");
  const run = (sources) => bash(`${fn}\nrun() { local index=1 volumes="" protection_paths="/investigation/source-1/*_access.log"; LOG_SOURCES=(${sources}); add_sibling_log_folders; echo "idx=$index"; echo "paths=$protection_paths"; printf 'vol=%s' "$volumes"; }\nrun`);
  const out = run(`"${root}/log"`);
  assert.match(out, /also holds access logs/);
  assert.match(out, /CrowdSec itself does not/);
  assert.match(out, /idx=2/);
  assert.match(out, /paths=\/investigation\/source-1\/\*_access\.log,\/investigation\/source-2\/\*_access\.log/);
  assert.ok(out.includes(`- ${root}/logs:/investigation/source-2:ro`));
  assert.doesNotMatch(run(`"${root}/log" "${root}/logs"`), /NOTE/);
  mkdirSync(path.join(root, "x"));
  assert.doesNotMatch(run(`"${root}/x"`), /NOTE/);
});
