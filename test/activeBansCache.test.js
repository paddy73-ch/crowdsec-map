import test from "node:test";
import assert from "node:assert/strict";
import { readActiveBans, invalidateDecisionCache, resetActiveBansCacheForTesting } from "../server/sources.js";

test("active bans are read once for callers that arrive together and within the cache time", async () => {
  resetActiveBansCacheForTesting();
  let calls = 0;
  const fetcher = async () => { calls += 1; return [{ ip: "1.2.3.4" }]; };

  const [first, second] = await Promise.all([readActiveBans(fetcher), readActiveBans(fetcher)]);
  assert.equal(calls, 1);
  assert.deepEqual(first, second);

  await readActiveBans(fetcher);
  assert.equal(calls, 1);
  resetActiveBansCacheForTesting();
});

test("changing decisions clears the cached active bans, and a failure is not cached", async () => {
  resetActiveBansCacheForTesting();
  let calls = 0;
  const fetcher = async () => { calls += 1; return []; };
  await readActiveBans(fetcher);
  invalidateDecisionCache();
  await readActiveBans(fetcher);
  assert.equal(calls, 2);

  resetActiveBansCacheForTesting();
  await assert.rejects(readActiveBans(async () => { throw new Error("down"); }), /down/);
  assert.equal(await readActiveBans(async () => ["ok"]).then((v) => v[0]), "ok");
  resetActiveBansCacheForTesting();
});
