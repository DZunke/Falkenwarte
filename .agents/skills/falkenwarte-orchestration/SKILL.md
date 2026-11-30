---
name: falkenwarte-orchestration
description: Diagnostiziere und ändere den Weg von einem ausdrücklich gestarteten Ticketauftrag über T3 bis zum Agentenergebnis.
---

# Einen manuellen T3-Auftrag untersuchen

## Ein Auftrag startet nicht oder erscheint doppelt

Verfolge Ticket-ID, Run-ID und Versuch durch den gespeicherten Dispatchauftrag. Vergleiche den Idempotenzschlüssel, den Snapshot und die OAuth-Generation `auth_epoch` mit dem T3-Journal. Wenn eine Antwort verloren ging, muss derselbe Startauftrag dieselbe Request-ID wiederverwenden. Bei einer geänderten OAuth-Generation muss Falkenwarte den alten Ausgang mit T3 abgleichen, statt einen neuen Start daraus abzuleiten. [RunHandler](../../../src/Orchestration/Application/RunHandler.php) · [T3-Bridge](../../../src/Orchestration/Infrastructure/T3McpBridge.php)

## Eine Agentrolle verwendet ein anderes Ausführungsziel

Lies im Snapshot des Runs die gewählte Agentrolle, Providerinstanz und Modell-ID. Vergleiche Instanz-Slug und Modell mit der Auswahlliste aus derselben T3-Verbindung. Beim Projektstandard sendet Falkenwarte keine `modelSelection`. T3-Modelle und Providerparameter bleiben in T3 verwaltet. [T3-Integration](../../../docs/T3_INTEGRATION.md) · [Providerwahl](../../../docs/adr/0016.md)

## Ein Ergebnisbericht oder eine Nachweisübergabe fehlt

Vergleiche T3-Threadstatus, Versuch, Aufgabenrevision und aktuellen Run-Bericht. Ein Agent liest Ticket, Kriterien und Links über `task_handoff_get`, prüft den aktuellen Run über `runs_get` und meldet das tatsächliche Ergebnis mit `runs_report_result`. Beim erneuten Versuch derselben MCP-Meldung bleiben Payload und Idempotenzschlüssel gleich.

Kriterienbestätigung, Runabschluss und Ticketstatus sind getrennte Änderungen. Der Agentenbericht ist keine vom Eigentümer bestätigte Prüfung. [MCP-Vertrag](../../../contracts/mcp-tools.json) · [Skill für Agents](../../../skills/falkenwarte/SKILL.md)

## Ein Agent kann keinen Auftrag starten

Das ist beabsichtigt. Nur der Eigentümer kann aus dem Ticket einen T3-Auftrag starten. Für einen Agentenaccess-Token gibt es keine MCP-Berechtigung zum Dispatch. Prüfe die Owner-Session, CSRF-Antwort, Rolle, Projektbindung und T3-Verbindung der Startoperation. [OpenAPI](../../../contracts/openapi.yaml)

## Ein Lauf bleibt nach einer Wiederherstellung ungeklärt

Vergleiche die wiederhergestellten Run-IDs und Versuche mit dem externen T3-Inventar. SQLite kann den Zustand eines externen Threads nicht ändern. Sperre bei einem unklaren Startausgang einen möglichen parallelen Start, bis die Eigentümerprüfung den Zustand klärt.

Reproduziere den beobachtbaren Auftrag über Browser und HTTP/MCP mit einem zustandsbehafteten T3-Mock. Für isolierte Fälle verwende `make e2e`. [T3-Lauf-Browsertests](../../../tests/e2e/tests/t3-orchestration.spec.mjs) · [QA-Skill](../falkenwarte-qa/SKILL.md)
