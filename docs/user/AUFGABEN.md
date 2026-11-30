# Aufgaben festhalten und ordnen

Ein Titel genügt für den Anfang. Du kannst „Wochenendausgabe vorbereiten“ als einzelne Aufgabe stehen lassen und später aufteilen.

## Einen Gedanken festhalten

1. Schreibe deinen Gedanken unter **Übersicht** in das Feld **Neue Aufgabe** und klicke auf **Erfassen**. Unter **Aufgaben** findest du ihn mit dem Projektfilter **Ohne Projekt**.
2. Wenn du schon in einem Projekt arbeitest, nutze die Schnelleingabe in dessen Aufgabenliste. Die neue Aufgabe gehört direkt zu diesem Projekt.
3. Für Beschreibung, Projekt, Aufgabentyp und Recherchehinweise wähle **Aufgaben → Aufgabe anlegen**. Bestehende Aufgaben öffnest du über ihren Titel und änderst sie mit **Bearbeiten**.

Die Liste zeigt zunächst offene Aufgaben. Auf dem Smartphone öffnet **Filter** die Auswahl für Projekt, Aufgabentyp und Status. Über **Erledigt** oder **Alle Aufgaben** änderst du die Ansicht. Die Suche findet auch Unteraufgaben und zeigt den Pfad zu einem Treffer. Mit dem Pfeil neben einem Titel öffnest oder schließt du den Zweig.

## Beschreibung, Kommentare und Anhänge

Wähle in der Aufgabe **Bearbeiten**. Unter **Was möchtest du erreichen?** kannst du Text formatieren, etwa eine Liste mit Erfolgskriterien. **Markdown** schaltet zur Quellansicht um. Wähle **Auftrag speichern**.

Unter **Kommentare** wählst du **Kommentar**, **Review**, **Ergänzung** oder **Rückfrage**. Wähle bei Bedarf eine Unteraufgabe oder die Rolle für die nächste Runde. Schreibe deinen Text und klicke auf **Feedback senden**. Unter **Verlauf** siehst du, wer wann etwas geändert hat.

Unter **Anhänge** kannst du eine **Quelle** mit Titel und Adresse hinterlegen, zum Beispiel ein GitHub-Issue, einen Jira-Vorgang oder eine Confluence-Seite. **Dateireferenzen** speichert einen Pfad im Projekt, etwa `src/Import.php#L12`. Unter **Bilder und Mockups** kannst du eine Bilddatei anhängen, ansehen und die konkrete Fassung prüfen. Das geht auch direkt in einer Unteraufgabe.

## Eine Aufgabe aufteilen

Öffne „Wochenendausgabe vorbereiten“, wähle **Unteraufgabe**, gib „Wetterseite gestalten“ ein und klicke auf **Hinzufügen**. Öffne die Wetterseite und füge dort beispielsweise „Druckbild prüfen“ hinzu. Jeder dieser Punkte hat dieselben Möglichkeiten. Die Zahl am Zweig zeigt, wie viele seiner untersten Aufgaben erledigt sind.

Hast du „Druckbild prüfen“ schon separat erfasst? Öffne diese Aufgabe. Wähle **Verbindungen → Gehört zu → Wetterseite gestalten** und speichere. **Oberste Ebene** löst die Aufgabe samt Unteraufgaben wieder aus dem Zweig.

Für „Tippfehler in der Überschrift korrigieren“ genügt eine Aufgabe mit einem überprüfbaren Ergebnis. „Druckausgabe einführen“ kann eigene Punkte für Quellenangaben, Layout und einen Probedruck brauchen. Lege eine weitere Ebene an, wenn du deren Ergebnis getrennt prüfen oder beauftragen möchtest.

## Festlegen, was zuerst passieren muss

Öffne die Aufgabe, die warten soll. Wähle unter **Verbindungen → Wartet auf** ihre Voraussetzung und speichere. Zum Beispiel kann „Druckbild prüfen“ auf „Bildrechte klären“ warten. Beim Druckbild siehst du **Wartet auf**, bei den Bildrechten den umgekehrten Verweis **Blockiert**.

Mit **Verbindungen → Siehe auch** kannst du eine verwandte Aufgabe verknüpfen, etwa eine frühere Ausgabe als Beispiel. Der Verweis erscheint dort unter **Hier erwähnt**. Beide Aufgaben behalten ihren eigenen Fortschritt.

Voraussetzungen gelten für alle Unteraufgaben. Du kannst mehrere Zweige desselben Projekts verbinden. Im Eingang kannst du ebenfalls Aufgaben miteinander verbinden. Falkenwarte weist einen Kreis beim Speichern ab. Eine offene Voraussetzung sperrt das Beginnen und Erledigen. Wenn eine abhängige Aufgabe schon begonnen hat, öffne sie zuerst wieder, bevor du ihre Voraussetzung zurücksetzt.

## Freigeben und abhaken

- **Freigeben** gilt für den gewählten Punkt und alle darunterliegenden Aufgaben. Bei einzelnen Freigaben ergibt sich die Freigabe des übergeordneten Punkts aus seinen Kindern. Eine nachträgliche Änderung des Arbeitsumfangs verlangt eine erneute Freigabe des betroffenen Punkts.
- Bei einer Aufgabe ohne Kinder kannst du **Beginnen**, **Erledigen** oder **Wieder öffnen** wählen. Als Eigentümer kannst du eigene Arbeit direkt abhaken.
- Übergeordnete Aufgaben sind erledigt, sobald alle ihre Unteraufgaben erledigt sind. Du musst sie kein zweites Mal abhaken.

## Mit einem Agenten arbeiten

1. Öffne **Aufträge → Ausarbeitung starten**. Wähle eine Agentrolle und beschreibe, was sie untersuchen soll. Klicke auf **Auftrag starten**. Dazu muss das Projekt mit T3 verbunden sein.
2. Lies das Ergebnis unter **Ausarbeitung**, den Vorschlag unter **Plan** und die Anhänge unter **Anhänge**. Unter **Kommentare** kannst du eine neue Runde vorbereiten und eine andere Rolle vorschlagen.
3. Wenn der Umfang passt, gib die Aufgabe oder einen Zweig frei. Unter **Aufträge → Umsetzung starten** kannst du diesen Umfang an einen Agenten übergeben. Offene Voraussetzungen außerhalb des Umfangs müssen vorher erledigt sein. Innerhalb des Zweigs arbeitet der Agent die Aufgaben in der vereinbarten Reihenfolge ab.
4. Öffne **Aufträge**, um Rückfragen zu beantworten oder den Ergebnisbericht zu lesen. Jeder weitere Start erfolgt durch dich.

Unter **Aufgabentypen** kannst du wiederkehrende Rechercheaufträge mit eigenen Abschnitten und Anweisungen vorbereiten, etwa für eine Fehleranalyse oder einen Oberflächenentwurf. Ein Agent kann Bilder per MCP anhängen. Unter **Anhänge** kannst du einen Entwurf prüfen und deine Entscheidung für genau diese Bildfassung festhalten. [Agent und MCP einrichten](FIRST_AGENT_TASK.md)


## Eine Ausarbeitung prüfen

1. Hinterlege einmalig unter **Einstellungen → Secret-Referenzen** deinen OpenAI-Schlüssel. Wähle die Referenz bei **OpenAI-Schlüssel für Aufgabenprüfung** und klicke auf **Einstellungen speichern**. [Zugang einrichten](../operations/ACCESS.md#openai-für-die-auftragsprüfung-einrichten)
2. Öffne in der Aufgabe **Ausarbeitung → Auftragsprüfung**. Wähle für eine eigenständige Prüfung **Arbeitsauftrag** und klicke auf **Auftrag prüfen**. Bei einem neu gestarteten Rechercheauftrag mit aktiver Prüfung reicht der Agent hier seinen eigenen Vorschlag über MCP ein. Du kannst seine Runden unter **Prüfung für** ansehen.
3. Bei **Rückfragen** ergänzt ihr den Plan oder beantwortet die Frage und wählt **Erneut prüfen**. **Aufgabe geändert** bedeutet, dass der frühere Prüfstand nicht mehr zur aktuellen Fassung passt. Bei **Persönliche Prüfung nötig** übernimmst du die Klärung und kannst erneut einreichen.
4. Bei **Auftrag erfüllt** lies den Vorschlag und gib die passenden Aufgaben unter **Plan** frei. Den Zeitpunkt der Umsetzung bestimmst du mit **Aufträge → Umsetzung starten**.
