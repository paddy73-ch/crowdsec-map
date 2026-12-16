import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { clearAsnCache, enrichAsn, lookupAsn, originQueryName, parseAsNameTxt, parseOriginTxt } from "../server/asnLookup.js";

beforeEach(() => clearAsnCache());

const fakeDns = (calls = []) => async (name) => {
  calls.push(name);
  if (name === "4.3.2.1.origin.asn.cymru.com") return ["64500 | 1.2.3.0/24 | CH | ripencc | 2010-01-01"];
  if (name === "AS64500.asn.cymru.com") return ["64500 | CH | ripencc | 2010-01-01 | EXAMPLE-NET Example Net AG, CH"];
  throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
};

test("builds the Team Cymru query names", () => {
  assert.equal(originQueryName("1.2.3.4"), "4.3.2.1.origin.asn.cymru.com");
  assert.equal(originQueryName("2001:db8::1"), "1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.origin6.asn.cymru.com");
  assert.equal(originQueryName("not-an-ip"), "");
});

test("parses origin and name records", () => {
  assert.deepEqual(parseOriginTxt("64500 64501 | 1.2.3.0/24 | ch | ripencc | 2010-01-01"), { asn: "64500", country: "CH" });
  assert.equal(parseOriginTxt("garbage"), null);
  assert.equal(parseAsNameTxt("64500 | CH | ripencc | 2010-01-01 | EXAMPLE-NET Example Net AG, CH"), "EXAMPLE-NET Example Net AG");
});

test("lookupAsn combines number and name", async () => {
  assert.deepEqual(await lookupAsn("1.2.3.4", fakeDns()), { asName: "AS64500 EXAMPLE-NET Example Net AG", country: "CH" });
});

test("enrichAsn fills only alerts without AS, skips internal IPs and caches", async () => {
  const calls = [];
  const alerts = [
    { ip: "1.2.3.4", asName: "", country: "" },
    { ip: "1.2.3.4", asName: "", country: "DE" },
    { ip: "192.168.1.5", asName: "", country: "" },
    { ip: "8.8.8.8", asName: "GOOGLE", country: "US" }
  ];
  await enrichAsn(alerts, { enabled: true, resolveTxt: fakeDns(calls) });
  assert.equal(alerts[0].asName, "AS64500 EXAMPLE-NET Example Net AG");
  assert.equal(alerts[0].country, "CH");
  assert.equal(alerts[1].country, "DE");
  assert.equal(alerts[2].asName, "");
  assert.equal(alerts[3].asName, "GOOGLE");
  const first = calls.length;
  await enrichAsn([{ ip: "1.2.3.4", asName: "" }], { enabled: true, resolveTxt: fakeDns(calls) });
  assert.equal(calls.length, first);
});

test("enrichAsn survives resolver failures and can be disabled", async () => {
  const alerts = [{ ip: "9.9.9.9", asName: "" }];
  await enrichAsn(alerts, { enabled: true, resolveTxt: fakeDns() });
  assert.equal(alerts[0].asName, "");
  const other = [{ ip: "1.2.3.4", asName: "" }];
  await enrichAsn(other, { enabled: false, resolveTxt: fakeDns() });
  assert.equal(other[0].asName, "");
});

test("enrichAsn retries once after a transient DNS error", async () => {
  let failures = 1;
  const flaky = async (name) => {
    if (name === "4.3.2.1.origin.asn.cymru.com" && failures-- > 0) throw Object.assign(new Error("timeout"), { code: "ETIMEOUT" });
    return fakeDns()(name);
  };
  const alerts = [{ ip: "1.2.3.4", asName: "" }];
  await enrichAsn(alerts, { enabled: true, resolveTxt: flaky });
  assert.match(alerts[0].asName, /^AS64500 /);
});

test("a failed lookup is retried after a minute, not after an hour", async () => {
  const down = async () => { throw Object.assign(new Error("timeout"), { code: "ETIMEOUT" }); };
  const alerts = [{ ip: "1.2.3.4", asName: "" }];
  const start = Date.now();
  await enrichAsn(alerts, { enabled: true, resolveTxt: down, now: start });
  assert.equal(alerts[0].asName, "");
  await enrichAsn(alerts, { enabled: true, resolveTxt: fakeDns(), now: start + 61 * 1000 });
  assert.match(alerts[0].asName, /^AS64500 /);
});
