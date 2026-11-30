# Projekte und Tickets

Ein Projekt bündelt Themen und bestehende Tickets. Für neue Vorhaben arbeitest du auf **Themen**; das Projektboard bleibt eine zusätzliche Ansicht für Ticketabläufe.

## Themen eines Projekts

Wähle **Themen** und filtere nach dem Projekt, um seine offenen Vorhaben, Meilensteine und Tasks zu sehen. Du kannst ein Thema direkt in diesem Projekt erfassen oder zuerst ohne Projekt in der Themenliste speichern und später zuordnen.

Für Themen brauchst du kein Board. Das Projektboard ist über **Board** erreichbar, wenn du weiterhin Tickets nach Statusspalten verwalten möchtest.

## Projekt und Board einrichten

1. Öffne **Projekte** und wähle **Projekt anlegen**.
2. Vergib einen Namen und einen Kurznamen, der in Ticketkennungen erscheint.
3. Öffne das Projekt. Für Themen kannst du direkt zur gefilterten **Themen**-Ansicht wechseln.
4. Wenn du Tickets in Spalten verwalten möchtest, wähle **Board einrichten**, gib einen Boardnamen ein und bestätige mit **Board erstellen**. Lege Spalten mit den Statuswerten an, die deinen Arbeitsstand abbilden.

Die **Boardansicht** gruppiert Tickets nach Spalten. Die **Listenansicht** zeigt dieselben Tickets als Tabelle. Verwende die Suche oder Filter, um ein Ticket wiederzufinden.

Mit **Projektfelder** kannst du zusätzliche Ticketinformationen anlegen. Ein archiviertes Projekt bleibt lesbar, nimmt aber keine neuen Tickets an.

## Ticket anlegen und bewegen

Wähle **Neues Ticket** oder das Pluszeichen in einer Boardspalte und gib mindestens einen Titel ein. Ergänze Beschreibung, Priorität und Erfolgskriterien jetzt oder später.

Ziehe eine Karte in eine andere Spalte oder öffne ihr Aktionsmenü und wähle einen Status. Beide Wege ändern dasselbe Ticket. Unter **Spalten bearbeiten** kannst du Spaltennamen und WIP-Limits anpassen.

Im Reiter **Verlauf** siehst du, wer einen Ticketwert wann geändert hat. Bei wiederherstellbaren Revisionen kannst du eine Änderung zurücknehmen. Ist die Erweiterung **Linknotizen** aktiviert, findest du ihre Notizen zu den Links des Tickets in einem eigenen Reiter.

## Agentenarbeit manuell starten

Öffne ein Ticket und wähle **Ausführung**. Wähle eine freigegebene Agentrolle und prüfe den angezeigten T3-Zielnamen. Klicke auf **Agent zuordnen**, um die Rolle am Ticket zu speichern. Erst **Auftrag starten** sendet die Aufgabe an T3.

Ein Agent kann ein Ticket über den Falkenwarte-MCP-Server erstellen. Es erhält den Standardstatus des Projekts. Den gewünschten Agenten startest du anschließend selbst im Ticket.

## Ergebnis prüfen und abschließen

Unter **Ausführung → Aufträge dieses Tickets** kannst du aktuelle und frühere Läufe lesen, einen Ergebnisbericht öffnen und den zugehörigen T3-Thread aufrufen. Ein Bericht hält fest, was der Agent meldet und welche Prüfungen er ausgeführt hat. Falkenwarte führt diese Prüfungen nicht selbst aus.

Unter **Details → Erfolgskriterien** bestätigst du persönlich jeden belegten Nachweis mit einer Begründung. Wenn ein Nachweis noch keinem Kriterium zugeordnet ist, kannst du ihn dort zuordnen.

Setze das Ticket selbst auf **Erledigt**, wenn du die Arbeit abgenommen hast. Ein abgeschlossener Agentenlauf verschiebt das Ticket nicht automatisch.

## Fehlerhilfe

| Anzeige oder Problem | Was du tun kannst |
| --- | --- |
| Eine Agentrolle fehlt im Ticket | Prüfe unter **Agentrollen**, ob die Rolle aktiviert ist und Zugriff auf dieses Projekt hat. |
| Der T3-Start schlägt fehl | Prüfe unter **Agents & T3** die Verbindung, Anmeldung und Providerverfügbarkeit. |
| Ein Agent kann Ticket oder Übergabe nicht lesen | Prüfe den MCP-Token, seine Projektfreigabe und ob der Agent den Skill im T3-Projekt geladen hat. |
| Das Speichern meldet einen Versionskonflikt | Lies den neu geladenen Stand, übernimm nötige eigene Änderungen erneut und speichere erst danach. |
| Ein Erfolgskriterium ist noch offen | Öffne das Kriterium, prüfe die verknüpften Nachweise und bestätige es mit einer Begründung. |

Siehe auch [T3 verbinden und den ersten Agentenauftrag starten](FIRST_AGENT_TASK.md) und [Agent-Skill und MCP einrichten](AGENT_SKILL.md).
