import assert from "node:assert/strict";
import { test } from "node:test";
import { countTraefikHostFields, describeTraefikHosts } from "../server/traefikHost.js";

const pangolin = JSON.stringify({ ClientHost: "203.0.113.9", DownstreamStatus: 200, StartUTC: "2026-12-28T10:00:00Z" });
const withHost = JSON.stringify({ ClientHost: "203.0.113.9", RequestHost: "a.example.com", DownstreamStatus: 200 });

test("Traefik JSON lines without RequestHost are reported", () => {
  const counts = countTraefikHostFields(`${pangolin}\n${pangolin}\n`);
  assert.deepEqual(counts, { withHost: 0, withoutHost: 2 });
  const result = describeTraefikHosts(counts);
  assert.equal(result.status, "warn");
  assert.match(result.detail, /RequestHost: keep/);
});

test("nothing is reported when the lines carry RequestHost, or when mixed", () => {
  assert.equal(describeTraefikHosts(countTraefikHostFields(`${withHost}\n`)), null);
  assert.equal(describeTraefikHosts(countTraefikHostFields(`${pangolin}\n${withHost}\n`)), null);
});

test("other logs and a cut-off first line are ignored", () => {
  const caddy = JSON.stringify({ ts: 1, status: 200, request: { host: "a.example.com", client_ip: "203.0.113.9" } });
  const counts = countTraefikHostFields(`"x":1,"DownstreamStatus":200}\n${caddy}\n203.0.113.9 - - [28/Dec/2026:10:00:00 +0000] "GET / HTTP/1.1" 200 1\n`);
  assert.deepEqual(counts, { withHost: 0, withoutHost: 0 });
  assert.equal(describeTraefikHosts(counts), null);
});
