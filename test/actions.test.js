import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeAllowlist, parseAllowlistDuration, validateAllowlistValue, validateIp } from "../server/actions.js";

test("validateAllowlistValue accepts IPs and CIDR ranges", () => {
  for (const value of ["1.2.3.4", "10.0.0.0/8", "192.168.1.0/24", "1.2.3.4/32", "2001:db8::1", "2001:db8::/32", "::1/128"]) {
    assert.equal(validateAllowlistValue(value), value);
  }
  assert.equal(validateAllowlistValue("  1.2.3.4 "), "1.2.3.4");
});

test("validateAllowlistValue rejects invalid values", () => {
  for (const value of ["", null, "abc", "1.2.3", "1.2.3.4/33", "2001:db8::/129", "1.2.3.4/", "1.2.3.4/8/8", "1.2.3.4/-1", "1.2.3.4; rm -rf /", "999.1.1.1"]) {
    assert.throws(() => validateAllowlistValue(value), (error) => error.status === 400, String(value));
  }
});

test("validateIp only accepts single addresses", () => {
  assert.equal(validateIp(" 8.8.8.8 "), "8.8.8.8");
  assert.equal(validateIp("2001:db8::1"), "2001:db8::1");
  assert.throws(() => validateIp("8.8.8.0/24"));
  assert.throws(() => validateIp(""));
  assert.throws(() => validateIp("--help"));
});

test("normalizeAllowlist tolerates missing fields and drops empty entries", () => {
  const list = normalizeAllowlist("mine", {
    description: "Own IPs",
    items: [{ value: "1.2.3.4", created_at: "2026-01-01" }, { ip: "5.6.7.8", expires_at: "tomorrow" }, { description: "no value" }, null]
  });
  assert.equal(list.name, "mine");
  assert.equal(list.items.length, 2);
  assert.equal(list.items[0].createdAt, "2026-01-01");
  assert.equal(list.items[1].value, "5.6.7.8");
  assert.deepEqual(normalizeAllowlist("empty", null).items, []);
});

test("parseAllowlistDuration accepts fixed choices only", () => {
  assert.equal(parseAllowlistDuration(undefined), null);
  assert.equal(parseAllowlistDuration("permanent"), null);
  assert.equal(parseAllowlistDuration("15m"), "15m");
  assert.equal(parseAllowlistDuration("1h"), "1h");
  assert.equal(parseAllowlistDuration("24h"), "24h");
  for (const value of ["7d", "--help", "1h; ls", "__proto__"]) {
    assert.throws(() => parseAllowlistDuration(value), (error) => error.status === 400, value);
  }
});
