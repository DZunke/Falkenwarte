# Fachmodule und Verantwortung

Falkenwarte ist ein modularer Symfony-Monolith. Die Fachmodule laufen in einer Anwendung und nutzen SQLite über Doctrine DBAL. Application-Handler koordinieren Fachregeln und Infrastrukturports.

## Module und Datenverantwortung

| Modul | Verantwortung | Relevante Umsetzung |
|---|---|---|
| Portfolio | Projekte, Projektschlüssel und projektbezogene Einstellungen. Eine Aufgabe kann im persönlichen Eingang beginnen und später mit ihren Unteraufgaben in ein Projekt ziehen. | `src/Portfolio/Application/PortfolioHandler.php` |
| WorkManagement | Aufgaben, Voraussetzungen, Quellen, Feedback, Bildfassungen und Freigaben. | `src/WorkManagement/Domain/TaskTree.php`, `src/WorkManagement/Application/TopicHandler.php` |
| AgentCatalog | T3-Verbindungen, Providerlisten, Projektbindungen und Agentrollen mit Projektrechten. | `src/AgentCatalog/Application/AgentCatalogHandler.php`, `AgentCatalogReader.php` |
| Classification | Prüft eine eingereichte Ausarbeitung gegen den ursprünglichen Auftrag und verwaltet Rückfragen und Antworten. | `src/Classification/` |
| Orchestration | Manuell gestartete T3-Läufe für Aufgaben, Versuche, Statusbeobachtungen, Ergebnisberichte und den jeweiligen Übergabekontext. | `src/Orchestration/Application/RunHandler.php`, `src/Orchestration/Infrastructure/` |
| Access | Eigentümersitzung, technische Principals, Berechtigungen und gespeicherte Geheimnisreferenzen. | `src/Access/` |
| Extensions | Optionale Pluginmanifeste, Beiträge und deren Aktivierungszustände. | `src/Extensions/Application/PluginHandler.php` |
| Metrics | Übersicht zu Projekten, offenen Blattaufgaben und Agentenläufen. Die Aufgabenübersicht liegt im WorkManagement und wird über dessen Listenvertrag gefiltert. | `src/Metrics/Application/MetricsHandler.php` |
| Operations | Ereignisjournal, Exporte, Sicherungen und Wiederherstellung. | `src/Operations/` |

`src/Shared/` enthält gemeinsam genutzte Ports und Werte wie `Actor`, `Clock`, `OperationHandler` und `Store`. `src/Shared/Infrastructure/DbalStore.php` implementiert Speicherung, Revisionen und Ereignisablage.

`src/Presentation/` stellt OpenAPI-Verträge, HTTP- und MCP-Einstiege sowie den gemeinsamen `Gateway` bereit. `src/Live/` liefert Ressourcenhinweise über Mercure aus.

## Fachliche Regeln

WorkManagement verwaltet Aufgaben, ihren Elternpunkt und ihre Voraussetzungen. Eine Aufgabe kann auf jeder Ebene einen Arbeitsauftrag, Rechercheabschnitte, Quellen und Bilder enthalten. Der Eigentümer gibt Arbeitsumfang und Bildfassungen frei. Der Aufgabenbaum leitet daraus Freigabe und Fortschritt eines Zweigs ab. [Lebenszyklen](LIFECYCLES.md)

AgentCatalog prüft, ob Rolle und Bindung zum Projekt gehören. Orchestration übernimmt einen vom Eigentümer gestarteten Auftrag und vergleicht das T3-Ergebnis mit dem Bericht des beauftragten Versuchs. Ein neuer Run braucht einen eigenen Eigentümerstart.

## Gemeinsamer Änderungsweg

HTTP- und MCP-Aufrufe verwenden denselben `Presentation\Gateway` und dieselben `OperationHandler`. Der Gateway prüft Vertrag, Akteur, Berechtigung, Version und Idempotenz, bevor ein Handler die Änderung ausführt.

`Store::atomic()` verbindet Datensatzänderung, Version, unterstützte Revision, Journalereignis und Action in einer DBAL-Transaktion. Hintergrundaufträge werden für Laufstart und externe Beobachtung verwendet. Ein Agentenlauf beginnt nur durch eine autorisierte Aktion des Eigentümers.

Infrastrukturadapter führen externe HTTP-, MCP-, OAuth- und Mercure-Aufrufe aus. Ein Handler hält während eines externen Aufrufs keine lange SQLite-Schreibtransaktion offen.
