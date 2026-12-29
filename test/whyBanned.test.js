import assert from "node:assert/strict";
import { test } from "node:test";
import { buildWhyBanned, looksLikeAppBan } from "../server/whyBanned.js";

const alert = (requests, extra = {}) => ({ id: "1", scenario: "crowdsecurity/http-probing", origin: "crowdsec", createdAt: "2026-12-23T10:00:00Z", count: 2, duration: "4h", requests, ...extra });
const req = (path, status) => ({ time: "", method: "GET", host: "ha.example.test", path, status });

test("requests are listed per alert and secrets in paths are masked", () => {
  const result = buildWhyBanned("1.2.3.4", [alert([req("/api/webhook/abcdef123456", 404), req("/x?token=secret", 404)])]);
  assert.equal(result.alerts.length, 1);
  assert.deepEqual(result.alerts[0].requests.map((r) => r.path), ["/api/webhook/***", "/x?token=***"]);
  assert.equal(result.appBanHint, false);
});

test("only 403 answers give the app-ban hint", () => {
  assert.equal(looksLikeAppBan([alert([req("/a", 403), req("/b", 403)])]), true);
  assert.equal(looksLikeAppBan([alert([req("/a", 403), req("/b", 404)])]), false);
  assert.equal(looksLikeAppBan([alert([req("/a", 403)])]), false);
  assert.equal(looksLikeAppBan([alert([req("/a", null), req("/b", null)])]), false);
  assert.equal(looksLikeAppBan([alert([req("/a", 403), req("/b", 403)], { origin: "honeypot" })]), false);
});

test("the list is capped at 10 alerts", () => {
  assert.equal(buildWhyBanned("1.2.3.4", Array.from({ length: 15 }, () => alert([]))).alerts.length, 10);
});

test("an IP without alert still gets its active ban (blocklist) as the reason", () => {
  const result = buildWhyBanned("35.208.125.231", [], [{ scenario: "http:scan", origin: "CAPI", scope: "Ip", duration: "3h", until: "", extra: "x" }]);
  assert.equal(result.alerts.length, 0);
  assert.deepEqual(result.decisions, [{ scenario: "http:scan", origin: "CAPI", scope: "Ip", duration: "3h", until: "" }]);
});
