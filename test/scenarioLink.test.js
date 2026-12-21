import test from "node:test";
import assert from "node:assert/strict";
import { hubScenarioUrl } from "../src/lib/hub.js";

test("hubScenarioUrl links author/name scenarios to the CrowdSec Hub", () => {
  assert.equal(hubScenarioUrl("Dominic-Wagner/vaultwarden-bf"), "https://app.crowdsec.net/hub/author/Dominic-Wagner/scenarios/vaultwarden-bf");
  assert.equal(hubScenarioUrl("crowdsecurity/ssh-bf"), "https://app.crowdsec.net/hub/author/crowdsecurity/scenarios/ssh-bf");
});

test("hubScenarioUrl treats bare hyphenated names as crowdsecurity scenarios", () => {
  assert.equal(hubScenarioUrl("ssh-bf"), "https://app.crowdsec.net/hub/author/crowdsecurity/scenarios/ssh-bf");
  assert.equal(hubScenarioUrl("http-bad-user-agent"), "https://app.crowdsec.net/hub/author/crowdsecurity/scenarios/http-bad-user-agent");
});

test("hubScenarioUrl ignores values that are not hub scenarios", () => {
  for (const value of ["", null, "lists:firehol_cruzit_web_attacks", "CAPI", "manual", "manual ban from cscli", "SSH-bf", "a/b/c", "x/../y", "a b/c"]) assert.equal(hubScenarioUrl(value), null);
});
