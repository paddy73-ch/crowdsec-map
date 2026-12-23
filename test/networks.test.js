import assert from "node:assert/strict";
import { test } from "node:test";
import { assertNetworkBanAllowed, overlaps, parseNetwork, suggestNetworks, toRange, touchesInternalSpace } from "../server/networks.js";
import { simulateDemoAction } from "../server/demoState.js";

const refused = (promise, pattern) => assert.rejects(promise, (error) => error.status === 403 && pattern.test(error.message));

test("parseNetwork accepts sensible networks and normalises them", () => {
  assert.equal(parseNetwork("93.123.109.0/24").text, "93.123.109.0/24");
  assert.equal(parseNetwork(" 203.0.113.128/25 ").text, "203.0.113.128/25");
  assert.equal(parseNetwork("2001:db8:0:0:0:0:0:0/48").text, "2001:db8::/48");
  assert.equal(parseNetwork("2001:db8:1:2::/64").text, "2001:db8:1:2::/64");
});

test("parseNetwork refuses typos, plain IPs and networks that are too large", () => {
  assert.throws(() => parseNetwork("93.123.109.5/24"), /Did you mean 93\.123\.109\.0\/24/);
  for (const bad of ["93.123.109.1", "x/24", "1.2.3.0/24/1", "1.2.3.0/"]) assert.throws(() => parseNetwork(bad), (error) => error.status === 400);
  for (const big of ["1.0.0.0/8", "1.2.0.0/15", "1.2.3.4/32", "2001:db8::/32", "2001:db8::1/128"]) assert.throws(() => parseNetwork(big), (error) => error.status === 403);
});

test("overlap and internal space", () => {
  assert.ok(overlaps(toRange("10.0.0.0/8"), toRange("10.1.2.3")));
  assert.ok(!overlaps(toRange("10.0.0.0/8"), toRange("11.0.0.1")));
  assert.ok(!overlaps(toRange("1.2.3.0/24"), toRange("2001:db8::/48")));
  assert.ok(touchesInternalSpace(parseNetwork("192.168.0.0/16")));
  assert.ok(touchesInternalSpace(parseNetwork("172.16.0.0/16")));
  assert.ok(touchesInternalSpace(parseNetwork("100.64.0.0/16")));
  assert.ok(touchesInternalSpace(parseNetwork("fd00:1234:5678::/48")));
  assert.ok(!touchesInternalSpace(parseNetwork("93.123.109.0/24")));
});

test("assertNetworkBanAllowed protects internal, caller, own address and allowlists", async () => {
  await refused(assertNetworkBanAllowed("192.168.1.0/24"), /internal/);
  await refused(assertNetworkBanAllowed("93.123.109.0/24", { ip: "::ffff:93.123.109.77" }), /came from/);
  await refused(assertNetworkBanAllowed("93.123.0.0/16", {}, { publicTargetIp: "93.123.5.5" }), /own public address/);
  await refused(assertNetworkBanAllowed("93.123.0.0/16", {}, { allowlists: [{ items: [{ value: "93.123.200.1" }] }] }), /allowlist entry 93\.123\.200\.1/);
  await refused(assertNetworkBanAllowed("93.123.109.0/24", {}, { allowlists: [{ items: [{ value: "93.123.0.0/16" }] }] }), /allowlist entry/);
  const ok = await assertNetworkBanAllowed("93.123.109.0/24", { ip: "198.51.100.9" }, { publicTargetIp: "203.0.113.5", allowlists: [{ items: [{ value: "192.0.2.10" }] }] });
  assert.equal(ok.text, "93.123.109.0/24");
});

test("suggestNetworks needs several own-detection IPs in one network", () => {
  const ban = (ip, origin = "crowdsec", scenario = "crowdsecurity/ssh-bf") => ({ ip, scope: "Ip", origin, scenario });
  const decisions = [
    ban("93.123.109.107"), ban("93.123.109.165"), ban("93.123.109.9", "honeypot"),
    ban("5.5.5.1"), ban("5.5.5.2"),
    ban("6.6.6.1", "CAPI"), ban("6.6.6.2", "CAPI"), ban("6.6.6.3", "lists"),
    ban("192.168.1.1"), ban("192.168.1.2"), ban("192.168.1.3"),
    ban("7.7.7.1"), ban("7.7.7.2"), ban("7.7.7.3"), { value: "7.7.7.0/24", scope: "Range", origin: "crowdsec" }
  ];
  const found = suggestNetworks(decisions);
  assert.deepEqual(found.map((item) => [item.network, item.ips]), [["93.123.109.0/24", 3]]);
  assert.equal(found[0].scenario, "ssh-bf");
  assert.deepEqual(suggestNetworks(decisions, { allowlists: [{ items: [{ value: "93.123.109.0/24" }] }] }), []);
  assert.deepEqual(suggestNetworks(decisions, { minIps: 2 }).map((item) => item.network), ["93.123.109.0/24", "5.5.5.0/24"]);
  assert.deepEqual(suggestNetworks([ban("2001:db8:aa:bb::1"), ban("2001:db8:aa:bb::2"), ban("2001:db8:aa:bb::3")]).map((item) => item.network), ["2001:db8:aa:bb::/64"]);
});

test("demo ban of a network is simulated with the same size rules", () => {
  assert.equal(simulateDemoAction("ban", { ip: "93.123.109.0/24", duration: "24h" }).network, "93.123.109.0/24");
  assert.throws(() => simulateDemoAction("ban", { ip: "10.0.0.0/16", duration: "24h" }), /internal/);
  assert.throws(() => simulateDemoAction("ban", { ip: "93.0.0.0/8", duration: "24h" }), /between \/16 and \/31/);
});

test("networks can be allowed only for a limited time and within the size limits", async () => {
  const { allowlistNetwork, networkSize, parseNetworkAllowDuration } = await import("../server/networks.js");
  assert.equal(networkSize(parseNetwork("203.0.113.0/24")), 256n);
  assert.equal(networkSize(parseNetwork("2001:db8::/64")), 2n ** 64n);
  for (const ok of ["15m", "1h", "24h"]) assert.equal(parseNetworkAllowDuration(ok), ok);
  for (const bad of ["", "permanent", "7d", "1y"]) assert.throws(() => parseNetworkAllowDuration(bad), (error) => error.status === 400);
  await assert.rejects(() => allowlistNetwork("1.2.0.0/15", "1h"), (error) => error.status === 403);
  await assert.rejects(() => allowlistNetwork("1.2.3.5/24", "1h"), (error) => error.status === 400);
  await assert.rejects(() => allowlistNetwork("1.2.3.0/24", "permanent"), (error) => error.status === 400);
});

test("demo mode simulates a network allowlist entry", () => {
  const result = simulateDemoAction("allowlist-network", { ip: "203.0.113.0/24", duration: "1h" });
  assert.equal(result.network, "203.0.113.0/24");
  assert.equal(result.addresses, "256");
  assert.equal(result.expiration, "1h");
  assert.throws(() => simulateDemoAction("allowlist-network", { ip: "203.0.113.0/24", duration: "permanent" }), (error) => error.status === 400);
  assert.throws(() => simulateDemoAction("allowlist-network", { ip: "203.0.113.7", duration: "1h" }), (error) => error.status === 400);
});
