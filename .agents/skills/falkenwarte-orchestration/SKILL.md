---
name: falkenwarte-orchestration
description: Diagnostiziere und ändere den Weg eines ausdrücklich gestarteten Aufgabenauftrags über T3 bis zum Agentenergebnis.
---

# Einen manuellen T3-Auftrag untersuchen

## Den Auftragsumfang prüfen

Jeder Agentenauftrag enthält `topic_id`, `run_id`, Versuch und `subject_revision`. Der Eigentümer startet eine Ausarbeitung oder eine Umsetzung. Für eine Ausarbeitung liest der Agent den Arbeitsauftrag und kann Analyse, Feedback und Unteraufgaben ergänzen. Für eine Umsetzung prüft Falkenwarte die Freigabe des gewählten Zweigs und seine offenen externen Voraussetzungen. Der Snapshot enthält die Aufgaben im Umfang und ihre Abhängigkeiten.

Prüfe bei einer Ablehnung Projektbindung, Projektfreigabe der Rolle, T3-Verbindung und Ausführungsziel. Prüfe beim Zugriff über MCP das Token, seine Projektfreigabe und die benötigten Rechte. Nur der Eigentümer kann Aufgaben im persönlichen Eingang lesen. Ein Token mit `topics.capture` kann dort einen Gedanken ablegen.

Prüfe bei einer fehlenden Bildfassung den Projektzugriff des Agenten, das Bildformat und die Größenbegrenzung von 4 MiB. Jede hochgeladene Fassung hat eine eigene Prüfung durch den Eigentümer. [Fachregeln](../../../docs/domain/LIFECYCLES.md) · [MCP-Vertrag](../../../contracts/mcp-tools.json)

## Ein Auftrag startet nicht oder erscheint doppelt

Verfolge Aufgaben-ID, Run-ID und Versuch durch den gespeicherten Dispatchauftrag. Vergleiche den Idempotenzschlüssel, den Snapshot und die OAuth-Generation `auth_epoch` mit dem T3-Journal. Wenn eine Antwort verloren ging, muss derselbe Startauftrag dieselbe Request-ID wiederverwenden. Bei einer geänderten OAuth-Generation muss Falkenwarte den alten Ausgang mit T3 abgleichen, statt einen neuen Start daraus abzuleiten. [RunHandler](../../../src/Orchestration/Application/RunHandler.php) · [T3-Bridge](../../../src/Orchestration/Infrastructure/T3McpBridge.php)

## Eine Agentrolle verwendet ein anderes Ausführungsziel

Lies im Snapshot des Runs die gewählte Agentrolle, Providerinstanz und Modell-ID. Vergleiche Instanz-Slug und Modell mit der Auswahlliste aus derselben T3-Verbindung. Beim Projektstandard sendet Falkenwarte keine `modelSelection`. T3-Modelle und Providerparameter bleiben in T3 verwaltet. [T3-Integration](../../../docs/T3_INTEGRATION.md) · [Providerwahl](../../../docs/adr/0016.md)

## Einen Ergebnisbericht prüfen

Vergleiche Versuch und eingefrorene `subject_revision` mit dem MCP-Bericht. Ein T3-Abschluss, die Meldung des Agenten und der Fortschritt im Aufgabenbaum sind getrennte Zustände. Für eine umgesetzte Aufgabe hakt der Agent die bearbeiteten Blätter ausdrücklich mit `topic_plan_update` ab. Nur der Eigentümer kann freigeben oder einen neuen Auftrag starten. [MCP-Vertrag](../../../contracts/mcp-tools.json)

## Eine Ausarbeitung wartet auf Rückfragen

Lies `review_required` im Auftragssnapshot. Vergleiche `topic_review_get` für genau diese Aufgaben- und Run-ID mit dem aktuellen Stand. Bei `needs_input` kann der Agent nacharbeiten. Bei `needs_owner` übernimmt der Eigentümer. Der Hintergrundauftrag `review.evaluate` spricht Symfony AI Platform außerhalb der Schreibtransaktion an. Prüfe Wiederholungen, Fehlerzustände und zwischenzeitliche Planänderungen mit dem isolierten Decisions-HTTP-Mock. [Fachregel](../../../docs/domain/LIFECYCLES.md#auftragsprüfung) · [Symfony AI](../../../docs/SYMFONY_AI.md)

## Ein Lauf bleibt nach einer Wiederherstellung ungeklärt

Vergleiche die wiederhergestellten Run-IDs und Versuche mit dem externen T3-Inventar. SQLite kann den Zustand eines externen Threads nicht ändern. Sperre bei einem unklaren Startausgang einen möglichen parallelen Start, bis die Eigentümerprüfung den Zustand klärt.

Reproduziere den beobachtbaren Auftrag über Browser und HTTP/MCP mit einem zustandsbehafteten T3-Mock. Für isolierte Fälle verwende `make e2e`. [T3-Lauf-Browsertests](../../../tests/e2e/tests/t3-orchestration.spec.mjs) · [QA-Skill](../falkenwarte-qa/SKILL.md)
