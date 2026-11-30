# Freigabe, Fortschritt und Agentenaufträge

## Aufgaben und Unteraufgaben

Eine neue Aufgabe ist offen. Eine Aufgabe ohne Kinder kann offen, in Arbeit oder erledigt sein. Bei einem Zweig ergeben sich Fortschritt und Abschluss aus allen untersten Aufgaben. Das Wiederöffnen eines Blatts öffnet seine erledigten Vorfahren. Eine gemeinsame Voraussetzung wirkt auf jedes Blatt im Zweig.

Die Freigabe erteilt der Eigentümer. Die Freigabe eines Zweigs erfasst dessen aktuellen Inhalt vollständig. Einzelne Freigaben gelten für die gewählten Teilbäume. Sind alle Kinder freigegeben, ist ihr Elternpunkt ebenfalls freigegeben. Änderungen an einem bereits geplanten Arbeitsumfang entwerten seine Freigabe. Eine Änderung am eigenen Auftrag eines Elternpunkts muss dieser Punkt erneut zur Prüfung erhalten. Rückmeldungen und Analyseergebnisse lassen die Freigabe des vereinbarten Arbeitsumfangs bestehen.

## Abhängigkeiten

Eine Aufgabe darf beginnen, sobald ihre eigenen und geerbten Voraussetzungen erledigt sind. Der Abschluss einer übergeordneten Aufgabe setzt den Abschluss ihrer Kinder voraus. Beim Verknüpfen prüft das Modell beide Regeln zusammen. Es erkennt dadurch auch Kreise, die über mehrere Zweige laufen. Ein Wiedereinstieg in die Planung darf bereits begonnene Aufgaben nicht nachträglich blockieren. [Aufgabenbaum](../../src/WorkManagement/Domain/TaskTree.php)

## Manuelle T3-Aufträge

Eine Ausarbeitung kann vor der Freigabe starten. Eine Umsetzung braucht eine aktuelle Freigabe für den gewählten Umfang und erfüllte Voraussetzungen außerhalb dieses Umfangs. Ein Klick auf **Auftrag starten** friert Umfang, Revision, Rollenprofil und Anweisung für einen Versuch ein. Falkenwarte stellt ihn über den Worker an T3 zu. [T3-Anbindung](../T3_INTEGRATION.md)

T3 meldet den externen Laufzustand. Der Agent meldet seinen Ergebnisbericht über MCP und hakt bearbeitete Blätter ausdrücklich ab. Eine Rückfrage kann der Eigentümer im laufenden Auftrag beantworten. T3-Berechtigungsentscheidungen trifft er in T3. Ein beendeter T3-Lauf wartet auf den Bericht des aktuellen Versuchs, bis dieser eintrifft oder der Eigentümer den Lauf lokal aufgibt.

## Bildprüfung

Ein Bild beginnt mit ausstehender Prüfung. Der Eigentümer kann die Fassung annehmen oder Änderungen verlangen. Eine weitere Fassung bekommt eine eigene Prüfung. Die ursprüngliche Fassung und Entscheidung bleiben einsehbar.
