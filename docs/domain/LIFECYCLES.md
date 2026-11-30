# Lebenszyklen

Ticketstatus, Themenfortschritt, Agentenlauf und Action sind unterschiedliche Zustände. Der Eigentümer startet Agentenläufe ausdrücklich an einem Thema, Meilenstein, Task oder Ticket.

## Themen und Planfreigaben

Ein Thema hat den Zustand `open` oder `done`. Die Themenliste zeigt standardmäßig offene Themen; mit dem Filter `all` erscheinen beide Zustände. Ein erledigtes Thema lässt sich erst nach ausdrücklichem Wiederöffnen normal bearbeiten.

Meilensteine und Tasks besitzen neben der Freigabe einen getrennten Bearbeitungsstand `open`, `in_progress` oder `done`. Ein Thema kann Tasks direkt enthalten; ein Meilenstein enthält eine Ebene direkter Tasks.

Der Eigentümer genehmigt einen Meilenstein oder Task jeweils für dessen aktuelle `content_version`. Eine Freigabe des Meilensteins umfasst seine aktuellen direkten Tasks. Eine Taskfreigabe gilt nur für diese Task. Der Meilenstein gilt auch dann als freigegeben, wenn alle direkten Tasks einzeln freigegeben sind; für einen Meilenstein ohne Tasks ist eine ausdrückliche Meilensteinfreigabe nötig.

Eine Änderung am Inhalt oder an der Elternbeziehung eines Meilensteins oder Tasks erhöht dessen Inhaltsversion und entfernt seine alte Freigabe. Änderungen oder Ergänzungen direkter Tasks entfernen zusätzlich eine ausdrückliche Freigabe des Eltern-Meilensteins; Freigaben anderer Tasks bleiben gültig. Eine Änderung an der separaten Analyse einer Themenart oder eines Themas entzieht keine Planfreigabe. Der freigegebene Zustand wird aus dem aktuellen Planstand neu berechnet.

Feedback und Antworten werden in Rückmelderunden zum jeweiligen Thema oder Plan-Element gespeichert. Agenten können Analyseabschnitte, Feedbackantworten und Planvorschläge bearbeiten, aber Themenplan-Freigaben bleiben eine Eigentümerentscheidung. Ein erledigtes Thema kann der Eigentümer wieder öffnen, um weitere Schritte anzulegen oder zu überarbeiten.

Ein Thema kann ohne Projekt erfasst und später zugeordnet werden. Der Zustand `open` oder `done` beschreibt, ob das Thema als Ganzes offen oder erledigt ist; der Fortschritt jedes Planpunkts wird unabhängig davon geführt.

## Tickets

Neue Projekte erhalten die Statuskategorien `backlog`, `ready`, `active`, `review`, `done` und `cancelled`. Jedes Projekt kann eigene Status in diesen Kategorien verwenden.

| Vorgang | Guard und Wirkung |
|---|---|
| Ticket anlegen | `WorkHandler` vergibt die Kennung und verwendet den Standardstatus des Projekts. Ein technischer Agent kann ein gewöhnliches Ticket direkt über MCP anlegen; das Receipt folgt dem [TicketReceipt-Schema](../../contracts/schemas/ticket-receipt.schema.json). |
| Status wechseln | `tasks_move` akzeptiert einen Status aus demselben Projekt. Ein Wechsel nach `done` prüft die Abschlussregel des Projekts. |
| WIP-Grenze prüfen | `BoardWipPolicy` kann eine Ticketbewegung bei einer harten Boardgrenze abweisen. |
| Nachweis melden | Agent oder Eigentümer können einen Nachweis an einen Ticketstand und optional einen Lauf binden. |
| Nachweis bestätigen | Nur der Eigentümer kann einen gemeldeten Nachweis fachlich bestätigen oder ablehnen. |
| Ticket abschließen | Die Projektabschlussregel prüft erforderliche Kriterien und offene Agentenläufe. Ein erfolgreicher Lauf schließt das Ticket nicht selbst ab. |

## Manuelle Agentenläufe

Der Eigentümer startet eine Themenausarbeitung oder die Bearbeitung eines freigegebenen Meilensteins beziehungsweise Tasks ausdrücklich am Thema. Die Themenausarbeitung kann Planentwürfe ergänzen; sie startet keine Umsetzung automatisch. Einen Meilenstein oder Task lässt das System nur mit einer Freigabe für dessen aktuellen Inhaltsstand starten.

Der Lauf bindet den aktuellen Themenstand, die konkrete Aufgabe und die für diesen Durchgang ausgewählten Hinweise. Der Agent liest den Themenkontext über MCP, bearbeitet den zugewiesenen Umfang und sendet seinen Ergebnisbericht mit Bezug auf die Themenrevision zurück. Berichte, Planänderungen, Feedback und Bildfassungen sind Einträge, die der Eigentümer prüft; sie erteilen selbst keine Plan- oder Bildfreigabe.

Für ein Ticket wählt der Eigentümer eine Agentrolle und startet den Auftrag. Das Backend prüft den aktuellen Ticketstand, Projektfreigabe, Rolle, Verbindung und Ausführungsziel. Der Auftrag erhält einen Snapshot dieser Daten und wird an T3 übergeben.

Der Agent liest die Ticketübergabe über MCP, arbeitet im Zielprojekt und sendet einen Ergebnisbericht mit Prüfnachweisen zurück. Falkenwarte speichert T3-Beobachtung und Agentenmeldung getrennt, damit ein gemeldetes Ergebnis nicht mit einem extern beobachteten Abschluss verwechselt wird.

| Runzustand | Bedeutung |
|---|---|
| `queued` | Der Eigentümerauftrag ist angenommen und für die Übermittlung vorgesehen. |
| `dispatching` | Falkenwarte übermittelt den Auftrag an T3 oder klärt dessen Annahme. |
| `running` | T3 meldet den Agententhread als laufend. |
| `waiting_input` | Der Agent wartet auf eine zulässige Antwort oder Eingabe. |
| `auth_blocked` | T3-Anmeldung oder Berechtigung verhindert die sichere Fortsetzung. |
| `reconciling` | Falkenwarte gleicht Start oder externen Status mit T3 ab. |
| `result_reported` | Ein Agentenbericht wurde einem Laufversuch zugeordnet. |
| `verifying` | Falkenwarte prüft Bericht, Aufgabenstand und T3-Beobachtung. |
| `succeeded`, `failed`, `cancelled` | Der lokale Laufabschluss ist geklärt. |

Der Agentenbericht nennt ausschließlich tatsächlich bearbeitete Änderungen und ausgeführte Prüfungen. Nur der Eigentümer nimmt Kriterien fachlich ab und verschiebt das Ticket nach **Erledigt**.

## Actions, Hintergrundarbeit und Plugins

`Presentation\Gateway` speichert eine mutierende Operation als Action `accepted` und `started`. Der Gateway oder Consumer schließt sie nach lokaler Verarbeitung ab. Die Action beschreibt den API-Aufruf, der Run dagegen die T3-Ausführung.

Ein manueller Start benötigt einen Hintergrundworker für die zuverlässige Übergabe und Beobachtung der T3-Ausführung. Ein bereits übermittelter Auftrag darf bei einer verlorenen Antwort nicht doppelt angelegt werden; die gespeicherte Idempotenzidentität hilft, denselben Start mit T3 abzugleichen.

| Pluginstatus | Bedeutung |
|---|---|
| `installed_disabled` | Paket ist im Image registriert, aber Beiträge sind deaktiviert. |
| `enabling` | Aktivierung wurde angefordert und wartet auf den Pluginworker. |
| `enabled` | Beiträge sind verfügbar, sofern die Pluginabhängigkeiten erfüllt sind. |
| `draining` | Das Plugin nimmt keine neue Arbeit an und wartet auf den Abschluss offener Beiträge. |
| `disabled` | Der Drain ist beendet und die Beiträge sind deaktiviert. |
| `uninstall_pending` | Der Betreiber hat die Paketentfernung für ein neues Image vorbereitet. |
| `removed` | Das Paket ist im laufenden Image nicht mehr registriert. |

Die reguläre Deaktivierung folgt auf einen abgeschlossenen Drain. Aktivierung und Entfernung laden keinen Code in den laufenden Prozess.

## Projektarchivierung und Wiederherstellung

Ein archiviertes Projekt kann gelesen werden, nimmt aber keine neuen Tickets und Agentenläufe an.

Nach einer Sicherungswiederherstellung wird die T3-Verbindung geprüft, bevor der Eigentümer neue Agentenläufe startet. SQLite kann den Zustand einer externen T3-Ausführung nicht ändern.
