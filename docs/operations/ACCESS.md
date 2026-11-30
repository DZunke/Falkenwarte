# Eigentümerzugang und technische Tokens

Der Eigentümer arbeitet mit einer Browsersitzung. Ein Agent verwendet ein technisches Token, das an bestimmte Projekte und Berechtigungen gebunden ist. Du verwaltest beide Zugangsarten unter **Einstellungen**.

## Ein Token für ein Projekt ausstellen

1. Öffne **Technische Principals** und gib unter **Tokenname** an, welcher Client diesen Zugang bekommt.
2. Wähle unter **Projektzugriff** die Projekte und unter **Berechtigungen** die benötigten Aktionen. Für einen Client, der nur Themen eines Projekts lesen soll, reichen das betreffende Projekt und **Themen lesen**. Für einen Agenten, der Themenanalyse und Planpunkte bearbeiten soll, wähle zusätzlich **Themen und Pläne bearbeiten**.
3. Lege die **Gültigkeit (Tage)** fest und wähle **Token ausstellen**.
4. Kopiere den angezeigten Wert in den vorgesehenen Client. Er wird nur bei der Ausstellung im Klartext angezeigt. HTTP und MCP erwarten den Wert als Bearer-Token im Authorization-Header. [Anbindung über HTTP und MCP](../API.md)

## Einen Zugang ersetzen oder beenden

Wähle unter **Technische Principals** beim betreffenden Zugang **Widerrufen**. Ab diesem Zeitpunkt akzeptiert Falkenwarte das Token bei der nächsten Anfrage nicht mehr. Für einen geplanten Wechsel kannst du ein neues Token ausstellen, im Client einsetzen und anschließend das bisherige widerrufen. Bei unzureichenden Rechten prüfst du neben der gewählten Berechtigung auch, ob die angesprochene Ressource zum freigegebenen Projekt gehört.

Das Token gewährt einem Agenten Rechte in Falkenwarte. Den Zugang von Falkenwarte zu T3 richtest du an der T3-Verbindung ein. [T3-Verbindungen und Agentrollen](../user/FIRST_AGENT_TASK.md)

**Themen erfassen** (`topics.capture`) erlaubt eine MCP-Schnellerfassung. Wenn kein Projekt angegeben ist, entsteht ein Thema im persönlichen Eingang. Ein Token mit nur dieser Berechtigung kann den Eingang danach nicht lesen oder auflisten. Auch **Alle Projekte** umfasst nur zugeordnete Projekte; ungebundene Themen bleiben Eigentümerzugriff.

**Themen lesen** (`topics.read`) erlaubt das Lesen von Themen in den freigegebenen Projekten. **Themen und Pläne bearbeiten** (`topics.write`) erlaubt dort Arbeitsauftrag, Analyseabschnitte, Planpunkte, Rückmeldungen und Bildanhänge zu ändern. Agenten können Planfortschritt melden, aber Planpunkte nicht freigeben und keinen T3-Lauf starten; diese Entscheidungen bleiben beim Eigentümer.

Für eine Reviewrolle kannst du zusätzlich **Nachweise lesen** (`evidence.read`) auswählen. Damit kann sie die einzelnen Nachweise zu den IDs aus ihrer Übergabe über `evidence_get` lesen. **Nachweise melden** (`evidence.report`) erlaubt eigenständige Nachweismeldungen. Für die Belege innerhalb eines gewöhnlichen Ergebnisberichts reicht `runs.report`. [Agent-Skill und MCP-Zugang einrichten](../user/AGENT_SKILL.md)

## Das Eigentümerpasswort ändern

Gib unter **Passwort ändern** das aktuelle und ein neues Passwort mit mindestens zwölf Zeichen ein und wähle **Passwort aktualisieren**. Deine aktuelle Sitzung bleibt gültig. Andere aktive Eigentümersitzungen werden beendet. Die einmalige Ersteinrichtung und das Einrichtungstoken beschreibt die [Installationsanleitung](DEPLOYMENT_AND_CONFIGURATION.md).
