# Fake crawlers in the Protection view

The Protection view marks client IPs whose requests claim to come from a known crawler (the user agent says Googlebot, Bingbot, GPTBot, ...) but whose IP is not in the address ranges the operator publishes. It is display only: nothing is banned and no message is sent.

## Where it shows

- **Protection > client IPs of a website:** a tag "Claims to be Googlebot" next to the IP, with the number of requests in its tooltip.
- **IP window > Investigation:** a warning with the crawler names and request counts of the last `PROTECTION_RETENTION_DAYS` days.

## Which crawlers are checked

Only crawlers whose operator publishes an IP list:

| Crawler | List |
| --- | --- |
| Googlebot and other Google crawlers and fetchers | Google's `common-crawlers.json`, `special-crawlers.json`, `user-triggered-*.json` |
| Bingbot | `bing.com/toolbox/bingbot.json` |
| GPTBot, OAI-SearchBot, ChatGPT-User | `openai.com/gptbot.json`, `searchbot.json`, `chatgpt-user.json` |
| PerplexityBot, Perplexity-User | `perplexity.ai/perplexitybot.json`, `perplexity-user.json` |

ClaudeBot (Anthropic) is not checked, because no IP list is published. A crawler without a list is never shown as fake.

## How it works

1. The Protection view reads the user agent from the proxy log (Zoraxy, Nginx Proxy Manager, NPMplus, Caddy, combined format; Traefik only if its JSON log contains the `User-Agent` header).
2. If it claims one of the crawlers above, the client IP is compared with that operator's list.
3. An IP outside the list is stored in `data/protection.sqlite` (same retention as the Protection data).

The lists are downloaded when the app starts and then every 12 hours into `data/crawler-ranges` (a few small files). If a download fails, the last copy stays in use. If no list was ever loaded, there is no verdict and nothing is flagged.

## Limits

- Only requests read after the upgrade are checked; older log lines are not read again.
- A faker whose IP really belongs to the operator (for example a customer on Google Cloud, which is not in the crawler lists) is not found.
- Lines without a user agent in the log (Traefik default) cannot be checked.
- "Fake" does not mean "malicious": badly built scrapers do this as well.

## Switching it off

`FAKE_CRAWLER_CHECK=false` turns the check and the downloads off. `CRAWLER_RANGES_DIR` (default `data/crawler-ranges`) sets the cache folder.
