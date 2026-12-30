# Notification channels

CrowdSec Map can send its messages to six channels. You can use several at once: every message goes to all configured channels.

| Channel | Needs | Good for |
| --- | --- | --- |
| Webhook | `BAN_NOTIFY_WEBHOOK_URL` | Home Assistant, n8n, own scripts (JSON POST) |
| Gotify | `BAN_NOTIFY_GOTIFY_URL` + `BAN_NOTIFY_GOTIFY_TOKEN` | Self-hosted push |
| ntfy | `BAN_NOTIFY_NTFY_URL` (+ `BAN_NOTIFY_NTFY_TOKEN`) | Push to phone via ntfy.sh or your own server |
| Apprise | `BAN_NOTIFY_APPRISE_URL` (+ `BAN_NOTIFY_APPRISE_TAG`) | Telegram, Discord, Matrix, Slack and 100 more through [Apprise API](https://github.com/caronc/apprise-api) |
| MQTT | `BAN_NOTIFY_MQTT_URL` (+ `_USER`, `_PASSWORD`, `_TOPIC`) | Home Assistant, Node-RED, any broker |
| Email | `BAN_NOTIFY_SMTP_HOST` + `BAN_NOTIFY_EMAIL_TO` | Plain email through your SMTP server |

Messages are sent when `BAN_NOTIFY_ENABLED=true` and at least one channel is set. The message types are the same for every channel: new bans, possibly successful requests (2xx; answers of a catch-all start page, i.e. several paths with the same size, or, when CrowdSec gives no size, three or more different paths that were all answered with 2xx and none refused, are not counted), the daily summary, outage messages (CrowdSec not reachable, bouncer stopped) and the test message. What is reported (origins, scenarios, summary hour, outage on or off) is set as before with the `BAN_NOTIFY_*` settings and in Settings > Notifications.

## Weekly report

```
BAN_NOTIFY_WEEKLY=true
BAN_NOTIFY_WEEKLY_DAY=1           # 1 = Monday ... 7 = Sunday
BAN_NOTIFY_DIGEST_HOUR=7          # same hour as the daily summary, container time (TZ)
```

One message per week with the last 7 days: attacks and attacking IPs (compared with the week before), banned IPs, top scenarios, top countries, top providers (grouped by AS number) and providers seen for the first time. Also in Settings > Notifications. It goes to all configured channels; the webhook gets `event: "weekly"` with the same numbers as JSON.

The numbers come from the stored alert history, so the report never asks CrowdSec for its alert list. Honeypot alerts are included; manual bans and tests are not. Notes: the history needs to be older than two weeks before "new providers" and the comparison are shown. Banned IPs are counted from alerts recorded after the update that added the report (older rows do not know their decision), so the first week after the update can show fewer than the real number; the message says so. A restart does not repeat a report already sent (`data/weekly.json`, `WEEKLY_FILE`).

Channel settings (URLs, tokens, passwords) live only in the env file. They cannot be changed in the app or through AI access (MCP). `BAN_NOTIFY_*_TOKEN` and password values are never shown.

## ntfy

```
BAN_NOTIFY_NTFY_URL=https://ntfy.sh/my-secret-topic
BAN_NOTIFY_NTFY_TOKEN=            # only for a protected topic on your own server
```

The URL ends with the topic. Pick a topic name that is hard to guess when you use the public ntfy.sh. Bans and outages arrive with higher priority than the daily summary, and a tap opens CrowdSec Map when `APP_URL` is set. A ban message opens the details of the banned IP (link `APP_URL/#/ban/<ip>`). In that window the buttons **Lift ban** and **Allow for 1 hour** ask for a confirmation for that IP before anything happens (needs `ACTIONS_ENABLED`, an operator login and the Docker socket; the link itself never changes anything, so previews and forwarded messages are harmless).

## Apprise

Run [Apprise API](https://github.com/caronc/apprise-api), save a configuration there (for example under the key `crowdsec`) and point the app at its notify endpoint:

```
BAN_NOTIFY_APPRISE_URL=http://apprise:8000/notify/crowdsec
BAN_NOTIFY_APPRISE_TAG=           # optional: only the targets with this tag
```

Where the message goes (Telegram, Discord, ...) is set up in Apprise, not here.

## MQTT

```
BAN_NOTIFY_MQTT_URL=mqtt://broker:1883     # mqtts://broker:8883 for TLS
BAN_NOTIFY_MQTT_USER=
BAN_NOTIFY_MQTT_PASSWORD=
BAN_NOTIFY_MQTT_TOPIC=crowdsec-map/events
```

Every message is published once (QoS 1, not retained) as JSON, the same payload as the webhook: `event` is `ban`, `possible_success`, `digest`, `weekly`, `outage` or `test`, plus the fields of that event. In Home Assistant, an MQTT trigger on the topic with `{{ trigger.payload_json.event }}` picks them apart.

## Email

```
BAN_NOTIFY_SMTP_HOST=smtp.example.org
BAN_NOTIFY_SMTP_PORT=587                   # 465: TLS from the start; 587/25: STARTTLS is required
BAN_NOTIFY_SMTP_SECURE=                    # optional true/false, overrides the port rule (false = STARTTLS required, no plain text)
BAN_NOTIFY_SMTP_USER=
BAN_NOTIFY_SMTP_PASSWORD=
BAN_NOTIFY_EMAIL_FROM=crowdsec-map@example.org
BAN_NOTIFY_EMAIL_TO=me@example.org, other@example.org
```

The subject is the title of the message, the body the text with the link to the app. Without `BAN_NOTIFY_EMAIL_FROM` the SMTP user is used as sender.

## Heartbeat: notice when the whole server is down

Outage messages cannot tell you that the server running CrowdSec Map itself is down: nothing is left to send them. For that the app can ping an external service regularly. The service raises the alarm when the pings stop.

1. Create a check at a service that offers a ping URL: [healthchecks.io](https://healthchecks.io), an Uptime Kuma "Push" monitor, Better Stack heartbeats or similar. Set its period to a few minutes (the app pings every 60 seconds).
2. Set `HEARTBEAT_URL` to the ping URL. The app sends a plain `GET` every `HEARTBEAT_INTERVAL_SECONDS` (default `60`, minimum `10`). A 2xx answer counts as success.
3. Restart the container. Off while `HEARTBEAT_URL` is empty; never active in demo mode.

The URL works like a password: anyone who has it can fake a ping. Keep it in the env file, not in a public compose file. The app logs only the host name, never the path. A failed ping (monitor not reachable, HTTP error) is logged once when it starts and once when it works again; the app keeps trying.

The ping shows that the process is running, not that CrowdSec works: the LAPI and bouncer messages above cover that. Not tested against a real healthchecks.io or Uptime Kuma, only against a mocked server.

## Check it works

- Settings > Notifications > "Send test message" sends one test message to every configured channel and shows how each answered. It needs a login, like every change.
- Settings > Diagnostics > "Ban notifications" checks each channel without sending a message: HTTP channels must answer, MQTT must accept the login, the SMTP server must accept the login.

If one channel fails, the others still get the message. A message that no channel took (daily summary, outage, possible success) is tried again later.

Not verified against every service: the channels are tested against mocked servers, not against ntfy.sh, a real Apprise API, an MQTT broker or an SMTP server. Use the test message after the setup.
