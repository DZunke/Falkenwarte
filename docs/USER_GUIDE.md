# Benutzerhandbuch

Falkenwarte sammelt deine Projekte, Tickets und Ergebnisse. Für Aufträge an T3 wählst du selbst einen Agenten aus und startest ihn im Ticket.

## Erste Schritte

1. Melde dich mit dem Eigentümerpasswort an. Beim ersten Aufruf richtest du das Eigentümerkonto mit dem Einrichtungstoken ein.
2. Öffne **Projekte** und wähle **Projekt anlegen**. Gib einen Namen und einen Kurznamen ein.
3. Öffne dein Projekt und wähle **Board einrichten**, falls noch kein Board vorhanden ist.
4. Lege mit **Neues Ticket** eine Aufgabe mit Titel und Beschreibung an. Ergänze prüfbare Erfolgskriterien, wenn du ein Ergebnis daran abnehmen möchtest.
5. Öffne das Ticket und wähle unter **Ausführung** eine freigegebene Agentrolle. **Agent zuordnen** merkt die Auswahl vor; **Auftrag starten** sendet die Aufgabe erst nach deinem Klick an T3.

## T3 und Agenten verbinden

Unter **Agents & T3** verbindest du Falkenwarte mit deiner T3-Instanz. Unter **Agentrollen** legst du Agenten mit einer Providerinstanz und einem Modell an. Jede Agentrolle kann nur für die erlaubten Projekte gestartet werden.

Der Agent benötigt zusätzlich einen eigenen Falkenwarte-MCP-Zugang, um Ticket und Arbeitskontext zu lesen und sein Ergebnis zurückzumelden. Richte dafür Token, Projekt-Skill und MCP-Server im T3-Projekt ein. [Schritt-für-Schritt-Anleitung für den ersten T3-Auftrag](user/FIRST_AGENT_TASK.md) · [Agent-Skill und MCP einrichten](user/AGENT_SKILL.md)

## Arbeit am Ticket

Unter **Details** bearbeitest du Beschreibung, Status, Erfolgskriterien und Projektfelder.

Unter **Ausführung** wählst du eine freigegebene Agentrolle und klickst auf **Agent zuordnen**. Das speichert die Auswahl für dieses Ticket, startet aber noch keinen Auftrag. Mit **Auftrag starten** sendest du das Ticket ausdrücklich an T3. Unter **Aufträge dieses Tickets** siehst du den Stand, den T3-Link und den Ergebnisbericht.

Der Agentenbericht und seine Nachweise belegen, was der Agent meldet. Prüfe sie selbst. Unter **Details → Erfolgskriterien** bestätigst du ein Kriterium mit einer Begründung, wenn die vorliegenden Nachweise dich überzeugen.

Setze das Ticket selbst auf **Erledigt**, sobald du mit dem Ergebnis zufrieden bist. Ein erfolgreicher Agentenlauf schließt das Ticket nicht automatisch.

## Navigation

Die Hauptnavigation enthält **Übersicht**, **Projekte**, **Agents & T3**, **Agentrollen** und **Erweiterungen**. **Einstellungen** und **Dokumentation** stehen am unteren Rand. Auf schmalen Bildschirmen öffnest du sie über die Menüschaltfläche oben links.

Mit **Ctrl+K** oder **⌘K** suchst du Projekte, Ticketkennungen und Titel. Die Übersicht zeigt offene Tickets, aktive und abgeschlossene T3-Aufträge sowie gemeldete Laufprobleme.

## Wenn etwas nicht klappt

Öffne bei einem Ticketfehler den angezeigten Hinweis und lade den aktuellen Stand neu, bevor du eine Änderung wiederholst. Bei einem Versionskonflikt zeigt Falkenwarte den neueren Stand und behält den eigenen Entwurf soweit möglich. Vergleiche beide Fassungen, bevor du speicherst.

Wenn T3 nicht erreichbar ist, prüfe unter **Agents & T3** den Verbindungsstatus und das Ergebnis der Verbindungsprüfung. Wenn ein Agent ein Ticket oder seine Übergabe nicht lesen kann, prüfe den MCP-Servereintrag im Zielprojekt, die Tokenfreigabe und den Zugriff auf das betreffende Projekt.

Wenn die Oberfläche nicht geladen werden kann, wähle **Erneut versuchen** oder **Erneut laden**. Bleibt Falkenwarte nicht erreichbar, prüfe die [Anleitung zur Statusprüfung](OPERATIONS.md#status-prüfen) oder bitte den Betreiber um Hilfe.
