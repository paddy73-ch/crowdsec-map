import assert from "node:assert/strict";
import { test } from "node:test";
import { renderMetrics } from "../server/metrics.js";

test("renderMetrics counts alerts, attackers and bans per country", () => {
  const text = renderMetrics({
    version: "1.2.3",
    alerts: [
      { ip: "1.1.1.1", country: "CN", scenario: "ssh-bf" },
      { ip: "1.1.1.1", country: "CN", scenario: "http-probing" },
      { ip: "2.2.2.2", country: "US", scenario: "ssh-bf" },
      { ip: "3.3.3.3", country: "", scenario: "ssh-bf" }
    ],
    activeBans: [{ ip: "1.1.1.1", country: "CN", origin: "crowdsec" }, { ip: "9.9.9.9", country: "", origin: "CAPI" }]
  });
  assert.match(text, /crowdsec_map_build_info\{version="1.2.3"\} 1/);
  assert.match(text, /^crowdsec_map_alerts 4$/m);
  assert.match(text, /crowdsec_map_alerts_by_country\{country="CN"\} 2/);
  assert.match(text, /crowdsec_map_alerts_by_country\{country="unknown"\} 1/);
  assert.match(text, /crowdsec_map_alerts_by_scenario\{scenario="ssh-bf"\} 3/);
  assert.match(text, /crowdsec_map_attackers_by_country\{country="CN"\} 1/);
  assert.match(text, /^crowdsec_map_active_bans 2$/m);
  assert.match(text, /crowdsec_map_active_bans_by_origin\{origin="CAPI"\} 1/);
  assert.match(text, /crowdsec_map_source_ok\{\} 1|crowdsec_map_source_ok 1/);
  assert.ok(text.endsWith("\n"));
});

test("renderMetrics escapes label values and reports a failing source", () => {
  const text = renderMetrics({ alerts: [{ ip: "1.1.1.1", country: "X", scenario: 'a"b\\c' }], warning: "active-bans: boom" });
  assert.match(text, /scenario="a\\"b\\\\c"/);
  assert.match(text, /crowdsec_map_source_ok 0/);
});
