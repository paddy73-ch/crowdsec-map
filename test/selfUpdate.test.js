import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../server/config.js";
import { triggerSelfUpdate } from "../server/selfUpdate.js";

function withWatchtower(run) {
  return async (t) => {
    const saved = { url: config.watchtowerUrl, token: config.watchtowerToken, demo: config.demoMode };
    config.watchtowerUrl = "http://watchtower.test";
    config.watchtowerToken = "token";
    config.demoMode = false;
    try {
      await run(t);
    } finally {
      config.watchtowerUrl = saved.url;
      config.watchtowerToken = saved.token;
      config.demoMode = saved.demo;
    }
  };
}

test("Watchtower answers: started; slow or busy: still counts as running", withWatchtower(async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 200 }));
  assert.equal(await triggerSelfUpdate(), "started");
  t.mock.method(globalThis, "fetch", async () => { throw Object.assign(new Error("timed out"), { name: "TimeoutError" }); });
  assert.equal(await triggerSelfUpdate(), "unconfirmed");
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 429 }));
  assert.equal(await triggerSelfUpdate(), "running");
}));

test("wrong token, missing API and unreachable Watchtower still throw", withWatchtower(async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 401 }));
  await assert.rejects(triggerSelfUpdate(), /rejected the token/);
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 404 }));
  await assert.rejects(triggerSelfUpdate(), /not enabled/);
  t.mock.method(globalThis, "fetch", async () => { throw Object.assign(new Error("fetch failed"), { cause: new Error("ECONNREFUSED") }); });
  await assert.rejects(triggerSelfUpdate(), /not reachable/);
}));
