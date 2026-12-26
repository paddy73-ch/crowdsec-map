import assert from "node:assert/strict";
import { test } from "node:test";
import { parseZoraxyHost, findZoraxyHostsWithoutLog, describeZoraxyHosts } from "../server/zoraxyHosts.js";

test("keeps only names, Disabled and the logging switches", () => {
  const host = parseZoraxyHost(JSON.stringify({ RootOrMatchingDomain: "App.Example.com", MatchingDomainAlias: ["www.example.com", "*.x.com"], Disabled: false, DisableLogging: true, AuthenticationProvider: { AuthMethod: 2, BasicAuthCredentials: [{ Username: "u", PasswordHash: "secret" }] } }));
  assert.deepEqual(host, { names: ["app.example.com", "www.example.com"], disabled: false, loggingOff: true, errorsOff: false, successOff: false });
  assert.doesNotMatch(JSON.stringify(host), /secret/);
});

test("invalid JSON is skipped", () => assert.equal(parseZoraxyHost("{nope"), null));

const host = (name, extra = {}) => ({ names: [name], disabled: false, loggingOff: false, errorsOff: false, successOff: false, ...extra });

test("logging off is a warning, disabled hosts are skipped, silent hosts are a hint", () => {
  const hosts = [host("a.example.com"), host("off.example.com", { loggingOff: true }), host("old.example.com", { disabled: true, loggingOff: true }), host("new.example.com"), host("err.example.com", { errorsOff: true })];
  const result = findZoraxyHostsWithoutLog(hosts, { activeNames: new Set(["a.example.com", "err.example.com"]) });
  assert.deepEqual(result.loggingOff.map((item) => item.hostname), ["off.example.com"]);
  assert.deepEqual(result.noLines.map((item) => item.hostname), ["new.example.com"]);
  const text = describeZoraxyHosts(result);
  assert.equal(text.status, "warn");
  assert.match(text.detail, /err\.example\.com \(rejected and failed requests\)/);
  assert.doesNotMatch(text.detail, /old\.example/);
});

test("only silent hosts is info, nothing is ok, ignore applies", () => {
  const hosts = [host("new.example.com")];
  assert.equal(describeZoraxyHosts(findZoraxyHostsWithoutLog(hosts, { activeNames: new Set() })).status, "info");
  assert.equal(describeZoraxyHosts(findZoraxyHostsWithoutLog(hosts, { activeNames: new Set(), ignore: ["*.example.com"] })).status, "ok");
});
