import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../server/config.js";
import { checkSetup, setupSteps } from "../server/setupSteps.js";

test("setup steps list the five first-run steps with a command for Docker, own Compose and Unraid", () => {
  const steps = setupSteps({});
  assert.deepEqual(steps.map((step) => step.id), ["login", "actions", "proxyLogs", "notifications", "timezone"]);
  for (const step of steps) {
    assert.ok(step.commands.docker && step.commands.compose && step.commands.unraid, step.id);
    assert.ok(!step.commands.docker.includes("sudo"), step.id);
    assert.equal(typeof step.done, "boolean");
  }
});

test("proxy logs and time zone count as done only when set", () => {
  const byId = (env) => Object.fromEntries(setupSteps(env).map((step) => [step.id, step.done]));
  assert.equal(byId({}).proxyLogs, false);
  assert.equal(byId({ PROTECTION_LOG_PATHS: "/host-logs/*.log" }).proxyLogs, true);
  assert.equal(setupSteps({}, { proxyLogsFound: true }).find((step) => step.id === "proxyLogs").done, true);
  assert.equal(byId({ TZ: "UTC" }).timezone, false);
  assert.equal(byId({ TZ: "Europe/Zurich" }).timezone, true);
});

test("commands carry placeholders, never secrets", () => {
  const text = setupSteps({}).map((step) => Object.values(step.commands).join("\n")).join("\n");
  assert.ok(text.includes("<choose a long password>"));
  assert.ok(!/AUTH_PASSWORD=(?!<)/.test(text));
});

test("checkSetup names what is missing and the demo needs nothing", async () => {
  const demo = config.demoMode;
  try {
    config.demoMode = false;
    const result = await checkSetup();
    assert.ok(["info", "ok"].includes(result.status));
    assert.equal(result.setup.length, 5);
    config.demoMode = true;
    assert.equal((await checkSetup()).setup, undefined);
  } finally {
    config.demoMode = demo;
  }
});
