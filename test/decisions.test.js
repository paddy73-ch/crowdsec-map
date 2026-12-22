import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDecisionOverview, buildDecisionPredicates, filterDecisions, selectDecisions } from "../server/sources.js";

const items = [
  { ip: "1.2.3.4", scope: "Ip", country: "DE", scenario: "crowdsecurity/ssh-bf", origin: "crowdsec", duration: "3h" },
  { ip: "5.6.7.8", scope: "Ip", country: "RU", scenario: "http-probing", origin: "cscli", duration: "1h" }
];
const matches = (query) => {
  const predicates = buildDecisionPredicates(query);
  return items.filter((item) => predicates.every((predicate) => predicate(item))).map((item) => item.ip);
};

test("empty query yields no predicates", () => {
  assert.deepEqual(buildDecisionPredicates(""), []);
  assert.deepEqual(matches(""), ["1.2.3.4", "5.6.7.8"]);
});

test("plain tokens are case-insensitive substring matches over all fields", () => {
  assert.deepEqual(matches("ssh"), ["1.2.3.4"]);
  assert.deepEqual(matches("PROBING"), ["5.6.7.8"]);
  assert.deepEqual(matches("1.2.3"), ["1.2.3.4"]);
});

test("field=value is an exact match on that field", () => {
  assert.deepEqual(matches("country=de"), ["1.2.3.4"]);
  assert.deepEqual(matches("country=D"), []);
  assert.deepEqual(matches("origin=cscli"), ["5.6.7.8"]);
});

test("several tokens are combined with AND", () => {
  assert.deepEqual(matches("country=RU probing"), ["5.6.7.8"]);
  assert.deepEqual(matches("country=RU ssh"), []);
});

test("regex tokens work with flags", () => {
  assert.deepEqual(matches("/^1\\.2\\./"), ["1.2.3.4"]);
  assert.deepEqual(matches("scenario=/SSH/i"), ["1.2.3.4"]);
});

test("invalid input throws a readable error", () => {
  assert.throws(() => buildDecisionPredicates("bogus=1"), /Unknown field/);
  assert.throws(() => buildDecisionPredicates("/abc"), /missing closing slash/);
  assert.throws(() => buildDecisionPredicates("/abc/g"), /Invalid regex flags/);
  assert.throws(() => buildDecisionPredicates("/(/"), /Invalid regex/);
  assert.throws(() => buildDecisionPredicates("a".repeat(257)), /256 characters/);
});

test("catastrophic regex searches are cancelled instead of blocking the server", () => {
  const evil = [{ ip: `${"a".repeat(40)}!`, scope: "Ip", country: "", scenario: "", origin: "", duration: "" }];
  const predicates = buildDecisionPredicates("value=/(a+)+$/");
  const started = Date.now();
  assert.throws(() => filterDecisions(evil, predicates, 200), (error) => error.name === "DecisionQueryError" && /took too long/.test(error.message));
  assert.ok(Date.now() - started < 3000);
});

test("normal regex searches still pass through filterDecisions", () => {
  const predicates = buildDecisionPredicates("scenario=/ssh/i");
  assert.deepEqual(filterDecisions(items, predicates).map((item) => item.ip), ["1.2.3.4"]);
  assert.equal(filterDecisions(items, []).length, 2);
});

test("origin option filters decisions but keeps the per-origin tile counts of the search", () => {
  const items = [
    { ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "CAPI", scenario: "a" },
    { ip: "2.2.2.2", value: "2.2.2.2", scope: "Ip", origin: "lists", scenario: "b" },
    { ip: "3.3.3.3", value: "3.3.3.3", scope: "Ip", origin: "crowdsec", scenario: "c" }
  ];
  const all = buildDecisionOverview(items, {}, "now");
  assert.equal(all.matched, 3);
  const capi = buildDecisionOverview(items, { origin: "capi" }, "now");
  assert.equal(capi.matched, 1);
  assert.equal(capi.items[0].ip, "1.1.1.1");
  assert.equal(capi.blockedIpsByOrigin.length, 3);
});

test("decisions of the same IP are grouped into one row and pagination counts IPs", () => {
  const rows = [
    { id: 1, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "crowdsec", scenario: "ssh-bf" },
    { id: 2, ip: "2.2.2.2", value: "2.2.2.2", scope: "Ip", origin: "CAPI", scenario: "http-probing" },
    { id: 3, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "lists", scenario: "blocklist" },
    { id: 4, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "crowdsec", scenario: "http-crawl" }
  ];
  const all = buildDecisionOverview(rows, { limit: 1 }, "now");
  assert.equal(all.matched, 4);
  assert.equal(all.groupCount, 2);
  assert.equal(all.items.length, 1);
  assert.equal(all.nextOffset, 1);
  assert.equal(all.items[0].decisionCount, 3);
  assert.equal(all.items[0].scenarioCount, 3);
  assert.ok(!("expand" in all.items[0]));
  assert.deepEqual(all.items[0].origins, ["crowdsec", "lists"]);
});

test("a search hit on one scenario shows the IP, collapsed, with the match flagged", () => {
  const rows = [
    { id: 1, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "crowdsec", scenario: "ssh-bf" },
    { id: 2, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "crowdsec", scenario: "http-crawl" },
    { id: 3, ip: "2.2.2.2", value: "2.2.2.2", scope: "Ip", origin: "crowdsec", scenario: "ssh-bf" }
  ];
  const result = buildDecisionOverview(rows, { search: "crawl" }, "now");
  assert.equal(result.groupCount, 1);
  const [group] = result.items;
  assert.equal(group.ip, "1.1.1.1");
  assert.ok(!("expand" in group));
  assert.deepEqual(group.decisions.map((item) => [item.scenario, item.matched]), [["http-crawl", true], ["ssh-bf", false]]);
});

test("sorting orders the groups by their best-ranked decision", () => {
  const rows = [
    { id: 1, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", scenario: "zzz" },
    { id: 2, ip: "2.2.2.2", value: "2.2.2.2", scope: "Ip", scenario: "bbb" },
    { id: 3, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", scenario: "aaa" }
  ];
  const result = buildDecisionOverview(rows, { sort: "scenario", direction: "asc" }, "now");
  assert.deepEqual(result.items.map((item) => item.ip), ["1.1.1.1", "2.2.2.2"]);
  assert.equal(result.items[0].decisions[0].scenario, "aaa");
});

test("longestDecisionDuration picks the longest parseable duration of a group", async () => {
  const { longestDecisionDuration } = await import("../server/sources.js");
  assert.equal(longestDecisionDuration([{ duration: "3h59m" }, { duration: "167h30m10s" }, { duration: "12m" }]), "167h30m10s");
  assert.equal(longestDecisionDuration([{ duration: "weird" }, { duration: "5m" }]), "5m");
  assert.equal(longestDecisionDuration([{}]), "");
});

test("groupDecisions takes the country from any decision of the address", async () => {
  const { groupDecisions } = await import("../server/sources.js");
  const items = [
    { ip: "1.2.3.4", scope: "Ip", scenario: "a", country: "" },
    { ip: "1.2.3.4", scope: "Ip", scenario: "b", country: "CH" }
  ];
  const [group] = groupDecisions(items, items, false);
  assert.equal(group.country, "CH");
});

test("decisionCountry keeps a given country and falls back to GeoIP", async () => {
  const { decisionCountry } = await import("../server/sources.js");
  assert.equal(decisionCountry("CH", "8.8.8.8"), "CH");
  assert.equal(decisionCountry("", "8.8.8.8"), "US");
  assert.equal(decisionCountry("", "not-an-ip"), "");
});

test("applyAlertCountries fills missing countries from alerts of the same IP", async () => {
  const { applyAlertCountries } = await import("../server/sources.js");
  const decisions = [{ ip: "1.1.1.1", country: "" }, { ip: "2.2.2.2", country: "CH" }, { ip: "3.3.3.3", country: "" }];
  applyAlertCountries(decisions, [{ ip: "1.1.1.1", country: "BG" }, { ip: "2.2.2.2", country: "US" }]);
  assert.deepEqual(decisions.map((item) => item.country), ["BG", "CH", ""]);
});

test("decisionsGroupable=false lists every decision as its own row", async () => {
  const { config } = await import("../server/config.js");
  const previous = config.decisionsGroupable;
  config.decisionsGroupable = false;
  try {
    const rows = [
      { id: 1, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "crowdsec", scenario: "ssh-bf" },
      { id: 2, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "lists", scenario: "blocklist" },
      { id: 3, ip: "2.2.2.2", value: "2.2.2.2", scope: "Ip", origin: "CAPI", scenario: "http-probing" }
    ];
    const result = buildDecisionOverview(rows, { limit: 2 }, "now");
    assert.equal(result.groupCount, 3);
    assert.equal(result.items.length, 2);
    assert.deepEqual(result.items.map((item) => item.id), [1, 2]);
    assert.equal(result.nextOffset, 2);
    assert.ok(result.items.every((item) => !("decisions" in item)));
  } finally {
    config.decisionsGroupable = previous;
  }
});

test("decisionsGroupable=true (default) still groups decisions of the same IP", async () => {
  const { config } = await import("../server/config.js");
  const previous = config.decisionsGroupable;
  config.decisionsGroupable = true;
  try {
    const rows = [
      { id: 1, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "crowdsec", scenario: "ssh-bf" },
      { id: 2, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "lists", scenario: "blocklist" },
      { id: 3, ip: "2.2.2.2", value: "2.2.2.2", scope: "Ip", origin: "CAPI", scenario: "http-probing" }
    ];
    const result = buildDecisionOverview(rows, { limit: 1 }, "now");
    assert.equal(result.groupCount, 2);
    assert.equal(result.items.length, 1);
    assert.ok(result.items[0].decisions);
  } finally {
    config.decisionsGroupable = previous;
  }
});

test("DECISIONS_GROUPABLE_ORIGINS groups only the listed origins", async () => {
  const { config } = await import("../server/config.js");
  const previous = config.decisionsGroupableOrigins;
  config.decisionsGroupableOrigins = ["crowdsec"];
  try {
    const rows = [
      { id: 1, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "crowdsec", scenario: "ssh-bf" },
      { id: 2, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "CrowdSec", scenario: "http-probing" },
      { id: 3, ip: "1.1.1.1", value: "1.1.1.1", scope: "Ip", origin: "capi", scenario: "blocklist" }
    ];
    const result = buildDecisionOverview(rows, {}, "now");
    assert.equal(result.groupCount, 2);
    assert.equal(result.items.length, 2);
    assert.ok(result.items[0].decisions, "first row is a group for ip 1.1.1.1");
    assert.equal(result.items[0].decisions.length, 2);
    assert.ok(!("decisions" in result.items[1]), "second row is flat");
    assert.equal(result.items[1].id, 3);
  } finally {
    config.decisionsGroupableOrigins = previous;
  }
});

test("selectDecisions returns every matching decision for the export, ungrouped and sorted", () => {
  const all = [...items, { ip: "1.2.3.4", scope: "Ip", country: "DE", scenario: "http-probing", origin: "crowdsec", duration: "1h" }];
  assert.equal(selectDecisions(all, {}).sorted.length, 3);
  assert.equal(selectDecisions(all, { search: "country=DE" }).sorted.length, 2);
  assert.equal(selectDecisions(all, { search: "country=DE", origin: "cscli" }).sorted.length, 0);
  assert.deepEqual(selectDecisions(all, { sort: "scenario", direction: "desc" }).sorted.map((item) => item.scenario), ["http-probing", "http-probing", "crowdsecurity/ssh-bf"]);
});
