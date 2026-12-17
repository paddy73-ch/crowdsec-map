import assert from "node:assert/strict";
import { test } from "node:test";
import { displayHost, runDiagnostics, safeMessage, summarize } from "../server/diagnostics.js";

test("runDiagnostics collects results and turns a throwing check into a failure", async () => {
  const result = await runDiagnostics([
    { id: "a", label: "A", run: async () => ({ status: "ok", detail: "fine" }) },
    { id: "b", label: "B", run: async () => { throw new Error("boom"); } },
    { id: "c", label: "C", run: async () => ({ status: "warn", detail: "careful" }) }
  ]);
  assert.deepEqual(result.checks.map((check) => [check.id, check.status]), [["a", "ok"], ["b", "fail"], ["c", "warn"]]);
  assert.equal(result.checks[1].detail, "boom");
  assert.deepEqual(result.summary, { ok: 1, warn: 1, fail: 1, info: 0 });
});

test("summarize counts every status", () => {
  assert.deepEqual(summarize([{ status: "info" }, { status: "info" }, { status: "ok" }]), { ok: 1, warn: 0, fail: 0, info: 2 });
});

test("displayHost drops credentials and path", () => {
  assert.equal(displayHost("http://user:secret@10.0.0.5:8080/v1/x"), "10.0.0.5:8080");
  assert.equal(displayHost("not a url"), "invalid URL");
});

test("safeMessage strips credentials from URLs and adds the error code", () => {
  assert.equal(safeMessage(new Error("failed http://u:pw@host/x")), "failed http://host/x");
  const error = new Error("fetch failed");
  error.cause = { code: "ECONNREFUSED" };
  assert.equal(safeMessage(error), "fetch failed (ECONNREFUSED)");
});
