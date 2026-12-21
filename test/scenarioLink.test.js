import test from "node:test";
import assert from "node:assert/strict";
import { hubScenarioUrl } from "../src/lib/hub.js";

test("hubScenarioUrl links author/name scenarios to the CrowdSec Hub", () => {
  assert.equal(hubScenarioUrl("Dominic-Wagner/vaultwarden-bf"), "https://app.crowdsec.net/hub/author/Dominic-Wagner/scenarios/vaultwarden-bf");
  assert.equal(hubScenarioUrl("crowdsecurity/ssh-bf"), "https://app.crowdsec.net/hub/author/crowdsecurity/scenarios/ssh-bf");
});

test("hubScenarioUrl ignores values that are not hub scenarios", () => {
  for (const value of ["", null, "lists:firehol_cruzit_web_attacks", "CAPI", "a/b/c", "x/../y", "a b/c"]) assert.equal(hubScenarioUrl(value), null);
});
