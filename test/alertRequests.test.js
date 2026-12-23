import assert from "node:assert/strict";
import { test } from "node:test";
import { extractAlertRequests, MAX_REQUESTS_PER_ALERT } from "../server/alertRequests.js";
import { normalizeCrowdSecPayload } from "../server/normalize.js";
import { readAlerts } from "../server/mcp.js";

const event = (path, status, extra = {}) => ({
  timestamp: "2026-12-21T20:55:10Z",
  meta: [
    { key: "http_path", value: path },
    { key: "http_status", value: String(status) },
    { key: "http_verb", value: "GET" },
    { key: "target_fqdn", value: "map.example.test" },
    { key: "source_ip", value: "20.230.118.71" },
    ...Object.entries(extra).map(([key, value]) => ({ key, value }))
  ]
});

test("requests come from the event meta, without duplicates", () => {
  const requests = extractAlertRequests({ events: [event("/../../etc/passwd", 404), event("/../../etc/passwd", 404), event("/%2e%2e/.env", 200)] });
  assert.deepEqual(requests, [
    { time: "2026-12-21T20:55:10Z", method: "GET", host: "map.example.test", path: "/../../etc/passwd", status: 404 },
    { time: "2026-12-21T20:55:10Z", method: "GET", host: "map.example.test", path: "/%2e%2e/.env", status: 200 }
  ]);
});

test("without events the alert context is used, with a status only when it is unambiguous", () => {
  const meta = [
    { key: "target_uri", value: "[\"/admin\",\"/.git/config\"]" },
    { key: "target_fqdn", value: "[\"a.example.test\"]" },
    { key: "status", value: "[\"404\",\"200\"]" }
  ];
  const requests = extractAlertRequests({ meta });
  assert.deepEqual(requests.map((request) => [request.host, request.path, request.status]), [["a.example.test", "/admin", null], ["a.example.test", "/.git/config", null]]);
  meta[2].value = "[\"403\"]";
  assert.equal(extractAlertRequests({ meta })[0].status, 403);
});

test("alerts without HTTP data get no requests, and the list is capped", () => {
  assert.deepEqual(extractAlertRequests({ events: [{ meta: [{ key: "source_ip", value: "1.2.3.4" }] }] }), []);
  assert.deepEqual(extractAlertRequests({}), []);
  const many = Array.from({ length: 30 }, (_, index) => event(`/p${index}`, 404));
  assert.equal(extractAlertRequests({ events: many }).length, MAX_REQUESTS_PER_ALERT);
  assert.ok(extractAlertRequests({ events: [event("x".repeat(1000), 404)] })[0].path.length <= 301);
});

test("normalized alerts carry the requests and get_alerts filters by host, path and status", async () => {
  const { alerts } = normalizeCrowdSecPayload([
    { id: 1, scenario: "crowdsecurity/http-path-traversal-probing", source: { ip: "20.230.118.71" }, created_at: new Date().toISOString(), events: [event("/../etc/passwd", 404), event("/..%2f.env", 200)] },
    { id: 2, scenario: "crowdsecurity/ssh-bf", source: { ip: "5.6.7.8" }, created_at: new Date().toISOString(), events: [{ meta: [{ key: "source_ip", value: "5.6.7.8" }] }] }
  ], "lapi-alerts");
  assert.equal(alerts[0].requests.length, 2);
  assert.deepEqual(alerts[1].requests, []);
  const loader = async () => ({ source: "test", alerts });
  const all = await readAlerts({}, loader);
  assert.deepEqual(all.alerts.map((alert) => alert.requestsKnown).sort(), [false, true]);
  assert.equal((await readAlerts({ status: "2xx" }, loader)).alerts[0].id, "1");
  assert.equal((await readAlerts({ status: "200" }, loader)).matched, 1);
  assert.equal((await readAlerts({ status: "500" }, loader)).matched, 0);
  assert.equal((await readAlerts({ path: "PASSWD" }, loader)).matched, 1);
  assert.equal((await readAlerts({ host: "map.example" }, loader)).matched, 1);
  await assert.rejects(() => readAlerts({ status: "abc" }, loader), /status must be/);
});

test("the answer size is kept when the parser provides it", () => {
  const [request] = extractAlertRequests({ events: [event("/.env", 200, { body_bytes_sent: "5120" })] });
  assert.equal(request.size, 5120);
  assert.equal("size" in extractAlertRequests({ events: [event("/.env", 200)] })[0], false);
});
