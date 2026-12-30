# Benachrichtigungskanäle

CrowdSec Map schickt seine Meldungen an bis zu sechs Kanäle. Du kannst mehrere gleichzeitig nutzen: jede Meldung geht an alle eingerichteten Kanäle.

| Kanal | Braucht | Geeignet für |
| --- | --- | --- |
| Webhook | `BAN_NOTIFY_WEBHOOK_URL` | Home Assistant, n8n, eigene Skripte (JSON-POST) |
| Gotify | `BAN_NOTIFY_GOTIFY_URL` + `BAN_NOTIFY_GOTIFY_TOKEN` | Selbst gehosteter Push |
| ntfy | `BAN_NOTIFY_NTFY_URL` (+ `BAN_NOTIFY_NTFY_TOKEN`) | Push aufs Handy über ntfy.sh oder den eigenen Server |
| Apprise | `BAN_NOTIFY_APPRISE_URL` (+ `BAN_NOTIFY_APPRISE_TAG`) | Telegram, Discord, Matrix, Slack und über 100 weitere über die [Apprise API](https://github.com/caronc/apprise-api) |
| MQTT | `BAN_NOTIFY_MQTT_URL` (+ `_USER`, `_PASSWORD`, `_TOPIC`) | Home Assistant, Node-RED, jeder Broker |
| E-Mail | `BAN_NOTIFY_SMTP_HOST` + `BAN_NOTIFY_EMAIL_TO` | Einfache Mail über den eigenen SMTP-Server |

Gesendet wird, wenn `BAN_NOTIFY_ENABLED=true` gilt und mindestens ein Kanal gesetzt ist. Die Meldungsarten sind für alle Kanäle gleich: neue Bans, möglicherweise erfolgreiche Anfragen (2xx; Antworten einer Catch-all-Startseite, also mehrere Pfade mit gleicher Grösse oder, wenn CrowdSec keine Grösse liefert, drei oder mehr verschiedene Pfade, die alle mit 2xx beantwortet und keiner abgewiesen wurde, zählen nicht), die Tageszusammenfassung, Ausfall-Meldungen (CrowdSec nicht erreichbar, Bouncer steht still) und die Testmeldung. Was gemeldet wird (Origins, Szenarien, Uhrzeit der Zusammenfassung, Ausfall-Meldungen an oder aus), stellst du wie bisher mit den `BAN_NOTIFY_*`-Einstellungen und unter Einstellungen > Benachrichtigungen ein.

## Wochenbericht

```
BAN_NOTIFY_WEEKLY=true
BAN_NOTIFY_WEEKLY_DAY=1           # 1 = Montag ... 7 = Sonntag
BAN_NOTIFY_DIGEST_HOUR=7          # gleiche Stunde wie die Tageszusammenfassung, Containerzeit (TZ)
```

Eine Meldung pro Woche über die letzten 7 Tage: Angriffe und angreifende IPs (im Vergleich zur Vorwoche), gesperrte IPs, häufigste Szenarien, Länder und Anbieter (nach AS-Nummer gruppiert) sowie neu aufgetauchte Anbieter. Auch unter Einstellungen > Benachrichtigungen. Sie geht an alle eingerichteten Kanäle; der Webhook bekommt `event: "weekly"` mit denselben Zahlen als JSON.

Die Zahlen kommen aus dem gespeicherten Alert-Verlauf, der Bericht fragt CrowdSec also nie nach der Alert-Liste. Honeypot-Alerts zählen mit, manuelle Sperren und Tests nicht. Hinweise: Der Verlauf muss älter als zwei Wochen sein, damit „neue Anbieter“ und der Vergleich erscheinen. Gesperrte IPs werden aus Alerts gezählt, die nach dem Update mit dem Bericht aufgezeichnet wurden (ältere Zeilen kennen ihre Entscheidung nicht); in der ersten Woche nach dem Update kann die Zahl daher zu klein sein, die Meldung weist darauf hin. Ein Neustart wiederholt keinen schon gesendeten Bericht (`data/weekly.json`, `WEEKLY_FILE`).

Die Kanal-Einstellungen (URLs, Tokens, Passwörter) stehen nur in der env-Datei. Sie lassen sich weder in der App noch über den KI-Zugang (MCP) ändern.

## ntfy

```
BAN_NOTIFY_NTFY_URL=https://ntfy.sh/mein-geheimes-topic
BAN_NOTIFY_NTFY_TOKEN=            # nur für ein geschütztes Topic auf dem eigenen Server
```

Die URL endet mit dem Topic. Wähle bei ntfy.sh einen schwer erratbaren Namen. Bans und Ausfälle kommen mit höherer Priorität als die Tageszusammenfassung; ein Tipp öffnet CrowdSec Map, wenn `APP_URL` gesetzt ist. Eine Ban-Meldung öffnet die Details der gesperrten IP (Link `APP_URL/#/ban/<ip>`). In diesem Fenster fragen die Knöpfe **Sperre aufheben** und **1 Stunde erlauben** für genau diese IP nach, bevor etwas passiert (braucht `ACTIONS_ENABLED`, ein Operator-Login und den Docker-Socket; der Link selbst ändert nie etwas, Vorschauen und weitergeleitete Nachrichten sind also harmlos).

## Apprise

Starte die [Apprise API](https://github.com/caronc/apprise-api), lege dort eine Konfiguration an (zum Beispiel mit dem Schlüssel `crowdsec`) und gib der App die Adresse des notify-Endpunkts:

```
BAN_NOTIFY_APPRISE_URL=http://apprise:8000/notify/crowdsec
BAN_NOTIFY_APPRISE_TAG=           # optional: nur Ziele mit diesem Tag
```

Wohin die Meldung geht (Telegram, Discord, ...) richtest du in Apprise ein, nicht hier.

## MQTT

```
BAN_NOTIFY_MQTT_URL=mqtt://broker:1883     # mqtts://broker:8883 mit TLS
BAN_NOTIFY_MQTT_USER=
BAN_NOTIFY_MQTT_PASSWORD=
BAN_NOTIFY_MQTT_TOPIC=crowdsec-map/events
```

Jede Meldung wird einmal (QoS 1, nicht retained) als JSON veröffentlicht, mit derselben Payload wie beim Webhook: `event` ist `ban`, `possible_success`, `digest`, `weekly`, `outage` oder `test`, dazu die Felder des Ereignisses. In Home Assistant trennt ein MQTT-Trigger auf das Topic mit `{{ trigger.payload_json.event }}` die Arten.

## E-Mail

```
BAN_NOTIFY_SMTP_HOST=smtp.example.org
BAN_NOTIFY_SMTP_PORT=587                   # 465: TLS von Anfang an; 587/25: STARTTLS ist Pflicht
BAN_NOTIFY_SMTP_SECURE=                    # optional true/false, überschreibt die Port-Regel (false = STARTTLS Pflicht, kein Klartext)
BAN_NOTIFY_SMTP_USER=
BAN_NOTIFY_SMTP_PASSWORD=
BAN_NOTIFY_EMAIL_FROM=crowdsec-map@example.org
BAN_NOTIFY_EMAIL_TO=ich@example.org, andere@example.org
```

Der Betreff ist der Titel der Meldung, der Text die Meldung mit dem Link zur App. Ohne `BAN_NOTIFY_EMAIL_FROM` dient der SMTP-Benutzer als Absender.

## Heartbeat: merken, wenn der ganze Server ausfällt

Ausfallmeldungen können nicht melden, dass der Server mit CrowdSec Map selbst down ist: Es ist niemand mehr da, der sie sendet. Dafür kann die App regelmäßig einen externen Dienst anpingen. Der Dienst schlägt Alarm, wenn die Pings ausbleiben.

1. Lege bei einem Dienst mit Ping-URL einen Check an: [healthchecks.io](https://healthchecks.io), ein Uptime-Kuma-Monitor vom Typ "Push", Better Stack Heartbeats o. ä. Stelle die Periode auf einige Minuten (die App pingt jede Minute).
2. Setze `HEARTBEAT_URL` auf die Ping-URL. Die App sendet ein einfaches `GET` alle `HEARTBEAT_INTERVAL_SECONDS` (Standard `60`, mindestens `10`). Eine 2xx-Antwort gilt als Erfolg.
3. Starte den Container neu. Aus, solange `HEARTBEAT_URL` leer ist; im Demo-Modus nie aktiv.

Die URL ist wie ein Passwort: Wer sie kennt, kann einen Ping vortäuschen. Lege sie in die Env-Datei, nicht in eine öffentliche Compose-Datei. Die App schreibt nur den Hostnamen ins Log, nie den Pfad. Ein fehlgeschlagener Ping (Monitor nicht erreichbar, HTTP-Fehler) wird einmal beim Beginn und einmal beim Wiederfunktionieren geloggt; die App versucht es weiter.

Der Ping zeigt, dass der Prozess läuft, nicht dass CrowdSec funktioniert: Dafür sind die LAPI- und Bouncer-Meldungen oben da. Nicht gegen ein echtes healthchecks.io oder Uptime Kuma getestet, nur gegen einen nachgebauten Server.

## Prüfen, ob es funktioniert

- Einstellungen > Benachrichtigungen > "Send test message" schickt eine Testmeldung an jeden eingerichteten Kanal und zeigt, wie jeder geantwortet hat. Dafür braucht es den Login, wie bei jeder Änderung.
- Einstellungen > Diagnostics > "Ban notifications" prüft jeden Kanal, ohne eine Meldung zu senden: HTTP-Kanäle müssen antworten, MQTT muss den Login annehmen, der SMTP-Server muss den Login annehmen.

Fällt ein Kanal aus, bekommen die anderen die Meldung trotzdem. Eine Meldung, die kein Kanal angenommen hat (Tageszusammenfassung, Ausfall, mögliche Erfolge), wird später erneut versucht.

Nicht gegen jeden Dienst geprüft: Die Kanäle sind gegen nachgebaute Server getestet, nicht gegen ntfy.sh, eine echte Apprise API, einen MQTT-Broker oder einen SMTP-Server. Nutze nach der Einrichtung die Testmeldung.
