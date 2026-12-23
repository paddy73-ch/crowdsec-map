# Ein ganzes Netz sperren

In der Decisions-Ansicht nimmt **Ban IP** auch ein Netz in CIDR-Schreibweise, zum Beispiel `93.123.109.0/24`. Alle Adressen darin werden für die gewählte Zeit gesperrt (15 Minuten bis 7 Tage, nie dauerhaft). Das ist sinnvoll, wenn viele Angreifer aus demselben Netz kommen, wie `93.123.109.107` und `93.123.109.165` kurz nacheinander.

Braucht `ACTIONS_ENABLED=true`, `CROWDSEC_CONTAINER` und den Docker-Socket, wie die anderen Aktionen (`cscli decisions add --range`). Betrachter dürfen es nicht, Bediener und Admins schon.

## Regeln, die dich schützen

| Regel | Warum |
| --- | --- |
| IPv4-Netze von /16 bis /31, IPv6 von /48 bis /127 | Ein grösseres Netz würde viel zu viele Adressen sperren. |
| Die Adresse muss der Netzanfang sein (`93.123.109.0/24`, nicht `93.123.109.5/24`) | Ein Tippfehler wird nicht stillschweigend erweitert; die Meldung sagt, was du wohl meintest. |
| Abgelehnt, wenn das Netz eine interne Adresse enthält (LAN, Loopback, VPN, CGNAT, IPv6 privat) | Du sollst dich nicht aussperren. |
| Abgelehnt, wenn es die Adresse deines Browsers enthält | Dasselbe. |
| Abgelehnt, wenn es die eigene öffentliche Adresse dieses Servers enthält | Dasselbe. |
| Abgelehnt, wenn es einen Allowlist-Eintrag (IP oder Bereich) überlappt | Erlaubte Adressen bleiben erlaubt. |

Der Bestätigungsschritt sagt, dass jede Adresse im Netz blockiert wird.

## Vorschläge

Sind drei oder mehr verschiedene Adressen desselben /24 (IPv4) oder /64 (IPv6) von CrowdSec selbst gesperrt, zeigt das Ban-Formular das Netz als Knopf mit der Anzahl Adressen (Hover: Beispiele). Ein Klick füllt das Feld und den Grund mit dem häufigsten Szenario; die Sperre bestätigst du weiterhin selbst.

Sperren der Community-Liste (`CAPI`) und von Blocklisten (`lists`) zählen nicht mit, weil das grosse gemeinsame Listen sind. Netze, die schon als Bereich gesperrt sind, interne Netze und Netze, die einen Allowlist-Eintrag überlappen, werden nicht vorgeschlagen.

## Sperre eines Netzes aufheben

Zeilen mit dem Bereich `Range` haben einen Knopf **Lift ban** (Sperre aufheben). Er entfernt genau diese Netz-Sperre (`cscli decisions delete --range`). Einzelne IP-Sperren innerhalb des Netzes bleiben.

## Ein Netz befristet erlauben

Handys wechseln ihre Adresse innerhalb des Provider-Netzes, deshalb hilft das Erlauben einer einzelnen IP wenig. In der Ansicht **Whitelists** nimmt das Feld «IP-Adresse oder Netz» auch ein Netz wie `203.0.113.0/24`. Wähle 15 Minuten, 1 Stunde oder 24 Stunden (ein Netz wird nie dauerhaft erlaubt). Die Rückfrage zeigt, wie viele Adressen betroffen sind, zum Beispiel «Alle 256 Adressen von 203.0.113.0/24 für 1 Stunde erlauben?».

Was passiert:

- Das Netz kommt mit Ablaufzeit in die Allowlist `cs_map_allow` (`cscli allowlists add cs_map_allow <Netz> --expiration 1h`). CrowdSec entfernt den Eintrag nach Ablauf selbst. In der Tabelle der Whitelists steht er mit seiner Ablaufzeit und hat den üblichen Knopf **Entfernen**.
- Bestehende Sperren innerhalb des Netzes werden entfernt (`cscli decisions delete --range <Netz> --contained`), weil eine Allowlist nur neue Sperren betrifft. Die Sperre eines grösseren Netzes, das dieses enthält, bleibt.
- Gleiche Grössengrenzen wie bei Netz-Sperren: IPv4 /16 bis /31, IPv6 /48 bis /127. Die Adresse muss der Netzanfang sein.
- Braucht `ACTIONS_ENABLED=true`, `CROWDSEC_CONTAINER` und den Docker-Socket. Betrachter können es nicht nutzen.
- Nicht über den KI-Assistenten (MCP) verfügbar; `allowlist_ip` nimmt weiterhin nur einzelne IPs.

Halte die Zeit kurz: Solange der Eintrag besteht, darf jede Adresse des Netzes angreifen.

## Nicht enthalten

Das KI-Werkzeug `ban_ip` sperrt weiterhin nur einzelne IPs. Netze gibt es nicht über MCP.
