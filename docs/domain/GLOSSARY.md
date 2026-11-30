# Gemeinsame Sprache

| Begriff | Bedeutung im aktuellen System |
|---|---|
| Projekt | Fachlicher Arbeitskontext für Themen und Tickets, mit Statuswerten, optionalem Board und optionaler T3-Projektbindung. |
| Thema | Menschlich verantworteter Arbeitsauftrag, der ohne Projekt beginnen und später einem Projekt zugeordnet werden kann. Enthält Ausarbeitung, Feedback, Plan, Agentenläufe und Arbeitsergebnisse. |
| Themenart | Konfigurierbare Vorlage für eine Ausarbeitung mit Anweisungen und Abschnitten, etwa für ein Feature, einen Bug oder UX/UI. |
| Analyseabschnitt | Separater Arbeitsstand zu einem Abschnitt der Themenart. Seine Überarbeitung verändert keine Freigabe eines Plan-Knotens. |
| Themenausarbeitung | Manuell gestartete Recherche zu einem Thema. Sie kann Analyseabschnitte, Feedbackantworten und einen Planvorschlag ergänzen, startet aber keine Umsetzung automatisch. |
| Themenplan | Struktur eines Themas aus Meilensteinen und Tasks. Planpunkte benötigen eine aktuelle Eigentümerfreigabe, bevor sie als Arbeitsauftrag starten. Ein Task kann direkt zum Thema gehören oder als Kind eines Meilensteins angelegt werden. |
| Meilenstein | Bündel freigebbarer Arbeitsschritte innerhalb eines Themenplans. Er enthält direkte Tasks und kann als Ganzes an eine Agentrolle übergeben werden. |
| Plan-Task | Einzelner Arbeitsschritt eines Themas. Er kann direkt zum Thema gehören oder einem Meilenstein untergeordnet sein und unabhängig freigegeben und übergeben werden. |
| Planfreigabe | Eigentümerentscheidung für den aktuellen Inhaltsstand eines Meilensteins oder Tasks. Eine Inhalts- oder Elternbeziehungsänderung macht die Freigabe dieses Elements ungültig. |
| Themenfeedback | Menschliche Rückmeldung zu einem Thema oder einem bestimmten Plan-Element. Rückmelderunden und Antworten bleiben auf dieses Element bezogen. |
| Themenbild | Unveränderliche PNG-, JPEG-, WebP- oder GIF-Fassung am Thema oder Planpunkt. Der Eigentümer prüft jede Fassung einzeln; SVG wird nicht akzeptiert. |
| Ticket | Zentrale Arbeitseinheit mit Beschreibung, Status, Erfolgskriterien und optionalen Projektfeldern. |
| Status | Vom Eigentümer gepflegter Arbeitsstand eines Tickets. Ein erfolgreicher Agentenlauf setzt den Ticketstatus nicht selbst. |
| Board | Gespeicherte Ansicht, die Tickets anhand ihrer Status in Spalten gruppiert. |
| Agentrolle | Konfiguration, die festlegt, welcher T3-Agent in welchen Projekten und mit welchem Ausführungsziel gestartet werden darf. |
| T3-Providerinstanz | In T3 eingerichteter Provider mit eindeutigem Slug. Falkenwarte wählt die Instanz und das Modell für einen Lauf; die übrige Providerkonfiguration bleibt in T3. |
| T3-Projektbindung | Zuordnung eines Falkenwarte-Projekts zu einer Verbindung und einem vorhandenen Projekt in T3. |
| MCP-Token | Technischer Zugang, mit dem ein Agent die ausdrücklich freigegebenen Falkenwarte-Werkzeuge für ein Projekt verwenden kann. |
| Run | Ein vom Eigentümer manuell gestarteter Agentenauftrag mit festgehaltenem Themen- oder Ticketstand, Ausführungsziel, T3-Versuch, Statusbeobachtungen und Ergebnisbericht. |
| Versuch | Eine konkrete Startidentität innerhalb eines Runs. Die Wiederholung derselben Anfrage mit demselben Idempotenzschlüssel erzeugt keinen neuen Auftrag. |
| Übergabekontext | Arbeitsauftrag, freigegebener Themen-Planpunkt oder Ticketstand sowie gewählte Hinweise, die ein Agent zu seinem Auftrag erhält. |
| Beobachtung | Vom T3-Adapter gespeicherte Information über den externen Zustand eines Agententhreads. Sie ist von einer Agentenmeldung getrennt. |
| Agentenmeldung | Vom technischen Akteur gemeldetes Ergebnis samt offenen Fragen und Prüfnachweisen. Sie bestätigt nicht selbst die fachliche Richtigkeit. |
| Nachweis | An ein Erfolgskriterium gebundene Meldung oder Referenz. Nur der Eigentümer kann sie fachlich bestätigen oder ablehnen. |
| Technischer Principal | Über Bearer-Token authentifizierter Akteur mit festgelegten Projekt- und Werkzeugberechtigungen. Er handelt nicht als Eigentümer. |
| Action | Nachverfolgbarer HTTP- oder MCP-Aufruf mit Akteur und lokalem Verarbeitungsstatus. Eine Action zum Start eines Runs unterscheidet sich von dessen späterem Abschluss. |
| Domain-Ereignis | Journalumschlag über eine tatsächlich gespeicherte lokale Datenänderung. Falkenwarte ist kein vollständiges Event-Sourcing-System. |
| UI-Änderungshinweis | Hinweis, dass der Browser eine Ressource erneut laden soll. Er ersetzt nicht die autoritative API-Antwort. |
| Pluginbeitrag | Optionales Werkzeug oder UI-Stück, das ein installiertes und aktiviertes Plugin bereitstellt. |
