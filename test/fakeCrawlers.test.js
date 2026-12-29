import assert from "node:assert/strict";
import { mkdtemp, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { CRAWLER_LISTS, detectClaimedCrawler, extractUserAgent, isGenuineCrawlerIp, parseRanges, refreshCrawlerLists, resetCrawlerListsForTest } from "../server/fakeCrawlers.js";

const GOOGLE_UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

test("finds the user agent in the log formats of the Protection view", () => {
  assert.equal(extractUserAgent(`[2026-12-29 10:00:00.000] [router:host] [origin:a.example.com] [client: 66.249.66.1] [useragent: ${GOOGLE_UA}] GET /x 200`), GOOGLE_UA);
  assert.equal(extractUserAgent(`[29/Dec/2026:10:00:00 +0100] - 200 200 - GET https a.example.com "/" [Client 66.249.66.1] [Length 10] [Gzip -] [Sent-to x] "${GOOGLE_UA}" "-"`), GOOGLE_UA);
  assert.equal(extractUserAgent(`[29/Dec/2026:10:00:00 +0100] a.example.com 66.249.66.1 0.005 "GET / HTTP/2.0" 200 1460 "-" "${GOOGLE_UA}" "-" "text/html"`), GOOGLE_UA);
  assert.equal(extractUserAgent(`66.249.66.1 - - [29/Dec/2026:10:00:00 +0100] "GET / HTTP/1.1" 200 512 "-" "${GOOGLE_UA}"`), GOOGLE_UA);
  assert.equal(extractUserAgent(JSON.stringify({ request: { host: "a", headers: { "User-Agent": [GOOGLE_UA] } }, status: 200 })), GOOGLE_UA);
  assert.equal(extractUserAgent(JSON.stringify({ RequestHost: "a", "request_User-Agent": GOOGLE_UA })), GOOGLE_UA);
  assert.equal(extractUserAgent("nothing here"), "");
});

test("detects the crawler a user agent claims to be", () => {
  assert.equal(detectClaimedCrawler(GOOGLE_UA).name, "Googlebot");
  assert.equal(detectClaimedCrawler("Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)").name, "Bingbot");
  assert.equal(detectClaimedCrawler("Mozilla/5.0 AppleWebKit/537.36; compatible; GPTBot/1.1; +https://openai.com/gptbot").name, "GPTBot");
  assert.equal(detectClaimedCrawler("Mozilla/5.0 (X11; Linux x86_64) Firefox/120.0"), null);
  assert.equal(detectClaimedCrawler("ClaudeBot/1.0"), null);
});

test("reads the prefixes of an operator list", () => {
  assert.deepEqual(parseRanges({ prefixes: [{ ipv4Prefix: "66.249.64.0/27" }, { ipv6Prefix: "2001:4860:4801:10::/64" }, {}] }), ["66.249.64.0/27", "2001:4860:4801:10::/64"]);
  assert.deepEqual(parseRanges({}), []);
});

test("compares the IP with the downloaded lists and gives no verdict without a list", async () => {
  resetCrawlerListsForTest();
  const dir = await mkdtemp(path.join(os.tmpdir(), "crawler-"));
  const google = detectClaimedCrawler(GOOGLE_UA);
  assert.equal(isGenuineCrawlerIp(google, "66.249.66.1"), null);
  const fetchImpl = async (url) => {
    if (url !== CRAWLER_LISTS.google[0]) return { ok: false, status: 503, text: async () => "" };
    return { ok: true, status: 200, text: async () => JSON.stringify({ prefixes: [{ ipv4Prefix: "66.249.64.0/19" }, { ipv6Prefix: "2001:4860:4801::/48" }] }) };
  };
  const status = await refreshCrawlerLists({ dir, fetchImpl });
  assert.match(status.error, /HTTP 503/);
  assert.equal(isGenuineCrawlerIp(google, "66.249.66.1"), true);
  assert.equal(isGenuineCrawlerIp(google, "::ffff:66.249.66.1"), true);
  assert.equal(isGenuineCrawlerIp(google, "2001:4860:4801::5"), true);
  assert.equal(isGenuineCrawlerIp(google, "203.0.113.9"), false);
  // Bing's list failed to download and was never cached: no verdict instead of "fake".
  assert.equal(isGenuineCrawlerIp(detectClaimedCrawler("bingbot/2.0"), "203.0.113.9"), null);
  assert.equal((await readdir(dir)).length, 1);
  // A restart without network reads the cached copy.
  resetCrawlerListsForTest();
  await refreshCrawlerLists({ dir, download: false });
  assert.equal(isGenuineCrawlerIp(google, "203.0.113.9"), false);
});

test("reads real Zoraxy lines, with and without the Go log prefix", () => {
  const gpt = "2026/12/01 03:57:26 [2026-12-01 03:57:26.526751] [router:blacklist] [origin:echt-stark.ch] [client: 74.7.227.12] [useragent: Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.4; +https://openai.com/gptbot)] GET / 403";
  const google = "[2026-12-01 17:41:59.114037] [router:blacklist] [origin:www.echt-stark.ch] [client: 66.249.66.9] [useragent: Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)] GET /robots.txt 403";
  assert.equal(detectClaimedCrawler(extractUserAgent(gpt)).name, "GPTBot");
  assert.equal(detectClaimedCrawler(extractUserAgent(google)).name, "Googlebot");
  assert.equal(detectClaimedCrawler(extractUserAgent("[2026-12-29 02:20:06.939123] [router:host-http] [origin:a.ch] [client: 1.2.3.4] [useragent: tphotobot/0.1 (+https://crawler.estidraft.com/bot)] GET / 200")), null);
});
