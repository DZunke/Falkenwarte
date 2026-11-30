# Architektur und Einstieg in den Code

Falkenwarte ist ein modularer Symfony-Monolith. Die Fachmodule laufen in einer Symfony-Anwendung und verwenden SQLite über Doctrine DBAL. Zur Installation gehören das React-Frontend, FrankenPHP und Hintergrunddienste. T3 führt externe Agentenaufträge aus. [Fachmodule](../src/) · [Context Map](domain/CONTEXT_MAP.md)

## Vom Thema zum Agentenauftrag

1. Eine Person oder ein technischer Principal erfasst mit `topics_capture` einen Arbeitsauftrag. Ein Thema kann zunächst ohne Projekt gespeichert werden; ungebundene Themen bleiben im persönlichen Eingang und sind für technische Principals nicht lesbar.
2. Der Eigentümer kann eine Themenart mit Abschnitten und Analyseanweisungen konfigurieren. Ein manuell gestarteter Themenlauf erhält Arbeitsauftrag, Projektkontext, konfigurierte Analyse, gewählte Rückmeldungen und seinen Umfang. [Themen-Handler](../src/WorkManagement/Application/TopicHandler.php) · [Themenarten-Handler](../src/WorkManagement/Application/TopicTypesHandler.php)
3. Der Agent liest und aktualisiert das Thema über die Topic-Operationen desselben Gateway. Er kann Analyseabschnitte, Rückmeldungen und Planvorschläge ergänzen. Themenausarbeitung startet keine Umsetzung automatisch.
4. Der Eigentümer prüft den Plan und gibt einen Task oder Meilenstein frei. Die Freigabe bindet die aktuelle Inhaltsversion; eine Meilensteinfreigabe umfasst dessen direkte Tasks. Nur der Eigentümer kann freigeben.
5. Der Eigentümer startet einen freigegebenen Planpunkt mit einer Agentrolle und einer Durchgangsanweisung. Orchestration bindet Themenrevision, Umfang und ausgewählte Rolle an den Run und stellt den T3-Start als dauerhaften Hintergrundauftrag zu.
6. Der Agent arbeitet im T3-Projekt und meldet Ergebnis, Fortschritt, Rückmeldungen und bei Bedarf Bilder über Falkenwarte MCP. Falkenwarte speichert die Agentenmeldung getrennt von T3-Statusbeobachtungen und Bildprüfungen.
7. Der Eigentümer prüft Ergebnis und Bildfassungen, ergänzt bei Bedarf Feedback oder Planpunkte und entscheidet, wann das gesamte Thema erledigt ist. [Themenablauf](user/THEMEN.md) · [Themenlebenszyklus](domain/LIFECYCLES.md)

## Vom Ticket zum Agentenauftrag

1. Das Frontend erstellt ein Ticket über `tasks_create`. Der gleiche Vorgang steht einem technischen Agenten über MCP zur Verfügung. Beide Wege führen durch dasselbe Gateway und denselben WorkManagement-Handler. [OpenAPI-Vertrag](../contracts/openapi.yaml) · [Ticket-Handler](../src/WorkManagement/Application/WorkHandler.php)
2. Der Handler vergibt die Ticketkennung und verwendet den Projektstandardstatus. Eine technische Anlage über MCP erzeugt ein gewöhnliches Ticket ohne Einordnungs- oder Klassifikationslauf.
3. Für einen Agentenauftrag wählt der Eigentümer die Agentrolle im Ticket und klickt ausdrücklich auf **Auftrag starten**. Die Startoperation ist auf die Eigentümersitzung beschränkt. Ein Agent kann die Ticket- und Übergabewerkzeuge lesen und seinen Bericht melden, aber keinen Auftrag selbst starten.
4. Orchestration prüft Rolle, Projektfreigabe, T3-Verbindung und aktuellen Ticketstand. Es speichert einen Run und stellt den T3-Start als dauerhaften Hintergrundauftrag zu. [Run-Handler](../src/Orchestration/Application/RunHandler.php) · [Gateway](../src/Presentation/Gateway.php)
5. Der Agent bearbeitet die Aufgabe in T3 und meldet Ergebnis, Nachweise und offene Fragen über Falkenwarte MCP. Falkenwarte speichert diese Meldung getrennt von seinen T3-Statusbeobachtungen.
6. Der Eigentümer prüft Ergebnis und Kriterien. Erst eine ausdrückliche Änderung des Ticketstatus schließt die Aufgabe ab.

## Wo eine Änderung hingehört

| Änderung | Einstieg in die Umsetzung |
|---|---|
| Fachregel, etwa die Voraussetzungen für einen Ticketabschluss | Der Application-Handler lädt den Zustand und wendet die Policy an. [Abschlussregel](../src/WorkManagement/Domain/TaskCompletionPolicy.php) |
| Zusammenarbeit zwischen zwei Kontexten | Der aufrufende Kontext beschreibt die benötigte Operation über einen Application-Port. [Context Map](domain/CONTEXT_MAP.md) |
| Neuer öffentlicher Schreibzugriff | HTTP- oder MCP-Vertrag und zuständigen Handler gemeinsam ändern. Symfony registriert Implementierungen von `OperationHandler` mit einem Service-Tag. [Container-Konfiguration](../config/services.php) · [Öffentliche Verträge](API.md) |
| Neue Laufzeiteinstellung | Einen sicheren Standardwert in `.env` und die Auflösung im Symfony-Container vorsehen. Der betroffene Service erhält den Wert per Dependency Injection. [Konfiguration und Betrieb](operations/DEPLOYMENT_AND_CONFIGURATION.md) |

## Speichern und Hintergrundarbeit

Der DBAL-Store schreibt bei einer fachlichen Änderung den neuen Zustand und den Journaleintrag in einer Transaktion. Revisionen halten Ticketänderungen nachvollziehbar fest. Eine Action verbindet den API-Aufruf mit der lokalen Verarbeitung. [DBAL-Store](../src/Shared/Infrastructure/DbalStore.php) · [Ereignisse und Objektgeschichte](domain/EVENTS.md)

Symfony Messenger übernimmt anstehende Hintergrundaufträge. Der Consumer markiert die Verarbeitung in der Inbox. Wenn T3 einen Auftrag angenommen hat, aber seine Antwort verloren ging, gleichen Idempotenzschlüssel und gespeicherte Startidentität den Ausgang mit T3 ab. [Consumer](../src/Shared/Infrastructure/Consumer.php) · [T3-Anbindung](T3_INTEGRATION.md)

## Eine Regel prüfen

Eine Änderung am Ticketabschluss betrifft die Fachregel, den vom Client beobachtbaren Übergang und die Anleitung für Menschen, die das Ticket bearbeiten. Das Fachmodell beschreibt die Bedingung im [Lebenszyklus](domain/LIFECYCLES.md). Browser- und Funktionstests prüfen sie an der gestarteten Anwendung. [Tests und QA](TESTING.md) · [Architekturentscheidungen](DECISIONS.md)
