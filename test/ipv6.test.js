import assert from "node:assert/strict";
import test from "node:test";
import { isIpAddress, toCidr24 } from "../server/history.js";
import { isIpAddress as isClientIp } from "../src/lib/ipAddress.js";

test("server and client accept IPv4 and IPv6, nothing else", () => {
  for (const check of [isIpAddress, isClientIp]) {
    for (const ok of ["203.0.113.5", "2001:db8::1", "::1", "fe80::1", "2001:0db8:0000:0000:0000:0000:0000:0001", "::ffff:203.0.113.5"]) {
      assert.equal(check(ok), true, ok);
    }
    for (const bad of ["", "203.0.113", "2001:db8::1::2", "2001:db8:::1", "gggg::1", "2001:db8::/64", "203.0.113.5/24", "1:2:3:4:5:6:7:8:9"]) {
      assert.equal(check(bad), false, bad);
    }
  }
});

test("toCidr24 groups IPv4 per /24 and IPv6 per /64", () => {
  assert.equal(toCidr24("203.0.113.77"), "203.0.113.0/24");
  assert.equal(toCidr24("2001:db8:1:2:aaaa:bbbb:cccc:dddd"), "2001:db8:1:2::/64");
  assert.equal(toCidr24("2001:DB8:1:2::5"), "2001:db8:1:2::/64");
  assert.equal(toCidr24("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(toCidr24("2001:db8:0:0:1::2"), toCidr24("2001:db8::9"));
  assert.equal(toCidr24("::ffff:203.0.113.77"), "203.0.113.0/24");
  assert.equal(toCidr24("not an ip"), "not an ip");
});
