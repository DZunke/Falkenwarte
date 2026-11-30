# Wie Falkenwarte Symfony AI nutzt

Falkenwarte nutzt das Symfony MCP Bundle für den MCP-Server, den Agents aufrufen, und für den MCP-Client, mit dem Falkenwarte die vorhandene T3-Instanz anspricht. T3 führt die externen Agents aus. Falkenwarte enthält keinen eigenen Agentenlauf.

| Richtung | Symfony-Komponenten | Aufgabe |
|---|---|---|
| Agent → Falkenwarte | MCP Bundle als Streamable-HTTP-Server auf `/mcp` und das MCP-PHP-SDK | Berechtigungen prüfen, passende Aufgaben-, Bild- und Ergebniswerkzeuge bereitstellen und Application-Handler aufrufen |
| Falkenwarte → T3 | MCP Bundle `TransportFactory` und `ServerConnection` | Gespeicherte Verbindung und OAuth-Zugang verwenden, Providerlisten abfragen, Agentenauftrag starten und Threadstatus beobachten |
| Falkenwarte → OpenAI Decisions | Symfony AI Platform, ModelClient und ResultConverter | Den Stand einer ausdrücklich eingereichten Ausarbeitung prüfen und offene Fragen an den Agenten zurückgeben |

## Eingehendes MCP

Das MCP Bundle stellt die Paketkonfiguration bereit. Der Loader erstellt Werkzeugbeschreibungen aus dem aktuellen Vertrag und dem Zugriff des technischen Principals. Ein Agent kann im freigegebenen Projekt Aufgaben und Aufgabentypen lesen, Aufgaben erfassen, Analyseabschnitte, Planpunkte und Rückmeldungen bearbeiten, Bilder anhängen und Ergebnisberichte abgeben.

Der MCP-Vertrag stellt keinen Planfreigabe-, Bildfreigabe- oder Run-Start für Agenten bereit. Nur der Eigentümer kann einen Agentenauftrag starten und Plan- oder Bildfassungen freigeben. Eine Ausarbeitung kann den Plan ergänzen, führt aber keine Umsetzung automatisch aus.

Jedes Werkzeug führt über denselben Gateway und Application-Handler wie der HTTP-Zugriff. So gelten die Projektberechtigungen und fachlichen Regeln unabhängig vom Transport. [MCP-Konfiguration](../config/packages/mcp.yaml) · [Werkzeugkatalog](../src/Presentation/McpToolCatalogLoader.php) · [Öffentliche Verträge](API.md)

## Ausgehendes MCP

Der Eigentümer legt T3-Verbindungen in der Anwendung an und autorisiert sie dort. URL und Zugriffstoken stehen erst zur Laufzeit fest. Die Session-Factory verwendet die gespeicherte Verbindung mit dem Symfony-MCP-Transport und erstellt einen kurzlebigen Clientaufruf. [Session-Factory](../src/Orchestration/Infrastructure/T3McpSessionFactory.php) · [T3-Bridge](../src/Orchestration/Infrastructure/T3McpBridge.php) · [T3-Anbindung](T3_INTEGRATION.md)

## Ausgehende Auftragsprüfung

Der Messenger-Worker übergibt den ursprünglichen Auftrag, die geplanten Ergebnisse und die bisherigen Klärungen an den Dienst `ai.platform.openai.decisions`. Der ModelClient bildet diese Daten auf `POST /v1/decisions` mit `gpt-6-luna` ab. Pro Prüffrage liefert der ResultConverter die typisierte Antwort an die Fachregel. Die Regel ordnet offenen Kriterien Rückfragen zu, die der Agent über MCP lesen kann. [Symfony-AI-Adapter](../src/Classification/Infrastructure/SymfonyAiDecisionAdapter.php) · [Native Decisions API](https://developers.openai.com/api/docs/guides/decisions)

Der Eigentümer hinterlegt den Schlüssel zur Laufzeit. Beim Start einer Ausarbeitung speichert der Auftrag, ob die Prüfung vereinbart ist. T3 führt die beauftragte Agentrolle weiterhin mit dem dort gewählten Modell aus. Ein erfolgreicher Prüfstand berechtigt den Agenten zum Erfolgsbericht, die Freigabe des Plans liegt beim Eigentümer. [Auftragsprüfung und Freigabe](domain/LIFECYCLES.md#auftragsprüfung)

Die Dienste lassen sich im Symfony-Container auflösen.

```sh
php bin/console debug:router _mcp_endpoint_falkenwarte
php bin/console debug:container --tag=mcp.loader
php bin/console debug:container ai.platform.openai.decisions
```
