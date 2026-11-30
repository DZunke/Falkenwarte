# Öffentliche Verträge

Diese Dateien beschreiben die Schnittstellen, über die Falkenwarte JSON-HTTP und MCP anbietet. Für Aufrufe, Authentifizierung, Aufgabenerfassung, Wiederholungen und Links siehe das [Integrationshandbuch](../docs/API.md).

## Ressourcen

| Datei | Wofür sie gedacht ist |
|---|---|
| [openapi.yaml](openapi.yaml) | HTTP-Endpunkte, JSON-Eingaben und -Antworten, Authentifizierung und Versionsregeln |
| [mcp-tools.json](mcp-tools.json) | MCP-Tools, Eingabeschemas, erforderliche Fähigkeiten und die jeweilige HTTP/Application-Zuordnung |
| [Link-Collections](schemas/task-links.schema.json), [Ereignishülle](schemas/event-envelope.schema.json) | JSON-Schemas für häufige HTTP- und MCP-Antworten |
| [Link-Collections](examples/task-link-collections.json) | Beispielpayloads zu den öffentlichen Schemas |

## Lokale Prüfung

Führe `make contracts` im Repository aus, um OpenAPI-Referenzen, MCP-Zuordnungen, Eingabeschemas, Beispiele und Anforderungs-/Abnahmeverweise zu prüfen.

Die Prüfung validiert die Vertragsdateien lokal. Der [QA-Einstieg](../qa/README.md) beschreibt die Produktläufe.
