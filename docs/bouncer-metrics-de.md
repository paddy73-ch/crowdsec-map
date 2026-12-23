# Was die Bouncer blockiert haben

Einstellungen > Diagnostics hat die Zeile **What the bouncers blocked**. Für jeden Bouncer, der Nutzungszahlen an CrowdSec meldet, zeigt sie:

- **Gesperrt**: Anfragen (oder Pakete, Bytes), die der Bouncer gestoppt hat.
- **Geprüft**: Anfragen, die der Bouncer angeschaut hat (wenn er das meldet).
- **Aktive Sperren**: Sperren, die der Bouncer gerade kennt.
- Unter jedem Bouncer dieselben Zahlen pro **Herkunft**, damit du siehst, woher die Sperren kamen:

| Herkunft | Bedeutung |
| --- | --- |
| crowdsec (eigene Erkennung) | Sperren aus deinem eigenen CrowdSec, auch vom Honeypot. |
| CAPI (Community-Blockliste) | Die gemeinsame Community-Blockliste. |
| cscli (manuelle Sperren) | Sperren, die du von Hand gesetzt hast, zum Beispiel mit dem Ban-Knopf. |
| `<Name>` (Blockliste) | Eine Blockliste, die du abonniert hast (`lists:<Name>`). |

Die Map liest nur (`cscli metrics show bouncers -o json`). Sie ändert nichts.

## Gut zu wissen

- **Es erscheinen nur Bouncer, die Nutzungsberichte senden.** Ein Bouncer ohne diese Funktion kann einwandfrei arbeiten und trotzdem hier fehlen. Der Bouncer-Status in der Seitenleiste zeigt, ob er überhaupt Entscheidungen abholt. Der Zoraxy-Bouncer sendet `dropped` und `processed` pro Herkunft.
- Die Zähler sind die Berichte, die CrowdSec noch in seiner Datenbank hat, nicht alles seit Anfang. Nach einer Bereinigung oder einem Neustart der Datenbank beginnen sie neu.
- Jeder Bouncer zählt in seiner eigenen Einheit: ein Web-Proxy in Anfragen, eine Firewall in Paketen und Bytes. Die Zahlen verschiedener Bouncer werden darum nicht addiert.
- Die Zahlen der Bouncer gibt es nur über `cscli`. Darum braucht es `CROWDSEC_CONTAINER`, den Docker-Socket und den Abschnitt `prometheus` in der `config.yaml` von CrowdSec (`prometheus.enabled: true`), wie bei der Zeile mit den Log-Quellen. Fehlt etwas, sagt die Zeile was.
- Eine hohe Zahl bei `CAPI` ist normal: Der Grossteil des schlechten Verkehrs ist der Community-Liste schon bekannt.
