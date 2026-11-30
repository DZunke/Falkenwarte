# Fachmodule und Verantwortung

Falkenwarte ist ein modularer Symfony-Monolith. Die Fachmodule laufen in einer Anwendung und nutzen SQLite über Doctrine DBAL. Application-Handler koordinieren Fachregeln und Infrastrukturports.

## Module und Datenverantwortung

| Modul | Verantwortung | Relevante Umsetzung |
|---|---|---|
| Portfolio | Projekte, Projektschlüssel und projektbezogene Einstellungen. | `src/Portfolio/Application/PortfolioHandler.php` |
| WorkManagement | Aufgaben, Boards, Status, Kriterien, Nachweise und registrierte Links. | `src/WorkManagement/Application/WorkHandler.php`, `TaskCompletionPolicy.php` |
| AgentCatalog | T3-Verbindungen, Providerlisten, Projektbindungen und Agentrollen mit Projektrechten. | `src/AgentCatalog/Application/AgentCatalogHandler.php`, `AgentCatalogReader.php` |
| Orchestration | Manuell gestartete T3-Läufe, Versuche, Statusbeobachtungen, Ergebnisberichte und Übergabekontext. | `src/Orchestration/Application/RunHandler.php`, `src/Orchestration/Infrastructure/` |
| Access | Eigentümersitzung, technische Principals, Berechtigungen und gespeicherte Geheimnisreferenzen. | `src/Access/` |
| Extensions | Optionale Pluginmanifeste, Beiträge und deren Aktivierungszustände. | `src/Extensions/Application/PluginHandler.php` |
| Metrics | Übersicht zu Projekten, offenen Tickets und Agentenläufen. | `src/Metrics/Application/MetricsHandler.php` |
| Operations | Ereignisjournal, Exporte, Sicherungen und Wiederherstellung. | `src/Operations/` |

`src/Shared/` enthält gemeinsam genutzte Ports und Werte wie `Actor`, `Clock`, `OperationHandler` und `Store`. `src/Shared/Infrastructure/DbalStore.php` implementiert Speicherung, Revisionen und Ereignisablage.

`src/Presentation/` stellt OpenAPI-Verträge, HTTP- und MCP-Einstiege sowie den gemeinsamen `Gateway` bereit. `src/Live/` liefert Ressourcenhinweise über Mercure aus.

## Fachliche Regeln

| Bereich | Regel und Zuständigkeit |
|---|---|
| Projekt | `PortfolioHandler` legt ein Projekt und seine Statuswerte an. Eine T3-Projektbindung verknüpft es mit einem vorhandenen Projekt in T3. |
| Board und Status | Boardspalten zeigen die Status eines Projekts. Der Besitzer verschiebt Tickets selbst. `BoardWipPolicy` prüft optionale WIP-Grenzen. |
| Ticketabschluss | Ein Ticket wechselt nach `done`, wenn die Projektregel für den Abschluss erfüllt ist. Ein erfolgreicher Run verschiebt es nicht automatisch. |
| Kriterien und Nachweise | Agents können Berichte und Nachweise melden. Nur der Eigentümer bestätigt oder lehnt einen Nachweis ab. |
| Agentrolle | Die Rolle bestimmt, welche T3-Verbindung, Providerinstanz, Modell und Projekte für einen manuellen Start verfügbar sind. |
| Run | Der Eigentümer wählt eine freigegebene Agentrolle und löst den Run ausdrücklich am Ticket aus. Snapshot, Versuch, T3-Beobachtung und Ergebnisbericht bilden den Lauf ab. |
| Übergabe | Ein neu gestarteter Run erhält Ticket, Kriterien, registrierte Links und auf Wunsch den Bericht eines vorherigen Runs als Kontext. |
| Technischer Zugang | Ein technischer Principal erhält projektbezogene Berechtigungen. Agentenberichte ersetzen nicht die Eigentümerprüfung. |
| Plugin | Ein Beitrag ist nur verfügbar, wenn das Plugin aktiviert ist und seine Abhängigkeiten erfüllt sind. |

## Gemeinsamer Änderungsweg

HTTP- und MCP-Aufrufe verwenden denselben `Presentation\Gateway` und dieselben `OperationHandler`. Der Gateway prüft Vertrag, Akteur, Berechtigung, Version und Idempotenz, bevor ein Handler die Änderung ausführt.

`Store::atomic()` verbindet Datensatzänderung, Version, unterstützte Revision, Journalereignis und Action in einer DBAL-Transaktion. Hintergrundaufträge werden für Laufstart und externe Beobachtung verwendet. Ein Agentenlauf beginnt nur durch eine autorisierte Aktion des Eigentümers.

Infrastrukturadapter führen externe HTTP-, MCP-, OAuth- und Mercure-Aufrufe aus. Ein Handler hält während eines externen Aufrufs keine lange SQLite-Schreibtransaktion offen.
