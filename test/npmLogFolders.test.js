import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { analyzeNpmLogs, describeNpmLogs, proposeAcquisition } from "../server/npmLogFolders.js";
import { expandLogFiles } from "../server/investigation.js";

const HOUR = 3600_000;
const now = Date.UTC(2026, 11, 26, 12);
const file = (dir, name, hoursAgo, folderId = dir) => ({ file: `${dir}/${name}`, dir, name, mtimeMs: now - hoursAgo * HOUR, folderId });

test("one folder under two names is counted once", () => {
  const files = [file("/h/log", "proxy-host-1_access.log", 1, "1:5"), file("/h/logs", "proxy-host-1_access.log", 1, "1:5")];
  const result = analyzeNpmLogs(files, { startedAt: now - 10 * HOUR, acquisitionNames: new Set(["proxy-host-1_access.log"]), now });
  assert.equal(result.folders.length, 1);
  assert.equal(result.folders[0].files, 1);
  assert.deepEqual(result.folders[0].aliases, ["/h/logs"]);
  const text = describeNpmLogs(result);
  assert.equal(text.status, "ok");
  assert.match(text.detail, /counted once/);
});

test("two real folders are listed with the host's last write", () => {
  const files = [file("/h/log", "proxy-host-1_access.log", 30), file("/h/logs", "proxy-host-1_access.log", 2), file("/h/log", "proxy-host-2_access.log", 5)];
  const result = analyzeNpmLogs(files, { startedAt: now - 10 * HOUR, acquisitionNames: new Set(["proxy-host-1_access.log", "proxy-host-2_access.log"]), now });
  assert.equal(result.folders.length, 2);
  assert.deepEqual(result.lastWrittenIn.get("/h/logs"), ["proxy-host-1"]);
  assert.deepEqual(result.lastWrittenIn.get("/h/log"), ["proxy-host-2"]);
  assert.equal(describeNpmLogs(result).status, "ok");
});

test("warns when CrowdSec does not read a log that is being written", () => {
  const files = [file("/h/log", "proxy-host-1_access.log", 1), file("/h/logs", "proxy-host-7_access.log", 1)];
  const text = describeNpmLogs(analyzeNpmLogs(files, { startedAt: now - 10 * HOUR, acquisitionNames: new Set(["proxy-host-1_access.log"]), now }));
  assert.equal(text.status, "warn");
  assert.match(text.detail, /proxy-host-7/);
  assert.doesNotMatch(text.detail, /proxy-host-1[,)]/);
});

test("a log nobody wrote to recently is not a warning", () => {
  const files = [file("/h/logs", "proxy-host-7_access.log", 500)];
  assert.equal(describeNpmLogs(analyzeNpmLogs(files, { startedAt: now - 10 * HOUR, acquisitionNames: new Set(["x"]), now })).status, "ok");
});

test("without CrowdSec details the line is informational", () => {
  const text = describeNpmLogs(analyzeNpmLogs([file("/h/log", "proxy-host-1_access.log", 1)], { now }));
  assert.equal(text.status, "info");
});

test("expandLogFiles lists a file once when two paths lead to the same folder", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "npmlogs-"));
  await mkdir(path.join(root, "log"));
  await writeFile(path.join(root, "log", "proxy-host-1_access.log"), "x\n");
  await symlink(path.join(root, "log"), path.join(root, "logs"));
  const patterns = [`${root}/log/*_access.log`, `${root}/logs/*_access.log`];
  assert.equal((await expandLogFiles(patterns)).length, 1);
  assert.equal((await expandLogFiles(patterns, { dedupe: false })).length, 2);
});

test("the warning carries a proposed acquisition entry for the folder CrowdSec misses", () => {
  const files = [file("/h/log", "proxy-host-1_access.log", 1), file("/h/logs", "proxy-host-7_access.log", 1)];
  const text = describeNpmLogs(analyzeNpmLogs(files, { startedAt: now - 10 * HOUR, acquisitionNames: new Set(["proxy-host-1_access.log"]), readDirs: ["/var/log/proxy/log"], now }));
  assert.match(text.snippet, /- \/var\/log\/proxy\/logs\/\*_access\.log/);
  assert.match(text.snippet, /type: nginx-proxy-manager/);
  assert.match(text.snippet, /NPM folder logs/);
});

test("without a known CrowdSec folder the proposal uses a neutral path", () => {
  assert.match(proposeAcquisition([], ["/h/x"]), /\/var\/log\/proxy2\/\*_access\.log/);
  assert.match(proposeAcquisition(["/var/log/proxy"], ["/h/x"]), /\/var\/log\/proxy-2\/\*_access\.log/);
});

test("a log written before CrowdSec started is not reported (it may just be quiet)", () => {
  const files = [file("/h/log", "proxy-host-7_access.log", 20)];
  const text = describeNpmLogs(analyzeNpmLogs(files, { startedAt: now - 10 * HOUR, acquisitionNames: new Set(["x"]), now }));
  assert.equal(text.status, "ok");
});

test("without the CrowdSec start time nothing is reported as unread", () => {
  const files = [file("/h/log", "proxy-host-7_access.log", 1)];
  assert.equal(describeNpmLogs(analyzeNpmLogs(files, { acquisitionNames: new Set(["x"]), now })).status, "info");
});

test("no acquisition proposal when there is only one folder", () => {
  const files = [file("/h/log", "proxy-host-7_access.log", 1)];
  const text = describeNpmLogs(analyzeNpmLogs(files, { startedAt: now - 10 * HOUR, acquisitionNames: new Set(["x"]), now }));
  assert.equal(text.status, "warn");
  assert.equal(text.snippet, undefined);
});

test("two real folders point to the link fix first", () => {
  const files = [file("/h/log", "proxy-host-1_access.log", 1), file("/h/logs", "proxy-host-2_access.log", 1)];
  const text = describeNpmLogs(analyzeNpmLogs(files, { startedAt: now - 10 * HOUR, acquisitionNames: new Set(["proxy-host-1_access.log", "proxy-host-2_access.log"]), now }));
  assert.match(text.detail, /rename logs/);
});

test("default-site logs get their own optional hint, not the warning", () => {
  const files = [file("/h/log", "proxy-host-1_access.log", 1), file("/h/log", "fallback_access.log", 1), file("/h/log", "fallback_http_access.log", 1)];
  const text = describeNpmLogs(analyzeNpmLogs(files, { startedAt: now - 10 * HOUR, acquisitionNames: new Set(["proxy-host-1_access.log"]), now }));
  assert.equal(text.status, "info");
  assert.match(text.detail, /fallback_access\.log, fallback_http_access\.log/);
  assert.match(text.detail, /optional/);
});

test("default-host_access.log counts as default-site log and is explained as combined format", () => {
  const files = [file("/h/log", "proxy-host-1_access.log", 1), file("/h/log", "default-host_access.log", 1)];
  const text = describeNpmLogs(analyzeNpmLogs(files, { startedAt: now - 10 * HOUR, acquisitionNames: new Set(["proxy-host-1_access.log"]), now }));
  assert.equal(text.status, "info");
  assert.match(text.detail, /default-host_access\.log/);
  assert.match(text.detail, /combined/);
});
