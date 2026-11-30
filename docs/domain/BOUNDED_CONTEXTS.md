# Fachmodule und Verantwortung

Falkenwarte ist ein modularer Symfony-Monolith. Die Fachmodule laufen in einer Anwendung und nutzen SQLite über Doctrine DBAL. Application-Handler koordinieren Fachregeln und Infrastrukturports.

## Module und Datenverantwortung

| Modul | Verantwortung | Relevante Umsetzung |
|---|---|---|
| Portfolio | Projekte, Projektschlüssel und projektbezogene Einstellungen. Themen können ohne Projekt beginnen und später an ein vorhandenes Projekt gebunden werden. | `src/Portfolio/Application/PortfolioHandler.php` |
| WorkManagement | Themen und Themenarten, Analyseabschnitte, Plan-Meilensteine und Tasks, Rückmeldungen, Bilder sowie bestehende Tickets, Boards, Status, Kriterien, Nachweise und Links. | `src/WorkManagement/Application/TopicHandler.php`, `TopicTypesHandler.php`, `TopicArtifactHandler.php`, `WorkHandler.php` |
| AgentCatalog | T3-Verbindungen, Providerlisten, Projektbindungen und Agentrollen mit Projektrechten. | `src/AgentCatalog/Application/AgentCatalogHandler.php`, `AgentCatalogReader.php` |
| Orchestration | Manuell gestartete T3-Läufe für Themen oder Tickets, Versuche, Statusbeobachtungen, Ergebnisberichte und den jeweiligen Übergabekontext. | `src/Orchestration/Application/RunHandler.php`, `src/Orchestration/Infrastructure/` |
| Access | Eigentümersitzung, technische Principals, Berechtigungen und gespeicherte Geheimnisreferenzen. | `src/Access/` |
| Extensions | Optionale Pluginmanifeste, Beiträge und deren Aktivierungszustände. | `src/Extensions/Application/PluginHandler.php` |
| Metrics | Übersicht zu Projekten, offenen Tickets und Agentenläufen. Die Themenübersicht liegt im WorkManagement und wird über dessen Listenvertrag gefiltert. | `src/Metrics/Application/MetricsHandler.php` |
| Operations | Ereignisjournal, Exporte, Sicherungen und Wiederherstellung. | `src/Operations/` |

`src/Shared/` enthält gemeinsam genutzte Ports und Werte wie `Actor`, `Clock`, `OperationHandler` und `Store`. `src/Shared/Infrastructure/DbalStore.php` implementiert Speicherung, Revisionen und Ereignisablage.

`src/Presentation/` stellt OpenAPI-Verträge, HTTP- und MCP-Einstiege sowie den gemeinsamen `Gateway` bereit. `src/Live/` liefert Ressourcenhinweise über Mercure aus.

## Fachliche Regeln

| Bereich | Regel und Zuständigkeit |
|---|---|
| Projekt | `PortfolioHandler` legt ein Projekt und seine Statuswerte an. Eine T3-Projektbindung verknüpft es mit einem vorhandenen Projekt in T3. Ein Thema darf zunächst ohne Projekt gespeichert werden. |
| Thema und Ausarbeitung | `WorkManagement` speichert den Arbeitsauftrag, Typ, Ausarbeitungsabschnitte, Rückmeldungen, Plan und Bildfassungen. Der Eigentümer kann auf Gesamt-Themen, Meilenstein- oder Task-Ebene einen Agentenlauf manuell anfordern. |
| Themenart | Der Eigentümer konfiguriert die erwarteten Analyseabschnitte und Anweisungen. Abschnitte halten einen separaten Recherche- und Entwurfsstand; sie sind keine freigegebenen Plan-Knoten. |
| Themenplan | Ein Plan besteht aus Tasks auf Themenebene sowie Meilensteinen mit jeweils direkten Tasks. Nur der Eigentümer erteilt die auf einen konkreten Knotenstand bezogene Freigabe. |
| Bildfassung | Agenten können PNG-, JPEG-, WebP- oder GIF-Bilder bis 4 MiB an ein Thema oder einen Planpunkt hängen. Abruf und Prüfung sind an die Zugriffsrechte des Themas gebunden; der Eigentümer entscheidet über jede Fassung. |
| Export und Sicherung | Ein Projektexport enthält Themen und Pläne. Mit aktivierter Option enthält er zusätzlich Bildmetadaten, nicht aber Bildbytes. Das vollständige Anwendungsbackup enthält die verschlüsselten Bilddaten in der SQLite-Datenbank. |
| Board und Status | Boardspalten zeigen die Status eines Projekts. Der Besitzer verschiebt Tickets selbst. `BoardWipPolicy` prüft optionale WIP-Grenzen. |
| Ticketabschluss | Ein Ticket wechselt nach `done`, wenn die Projektregel für den Abschluss erfüllt ist. Ein erfolgreicher Run verschiebt es nicht automatisch. |
| Kriterien und Nachweise | Agents können Berichte und Nachweise melden. Nur der Eigentümer bestätigt oder lehnt einen Nachweis ab. |
| Agentrolle | Die Rolle bestimmt, welche T3-Verbindung, Providerinstanz, Modell und Projekte für einen manuellen Start verfügbar sind. |
| Run | Der Eigentümer wählt eine freigegebene Agentrolle und löst den Run ausdrücklich an einem Thema oder Ticket aus. Snapshot, Versuch, T3-Beobachtung und Ergebnisbericht bilden den Lauf ab. |
| Übergabe | Ein Themenlauf erhält Arbeitsauftrag, Abschnittsanweisungen, gewählte Rückmeldungen und den angesprochenen Plan-Knoten; ein Ticketlauf erhält Ticket, Kriterien und registrierte Links. |
| Technischer Zugang | Technische Principals können `topics.capture`, `topics.read` und `topics.write` unabhängig erhalten. Die reine Erfassungsberechtigung darf ein ungebundenes Thema anlegen, öffnet aber weder die Inbox-Liste noch den Lesezugriff auf dieses Thema. Projektrechte begrenzen Lesen und Bearbeiten weiterhin. |
| Rückmeldung und Freigabe | Agenten können Rückmeldungen beantworten und Planvorschläge ändern. Freigaben für Plan-Knoten und Bildfassungen bleiben Eigentümerhandlungen. |
| Plugin | Ein Beitrag ist nur verfügbar, wenn das Plugin aktiviert ist und seine Abhängigkeiten erfüllt sind. |

## Gemeinsamer Änderungsweg

HTTP- und MCP-Aufrufe verwenden denselben `Presentation\Gateway` und dieselben `OperationHandler`. Der Gateway prüft Vertrag, Akteur, Berechtigung, Version und Idempotenz, bevor ein Handler die Änderung ausführt.

`Store::atomic()` verbindet Datensatzänderung, Version, unterstützte Revision, Journalereignis und Action in einer DBAL-Transaktion. Hintergrundaufträge werden für Laufstart und externe Beobachtung verwendet. Ein Agentenlauf beginnt nur durch eine autorisierte Aktion des Eigentümers.

Infrastrukturadapter führen externe HTTP-, MCP-, OAuth- und Mercure-Aufrufe aus. Ein Handler hält während eines externen Aufrufs keine lange SQLite-Schreibtransaktion offen.
