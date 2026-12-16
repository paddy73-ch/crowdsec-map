import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDecisionPredicates } from "../server/sources.js";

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
