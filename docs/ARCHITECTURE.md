# Architektur und Einstieg in den Code

Falkenwarte ist eine Symfony-Anwendung mit React-Oberfläche, DBAL und SQLite. Der Aufgabenbaum gehört zu WorkManagement. AgentCatalog verwaltet T3-Ziele, Orchestration die ausdrücklich gestarteten Aufträge. [Fachmodule](../src/) · [Kontextgrenzen](domain/BOUNDED_CONTEXTS.md)

## Eine Aufgabe ändern

HTTP und MCP führen über den Gateway zur gleichen Application-Operation. Der Gateway prüft Principal, Projektzugriff, Idempotenz und erwartete Version. Jede Aufgabe hat eine eigene ID. Die Hierarchie entsteht über die Eltern-ID, die Ausführungsreihenfolge über Voraussetzungen. Beim Speichern prüft der Aufgabenbaum die gemeinsamen Start- und Abschlussregeln beider Beziehungen. [Gateway](../src/Presentation/Gateway.php) · [Aufgabenmodell](../src/WorkManagement/Domain/TaskTree.php) · [Öffentliche Verträge](API.md)

## Zum Agentenauftrag

Ein Eigentümerstart bindet Projekt, ausgewählte Aufgabe, Rolle und Anweisung an den Run. Orchestration liest den Aufgabenstand über einen Application-Port. Der Worker prüft die Startbedingungen vor dem ersten externen Aufruf. Bei einer verlorenen Antwort verwendet er denselben gespeicherten Auftrag und Idempotenzschlüssel. [RunHandler](../src/Orchestration/Application/RunHandler.php) · [T3-Anbindung](T3_INTEGRATION.md)

## Speichern und veröffentlichen

Fachänderung, Revision und Ereignis werden in derselben lokalen Transaktion gespeichert. Der Worker verarbeitet dauerhaft angenommene Aufträge. Mercure benachrichtigt berechtigte Clients über Änderungen. Das Frontend lädt den neuen Fachstand aus der API. [Store](../src/Shared/Infrastructure/DbalStore.php) · [Ereignisse](domain/EVENTS.md) · [Live-Aktualisierung](LIVE_SERVICES.md)

## An einer Regel arbeiten

Ändere Fachregel, öffentliche Schemas und die betreffenden Bedienhandlungen gemeinsam. Symfony registriert die Handler über den Servicecontainer. Änderungen an der Aufgabenansicht werden über die öffentliche API und den Browser geprüft. [Container-Konfiguration](../config/services.php) · [Tests und QA](TESTING.md)
