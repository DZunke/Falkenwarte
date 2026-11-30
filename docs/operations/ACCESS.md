# Eigentümerzugang und technische Tokens

Der Eigentümer arbeitet mit einer Browsersitzung. Ein Agent verwendet ein technisches Token, das an bestimmte Projekte und Berechtigungen gebunden ist. Du verwaltest beide Zugangsarten unter **Einstellungen**.

## Ein Token für ein Projekt ausstellen

1. Öffne **Technische Principals** und gib unter **Tokenname** an, welcher Client diesen Zugang bekommt.
2. Wähle unter **Projektzugriff** die Projekte und unter **Berechtigungen** die benötigten Aktionen. Für einen Client, der nur Themen eines Projekts lesen soll, reichen das betreffende Projekt und **Aufgaben lesen**. Für einen Agenten, der Themenanalyse und Planpunkte bearbeiten soll, wähle zusätzlich **Aufgaben bearbeiten**.
3. Lege die **Gültigkeit (Tage)** fest und wähle **Token ausstellen**.
4. Kopiere den angezeigten Wert in den vorgesehenen Client. Er wird nur bei der Ausstellung im Klartext angezeigt. HTTP und MCP erwarten den Wert als Bearer-Token im Authorization-Header. [Anbindung über HTTP und MCP](../API.md)

## Einen Zugang ersetzen oder beenden

Wähle unter **Technische Principals** beim betreffenden Zugang **Widerrufen**. Ab diesem Zeitpunkt akzeptiert Falkenwarte das Token bei der nächsten Anfrage nicht mehr. Für einen geplanten Wechsel kannst du ein neues Token ausstellen, im Client einsetzen und anschließend das bisherige widerrufen. Bei unzureichenden Rechten prüfst du neben der gewählten Berechtigung auch, ob die angesprochene Ressource zum freigegebenen Projekt gehört.

Das Token gewährt einem Agenten Rechte in Falkenwarte. Den Zugang von Falkenwarte zu T3 richtest du an der T3-Verbindung ein. [T3-Verbindungen und Agentrollen](../user/FIRST_AGENT_TASK.md)

**Aufgaben erfassen** (`topics.capture`) erlaubt eine MCP-Schnellerfassung. Wenn kein Projekt angegeben ist, entsteht ein Thema im persönlichen Eingang. Ein Token mit nur dieser Berechtigung kann den Eingang danach nicht lesen oder auflisten. Auch **Alle Projekte** umfasst nur zugeordnete Projekte; ungebundene Themen bleiben Eigentümerzugriff.

**Aufgaben lesen** (`topics.read`) erlaubt das Lesen von Themen in den freigegebenen Projekten. **Aufgaben bearbeiten** (`topics.write`) erlaubt dort Arbeitsauftrag, Analyseabschnitte, Planpunkte, Rückmeldungen und Bildanhänge zu ändern. Agenten können Planfortschritt melden, aber Planpunkte nicht freigeben und keinen T3-Lauf starten; diese Entscheidungen bleiben beim Eigentümer.

Für eine Reviewrolle kannst du **Verlauf lesen** (`history.read`) und **Quellenlinks bearbeiten** (`tasks.links.write`) hinzufügen. Einen Agentenbericht zum ausdrücklich gestarteten Auftrag erlaubst du mit **Ergebnismeldungen senden** (`runs.report`). [Agent-Skill und MCP-Zugang einrichten](../user/AGENT_SKILL.md)

## OpenAI für die Auftragsprüfung einrichten

1. Öffne **Einstellungen → Secret-Referenzen**. Gib eine **Bezeichnung** ein, zum Beispiel `Auftragsprüfung`, und füge einen OpenAI-API-Schlüssel unter **Zugangswert** ein. Speichere die Referenz.
2. Wähle die Referenz unter **OpenAI-Schlüssel für Aufgabenprüfung** und klicke auf **Einstellungen speichern**. Der Schlüssel benötigt Zugriff auf die Decisions API. Falkenwarte löst ihn erst beim Versand im Backend auf.
3. Öffne **Ausarbeitung → Auftragsprüfung** an einer Aufgabe und klicke auf **Auftrag prüfen**. Dabei erhält OpenAI den Auftrag und die geplanten Ergebnisse einschließlich Kommentaren, Quelladressen, Dateipfaden und Bildbeschreibungen. Bilddateien und referenzierte Dokumente bleiben im Projekt.
4. Mit **Deaktiviert** beendest du die Prüfung für künftige Ausarbeitungsaufträge. Ein bereits gestarteter Auftrag behält seine vereinbarte Prüfpflicht. [Aufgaben prüfen](../user/AUFGABEN.md#eine-ausarbeitung-prüfen)

## Das Eigentümerpasswort ändern

Gib unter **Passwort ändern** das aktuelle und ein neues Passwort mit mindestens zwölf Zeichen ein und wähle **Passwort aktualisieren**. Deine aktuelle Sitzung bleibt gültig. Andere aktive Eigentümersitzungen werden beendet. Die einmalige Ersteinrichtung und das Einrichtungstoken beschreibt die [Installationsanleitung](DEPLOYMENT_AND_CONFIGURATION.md).
