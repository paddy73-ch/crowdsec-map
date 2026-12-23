import assert from "node:assert/strict";
import test from "node:test";
import { assertOwnDeviceConfirmed, findOwnDevice, listOwnDevices, parseOwnDevice } from "../server/ownDevices.js";
import { assertBanAllowed } from "../server/mcpWrite.js";
import { validateSetting } from "../server/runtimeSettings.js";

const own = ["203.0.113.7 Home", "198.51.100.0/24 Phone Swisscom", "2001:db8:1::/48"];

test("parses address and optional name", () => {
  assert.equal(parseOwnDevice("203.0.113.7 Home").label, "Home");
  assert.equal(parseOwnDevice("198.51.100.0/24").label, "");
  assert.equal(parseOwnDevice("not-an-ip Home"), null);
  assert.deepEqual(listOwnDevices(own)[1], { address: "198.51.100.0/24", label: "Phone Swisscom" });
});

test("finds a device for an IP, an IP inside a network and a network that contains a device", () => {
  assert.equal(findOwnDevice("203.0.113.7", own).label, "Home");
  assert.equal(findOwnDevice("198.51.100.99", own).label, "Phone Swisscom");
  assert.equal(findOwnDevice("2001:db8:1::5", own).address, "2001:db8:1::/48");
  assert.equal(findOwnDevice("203.0.113.0/24", own)?.label, "Home");
  assert.equal(findOwnDevice("::ffff:203.0.113.7", own)?.label, "Home");
  assert.equal(findOwnDevice("192.0.2.1", own), null);
  assert.equal(findOwnDevice("192.0.2.1", []), null);
});

test("setting accepts valid entries and refuses wrong ones", () => {
  assert.deepEqual(validateSetting("ownDevices", "203.0.113.7 Home, 198.51.100.0/24 Phone"), ["203.0.113.7 Home", "198.51.100.0/24 Phone"]);
  assert.throws(() => validateSetting("ownDevices", ["hello"]), /not valid/);
});

test("the AI ban refuses an own device", async () => {
  const { config } = await import("../server/config.js");
  const before = config.ownDevices;
  config.ownDevices = ["203.0.113.7 Home"];
  try {
    await assert.rejects(assertBanAllowed("203.0.113.7", {}, { readPublicTargetIp: async () => ({}), readAllowlists: async () => ({ lists: [] }) }), /Home/);
    await assertBanAllowed("203.0.113.8", {}, { readPublicTargetIp: async () => ({}), readAllowlists: async () => ({ lists: [] }) });
    assert.throws(() => assertOwnDeviceConfirmed("203.0.113.7", {}), (error) => error.status === 409 && error.ownDevice.label === "Home");
    assertOwnDeviceConfirmed("203.0.113.7", { confirmOwnDevice: true });
    assertOwnDeviceConfirmed("203.0.113.8", {});
  } finally {
    config.ownDevices = before;
  }
});
