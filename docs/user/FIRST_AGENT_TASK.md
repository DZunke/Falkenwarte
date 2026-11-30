# Von der T3-Einrichtung zur ersten Aufgabe

Verbinde T3 mit einem Projekt, richte die Agentrolle ein und lass dir einen Arbeitsplan vorschlagen.

## 1. In Falkenwarte anmelden

Öffne Falkenwarte im Browser. Bei der ersten Einrichtung brauchst du das einmalige Einrichtungstoken. Lies es im Repository-Terminal mit `docker compose exec -T app cat /data/setup-token` aus und gib es im Browser ein. Lege danach dein Eigentümerpasswort fest und melde dich an. [Falkenwarte installieren und einrichten](../operations/DEPLOYMENT_AND_CONFIGURATION.md)

## 2. T3 verbinden und Projekte laden

Öffne **Agents & T3**. Trage unter **Verbindung hinzufügen** einen Namen und die kanonische HTTPS-Adresse deines T3-Servers ein. Gib nur Origin und Port an; Falkenwarte ergänzt `/mcp` selbst. Klicke auf **Verbindung speichern**.

Klicke auf **Bei T3 anmelden** und schließe die Anmeldung ab. Sobald Falkenwarte **Autorisiert** anzeigt, wähle **Verbindung testen**. Warte auf das Ergebnis für Netzwerk, Anmeldung, MCP und Fähigkeiten. Klicke bei erfolgreicher Prüfung auf **Projekte laden**.

**Windows-App mit WSL-Backend:** Trage die Adresse ein, die aus dem Falkenwarte-Container den T3-Server erreicht. `localhost` im Container bezeichnet den Container selbst, nicht die Windows-App oder den WSL-Host. Verwende einen Hostnamen oder eine IP-Adresse, die im Container erreichbar ist, zum Beispiel `host.docker.internal`, falls deine Docker-Umgebung diesen Namen auflöst. T3 muss an dieser Adresse lauschen; eine nur in WSLs `localhost` erreichbare Instanz genügt nicht. Das Verbindungsfeld akzeptiert HTTPS; HTTP ist nur für den isolierten Testdienst `http://t3-mock` freigegeben.

## 3. Ein Falkenwarte-Projekt mit T3 verbinden

Klicke in der Zeile deines T3-Projekts auf **Projekt verbinden**. Wähle **Neues Falkenwarte-Projekt anlegen** oder **Vorhandenes Projekt wählen** und schließe die Verbindung mit **Projekt anlegen und verbinden** beziehungsweise **Projekt verbinden** ab. Unter **Verbunden** erscheint ein Link zu deinem Falkenwarte-Projekt.


## 4. Eine Agentrolle einrichten

Öffne **Agentrollen** und fülle die Karte **Rolle hinzufügen** aus. Gib der Rolle einen Namen, den du bei der Ausarbeitung erkennst, zum Beispiel `Waldemar`.

Wähle die aktive **T3-Verbindung** und unter **Erlaubte Projekte** das Projekt, in dem du den Agenten verwenden willst. **Alle Projekte** schließt aktuelle und künftige Falkenwarte-Projekte ein, sofern sie mit genau dieser T3-Verbindung verbunden sind.

Unter **Ausführungsziel in T3** kannst du den **T3-Projektstandard** oder eine bestimmte **T3-Providerinstanz** mit ihrem Modell wählen. Die Providerinstanz-Slugs unterscheiden mehrere gleichartige Installationen. Wenn T3 ein Reasoning-Level bereitstellt, wähle es oder übernimm **T3-Standard**. Klicke auf **Rolle anlegen** und prüfe, dass **Konfiguration bereit** angezeigt wird. [Agentrollen im Detail](AGENT_SKILL.md)

## 5. Einen MCP-Zugang für den Agenten ausstellen

Öffne **Einstellungen → Technische Principals**. Vergib einen Namen und erlaube den Zugriff auf das Projekt, in dem die Aufgaben liegen. **Alle Projekte** umfasst auch künftig angelegte Projekte. Die Projektfreigabe des Tokens und die Projektfreigabe der Agentrolle müssen unabhängig voneinander passen.

Für eine Ausarbeitung wähle **Aufgaben lesen**, **Aufgaben bearbeiten**, **Aufträge lesen** und **Ergebnismeldungen senden**. Ergänze **Aufgaben erfassen**, wenn der Agent auch neue Gedanken über MCP speichern soll. Für ein Token, das nur ungebundene Gedanken erfasst, genügt **Aufgaben erfassen** bei leerer Projektwahl. Nur du kannst diese Aufgabe später lesen und einem Projekt zuordnen.

Klicke auf **Token ausstellen**, kopiere den geheimen Wert in deinen Passwortmanager und verwende ihn in der Providerumgebung. Die Planfreigabe und der Start eines T3-Auftrags bleiben Handlungen im Falkenwarte-Frontend.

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

Klicke unter **Projekte** bei deinem Projekt auf **Aufgaben öffnen**. Kopiere in seiner Aufgabenliste den Wert nach `project=` aus der Adresse. Starte in T3 im Zielprojekt einen neuen Thread mit der Providerinstanz deiner Agentrolle und sende diese Nachricht mit deiner Projekt-ID:

```text
Rufe beim MCP-Server falkenwarte das Werkzeug topics_list mit project_id <Projekt-ID> und limit 1 auf. Zeige mir das Ergebnis des Werkzeugaufrufs. Ändere nichts.
```

`isError: false` bestätigt, dass der Agent Falkenwarte erreicht und das Projekt lesen kann. Wenn noch keine offenen Aufgaben existieren, steht in `items` eine leere Liste. Bei abgewiesenem Zugriff prüfe Token, Projektfreigabe und das Recht **Aufgaben lesen**. [Verbindungsprüfung für den Agenten](AGENT_SKILL.md#verbindung-im-zielprojekt-prüfen)

## 8. Die erste Aufgabe anlegen

Öffne **Aufgaben → Aufgabe anlegen**, wähle das gebundene Projekt und gib einen Titel ein, etwa „Quellenhinweise für die Zeitung prüfen“. Ergänze den gewünschten Arbeitsauftrag. Wähle bei Bedarf einen Aufgabentyp für die Ausarbeitung und speichere.

## 9. Die Ausarbeitung starten

Öffne **Aufträge → Ausarbeitung starten**, wähle deine eingerichtete Rolle und gib als Auftrag beispielsweise „Lies die vorhandene Dokumentation und schlage prüfbare Änderungen vor. Ändere noch keine Dateien.“ ein. Klicke auf **Auftrag starten**. Nach dem Lauf findest du den Vorschlag unter **Ausarbeitung** und seine Aufgaben unter **Plan**. Mit eingerichteter OpenAI-Prüfung liest du die Rückfragen und Antworten unter **Ausarbeitung → Auftragsprüfung**. [Eine Ausarbeitung prüfen](AUFGABEN.md#eine-ausarbeitung-prüfen)

## 10. Den Vorschlag prüfen und umsetzen

Öffne einen vorgeschlagenen Punkt. Unter **Verbindungen** siehst du seine Voraussetzungen, unter **Kommentare** kannst du eine weitere Runde vorbereiten. Mit **Unteraufgabe** ergänzt du selbst Arbeit. Gib einen passenden Punkt frei, öffne **Aufträge → Umsetzung starten**, wähle die Rolle und klicke auf **Auftrag starten**. Bei einem Zweig umfasst das den ganzen freigegebenen Teilbaum.

Prüfe anschließend den Bericht unter **Aufträge** und den Fortschritt unter **Plan**. Weitere Zweige kannst du später getrennt freigeben. [Aufgaben festhalten und ordnen](AUFGABEN.md)
