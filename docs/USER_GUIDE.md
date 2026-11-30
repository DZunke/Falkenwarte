# Benutzerhandbuch

Falkenwarte sammelt Themen, Projekte, Pläne und Agentenergebnisse. Du kannst Arbeit erst als Thema festhalten, die Planung mit Agents ausarbeiten und einzelne freigegebene Schritte manuell an T3 übergeben.

## Erste Schritte

1. Melde dich mit dem Eigentümerpasswort an. Beim ersten Aufruf richtest du das Eigentümerkonto mit dem Einrichtungstoken ein.
2. Öffne **Themen** oder **Übersicht**. Trage in **Neues Thema** einen Titel ein und klicke auf **Erfassen**; Details und Projekt kannst du gleich oder später ergänzen.
3. Lege unter **Themenarten** eine Ausarbeitungsvorlage an, wenn du für wiederkehrende Aufgaben feste Analyseabschnitte oder Bildentwürfe brauchst.
4. Öffne ein Thema, ergänze den Auftrag und starte **Ausarbeitung starten**, wenn ein Agent recherchieren und einen Plan vorschlagen soll.
5. Prüfe die Planpunkte, ergänze bei Bedarf selbst Meilensteine oder Tasks und gib frei, was ein Agent bearbeiten darf. **Agent beauftragen** startet den nächsten Auftrag erst nach deiner Auswahl.

## T3 und Agenten verbinden

Unter **Agents & T3** verbindest du Falkenwarte mit deiner T3-Instanz. Unter **Agentrollen** legst du Agenten mit einer Providerinstanz und einem Modell an. Jede Agentrolle kann nur für die erlaubten Projekte gestartet werden.

Ein Agent benötigt zusätzlich einen eigenen Falkenwarte-MCP-Zugang, um Themen im erlaubten Projekt zu lesen, den Plan auszuarbeiten und sein Ergebnis zurückzumelden. Richte dafür Token, Projekt-Skill und MCP-Server im T3-Projekt ein. [Erste Themenausarbeitung mit T3](user/FIRST_AGENT_TASK.md) · [Themen festhalten und ausarbeiten](user/THEMEN.md) · [Agent-Skill und MCP einrichten](user/AGENT_SKILL.md)

## Projekte und Boards

Ein Projekt ist der Arbeitskontext für Themen und kann mit einem T3-Projekt verbunden sein. Das Board bleibt als zusätzliche Ansicht für bestehende Tickets verfügbar. [Projekte, Boards und Tickets](user/PROJECTS_AND_TICKETS.md)

Die Arbeitsübersicht **Themen** zeigt standardmäßig offene Arbeit über Projekte hinweg. Suche und Filter gelten für Themen sowie ihre Meilensteine und Tasks. Unter **Ohne Projekt** findest du Ideen, die du noch keinem Arbeitskontext zugeordnet hast. Die separate **Übersicht** zeigt Projekt- und T3-Statistiken sowie eine Schnellerfassung.

## Navigation

Die Hauptnavigation enthält **Themen**, **Übersicht**, **Themenarten**, **Projekte**, **Agents & T3**, **Agentrollen** und **Erweiterungen**. **Einstellungen** und **Dokumentation** stehen am unteren Rand.

Mit **Ctrl+K** oder **⌘K** öffnest du die Volltextsuche über Themen, Meilensteine, Tasks, Projekte und Tickets. Die Themenübersicht hat zusätzlich Filter für Zustand, Projekt und Themenart.

## Wenn etwas nicht klappt

Öffne bei einem Fehler den angezeigten Hinweis und lade den aktuellen Stand neu, bevor du eine Änderung wiederholst. Bei einem Versionskonflikt zeigt Falkenwarte den neueren Stand und behält den eigenen Entwurf soweit möglich. Vergleiche beide Fassungen, bevor du speicherst.

Wenn T3 nicht erreichbar ist, prüfe unter **Agents & T3** den Verbindungsstatus und das Ergebnis der Verbindungsprüfung. Wenn ein Agent ein Thema nicht lesen kann, prüfe den MCP-Servereintrag im Zielprojekt, die Tokenfreigabe und den Zugriff auf das betreffende Projekt.

Wenn die Oberfläche nicht geladen werden kann, wähle **Erneut versuchen** oder **Erneut laden**. Bleibt Falkenwarte nicht erreichbar, prüfe die [Anleitung zur Statusprüfung](OPERATIONS.md#status-prüfen) oder bitte den Betreiber um Hilfe.
