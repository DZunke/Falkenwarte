# Von der T3-Einrichtung zur ersten Themenausarbeitung

Mit dieser Anleitung verbindest du T3 und Falkenwarte, richtest eine Agentrolle und den MCP-Zugang ein und lässt einen Agenten einen Themenplan vorschlagen. Du prüfst den Vorschlag und entscheidest selbst, welche einzelnen Planpunkte freigegeben und gestartet werden. Ein Board ist dafür nicht erforderlich.

## 1. In Falkenwarte anmelden

Öffne Falkenwarte im Browser. Bei der ersten Einrichtung brauchst du das einmalige Einrichtungstoken. Lies es im Repository-Terminal mit `docker compose exec -T app cat /data/setup-token` aus und gib es im Browser ein. Lege danach dein Eigentümerpasswort fest und melde dich an. [Falkenwarte installieren und einrichten](../operations/DEPLOYMENT_AND_CONFIGURATION.md)

## 2. T3 verbinden und Projekte laden

Öffne **Agents & T3**. Trage unter **Verbindung hinzufügen** einen Namen und die kanonische HTTPS-Adresse deines T3-Servers ein. Gib nur Origin und Port an; Falkenwarte ergänzt `/mcp` selbst. Klicke auf **Verbindung speichern**.

Klicke auf **Bei T3 anmelden** und schließe die Anmeldung ab. Sobald Falkenwarte **Autorisiert** anzeigt, wähle **Verbindung testen**. Warte auf das Ergebnis für Netzwerk, Anmeldung, MCP und Fähigkeiten. Klicke bei erfolgreicher Prüfung auf **Projekte laden**.

**Windows-App mit WSL-Backend:** Trage die Adresse ein, die aus dem Falkenwarte-Container den T3-Server erreicht. `localhost` im Container bezeichnet den Container selbst, nicht die Windows-App oder den WSL-Host. Verwende einen Hostnamen oder eine IP-Adresse, die im Container erreichbar ist, zum Beispiel `host.docker.internal`, falls deine Docker-Umgebung diesen Namen auflöst. T3 muss an dieser Adresse lauschen; eine nur in WSLs `localhost` erreichbare Instanz genügt nicht. Das Verbindungsfeld akzeptiert HTTPS; HTTP ist nur für den isolierten Testdienst `http://t3-mock` freigegeben.

## 3. Ein Falkenwarte-Projekt mit T3 verbinden

Klicke in der Zeile deines T3-Projekts auf **Projekt verbinden**. Wähle **Neues Falkenwarte-Projekt anlegen** oder **Vorhandenes Projekt wählen** und schließe die Verbindung mit **Projekt anlegen und verbinden** beziehungsweise **Projekt verbinden** ab. Unter **Verbunden** erscheint ein Link zu deinem Falkenwarte-Projekt.

Ein T3-Projekt ist nötig, wenn ein Agent den dortigen Code untersuchen oder ändern soll. Du musst dafür kein Board einrichten; Themen und Planpunkte werden auf der Seite **Themen** verwaltet.

## 4. Eine Agentrolle einrichten

Öffne **Agentrollen** und fülle die Karte **Rolle hinzufügen** aus. Gib der Rolle einen Namen, den du bei der Themenausarbeitung erkennst, zum Beispiel `Waldemar`.

Wähle die aktive **T3-Verbindung** und unter **Erlaubte Projekte** das Projekt, in dem du den Agenten verwenden willst. **Alle Projekte** schließt aktuelle und künftige Falkenwarte-Projekte ein, sofern sie mit genau dieser T3-Verbindung verbunden sind.

Unter **Ausführungsziel in T3** kannst du den **T3-Projektstandard** oder eine bestimmte **T3-Providerinstanz** mit ihrem Modell wählen. Die Providerinstanz-Slugs unterscheiden mehrere gleichartige Installationen. Wenn T3 ein Reasoning-Level bereitstellt, wähle es oder übernimm **T3-Standard**. Klicke auf **Rolle anlegen** und prüfe, dass **Konfiguration bereit** angezeigt wird. [Agentrollen im Detail](AGENT_SKILL.md)

## 5. Einen MCP-Zugang für den Agenten ausstellen

Öffne **Einstellungen → Technische Principals**. Vergib einen Namen und erlaube den Zugriff auf das Projekt, in dem die Themen liegen. **Alle Projekte** umfasst auch künftig angelegte Projekte. Die Projektfreigabe des Tokens und die Projektfreigabe der Agentrolle müssen unabhängig voneinander passen.

Für eine Themenausarbeitung wähle **Themen lesen**, **Themen und Pläne bearbeiten**, **Aufträge lesen** und **Ergebnismeldungen senden**. Ergänze **Themen erfassen**, wenn der Agent auch neue Gedanken über MCP speichern soll. Für ein Token, das nur ungebundene Gedanken erfasst, genügt **Themen erfassen** bei leerer Projektwahl; dieser Zugang kann sein Inbox-Thema danach nicht selbst lesen.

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

Öffne in Falkenwarte **Themen**, wähle das Projekt im Filter und kopiere aus der Adresse den Wert nach `project=`. Starte in T3 im Zielprojekt einen neuen Thread mit der Providerinstanz deiner Agentrolle und sende diese Nachricht mit deiner Projekt-ID:

```text
Rufe beim MCP-Server falkenwarte das Werkzeug topics_list mit project_id <Projekt-ID> und limit 1 auf. Zeige mir das Ergebnis des Werkzeugaufrufs. Ändere nichts.
```

`isError: false` bestätigt, dass der Agent Falkenwarte erreicht und das Projekt lesen kann. Wenn noch keine offenen Themen existieren, steht in `items` eine leere Liste. Bei abgewiesenem Zugriff prüfe Token, Projektfreigabe und das Recht **Themen lesen**. [Verbindungsprüfung für den Agenten](AGENT_SKILL.md#verbindung-im-zielprojekt-prüfen)

## 8. Optional eine Themenart einrichten

Öffne **Themenarten**, wenn die Ausarbeitung wiederkehrende Abschnitte oder Bildentwürfe braucht. Lege mit **Themenart anlegen** einen Grundauftrag und die gewünschten Abschnitte an. Markiere Abschnitte als erforderlich und wähle **Bild / Mockup**, wenn der Agent dafür ein Bild einreichen soll. Für eine erste allgemeine Recherche kannst du diesen Schritt überspringen.

## 9. Den Arbeitsauftrag als Thema erfassen

Öffne **Themen** und wähle **Thema anlegen**. Vergib einen konkreten Titel und beschreibe unter **Arbeitsauftrag**, was du erreichen möchtest. Wähle dein Projekt und optional eine Themenart. Unter **Zusätzlicher Analyseauftrag** kannst du festlegen, was die Recherche besonders prüfen soll.

Für einen Gedanken, den du später ausarbeiten möchtest, reicht oben das Feld **Neues Thema** mit **Erfassen**. Ergänze Projekt oder Details über **Details hinzufügen** oder später in **Auftrag bearbeiten**.

## 10. Die Themenausarbeitung starten

Öffne das Thema und prüfe die Beschreibung, Themenart und zusätzlichen Analyseauftrag. Unter **Vorgeschlagene Agentrolle** kannst du die gewünschte Rolle vormerken; die Auswahl startet noch keinen Auftrag. Klicke auf **Ausarbeitung starten**, wähle die Agentrolle und beschreibe, worauf dieser Durchgang fokussieren soll. Klicke auf **Auftrag starten**, um die Recherche ausdrücklich an T3 zu übergeben.

Unter **Agentenaufträge** siehst du den Status und später den Ergebnisbericht. Lies, welche Quellen der Agent geprüft, welche Abschnitte er bearbeitet und welche offenen Fragen oder Risiken er gefunden hat. Der Plan ist ein Vorschlag, bis du Planpunkte freigibst.

## 11. Den Plan gemeinsam fertigstellen und freigeben

Ergänze nach der Ausarbeitung selbst mit **Meilenstein hinzufügen** oder **Aufgabe hinzufügen** fehlende Schritte. Eine Aufgabe kann direkt unter dem Thema stehen oder zu einem Meilenstein gehören. Mit **Bearbeiten** passt du Titel oder Beschreibung an.

Klicke bei einem Meilenstein oder einer Aufgabe auf **Freigeben**, wenn der aktuelle Inhalt so bearbeitet werden darf. Eine Meilensteinfreigabe umfasst seine direkten Aufgaben; eine einzelne Aufgabenfreigabe betrifft nur diese Aufgabe. Eine Änderung am Planpunkt macht dessen Freigabe erneut erforderlich.

Wähle danach bei einem freigegebenen Planpunkt **Agent beauftragen**, lies den Umfang und die Anweisung, wähle eine Agentrolle und starte den Auftrag. Auch diesen Lauf musst du selbst auslösen. Ein Agent kann seine Arbeit und den Fortschritt melden, aber nicht deinen Plan freigeben oder den nächsten Lauf starten.

Unter **Rückmeldungen** kannst du eine Agentrolle als Vorschlag für die nächste Runde hinterlegen. Beim anschließenden Start wählst du selbst die tatsächlich freigegebene Rolle und kannst den Vorschlag überschreiben. Bilder und Mockups erscheinen unter **Bilder und Mockups**; prüfe jede Fassung mit **Bild prüfen** und entscheide selbst über **Freigeben** oder **Ablehnen**. [Themenablauf im Detail](THEMEN.md)
