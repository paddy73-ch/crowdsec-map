# Falsche Crawler in der Schutz-Ansicht

Die Schutz-Ansicht markiert Client-IPs, deren Anfragen sich als bekannter Crawler ausgeben (der User-Agent sagt Googlebot, Bingbot, GPTBot ...), deren IP aber nicht in den Adressbereichen liegt, die der Betreiber veröffentlicht. Es wird nur angezeigt: nichts wird gesperrt und keine Meldung gesendet.

## Wo es erscheint

- **Schutz > Client-IPs einer Website:** ein Hinweis "Gibt sich als Googlebot aus" neben der IP, mit der Anzahl Anfragen im Tooltip.
- **IP-Fenster > Untersuchung:** eine Warnung mit den Crawler-Namen und Anfragezahlen der letzten `PROTECTION_RETENTION_DAYS` Tage.

## Welche Crawler geprüft werden

Nur Crawler, deren Betreiber eine IP-Liste veröffentlicht:

| Crawler | Liste |
| --- | --- |
| Googlebot und weitere Google-Crawler und -Fetcher | Googles `common-crawlers.json`, `special-crawlers.json`, `user-triggered-*.json` |
| Bingbot | `bing.com/toolbox/bingbot.json` |
| GPTBot, OAI-SearchBot, ChatGPT-User | `openai.com/gptbot.json`, `searchbot.json`, `chatgpt-user.json` |
| PerplexityBot, Perplexity-User | `perplexity.ai/perplexitybot.json`, `perplexity-user.json` |

ClaudeBot (Anthropic) wird nicht geprüft, weil keine IP-Liste veröffentlicht ist. Ein Crawler ohne Liste wird nie als falsch angezeigt.

## So funktioniert es

1. Die Schutz-Ansicht liest den User-Agent aus dem Proxy-Log (Zoraxy, Nginx Proxy Manager, NPMplus, Caddy, Combined-Format; Traefik nur, wenn das JSON-Log den Header `User-Agent` enthält).
2. Gibt er sich als einer der Crawler oben aus, wird die Client-IP mit der Liste dieses Betreibers verglichen.
3. Eine IP ausserhalb der Liste wird in `data/protection.sqlite` gespeichert (gleiche Aufbewahrung wie die Schutzdaten).

Die Listen werden beim Start und danach alle 12 Stunden nach `data/crawler-ranges` geladen (ein paar kleine Dateien). Schlägt ein Download fehl, bleibt die letzte Kopie in Gebrauch. Wurde nie eine Liste geladen, gibt es kein Urteil und nichts wird markiert.

## Grenzen

- Geprüft werden nur Anfragen, die nach dem Update gelesen werden; ältere Logzeilen werden nicht erneut gelesen.
- Ein Fälscher, dessen IP wirklich dem Betreiber gehört (zum Beispiel ein Kunde in der Google Cloud, die nicht in den Crawler-Listen steht), wird nicht gefunden.
- Zeilen ohne User-Agent im Log (Traefik-Standard) lassen sich nicht prüfen.
- "Falsch" heisst nicht "böse": schlecht gebaute Scraper tun das auch.

## Abschalten

`FAKE_CRAWLER_CHECK=false` schaltet die Prüfung und die Downloads aus. `CRAWLER_RANGES_DIR` (Standard `data/crawler-ranges`) legt den Cache-Ordner fest.
