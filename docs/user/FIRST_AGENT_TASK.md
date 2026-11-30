# Von der Einrichtung zum ersten T3-Auftrag

Diese Anleitung verbindet Falkenwarte und T3, richtet eine Agentrolle samt MCP ein und startet einen Agentenauftrag aus einem Ticket. Du löst den Start selbst im Ticket aus.

## 1. In Falkenwarte anmelden

Öffne Falkenwarte im Browser. Bei der ersten Einrichtung brauchst du das einmalige Einrichtungstoken. Lies es im Repository-Terminal mit `docker compose exec -T app cat /data/setup-token` aus und gib es im Browser ein. Lege danach dein Eigentümerpasswort fest und melde dich an. [Falkenwarte installieren und einrichten](../operations/DEPLOYMENT_AND_CONFIGURATION.md)

## 2. T3 verbinden und Projekte laden

Öffne **Agents & T3**. Trage unter **Verbindung hinzufügen** einen Namen und die kanonische HTTPS-Adresse deines T3-Servers ein. Gib nur Origin und Port an; Falkenwarte ergänzt `/mcp` selbst. Klicke auf **Verbindung speichern**.

Klicke auf **Bei T3 anmelden** und schließe die Anmeldung ab. Sobald Falkenwarte **Autorisiert** anzeigt, wähle **Verbindung testen**. Warte auf das Ergebnis für Netzwerk, Anmeldung, MCP und Fähigkeiten. Klicke bei erfolgreicher Prüfung auf **Projekte laden**.

**Windows-App mit WSL-Backend:** Trage die Adresse ein, die aus dem Falkenwarte-Container den T3-Server erreicht. `localhost` im Container bezeichnet den Container selbst, nicht die Windows-App oder den WSL-Host. Verwende einen Hostnamen oder eine IP-Adresse, die im Container erreichbar ist, zum Beispiel `host.docker.internal`, falls deine Docker-Umgebung diesen Namen auflöst. T3 muss an dieser Adresse lauschen; eine nur in WSLs `localhost` erreichbare Instanz genügt nicht. Das Verbindungsfeld akzeptiert HTTPS; HTTP ist nur für den isolierten Testdienst `http://t3-mock` freigegeben.

## 3. Ein Falkenwarte-Projekt mit T3 verbinden

Klicke in der Zeile deines T3-Projekts auf **Projekt verbinden**. Wähle **Neues Falkenwarte-Projekt anlegen** oder **Vorhandenes Projekt wählen** und schließe die Verbindung mit **Projekt anlegen und verbinden** beziehungsweise **Projekt verbinden** ab. Unter **Verbunden** erscheint ein Link mit dem Namen deines Falkenwarte-Projekts; öffne ihn.

Richte dort über **Board einrichten** das erste Board ein, falls es noch keines gibt.

## 4. Eine Agentrolle einrichten

Öffne **Agentrollen** und fülle die Karte **Rolle hinzufügen** aus. Gib der Rolle einen Namen, den du im Ticket erkennst, zum Beispiel `Waldemar`.

Wähle die aktive **T3-Verbindung** und unter **Erlaubte Projekte** das Projekt, in dem du den Agenten verwenden willst. **Alle Projekte** schließt aktuelle und künftige Falkenwarte-Projekte ein, sofern sie mit genau dieser T3-Verbindung verbunden sind.

Unter **Ausführungsziel in T3** kannst du den **T3-Projektstandard** oder eine bestimmte **T3-Providerinstanz** mit ihrem Modell wählen. Die Providerinstanz-Slugs unterscheiden mehrere gleichartige Installationen. Wenn T3 ein Reasoning-Level bereitstellt, wähle es oder übernimm **T3-Standard**. Klicke auf **Rolle anlegen** und prüfe, dass **Konfiguration bereit** angezeigt wird. [Agentrollen im Detail](AGENT_SKILL.md)

## 5. Einen MCP-Zugang für den Agenten ausstellen

Öffne **Einstellungen → Technische Principals** und wähle **Token ausstellen**. Vergib einen Namen und erlaube den Zugriff auf dein Projekt oder aktiviere **Alle Projekte**, wenn der Agent alle aktuellen und künftigen Projekte lesen darf. Wähle für den ersten Auftrag **Tickets lesen**, **Aufträge lesen** und **Ergebnismeldungen senden**. Der Agent kann damit Kontext lesen und Ergebnisberichte senden. Wenn er auch Tickets über MCP erstellen soll, ergänze **Tickets bearbeiten**.

Kopiere den Token einmalig in deinen Passwortmanager. Füge ihn nicht in den Chat oder in die Projektdateien ein.

## 6. Skill und MCP im T3-Projekt einrichten

Öffne **Agents & T3 → Skill herunterladen**. Kopiere `SKILL.md` in das Projektverzeichnis, das die T3-Agenten öffnen. Für Codex heißt der Pfad `.agents/skills/falkenwarte/SKILL.md`. [Installationspfade für weitere Provider](AGENT_SKILL.md#im-zielprojekt-installieren)

Für Codex ergänze in der `.codex/config.toml` des Zielprojekts den MCP-Server. Behalte die übrigen Einstellungen der Datei bei. Bei der lokalen Standardinstallation lautet der Eintrag:

```toml
[mcp_servers.falkenwarte]
url = "https://localhost:8443/mcp"
bearer_token_env_var = "FALKENWARTE_MCP_TOKEN"
```

Setze `FALKENWARTE_MCP_TOKEN` in der Umgebung der Codex-Providerinstanz in T3 auf den zuvor ausgestellten Wert. Für das lokale Falkenwarte-Zertifikat benötigt Codex zusätzlich die öffentliche CA-Datei in `CODEX_CA_CERTIFICATE`. [Zertifikat kopieren und Codex einrichten](AGENT_SKILL.md#codex)

Für Pi oder Claude Code verwende deren MCP-Konfigurationsdatei und Skill-Pfad. Setze das Token in die Umgebung der jeweiligen T3-Providerinstanz. [Pi einrichten](AGENT_SKILL.md#pi) · [Claude Code einrichten](AGENT_SKILL.md#claude-code)

## 7. Den MCP-Zugang lesend prüfen

Öffne dein Projektboard und kopiere die Projekt-ID aus der Adresse. Starte in T3 im Zielprojekt einen neuen Thread mit der gewählten Providerinstanz und sende diese Nachricht mit deiner ID:

```text
Rufe beim MCP-Server falkenwarte das Werkzeug tasks_list mit project_id <Projekt-ID> und limit 1 auf. Zeige mir das Ergebnis des Werkzeugaufrufs. Ändere nichts.
```

`isError: false` bestätigt, dass der Agent Falkenwarte erreicht hat. Auf einem leeren Board steht `items: []`. Bei abgewiesenem Zugriff prüfe Token, Projektfreigabe und **Tickets lesen**. [Verbindungsprüfung für den Agenten](AGENT_SKILL.md#verbindung-im-zielprojekt-prüfen)

## 8. Ein Ticket anlegen

Wähle auf dem Projektboard **Neues Ticket** und gib einen Titel, eine Beschreibung und prüfbare Erfolgskriterien ein. Setze das Ticket auf **Bereit**, wenn es im Status **Backlog** angelegt wurde.

Wähle danach **Ausführung**, wenn du eine Agentrolle zuordnen möchtest. Die Zuordnung hält fest, wen du für die Aufgabe vorgesehen hast, startet aber keinen T3-Auftrag.

## 9. Den Agenten manuell starten

Öffne das Ticket und wechsle zu **Ausführung**. Wähle die Agentrolle und klicke auf **Agent zuordnen**, um die Auswahl zu speichern. Unter **T3-Ziel** siehst du die gespeicherte Auswahl. Bei einer benannten Providerinstanz stehen dort auch Modell und Reasoning-Level. Klicke erst auf **Auftrag starten**, wenn der Agent arbeiten soll.

Unter **Aufträge dieses Tickets** siehst du zunächst die Übertragung, dann den T3-Status. Mit **Aktualisieren** kannst du den Stand neu laden. T3-Berechtigungsanfragen bestätigst du im zugehörigen T3-Thread.

## 10. Ergebnis prüfen und Ticket abschließen

Lies unter **Ausführung** den Ergebnisbericht. Unter **Details → Gemeldete Nachweise** findest du Prüfberichte des Agents. Sie dokumentieren tatsächlich gemeldete Befunde; Falkenwarte führt darin genannte Tests nicht selbst aus.

Öffne unter **Details → Erfolgskriterien** die Kriterien, die du anhand der Nachweise geprüft hast. Klicke auf **Bestätigen**, schreibe eine Begründung und wähle **Fachlich bestätigen**. Danach kannst du das Ticket selbst auf **Erledigt** setzen.

Der Agent kann den Ticketkontext über Falkenwarte MCP lesen und das Ergebnis zurückmelden. Nur du kannst den Agentenlauf im Ticket starten und die fachliche Abnahme des Tickets vornehmen.
