# Gemeinsame Sprache

| Begriff | Bedeutung im aktuellen System |
|---|---|
| Projekt | Fachlicher Bereich mit Tickets, Statuswerten, Boards und optionaler T3-Projektbindung. |
| Ticket | Zentrale Arbeitseinheit mit Beschreibung, Status, Erfolgskriterien und optionalen Projektfeldern. |
| Status | Vom Eigentümer gepflegter Arbeitsstand eines Tickets. Ein erfolgreicher Agentenlauf setzt den Ticketstatus nicht selbst. |
| Board | Gespeicherte Ansicht, die Tickets anhand ihrer Status in Spalten gruppiert. |
| Agentrolle | Konfiguration, die festlegt, welcher T3-Agent in welchen Projekten und mit welchem Ausführungsziel gestartet werden darf. |
| T3-Providerinstanz | In T3 eingerichteter Provider mit eindeutigem Slug. Falkenwarte wählt die Instanz und das Modell für einen Lauf; die übrige Providerkonfiguration bleibt in T3. |
| T3-Projektbindung | Zuordnung eines Falkenwarte-Projekts zu einer Verbindung und einem vorhandenen Projekt in T3. |
| MCP-Token | Technischer Zugang, mit dem ein Agent die ausdrücklich freigegebenen Falkenwarte-Werkzeuge für ein Projekt verwenden kann. |
| Run | Ein vom Eigentümer manuell gestarteter Agentenauftrag mit festgehaltenem Ticketstand, Ausführungsziel, T3-Versuch, Statusbeobachtungen und Ergebnisbericht. |
| Versuch | Eine konkrete Startidentität innerhalb eines Runs. Die Wiederholung derselben Anfrage mit demselben Idempotenzschlüssel erzeugt keinen neuen Auftrag. |
| Übergabekontext | Ticketstand, Kriterien, registrierte Links und bei Bedarf der benannte Quellbericht, die ein Agent zu seinem Auftrag erhält. |
| Beobachtung | Vom T3-Adapter gespeicherte Information über den externen Zustand eines Agententhreads. Sie ist von einer Agentenmeldung getrennt. |
| Agentenmeldung | Vom technischen Akteur gemeldetes Ergebnis samt offenen Fragen und Prüfnachweisen. Sie bestätigt nicht selbst die fachliche Richtigkeit. |
| Nachweis | An ein Erfolgskriterium gebundene Meldung oder Referenz. Nur der Eigentümer kann sie fachlich bestätigen oder ablehnen. |
| Technischer Principal | Über Bearer-Token authentifizierter Akteur mit festgelegten Projekt- und Werkzeugberechtigungen. Er handelt nicht als Eigentümer. |
| Action | Nachverfolgbarer HTTP- oder MCP-Aufruf mit Akteur und lokalem Verarbeitungsstatus. Eine Action zum Start eines Runs unterscheidet sich von dessen späterem Abschluss. |
| Domain-Ereignis | Journalumschlag über eine tatsächlich gespeicherte lokale Datenänderung. Falkenwarte ist kein vollständiges Event-Sourcing-System. |
| UI-Änderungshinweis | Hinweis, dass der Browser eine Ressource erneut laden soll. Er ersetzt nicht die autoritative API-Antwort. |
| Pluginbeitrag | Optionales Werkzeug oder UI-Stück, das ein installiertes und aktiviertes Plugin bereitstellt. |
