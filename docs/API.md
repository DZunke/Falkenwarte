# HTTP- und MCP-Schnittstellen

Die JSON-API liegt unter `/api/v1`, der MCP-Server unter `/mcp`. Beide verwenden dieselben Application-Operationen. Browseraufrufe verwenden die Eigentümersitzung und beim Schreiben das CSRF-Token. Technische Clients senden ein projektbezogenes Bearer-Token. [Zugänge einrichten](operations/ACCESS.md)

## Aufgaben lesen und erfassen

`POST /api/v1/topics` erfasst eine Aufgabe mit Titel und optionalem Projekt. `GET /api/v1/topics/{topic_id}` liefert die Aufgabe, ihren Zweig, Verbindungen und Arbeitsmaterial. Jede Unteraufgabe ist mit ihrer eigenen ID direkt adressierbar. `plan.self` beschreibt die gewählte Aufgabe, `plan.nodes` enthält ihre Nachfahren in Baumreihenfolge.

`GET /api/v1/topics` liefert standardmäßig offene Aufgaben pro Wurzel. Die Filter `project_id`, `inbox`, `state`, `topic_type_id` und `q` beziehen Unteraufgaben ein. `matched_ids` benennt die Treffer innerhalb eines Zweigs. Ein reines Erfassungstoken kann eine Aufgabe im Eingang ablegen. Sein Erfassungsbeleg enthält keine anderen Aufgaben aus diesem Eingang.

`GET /topics/{topic_id}/context` liefert vom beliebigen Knoten aus `root_id`, den Pfad `ancestors` und alle `nodes` in Baumreihenfolge. `related` enthält direkt verbundene Knoten außerhalb dieses Baums im selben Projekt. `topics_get` liefert die Details zum ausgewählten Punkt samt Markdown, Kommentaren, Dateireferenzen und Bildmetadaten. Für den Verlauf filtert `history_get` nach `resource_type=topic` und der Aufgaben-ID.

## Beziehungen und Freigabe

`POST /topics/{topic_id}/plan/nodes` legt eine Unteraufgabe an. Ohne explizite Eltern-ID ist die Aufgabe im Pfad ihr Elternpunkt. Mit `PATCH /topics/{topic_id}/plan/nodes/{node_id}` ändern Clients Inhalt, Elternpunkt, Voraussetzungen oder den Fortschritt eines Blatts. Die Änderung enthält die erwartete Inhaltsversion des Knotens. `parent_id: null` verschiebt ihn auf die oberste Ebene. `depends_on` ersetzt die Liste seiner direkten Voraussetzungen.

`references` setzt bei `topic_plan_add` oder `topic_plan_update` fachliche Querverweise. Die Gegenrichtung ist unter `referenced_by` sichtbar. Diese Verweise beeinflussen weder Fortschritt noch Freigabe.

`blocks` enthält die Aufgaben, die direkt auf diesen Punkt warten. `blocked_by` enthält die noch offenen eigenen und geerbten Voraussetzungen. Das Modell prüft Zugehörigkeit, Kreise und die Auswirkungen auf bereits begonnene Arbeit in derselben Transaktion. `POST /topics/{topic_id}/plan/approve` gibt als Eigentümer den gewählten Zweig frei.

## MCP-Werkzeuge

| Zweck | Werkzeuge | Ergebnis |
| --- | --- | --- |
| Gedanken erfassen | `topics_capture` | Neue Aufgabe im erlaubten Projekt oder im persönlichen Eingang. |
| Aufgaben lesen | `topic_context_get`, `topics_get`, `topics_list`, `topic_types_list` | Arbeitsauftrag, Aufgabe und Unteraufgaben, Freigaben, Fortschritt und Voraussetzungen. |
| Planung und Fortschritt | `topics_update`, `topic_plan_add`, `topic_plan_update`, `topic_feedback_add` | Analyse speichern, Aufgaben ergänzen, Beziehungen bearbeiten und freigegebene Blätter abhaken. |
| Auftragsprüfung | `topic_review_submit`, `topic_review_get` | Vorschlag einreichen, Prüfrunden und Rückfragen lesen und gezielt antworten. |
| Bilder | `topic_artifact_upload`, `topic_artifact_get` | Eine Bildfassung als PNG, JPEG, WebP oder GIF bis 4 MiB anhängen oder lesen. |
| Läufe | `runs_get`, `runs_report_result` | Versuch lesen und Bericht mit seiner eingefrorenen `subject_revision` melden. |
| Quellen | `tasks_links_list`, `tasks_link_collection_create`, `tasks_link_collection_update`, `tasks_link_collection_remove`, `tasks_link_register`, `tasks_link_update`, `tasks_link_remove` | Referenzen einer Aufgabe ordnen. Links werden als Adressen gespeichert. |
| Überblick | `projects_list`, `agent_profiles_list`, `history_get`, `dashboard_get`, `actions_get` | Erlaubte Projekte, Rollen, redigierte Revisionen und Auftragszustände lesen. |

Die aktivierte Linknotizen-Erweiterung ergänzt Werkzeuge für Notizen zu Quellen. Jedes Werkzeug nennt seine Berechtigungen und sein Eingabeschema in der aktuellen MCP-Werkzeugliste. [MCP-Vertrag](../contracts/mcp-tools.json)

`topics_capture`, `topics_update` und `topic_plan_add` akzeptieren `file_references` als Liste relativer Projektpfade. Beim Aktualisieren wird die Liste ersetzt. `topic_feedback_add` speichert Markdown unter `body`. `kind` ist `comment`, `review`, `addition` oder `question`. Für einen Kommentar an einem bestimmten Blatt reicht dessen `topic_id`.

## Einen Auftrag starten

Der Eigentümer startet über `POST /topics/{topic_id}/runs`. Die Anfrage enthält Rolle, Anweisung, Aufgabenrevision und Umfang. `scope.kind=topic` bezeichnet eine Ausarbeitung. `scope.kind=task` mit `node_id` beauftragt die Umsetzung der ausgewählten Aufgabe samt Unteraufgaben. Der Agent liest über MCP den Auftrag und meldet das Ergebnis für Run-ID, Versuch und Auftragsrevision. [T3-Anbindung](T3_INTEGRATION.md)

## Eine Ausarbeitung prüfen

Sende `POST /topics/{topic_id}/review` für einen eigenständigen Entwurf oder gib die `run_id` des zugehörigen Ausarbeitungsauftrags mit. Der Worker prüft asynchron. Lies über `GET /topics/{topic_id}/review` mit derselben optionalen `run_id` den Stand und alle Runden. Eine weitere Einreichung kann eine Markdown-Antwort unter `answer` enthalten.

`needs_input` enthält offene Fragen. Nach inhaltlichen Änderungen wird ein früheres Ergebnis `stale`. `needs_owner` verlangt eine menschliche Klärung, `unavailable` einen erneuten Versuch nach Prüfung des Zugangs. Ein mit `snapshot.review_required=true` gestarteter Auftrag akzeptiert einen aktuellen Erfolgsbericht erst bei `satisfied` für seine eigene Run-ID. [Fachregeln](domain/LIFECYCLES.md#auftragsprüfung)

## Versionen und Wiederholungen

HTTP-Mutationen senden einen `Idempotency-Key`, Änderungen bestehender Ressourcen außerdem einen starken `If-Match`-ETag. MCP verwendet dafür `client_request_id` und `expected_version`. Nach einem Versionskonflikt den aktuellen Stand laden und die geplante Änderung erneut prüfen. Ein unveränderter Wiederholungsaufruf mit derselben Request-ID führt die Arbeit einmal aus.

Die genauen Felder, Antworten und Fehler stehen in den öffentlichen Verträgen. [OpenAPI](../contracts/openapi.yaml) · [Link-Collections](../contracts/schemas/task-links.schema.json) · [Ereignishülle](../contracts/schemas/event-envelope.schema.json)
