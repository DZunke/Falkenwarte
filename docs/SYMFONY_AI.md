# Wie Falkenwarte Symfony AI nutzt

Falkenwarte nutzt das Symfony MCP Bundle für den MCP-Server, den Agents aufrufen, und für den MCP-Client, mit dem Falkenwarte die vorhandene T3-Instanz anspricht. T3 führt die externen Agents aus. Falkenwarte enthält keinen eigenen Agentenlauf.

| Richtung | Symfony-Komponenten | Aufgabe |
|---|---|---|
| Agent → Falkenwarte | MCP Bundle als Streamable-HTTP-Server auf `/mcp` und das MCP-PHP-SDK | Berechtigungen prüfen, passende Themen-, Plan-, Bild-, Ticket- und Ergebniswerkzeuge bereitstellen und Application-Handler aufrufen |
| Falkenwarte → T3 | MCP Bundle `TransportFactory` und `ServerConnection` | Gespeicherte Verbindung und OAuth-Zugang verwenden, Providerlisten abfragen, Agentenauftrag starten und Threadstatus beobachten |

## Eingehendes MCP

Das MCP Bundle stellt die Paketkonfiguration bereit. Der Loader erstellt Werkzeugbeschreibungen aus dem aktuellen Vertrag und dem Zugriff des technischen Principals. Ein Agent kann im freigegebenen Projekt Themen und Themenarten lesen, Themen erfassen, Analyseabschnitte, Planpunkte und Rückmeldungen bearbeiten, Bilder anhängen sowie Tickets und Agentenergebnisse verwalten.

Der MCP-Vertrag stellt keinen Planfreigabe-, Bildfreigabe- oder Run-Start für Agenten bereit. Nur der Eigentümer kann einen Themenlauf oder Ticketauftrag starten und Plan- oder Bildfassungen freigeben. Eine Themenausarbeitung kann den Plan ergänzen, führt aber keine Umsetzung automatisch aus.

Jedes Werkzeug führt über denselben Gateway und Application-Handler wie der HTTP-Zugriff. So gelten die Projektberechtigungen und fachlichen Regeln unabhängig vom Transport. [MCP-Konfiguration](../config/packages/mcp.yaml) · [Werkzeugkatalog](../src/Presentation/McpToolCatalogLoader.php) · [Öffentliche Verträge](API.md)

## Ausgehendes MCP

Der Eigentümer legt T3-Verbindungen in der Anwendung an und autorisiert sie dort. URL und Zugriffstoken stehen erst zur Laufzeit fest. Die Session-Factory verwendet die gespeicherte Verbindung mit dem Symfony-MCP-Transport und erstellt einen kurzlebigen Clientaufruf. [Session-Factory](../src/Orchestration/Infrastructure/T3McpSessionFactory.php) · [T3-Bridge](../src/Orchestration/Infrastructure/T3McpBridge.php) · [T3-Anbindung](T3_INTEGRATION.md)

## Welche Symfony-AI-Funktionen dazugehören

Falkenwarte nutzt das Symfony MCP Bundle aus dem Symfony-AI-Projekt für MCP-Server und MCP-Client. Es verwendet keine Symfony-AI-Agenten- oder Modelllaufzeit und keinen OpenAI-Dienst zur Themenanalyse. Agentmodell, Provider und Workspace bleiben in T3 konfiguriert.

Die Laufzeit und Paketstände sind in [composer.json](../composer.json), [composer.lock](../composer.lock) und [Symfony-MCP-Konfiguration](../config/packages/mcp.yaml) nachvollziehbar. Die Container-Prüfung zeigt die Registrierungen des MCP-Bundles.

```sh
php bin/console debug:router _mcp_endpoint_falkenwarte
php bin/console debug:container --tag=mcp.loader
```
