import assert from "node:assert/strict";
import { test } from "node:test";
import { isHoneypotScenario, resolveOrigin } from "../server/honeypot.js";
import { normalizeCrowdSecPayload } from "../server/normalize.js";

const patterns = ["honeypot"];

test("isHoneypotScenario matches the configured words case-insensitively", () => {
  assert.equal(isHoneypotScenario("paddy73/honeypot-contact", patterns), true);
  assert.equal(isHoneypotScenario("Paddy73/HoneyPot-http", patterns), true);
  assert.equal(isHoneypotScenario("crowdsecurity/ssh-bf", patterns), false);
  assert.equal(isHoneypotScenario("", patterns), false);
  assert.equal(isHoneypotScenario("paddy73/honeypot-contact", []), false);
});

test("resolveOrigin only overrides crowdsec or empty origins", () => {
  assert.equal(resolveOrigin("crowdsec", "paddy73/honeypot-contact", patterns), "honeypot");
  assert.equal(resolveOrigin("", "paddy73/honeypot-contact", patterns), "honeypot");
  assert.equal(resolveOrigin("CAPI", "paddy73/honeypot-contact", patterns), "CAPI");
  assert.equal(resolveOrigin("lists", "honeypot", patterns), "lists");
  assert.equal(resolveOrigin("crowdsec", "crowdsecurity/ssh-bf", patterns), "crowdsec");
});

test("normalizeCrowdSecPayload gives honeypot alerts the origin honeypot", () => {
  const { alerts } = normalizeCrowdSecPayload([
    { id: 1, scenario: "paddy73/honeypot-contact", source: { ip: "8.8.8.8" }, decisions: [{ type: "ban", origin: "crowdsec", value: "8.8.8.8" }] },
    { id: 2, scenario: "crowdsecurity/ssh-bf", source: { ip: "9.9.9.9" }, decisions: [{ type: "ban", origin: "crowdsec", value: "9.9.9.9" }] }
  ], "test");
  assert.equal(alerts[0].origin, "honeypot");
  assert.equal(alerts[1].origin, "crowdsec");
});
