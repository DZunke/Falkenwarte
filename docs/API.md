# HTTP- und MCP-Schnittstellen

Die JSON-HTTP-API und der Falkenwarte-MCP-Server verwenden dieselben Ticket- und Berichtsvorgänge. Die vollständigen Ein- und Ausgaben stehen im [OpenAPI-Vertrag](../contracts/openapi.yaml) und im [MCP-Werkzeugkatalog](../contracts/mcp-tools.json).

## Adressen und Anmeldung

Alle HTTP-Adressen beginnen mit dem Origin der Installation, zum Beispiel `https://localhost:8443`. JSON-Endpunkte liegen unter `/api/v1`, der MCP-Endpunkt unter `/mcp`.

| Zugang | Verwendung |
|---|---|
| Eigentümersitzung | Same-Origin-Session im HttpOnly-Cookie `falkenwarte_session`; Mutationen benötigen zusätzlich den `X-CSRF-Token` aus `GET /api/v1/session`. |
| Technisches Token | `Authorization: Bearer <token>` für HTTP- und MCP-Clients. Der Eigentümer begrenzt das Token bei der Ausgabe auf Projekte, Fähigkeiten und Ablaufdatum. |
| T3-OAuth | Separater Zugang, den Falkenwarte für ausgehende Agentenstarts an T3 verwendet. Er ist kein MCP-Token für den Agenten. |

Falkenwarte prüft Projektzugriff und benötigte Fähigkeit bei jedem Aufruf. IDs in einer Eingabe ersetzen diese Prüfung nicht. MCP `tools/list` zeigt nur Werkzeuge, die für die Fähigkeiten des technischen Principals und aktive Erweiterungen verfügbar sind.

HTTP-Fehler folgen `application/problem+json`. Ein fachlicher MCP-Fehler kommt mit `isError: true` und strukturierten Problemdaten zurück.

## Tickets direkt anlegen

Ein Ticket lässt sich in der Oberfläche, über `POST /api/v1/projects/{project_id}/tasks` oder über MCP `tasks_create` anlegen. Alle Wege erstellen sofort ein gewöhnliches Ticket im Standardstatus des Projekts oder in einem ausdrücklich angegebenen Status. Die Anlage klassifiziert das Ticket nicht und startet keinen Agenten.

Für HTTP sendet ein technischer Client `Idempotency-Key`; MCP verwendet dafür `client_request_id`. Das Ticket-Receipt enthält `task_id`, `task_version` und `action_id`, aber keine Intake- oder Runentscheidung. [Beispiel](../contracts/examples/ticket-created.json) · [Receipt-Schema](../contracts/schemas/ticket-receipt.schema.json)

Der technische Principal benötigt `tasks.write`, um Tickets zu erstellen oder zu bearbeiten. Agenten können Tickets lesen, bearbeiten, Berichte senden und, falls freigegeben, selbst Tickets anlegen. Die Projektberechtigung gilt für jeden dieser Vorgänge.

## Einen Agentenauftrag manuell starten

Ein Agent kann kein Agentenlauf über HTTP oder MCP starten. Der Eigentümer wählt im Ticket eine Agentrolle und löst **Auftrag starten** ausdrücklich in der Oberfläche aus. Das Backend bietet dafür `POST /api/v1/tasks/{task_id}/runs` nur mit Eigentümersitzung und CSRF-Token an.

Der Startrequest enthält `agent_profile_id` und die aktuelle `task_revision`. Die Ticketversion wird zusätzlich über `If-Match` geprüft und der Start durch `Idempotency-Key` gegen doppelte Übermittlung geschützt. Ein Start erstellt einen einzelnen Run für genau diesen Ticketstand.

Eine Agentzuordnung ist ein eigener Vorgang und startet keinen Run. HTTP `POST /api/v1/tasks/{task_id}/assignment` und MCP `tasks_assign` speichern die Agentrolle am Ticket, sofern sie für das Projekt freigegeben ist.

## Kontext lesen und Ergebnis melden

Der Agent liest Ticket, Kriterien, Links und optional einen ausdrücklich benannten früheren Run über MCP `task_handoff_get`. `runs_get` liefert seinen Lauf, die Versuche und den extern beobachteten T3-Status.

Mit `runs_report_result` meldet der Agent Ergebnis, Zusammenfassung, Nachweise und offene Fragen für seinen zugewiesenen Versuch. Jeder Nachweis muss belegen, welche Kriterien er unterstützt; Kriterien-IDs müssen aus dem eingefrorenen Run-Snapshot stammen.

`reported_success` ist die Agentenmeldung, keine bestätigte Prüfung und kein unmittelbarer Runabschluss. Falkenwarte gleicht den Bericht mit der T3-Beobachtung ab. Der Eigentümer prüft Nachweise, bestätigt erforderliche Kriterien und entscheidet, ob das Ticket abgeschlossen wird.

## MCP-Werkzeuge

Der MCP-Server verwendet Streamable HTTP unter `/mcp`. Er stellt Werkzeuge abhängig von Projektberechtigung, Tokenfähigkeiten und aktiven Erweiterungen bereit; serverseitig prüft er den Zugriff bei jedem Aufruf erneut.

| Bereich | Werkzeuge | Zweck |
|---|---|---|
| Projekte und Boards | `projects_list`, `projects_get`, `boards_list`, `boards_get` | Projekte und ihre Boardkonfiguration lesen. |
| Tickets | `tasks_list`, `tasks_get`, `tasks_create`, `tasks_update`, `tasks_move`, `tasks_assign`, `criteria_update`, `task_dependencies_update`, `tasks_report_blocker`, `task_handoff_get` | Tickets lesen und im Rahmen von `tasks.write` ändern; die Agentzuordnung startet keinen Auftrag. |
| Agentenberichte | `runs_get`, `runs_report_result`, `evidence_register`, `evidence_get`, `tasks_link_evidence` | Laufkontext lesen und Ergebnisse oder Nachweise für den eigenen Projektzugriff melden. |
| Verlauf und Übersicht | `history_get`, `dashboard_get`, `actions_get` | Redigierte Objektgeschichte, kompakte Projektübersicht und eigene Command-Ausgänge lesen. |
| Links | `tasks_links_list`, `tasks_link_collection_create`, `tasks_link_collection_update`, `tasks_link_collection_remove`, `tasks_link_register`, `tasks_link_update`, `tasks_link_remove` | Externe Referenzen am Ticket speichern und verwalten. |
| Agentrollen | `agent_profiles_list` | Für erlaubte Projekte verfügbare Agentrollen lesen. |
| Linknotizen-Erweiterung | `link_notes_list`, `link_note_create`, `link_note_update`, `link_note_remove` | Nur bei aktivierter Erweiterung; lokale Notizen zu registrierten Ticketlinks lesen und ändern. |

Der MCP-Katalog nennt für jedes Werkzeug die HTTP-Zuordnung, die erforderliche Fähigkeit und das Eingabeschema. `client_request_id` entspricht dem HTTP-Idempotenzschlüssel. `expected_version` entspricht dem erwarteten Versions-ETag des im Vertrag benannten Objekts.

## Versionen, Wiederholung und Referenzlinks

Neue fachliche Mutationen benötigen eine neue Idempotenz-ID. Bei einer unveränderten Wiederholung wird dieselbe Wirkung zurückgegeben; dieselbe ID mit abweichender Nutzlast wird abgewiesen. Für Änderungen an bestehenden Objekten muss der Client die zuletzt gelesene Version mit `If-Match` beziehungsweise MCP `expected_version` senden.

Bei `412 version_conflict` lade den aktuellen Stand erneut und entscheide, ob die Änderung noch passt. Rate nicht über die neue Version und wiederhole eine inhaltlich geänderte Operation mit einer neuen Request-ID.

Links sind gespeicherte HTTP- oder HTTPS-Referenzen. Falkenwarte ruft weder die Zielseite noch deren Issue-, Merge-, Test- oder Veröffentlichungsstatus ab.

## Verträge und Prüfungen

| Datei | Inhalt |
|---|---|
| [OpenAPI](../contracts/openapi.yaml) | HTTP-Pfade, Request- und Response-Schemas, Authentifizierung, Fähigkeiten und Fehler. |
| [MCP-Werkzeugkatalog](../contracts/mcp-tools.json) | MCP-Tools, Berechtigungen, Eingabeschemas und Zuordnung zu denselben Application-Vorgängen. |
| [Ticket-Receipt](../contracts/schemas/ticket-receipt.schema.json) | Antwort auf eine direkt angelegte Aufgabe. |
| [Ticketlinks](../contracts/schemas/task-links.schema.json) | Schema registrierter Link-Collections. |
| [Ereignisse und UI-Updates](../contracts/schemas/event-envelope.schema.json), [Action-Ereignis](../contracts/schemas/action-event.schema.json), [UI-Änderung](../contracts/schemas/ui-change.schema.json) | Versionierte Nachrichten für Verlauf und Live-Aktualisierung. |
| Vertragsbeispiele | [Angelegtes Ticket](../contracts/examples/ticket-created.json), [abgeschlossene Action](../contracts/examples/action-succeeded.json), [Ticketbewegung](../contracts/examples/task-moved.json), [Link-Collections](../contracts/examples/task-link-collections.json), [Pluginmanifest](../contracts/examples/plugin-manifest.json) und [UI-Änderung](../contracts/examples/ui-change.json). |

`make contracts` prüft OpenAPI-Referenzen, HTTP-/MCP-Zuordnungen, Eingabeschemas, Vertragsbeispiele sowie die Referenzen aus Anforderungen und Abnahmekatalog. Der [QA-Einstieg](../qa/README.md) beschreibt lokale HTTP-, MCP- und Browserprüfungen.
