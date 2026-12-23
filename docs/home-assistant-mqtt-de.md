# Home-Assistant-Sensoren über MQTT

CrowdSec Map legt Sensoren in Home Assistant selbst an (MQTT Discovery). Das ist standardmäßig aus und nur aktiv, wenn du es einschaltest und ein Broker gesetzt ist. Die Map ändert weder dein Home Assistant noch die Broker-Konfiguration: Sie veröffentlicht nur MQTT-Nachrichten.

## Einrichten

Home Assistant braucht die MQTT-Integration mit einem Broker (zum Beispiel das Mosquitto-Add-on). Die Map nutzt dieselben Broker-Einstellungen wie die MQTT-Benachrichtigungen. Trage das in die env-Datei ein und starte den Container neu:

```
BAN_NOTIFY_MQTT_URL=mqtt://broker:1883     # mqtts://broker:8883 mit TLS
BAN_NOTIFY_MQTT_USER=
BAN_NOTIFY_MQTT_PASSWORD=
HA_MQTT_ENABLED=true
```

`BAN_NOTIFY_ENABLED` muss nicht an sein: Die Sensoren laufen auch ohne Ban-Meldungen.

Optionale Einstellungen:

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `HA_MQTT_DISCOVERY_PREFIX` | `homeassistant` | Muss zum Discovery-Prefix der MQTT-Integration in Home Assistant passen |
| `HA_MQTT_BASE_TOPIC` | `crowdsec-map` | Topic für die Werte; bestimmt auch die Geräte-Kennung (ändern, wenn du mehrere Maps betreibst) |
| `HA_MQTT_INTERVAL_SECONDS` | `60` | Wie oft die Werte veröffentlicht werden (mindestens 15) |

## Sensoren

Home Assistant zeigt ein Gerät "CrowdSec Map" mit:

| Entität | Bedeutung |
| --- | --- |
| Active bans | Anzahl aktiver Bans (alle Origins) |
| Alerts | Anzahl Alerts in der Liste, die die Map zeigt |
| Last ban | Zeit des neuesten Bans deiner eigenen Origins (`BAN_NOTIFY_ORIGINS`, Standard `crowdsec`; heruntergeladene Listen zählen nicht). Attribute: `ip`, `country`, `scenario`, `origin`, `until` |
| Last banned IP | Die Adresse dieses Bans |
| CrowdSec | An, wenn die CrowdSec-LAPI antwortet, sonst aus |
| Bouncer problem | An, wenn ein Bouncer veraltet ist oder nie abgerufen hat (braucht `CROWDSEC_CONTAINER`, wie der Bouncer-Status). Attribut `bouncers` listet sie auf |

Discovery-Nachrichten und Werte sind retained, die Entitäten sind also nach einem Neustart von Home Assistant oder Broker wieder da. Jeder Sensor läuft nach drei verpassten Zyklen ab: Hält die Map an, werden die Entitäten "nicht verfügbar", statt alte Werte zu zeigen.

## Hinweise

- Im Demo-Modus wird nichts veröffentlicht.
- Noch nicht gegen einen echten Broker und Home Assistant geprüft, nur gegen einen nachgebauten Broker. Fehlt eine Entität, prüfe das Discovery-Prefix und suche im Container-Log nach "Home Assistant MQTT publish failed".
- Einstellungen > Diagnostics > "Ban notifications" prüft ebenfalls, ob der Broker den Login annimmt.
