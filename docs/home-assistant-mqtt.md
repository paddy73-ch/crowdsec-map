# Home Assistant sensors through MQTT

CrowdSec Map can create sensors in Home Assistant by itself (MQTT Discovery). It is off by default and only active when you switch it on and a broker is set. The map does not touch your Home Assistant or your broker configuration: it only publishes MQTT messages.

## Set up

Home Assistant needs the MQTT integration with a broker (for example the Mosquitto add-on). The map uses the same broker settings as the MQTT notifications. Add this to the env file and restart the container:

```
BAN_NOTIFY_MQTT_URL=mqtt://broker:1883     # mqtts://broker:8883 for TLS
BAN_NOTIFY_MQTT_USER=
BAN_NOTIFY_MQTT_PASSWORD=
HA_MQTT_ENABLED=true
```

`BAN_NOTIFY_ENABLED` does not have to be on: the sensors work without ban notifications.

Optional settings:

| Variable | Default | Meaning |
| --- | --- | --- |
| `HA_MQTT_DISCOVERY_PREFIX` | `homeassistant` | Must match the discovery prefix of the MQTT integration in Home Assistant |
| `HA_MQTT_BASE_TOPIC` | `crowdsec-map` | Topic for the values; also the name of the device identifier (change it if you run several maps) |
| `HA_MQTT_INTERVAL_SECONDS` | `60` | How often the values are published (at least 15) |

## Sensors

Home Assistant shows one device "CrowdSec Map" with:

| Entity | Meaning |
| --- | --- |
| Active bans | Number of active bans (all origins) |
| Alerts | Number of alerts in the list the map shows |
| Last ban | Time of the newest ban of your own origins (`BAN_NOTIFY_ORIGINS`, default `crowdsec`; downloaded lists do not count). Attributes: `ip`, `country`, `scenario`, `origin`, `until` |
| Last banned IP | The address of that ban |
| CrowdSec | On when the CrowdSec LAPI answers, off when not |
| Bouncer problem | On when a bouncer is stale or has never pulled (needs `CROWDSEC_CONTAINER`, like the bouncer status). Attribute `bouncers` lists them |

The discovery messages and the values are retained, so the entities are back after a restart of Home Assistant or the broker. Each sensor expires after three missed cycles: when the map stops, the entities turn "unavailable" instead of showing old values.

## Notes

- Nothing is published in demo mode.
- Not verified against a real broker and Home Assistant yet; it is tested against a mocked broker. If an entity is missing, check that the discovery prefix matches and look at the container log for "Home Assistant MQTT publish failed".
- Settings > Diagnostics > "Ban notifications" also checks that the broker accepts the login.
