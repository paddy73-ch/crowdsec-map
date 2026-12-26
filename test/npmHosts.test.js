import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProxyHostConf, findHostsWithoutLog, describeHostsWithoutLog } from "../server/npmHosts.js";

const conf = `# ------------------------------------------------------------
# app.example.com, www.example.com
# ------------------------------------------------------------
server {
  listen 80;
  server_name app.example.com www.example.com;
  access_log /data/logs/proxy-host-12_access.log proxy;
  # access_log /data/logs/other.log;
  location / { proxy_set_header X-Secret abc; }
}`;

test("reads host names and the log file name only", () => {
  const host = parseProxyHostConf(conf, "12.conf");
  assert.deepEqual(host, { names: ["app.example.com", "www.example.com"], logFile: "proxy-host-12_access.log" });
});

test("falls back to the default log name and skips wildcard and catch-all names", () => {
  const host = parseProxyHostConf("server {\n  server_name _ *.example.com ~^x\\d+$ real.example.com;\n}", "7.conf");
  assert.deepEqual(host, { names: ["real.example.com"], logFile: "proxy-host-7_access.log" });
});

test("access_log off gives the default name, not 'off'", () => {
  assert.equal(parseProxyHostConf("server {\n server_name a.b.c;\n access_log off;\n}", "3.conf").logFile, "proxy-host-3_access.log");
});

const hosts = [
  { names: ["seen.example.com"], logFile: "proxy-host-1_access.log" },
  { names: ["new.example.com"], logFile: "proxy-host-2_access.log" },
  { names: ["lost.example.com"], logFile: "proxy-host-3_access.log" },
  { names: ["rare.example.com"], logFile: "proxy-host-4_access.log" }
];
const base = { activeNames: new Set(["seen.example.com"]), logNames: new Set(["proxy-host-1_access.log", "proxy-host-2_access.log", "proxy-host-4_access.log"]) };

test("separates a missing log file from a log file without lines", () => {
  const result = findHostsWithoutLog(hosts, { ...base, ignore: ["rare.example.com"] });
  assert.deepEqual(result.missingFile.map((item) => item.hostname), ["lost.example.com"]);
  assert.deepEqual(result.noLines.map((item) => item.hostname), ["new.example.com"]);
  const text = describeHostsWithoutLog(result);
  assert.equal(text.status, "warn");
  assert.match(text.detail, /lost\.example\.com \(proxy-host-3_access\.log\)/);
  assert.doesNotMatch(text.detail, /rare\.example/);
});

test("a host without lines but with a log file is only a hint", () => {
  const text = describeHostsWithoutLog(findHostsWithoutLog(hosts.slice(0, 2), base));
  assert.equal(text.status, "info");
  assert.match(text.detail, /nobody has visited/);
});

test("all hosts seen is ok", () => {
  const text = describeHostsWithoutLog(findHostsWithoutLog(hosts.slice(0, 1), base));
  assert.equal(text.status, "ok");
});
