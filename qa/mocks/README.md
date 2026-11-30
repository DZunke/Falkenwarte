# Externe E2E-Mocks

Diese Dienste simulieren ausschließlich den externen Netzwerkverkehr der gestarteten Falkenwarte-App.

Der T3-Server spricht ein zustandsbehaftetes Streamable-HTTP-MCP-Teilprofil unter `/mcp` mit Protokollrevision `2025-06-18` und speichert ausdrücklich angeforderte Launches nach Auth-Namespace und `clientRequestId`.

Er unterstützt `DELETE /mcp` zur authentifizierten Sessionbeendigung und antwortet auf nicht unterstützte SSE-`GET`-Streams mit `405`; beide Abläufe sind im Journal als erwarteter Transportverkehr erkennbar.

Das Fault-Set enthält unter anderem `reference_missing_model`, mit dem ein vorhandener T3-Thread ohne Provider-/Modellreferenz zurückgegeben wird.

Die Szenarien `run_waiting_input` und `run_permission` liefern eine Agentenrückfrage beziehungsweise eine T3-Berechtigungsfreigabe. Eine Eigentümerantwort wird im ersten Fall im selben T3-Thread fortgesetzt; das zweite Szenario weist API-Antworten als T3-Freigabe zurück.

Die Kontrollrouten `/__qa/health`, `/__qa/reset`, `/__qa/scenario` und `/__qa/journal` steuern T3-Szenarien und lesen redigierte Nachweise.

Unbekannte MCP-Methoden und T3-Tools erscheinen im Journal als Fehler; der Mock kontaktiert niemals einen externen Dienst.

Der T3-Dienst kann seinen Zustand über `T3_MOCK_STATE` in einem QA-Volume speichern, damit Idempotenz nach einem Mock-Neustart geprüft werden kann.

Der Dienst verwendet Node.js-Bordmittel und ist nicht Teil des Produktionsimages.
