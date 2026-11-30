---
name: falkenwarte-orchestration
description: Diagnostiziere und ändere den Weg eines ausdrücklich gestarteten Themen- oder Ticketauftrags über T3 bis zum Agentenergebnis.
---

# Einen manuellen T3-Auftrag untersuchen

## Ein Themenlauf startet nicht oder hat den falschen Umfang

Ein Themenrun enthält `topic_id`, `run_id`, Versuch und `subject_revision`; ein Ticketrun verwendet dagegen Ticket-ID und Ticketrevision. Verwechsle die Kontexte nicht und rufe für Themen weder `task_handoff_get` noch Ticketkriterien auf. Der Agent liest das Thema mit `topics_get`, erhält die Anweisung für Thema, Meilenstein oder Task und meldet über `runs_report_result` zum übergebenen Themenstand.

Nur der Eigentümer startet einen Themenrun. Eine Gesamtthemen-Ausarbeitung darf Analyseabschnitte, Feedbackantworten und einen Planvorschlag ergänzen, benötigt aber keine Planfreigabe und startet keine Umsetzung. Ein Lauf für einen Meilenstein oder Task verlangt die Freigabe des aktuellen Knoteninhalts. Der Agent kann weder Planfreigaben erteilen noch einen weiteren Run starten.

Prüfe bei einer Ablehnung die Projektbindung des Themas, das Recht des technischen Principals (`topics.read`/`topics.write`), die Projektfreigabe der Agentrolle, T3-Verbindung, Modell und Ausführungsziel. Ein ungebundenes Thema bleibt owner-only, auch wenn ein Principal für alle Projekte freigegeben ist; `topics.capture` allein erlaubt nur die Erfassung ohne anschließendes Lesen oder Auflisten.

Bei einer fehlenden Bildfassung prüfe die Authentifizierung am Themenartefaktendpunkt, aktuelle Themenprojektfreigabe, erlaubten Bildtyp und die 4-MiB-Grenze. Die Bildfassung ist bis zur einzelnen Owner-Prüfung offen und ein späterer Upload ist eine neue Fassung. [Fachregeln](../../../docs/domain/LIFECYCLES.md) · [MCP-Vertrag](../../../contracts/mcp-tools.json)

## Ein Auftrag startet nicht oder erscheint doppelt

Verfolge Ticket-ID, Run-ID und Versuch durch den gespeicherten Dispatchauftrag. Vergleiche den Idempotenzschlüssel, den Snapshot und die OAuth-Generation `auth_epoch` mit dem T3-Journal. Wenn eine Antwort verloren ging, muss derselbe Startauftrag dieselbe Request-ID wiederverwenden. Bei einer geänderten OAuth-Generation muss Falkenwarte den alten Ausgang mit T3 abgleichen, statt einen neuen Start daraus abzuleiten. [RunHandler](../../../src/Orchestration/Application/RunHandler.php) · [T3-Bridge](../../../src/Orchestration/Infrastructure/T3McpBridge.php)

## Eine Agentrolle verwendet ein anderes Ausführungsziel

Lies im Snapshot des Runs die gewählte Agentrolle, Providerinstanz und Modell-ID. Vergleiche Instanz-Slug und Modell mit der Auswahlliste aus derselben T3-Verbindung. Beim Projektstandard sendet Falkenwarte keine `modelSelection`. T3-Modelle und Providerparameter bleiben in T3 verwaltet. [T3-Integration](../../../docs/T3_INTEGRATION.md) · [Providerwahl](../../../docs/adr/0016.md)

## Ein Ticket-Ergebnisbericht oder eine Nachweisübergabe fehlt

Vergleiche T3-Threadstatus, Versuch, Aufgabenrevision und aktuellen Run-Bericht. Ein Agent liest Ticket, Kriterien und Links über `task_handoff_get`, prüft den aktuellen Run über `runs_get` und meldet das tatsächliche Ergebnis mit `runs_report_result`. Beim erneuten Versuch derselben MCP-Meldung bleiben Payload und Idempotenzschlüssel gleich.

Kriterienbestätigung, Runabschluss und Ticketstatus sind getrennte Änderungen. Der Agentenbericht ist keine vom Eigentümer bestätigte Prüfung. [MCP-Vertrag](../../../contracts/mcp-tools.json) · [Skill für Agents](../../../skills/falkenwarte/SKILL.md)

## Ein Agent kann keinen Auftrag starten

Das ist beabsichtigt. Nur der Eigentümer kann aus einem Thema oder Ticket einen T3-Auftrag starten. Für einen Agenten-Token gibt es keine MCP-Berechtigung zum Dispatch. Prüfe die Owner-Session, CSRF-Antwort, Rolle, Projektbindung und T3-Verbindung der Startoperation. [OpenAPI](../../../contracts/openapi.yaml)

## Ein Lauf bleibt nach einer Wiederherstellung ungeklärt

Vergleiche die wiederhergestellten Run-IDs und Versuche mit dem externen T3-Inventar. SQLite kann den Zustand eines externen Threads nicht ändern. Sperre bei einem unklaren Startausgang einen möglichen parallelen Start, bis die Eigentümerprüfung den Zustand klärt.

Reproduziere den beobachtbaren Auftrag über Browser und HTTP/MCP mit einem zustandsbehafteten T3-Mock. Für isolierte Fälle verwende `make e2e`. [T3-Lauf-Browsertests](../../../tests/e2e/tests/t3-orchestration.spec.mjs) · [QA-Skill](../falkenwarte-qa/SKILL.md)
