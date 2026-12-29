import net from "node:net";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

// Display-only check: a request whose user agent claims to be a known crawler but whose IP is not in the
// operator's published ranges. Only crawlers whose operator publishes an IP list are covered.
// Verified on 2026-12-29 from the operators' documentation: Google, Bing, OpenAI, Perplexity.
// Anthropic (ClaudeBot) publishes no list, so it is not checked.
const GOOGLE = "https://developers.google.com/static/crawling/ipranges/";

export const CRAWLER_LISTS = {
  google: [`${GOOGLE}common-crawlers.json`, `${GOOGLE}special-crawlers.json`, `${GOOGLE}user-triggered-fetchers.json`, `${GOOGLE}user-triggered-fetchers-google.json`, `${GOOGLE}user-triggered-agents.json`],
  bing: ["https://www.bing.com/toolbox/bingbot.json"],
  gptbot: ["https://openai.com/gptbot.json"],
  oaisearch: ["https://openai.com/searchbot.json"],
  chatgptuser: ["https://openai.com/chatgpt-user.json"],
  perplexitybot: ["https://www.perplexity.ai/perplexitybot.json"],
  perplexityuser: ["https://www.perplexity.ai/perplexity-user.json"]
};

export const CRAWLERS = [
  { name: "Googlebot", pattern: /\b(Googlebot|Googlebot-[A-Za-z]+|Google-InspectionTool|GoogleOther|Storebot-Google|AdsBot-Google|Mediapartners-Google)\b/i, lists: "google" },
  { name: "Bingbot", pattern: /\bbingbot\b/i, lists: "bing" },
  { name: "GPTBot", pattern: /\bGPTBot\b/i, lists: "gptbot" },
  { name: "OAI-SearchBot", pattern: /\bOAI-SearchBot\b/i, lists: "oaisearch" },
  { name: "ChatGPT-User", pattern: /\bChatGPT-User\b/i, lists: "chatgptuser" },
  { name: "PerplexityBot", pattern: /\bPerplexityBot\b/i, lists: "perplexitybot" },
  { name: "Perplexity-User", pattern: /\bPerplexity-User\b/i, lists: "perplexityuser" }
];

const REFRESH_MS = 12 * 3600_000;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_LIST_BYTES = 5 * 1024 * 1024;
const blockLists = new Map(); // list id -> { blockList, fetchedAt }
let status = { checkedAt: "", error: "" };
let initialLoad = null;

export function detectClaimedCrawler(userAgent) {
  const text = String(userAgent || "");
  if (!text) return null;
  return CRAWLERS.find((crawler) => crawler.pattern.test(text)) || null;
}

// The user agent field of the log formats the Protection view reads. Empty when the line has none.
export function extractUserAgent(line) {
  const text = String(line || "");
  const zoraxy = text.match(/\[useragent:\s*([^\]]*)\]/i);
  if (zoraxy) return zoraxy[1].trim();
  if (text.startsWith("{")) {
    try {
      const record = JSON.parse(text);
      const headers = record.request?.headers;
      const caddy = headers && (headers["User-Agent"] ?? headers["user-agent"]);
      const value = (Array.isArray(caddy) ? caddy[0] : caddy) ?? record["request_User-Agent"] ?? record.user_agent ?? record.userAgent ?? record.http_user_agent ?? record["User-Agent"];
      return typeof value === "string" ? value : "";
    } catch { return ""; }
  }
  // Nginx Proxy Manager: [Gzip x] "user agent" "referer"
  const npm = text.match(/\[(?:Gzip|Sent-to)[^\]]*\] "([^"]*)"/);
  if (npm) return npm[1];
  // Combined format and NPMplus alog: status bytes "referer" "user agent"
  const combined = text.match(/" \d{3} (?:\d+|-) "[^"]*" "([^"]*)"/);
  return combined ? combined[1] : "";
}

export function parseRanges(payload) {
  const prefixes = Array.isArray(payload?.prefixes) ? payload.prefixes : [];
  return prefixes.map((item) => item?.ipv4Prefix || item?.ipv6Prefix).filter((value) => typeof value === "string");
}

function buildBlockList(ranges) {
  const blockList = new net.BlockList();
  let count = 0;
  for (const range of ranges) {
    const [address, bits] = String(range).split("/");
    const family = net.isIP(address) === 6 ? "ipv6" : net.isIP(address) === 4 ? "ipv4" : "";
    if (!family) continue;
    try {
      if (bits === undefined) blockList.addAddress(address, family);
      else blockList.addSubnet(address, Number(bits), family);
      count += 1;
    } catch { /* skip an invalid entry */ }
  }
  return count > 0 ? blockList : null;
}

// true: the IP is in the operator's ranges. false: it is not. null: no list loaded, so no verdict.
export function isGenuineCrawlerIp(crawler, ip) {
  const lists = CRAWLER_LISTS[crawler.lists] || [];
  const loaded = lists.map((url) => blockLists.get(url)).filter(Boolean);
  if (loaded.length === 0) return null;
  const family = net.isIP(ip) === 6 ? "ipv6" : "ipv4";
  const address = family === "ipv6" && /^::ffff:/i.test(ip) ? ip.replace(/^::ffff:/i, "") : ip;
  const useFamily = net.isIP(address) === 4 ? "ipv4" : "ipv6";
  return loaded.some((entry) => entry.blockList.check(address, useFamily));
}

function cacheFile(dir, url) {
  return path.join(dir, `${url.replace(/^https:\/\//, "").replace(/[^A-Za-z0-9.-]+/g, "_")}`);
}

async function readCached(dir, url) {
  try {
    const stored = JSON.parse(await readFile(cacheFile(dir, url), "utf8"));
    const blockList = buildBlockList(parseRanges(stored.payload));
    return blockList ? { blockList, fetchedAt: Number(stored.fetchedAt) || 0 } : null;
  } catch { return null; }
}

async function download(dir, url, fetchImpl) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > MAX_LIST_BYTES) throw new Error("list too large");
  const payload = JSON.parse(text);
  const blockList = buildBlockList(parseRanges(payload));
  if (!blockList) throw new Error("no ranges in list");
  const fetchedAt = Date.now();
  await mkdir(dir, { recursive: true });
  const file = cacheFile(dir, url);
  await writeFile(`${file}.tmp`, JSON.stringify({ fetchedAt, payload }));
  await rename(`${file}.tmp`, file);
  return { blockList, fetchedAt };
}

// Loads the cached lists and downloads those older than 12 hours. Never throws; a list that cannot be
// downloaded keeps its old copy, and a list never loaded gives no verdict.
export async function refreshCrawlerLists({ dir = config.crawlerRangesDir, fetchImpl = fetch, now = Date.now(), download: allowDownload = true } = {}) {
  const errors = [];
  await Promise.all(Object.values(CRAWLER_LISTS).flat().map(async (url) => {
    let entry = blockLists.get(url) || await readCached(dir, url);
    if (entry) blockLists.set(url, entry);
    if (allowDownload && (!entry || now - entry.fetchedAt >= REFRESH_MS)) {
      try {
        entry = await download(dir, url, fetchImpl);
        blockLists.set(url, entry);
      } catch (error) {
        errors.push(`${new URL(url).host}: ${error.message}`);
      }
    }
  }));
  status = { checkedAt: new Date().toISOString(), error: errors.join("; ") };
  return status;
}

// Called before the Protection logs are read, so the first run after a start already has verdicts.
export function ensureCrawlerLists() {
  if (!config.fakeCrawlerCheck || config.demoMode) return Promise.resolve();
  if (!initialLoad) initialLoad = refreshCrawlerLists().catch(() => {});
  return initialLoad;
}

export function startCrawlerListUpdater() {
  if (config.demoMode) return;
  const run = () => (config.fakeCrawlerCheck ? refreshCrawlerLists() : Promise.resolve()).catch(() => {});
  setInterval(run, REFRESH_MS).unref();
}

export function crawlerListStatus() {
  return { enabled: config.fakeCrawlerCheck, loadedLists: blockLists.size, ...status };
}

export function resetCrawlerListsForTest() {
  blockLists.clear();
  initialLoad = null;
  status = { checkedAt: "", error: "" };
}
