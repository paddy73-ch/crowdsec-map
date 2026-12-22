import test from "node:test";
import assert from "node:assert/strict";
import { addRecentSearch, addSavedSearch, describeSearch, parseSavedSearches, removeSavedSearch, serializeSavedSearches } from "../src/lib/savedSearches.js";

const empty = { saved: [], recent: [] };

test("broken or missing storage gives an empty state", () => {
  assert.deepEqual(parseSavedSearches(null), empty);
  assert.deepEqual(parseSavedSearches("{nope"), empty);
  assert.deepEqual(parseSavedSearches('{"saved":"x","recent":5}'), empty);
});

test("saving needs a name and a non-empty search; the same name is replaced", () => {
  assert.equal(addSavedSearch(empty, "", { query: "a", origin: "" }), empty);
  assert.equal(addSavedSearch(empty, "x", { query: "", origin: "" }), empty);
  let state = addSavedSearch(empty, "SSH", { query: "scenario=ssh", origin: "" });
  state = addSavedSearch(state, "CAPI", { query: "", origin: "capi" });
  state = addSavedSearch(state, "SSH", { query: "ssh-bf", origin: "crowdsec" });
  assert.deepEqual(state.saved.map((entry) => entry.name), ["SSH", "CAPI"]);
  assert.equal(state.saved[0].query, "ssh-bf");
  assert.deepEqual(removeSavedSearch(state, "SSH").saved.map((entry) => entry.name), ["CAPI"]);
});

test("recent searches are deduplicated and limited to five", () => {
  let state = empty;
  for (const query of ["a", "b", "c", "d", "e", "f"]) state = addRecentSearch(state, { query, origin: "" });
  assert.deepEqual(state.recent.map((entry) => entry.query), ["f", "e", "d", "c", "b"]);
  state = addRecentSearch(state, { query: "d", origin: "" });
  assert.deepEqual(state.recent.map((entry) => entry.query), ["d", "f", "e", "c", "b"]);
  assert.equal(addRecentSearch(state, { query: "", origin: "" }), state);
});

test("state survives a round trip and an empty state is not stored", () => {
  const state = addSavedSearch(addRecentSearch(empty, { query: "x", origin: "" }), "N", { query: "y", origin: "cscli" });
  assert.deepEqual(parseSavedSearches(serializeSavedSearches(state)), state);
  assert.equal(serializeSavedSearches(empty), null);
  assert.equal(describeSearch({ query: "y", origin: "cscli" }), "y · origin: cscli");
});
