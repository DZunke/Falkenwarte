# Context Map

Die Context Map zeigt die aktuell genutzten Schnittstellen zwischen den Fachmodulen.

## Gerichtete Beziehungen

| Von | Nach | Vertrag und Wirkung |
|---|---|---|
| HTTP- oder MCP-Einstieg | `Presentation\Gateway` | Beide Einstiege leiten Aufrufe an denselben Gateway. Er prüft Vertrag, Akteur, Berechtigungen, Idempotenz und Versionsbedingungen und wählt den zuständigen `OperationHandler`. |
| WorkManagement | Portfolio und AgentCatalog | Prüft Projektzuordnung und erlaubte Rollen bei der Planung. |
| Orchestration | WorkManagement | Eine Ausarbeitung bindet die Aufgabenrevision. Eine Umsetzung hält den freigegebenen Zweig und die Voraussetzungen seiner Aufgaben im Auftrag fest. |
| Orchestration | Auftragsprüfung | Vergleicht vor einem Erfolgsbericht den aktuellen Prüfstand mit der Ausarbeitung des beauftragten Runs. |
| Auftragsprüfung | WorkManagement und Symfony AI Platform | Liest den Arbeitsumfang über den Aufgabenport und wertet die nativen Decisions-Antworten aus. |
| Orchestration | AgentCatalog | Ein manueller Start prüft Agentrolle, Projektfreigabe, T3-Verbindung und Ausführungsziel. |
| AgentCatalog | T3 MCP | Die Verbindung fragt Providerinstanzen und Modelle ab. Falkenwarte speichert die gewählten Referenzen; Providerkonfiguration und Konten bleiben in T3. |
| Orchestration | T3 MCP und OAuth | Die Adapter starten einen neuen T3-Thread, lesen seinen Zustand und gleichen gemeldete Ergebnisse mit der Ausführung ab. |
| Access | Application-Handler | Der ermittelte Akteur und seine technischen Projektfähigkeiten begrenzen jeden Zugriff serverseitig. |
| Extensions | Beitragsempfänger | `PluginAvailability` gibt Beiträge und optionale MCP-Werkzeuge nur bei erfüllten Pluginbedingungen frei. |
| Application-Handler | Shared | Handler lesen und ändern typisierte Datensätze über `Shared\Application\Store`. |
| Shared und DbalStore | Live und Browser | Gespeicherte Änderungen erzeugen UI-Hinweise. `Live::publish()` sendet sie privat über Mercure; der Browser lädt danach die Ressource erneut. |
| Metrics | Portfolio, WorkManagement und Orchestration | Liest Projekte, offene Blattaufgaben und gespeicherte Agentenaufträge für die Übersicht. |

## Übergabe eines Aufgabenbereichs

WorkManagement liefert über den Leseport die ausgewählte Aufgabe, ihre Nachfahren und deren Voraussetzungen. AgentCatalog liefert Rolle, Projektbindung und T3-Ziel. Orchestration prüft den Umfang, speichert den Snapshot und übergibt dem Worker den externen Start. Die gewählte Rolle kann über MCP Analyse, Feedback oder Fortschritt ergänzen. Nur der Eigentümer kann einen weiteren Lauf anfordern.

## Daten- und Integrationsgrenzen

Application-Handler verwenden veröffentlichte Ports. `Store` kapselt den Persistenzzugriff. Die Anwendung benötigt keine eigene Repositoryklasse für jede Ressource.

Ein Domain- oder Action-Ereignis beschreibt eine gespeicherte lokale Änderung. Ein UI-Hinweis fordert den Client zum Neuladen einer Ressource auf. Ein Hintergrundauftrag führt nur die zugehörige technische Arbeit aus.

T3 führt die Agentenaufträge aus. Falkenwarte verwaltet Aufgaben, Planfreigaben, Bildprüfungen, Projektbindungen, Rollen, manuelle Läufe, Berichte und Beobachtungen. Der Eigentümer kontrolliert den Start und die fachliche Abnahme.

Die öffentlichen JSON- und MCP-Formen stehen in [OpenAPI](../../contracts/openapi.yaml) und [MCP-Werkzeugen](../../contracts/mcp-tools.json).
