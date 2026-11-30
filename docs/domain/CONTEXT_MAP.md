# Context Map

Die Context Map zeigt die aktuell genutzten Schnittstellen zwischen den Fachmodulen.

## Gerichtete Beziehungen

| Von | Nach | Vertrag und Wirkung |
|---|---|---|
| HTTP- oder MCP-Einstieg | `Presentation\Gateway` | Beide Einstiege leiten Aufrufe an denselben Gateway. Er prüft Vertrag, Akteur, Berechtigungen, Idempotenz und Versionsbedingungen und wählt den zuständigen `OperationHandler`. |
| WorkManagement | Portfolio | Projektgebundene Themen und Tickets prüfen die Projektzugehörigkeit; Ticketänderungen prüfen zusätzlich Statuswerte und Abschlussregeln. Themen dürfen vorerst ohne Projekt bestehen. |
| Orchestration | WorkManagement | Ein Themenlauf bindet den Themenstand und bei einem Meilenstein-/Taskauftrag den aktuellen freigegebenen Knoten. Der Agent liest und aktualisiert nur den übergebenen Themenumfang. |
| Orchestration | AgentCatalog | Ein manueller Start prüft Agentrolle, Projektfreigabe, T3-Verbindung und Ausführungsziel. |
| AgentCatalog | T3 MCP | Die Verbindung fragt Providerinstanzen und Modelle ab. Falkenwarte speichert die gewählten Referenzen; Providerkonfiguration und Konten bleiben in T3. |
| Orchestration | T3 MCP und OAuth | Die Adapter starten einen neuen T3-Thread, lesen seinen Zustand und gleichen gemeldete Ergebnisse mit der Ausführung ab. |
| Access | Application-Handler | Der ermittelte Akteur und seine technischen Projektfähigkeiten begrenzen jeden Zugriff serverseitig. |
| Extensions | Beitragsempfänger | `PluginAvailability` gibt Beiträge und optionale MCP-Werkzeuge nur bei erfüllten Pluginbedingungen frei. |
| Application-Handler | Shared | Handler lesen und ändern typisierte Datensätze über `Shared\Application\Store`. |
| Shared und DbalStore | Live und Browser | Gespeicherte Änderungen erzeugen UI-Hinweise. `Live::publish()` sendet sie privat über Mercure; der Browser lädt danach die Ressource erneut. |
| Metrics | Portfolio, WorkManagement und Orchestration | `MetricsHandler` bildet die Statistikübersicht aus zugänglichen Projekten, offenen Tickets und gespeicherten Runs. Die Arbeitsübersicht für Themen nutzt den paginierten WorkManagement-Vertrag. |

## Themen ausarbeiten und Planpunkte übergeben

Der Eigentümer oder ein berechtigter technischer Principal erfasst ein Thema. Eine Erfassung ohne Projekt legt ein Inbox-Thema an; ein Principal mit ausschließlich `topics.capture` kann es danach weder auflisten noch lesen. `topics.read` und `topics.write` bleiben an die Projektfreigaben des Principals gebunden.

Der Eigentümer kann eine Themenausarbeitung starten, ohne vorher einen Plan freizugeben. Der Lauf erhält den aktuellen Arbeitsauftrag, die Abschnitte und Anweisungen der Themenart sowie die für diesen Durchgang gewählten Rückmeldungen. Der Agent recherchiert im erlaubten Umfang und kann Analyseabschnitte, Rückmeldungen und einen Planvorschlag ergänzen.

Ein Lauf für einen Meilenstein oder Task ist nur möglich, wenn dieser Plan-Knoten für seinen aktuellen Inhaltsstand freigegeben ist. Beim Start werden Knoten, Thema, Ausführungsanweisung und Revision an den Run gebunden. Der Agent erhält keinen allgemeinen Auftrag, andere Planpunkte freizugeben oder weitere Runs zu starten.

Der Eigentümer prüft Bericht, Änderungen und Bildfassungen. Er entscheidet anschließend, ob er Feedback ergänzt, den Plan anpasst, einen Plan-Knoten freigibt oder einen weiteren Agentenlauf startet.

## Ablauf eines manuellen Ticketstarts

Der Eigentümer wählt im Ticket eine freigegebene Agentrolle und fordert den Start ausdrücklich an. HTTP und MCP für Agenten besitzen keine Operation, mit der ein Agent selbst einen Run starten kann.

Der Gateway prüft die Eigentümersitzung, CSRF-Schutz, Projektbindung, Agentrolle, T3-Verbindung, Aufgabenrevision und Idempotenzschlüssel. `RunHandler` legt den Run und seinen Snapshot an und stellt den Startauftrag zu.

Der Hintergrundworker startet den ausgewählten Agenten in T3 und beobachtet den Threadzustand. Der Agent liest über Falkenwarte MCP den Aufgaben- und Übergabekontext und meldet Bericht sowie tatsächliche Nachweise zurück.

Der Eigentümer prüft den Bericht und bestätigt bei Bedarf die Erfolgskriterien. Der Lauf schließt das Ticket nicht ab.

## Daten- und Integrationsgrenzen

Application-Handler verwenden veröffentlichte Ports. `Store` kapselt den Persistenzzugriff. Die Anwendung benötigt keine eigene Repositoryklasse für jede Ressource.

Ein Domain- oder Action-Ereignis beschreibt eine gespeicherte lokale Änderung. Ein UI-Hinweis fordert den Client zum Neuladen einer Ressource auf. Ein Hintergrundauftrag führt nur die zugehörige technische Arbeit aus.

T3 führt die Agentenaufträge aus. Falkenwarte verwaltet Themen, Planfreigaben, Bildprüfungen, Projektbindungen, Rollen, manuelle Läufe, Berichte und Beobachtungen. Der Eigentümer kontrolliert den Start und die fachliche Abnahme.

Die öffentlichen JSON- und MCP-Formen stehen in [OpenAPI](../../contracts/openapi.yaml) und [MCP-Werkzeugen](../../contracts/mcp-tools.json).
