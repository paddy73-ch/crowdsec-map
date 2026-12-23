# Szenarien im Simulationsmodus

Im Simulationsmodus erkennt CrowdSec einen Angriff weiter und löst den Alarm aus, aber die Entscheidung ist als «simuliert» markiert und Bouncer sperren nicht. Das ist der sichere Weg, ein neues oder lautes Szenario auszuprobieren, zum Beispiel eine Regel für Pocket ID, bevor es jemanden sperrt.

Einstellungen > Diagnostics hat die Zeile **Scenarios in simulation mode**:

- Sie listet die Szenarien im Simulationsmodus. Die Zeile ist gelb, solange es eines gibt, weil der Schutz dafür reduziert ist.
- **Admins** können ein installiertes Szenario eintragen (das Feld schlägt welche vor) und **Simulate** drücken, oder bei einem gelisteten **Block again** (wieder sperren). Beides fragt vorher nach.
- Die globale Simulation (alle Szenarien) wird nur angezeigt, mit Warnung und dem Befehl zum Ausschalten. Die App schaltet sie nie um.

Bediener und Betrachter können nichts ändern. Nötig sind ausserdem `ACTIONS_ENABLED=true`, `CROWDSEC_CONTAINER` und der Docker-Socket (`cscli simulation enable|disable`). Über die KI-Schnittstelle (MCP) geht es nicht.

## Aktiv wird es erst nach einem Neustart von CrowdSec

Die App ändert nur `simulation.yaml` über `cscli`. **CrowdSec liest diese Datei beim Start oder Reload**, und die App startet CrowdSec nicht neu. Bis dahin gelten die Sperren wie vorher.

Die Zeile macht das sichtbar. Sie vergleicht, wann die Datei geändert wurde, mit dem Start des CrowdSec-Containers:

- Datei neuer als der Start: «**NOT active yet**» und der Befehl zum Neustart (`docker restart <Container>`);
- Datei älter als der Start: CrowdSec hat die aktuelle Datei geladen;
- Zeit nicht lesbar: die Zeile sagt, dass sie es nicht weiss.

Lädst du CrowdSec mit `SIGHUP` neu statt neu zu starten, kann die Zeile trotzdem «not active yet» sagen, weil sie nur den Container-Start kennt.

## Gut zu wissen

- `cscli simulation status` hat keine JSON-Ausgabe, die App liest darum den Text. Gegen CrowdSec v1.8.2 geprüft.
- Ein simulierter Alarm erscheint in der Map wie jeder andere; seine Entscheidung sperrt nur nicht.
- Mit einer Override-Datei `simulation.yaml.local` zeigt `cscli` das zusammengeführte Ergebnis, schreibt aber nur die Hauptdatei.
