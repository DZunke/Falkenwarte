# Abnahme von Falkenwarte

Diese Prüfspezifikation beschreibt die aktuell unterstützten Arbeitsabläufe. Sie ist kein Nachweis ausgeführter Tests; historische Ergebnisse stehen getrennt unter [qa/evidence/](../evidence/README.md).

Die fachlichen Abläufe werden mit Playwright gegen das laufende Produkt über Browser, JSON und MCP geprüft. `A03` und Betriebs-, Dokumentations- und Lieferkettenregeln erhalten statische beziehungsweise operative Nachweise. Für wiederaufnehmbare Hintergrundjobs sind ergänzende Funktionstests zulässig. Die Auswahl eines Agenten und jeder T3-Start erfolgen ausdrücklich durch den Eigentümer.

<a id="a01"></a>
## A01 - Projekte und Aufgaben

Der Eigentümer legt ein Projekt und eine Aufgabe an. Der Aufgabenbaum zeigt sie im richtigen Projekt.

<a id="a02"></a>
## A02 - Projektgrenzen über UI, JSON und MCP

**Gegeben:** Ein technischer Principal darf nur Projekt A bearbeiten.
**Wenn:** Er liest oder verändert eine Aufgabe, eine Link-Collection, Historie oder Live-Ereignisse aus Projekt B.
**Dann:** HTTP und MCP verweigern Zugriff und Mutation. Listen und Live-Topics geben keine Daten aus B preis. Der Eigentümer behält den Gesamtzugang.

<a id="a03"></a>
## A03 - Architektur und ORM-Abwesenheit

**Gegeben:** Abhängigkeitsgraph, Quellstruktur und öffentliche Verträge.
**Wenn:** Die statische Qualitätsprüfung läuft.
**Dann:** Es gibt keine ORM-Laufzeitabhängigkeit und keine verbotenen Schichtimporte.

<a id="a04"></a>
## A04 - Atomare Revisionen

Eine erfolgreiche Änderung speichert Aufgabenstand, Revision, Action und Ereignis gemeinsam. Ein abgewiesener Versuch lässt den Zustand auch nach einem Neustart unverändert.

<a id="a05"></a>
## A05 - Wiederaufnahme angenommener Hintergrundarbeit

**Gegeben:** Ein dauerhaft angenommener Hintergrundauftrag und der echte Worker.
**Wenn:** Der Test-Harness den Worker an einer definierten Grenze unterbricht und dieselbe Nachricht erneut zustellt.
**Dann:** Der Command lässt sich wieder aufnehmen. Lokale Wirkung und nachfolgende Zustellung entstehen genau einmal. Für diese Hintergrundgrenze ist ein ergänzender Funktionstest zulässig.

<a id="a06"></a>
## A06 - Projektgeschichte wiederherstellen

Der Eigentümer stellt eine frühere Projektfassung mit Begründung wieder her. Die frühere Fassung bleibt erhalten, die Wiederherstellung erzeugt eine neue Revision.

<a id="a07"></a>
## A07 - Aufgaben rekursiv einordnen

Getrennt erfasste Aufgaben lassen sich zusammenführen und wieder trennen. Die Suche findet einen vier Ebenen tiefen Treffer mit seinen Vorfahren. Fortschritt wird aus den Blättern berechnet.

<a id="a08"></a>
## A08 - Voraussetzungen und Parallelzugriff

Direkte und geerbte Voraussetzungen sperren unerledigte Folgearbeit. Ein Kreis über Hierarchie und Voraussetzungen wird atomar abgewiesen. Bei konkurrierenden Änderungen mit gleichem ETag kann nur eine erfolgreich sein.

<a id="a09"></a>
## A09 - T3-Verbindung über den MCP-Adapter

**Gegeben:** Die laufende Anwendung mit produktivem MCP-Client und T3-Testdienst.
**Wenn:** Der Eigentümer eine Rolle mit einem T3-Ziel startet und T3 eine Fähigkeit oder einen Status nicht unterstützt.
**Dann:** Der echte Adapterpfad läuft. Unbekannte Fähigkeiten und Zustände erscheinen als Fehler, niemals als Erfolg.

<a id="a10"></a>
## A10 - Verlorene T3-Antwort idempotent abgleichen

**Gegeben:** Der T3-Testdienst hat einen ausdrücklich angeforderten Launch mit stabilem Schlüssel angenommen.
**Wenn:** Die Verbindung vor der Antwort abbricht.
**Dann:** Der Wiederholungsversuch verwendet denselben Auftrag und Schlüssel. Der Dienst liefert dieselben Thread- und Run-Referenzen. Es entsteht keine zweite externe Ausführung.

<a id="a11"></a>
## A11 - Ungeklärten Auftrag nach erneuter Autorisierung prüfen

**Gegeben:** Ein Auftrag aus einer älteren OAuth-Autorisierung ist extern noch nicht geklärt.
**Wenn:** Der Eigentümer T3 erneut autorisiert und die externe Arbeit abgleicht.
**Dann:** Falkenwarte zeigt Mehrdeutigkeit und verhindert einen blinden Doppelstart.

<a id="a12"></a>
## A12 - Zustand des Versuchs und Agentenbericht

T3-Abschluss und passender MCP-Bericht gehören zu demselben Versuch und derselben eingefrorenen Revision. Doppelte Berichte werden dedupliziert. Ohne aktuellen Bericht kann der Eigentümer den Lauf mit Begründung aufgeben. Ein weiterer Lauf benötigt einen neuen Start.

<a id="a13"></a>
## A13 - Gemeinsame Regeln für JSON und MCP

**Gegeben:** Derselbe Principal und dieselbe Aufgabeänderung.
**Wenn:** Sie in getrennten Testläufen über JSON und MCP ausgeführt wird.
**Dann:** Fachwerte, Revisionen, Historie und Fehlersemantik stimmen überein. Ein Agent kann keine Eigentümerentscheidung ausführen.

<a id="a14"></a>
## A14 - Veraltete Änderungen erkennen

Bearbeiten zwei Beteiligte denselben gelesenen Stand, meldet die API den Versionskonflikt. Nach dem erneuten Lesen ist die zuerst gespeicherte Änderung sichtbar.

<a id="a15"></a>
## A15 - Private Live-Aktualisierung und Wiederverbindung

**Gegeben:** Zwei autorisierte Browserkontexte mit getrennten Rechten.
**Wenn:** Eine Aufgabe geändert, die Verbindung unterbrochen oder ein Subscriber erneuert wird.
**Dann:** Erlaubte Ansichten laden den aktuellen JSON-Stand nach. Unberechtigte Projekt-Topics bleiben gesperrt. Secrets erreichen den Browser nicht.

<a id="a16"></a>
## A16 - Projektübersicht aus gespeicherten Daten

**Gegeben:** Projekte mit offenen Aufgaben sowie manuell gestarteten Agentenläufen.
**Wenn:** Der Eigentümer die Projektübersicht öffnet.
**Dann:** Offene Aufgabezahlen und aktive, abgeschlossene oder problematische Läufe entsprechen dem gespeicherten Stand. Das Lesen der Übersicht startet keinen Agenten.

<a id="a17"></a>
## A17 - Installiertes Plugin aktivieren und deaktivieren

**Gegeben:** Ein installiertes Testplugin mit eigenem MCP-Werkzeug und UI-Beitrag.
**Wenn:** Der Eigentümer es aktiviert, nutzt und deaktiviert.
**Dann:** API, MCP und UI beachten denselben Zustand. Historie und gespeicherte Pluginwerte bleiben lesbar.

<a id="a18"></a>
## A18 - Plugin mit laufendem T3-Einzelauftrag deaktivieren

**Gegeben:** Ein laufender Einzelauftrag verwendet eine Bridge, von der ein weiteres Plugin abhängt.
**Wenn:** Der Eigentümer die Deaktivierung anfordert.
**Dann:** Neue Starts über diese Bridge sind gesperrt. Der laufende Auftrag bleibt beobachtbar. Eine lokale Deaktivierung behauptet keine externe Beendigung.

<a id="a19"></a>
## A19 - Produktionsbetrieb auf Linux

**Gegeben:** Ein frischer Checkout, gepinnte Abhängigkeiten und ein persistentes Volume.
**Wenn:** Das Produktionsimage gebaut und gestartet wird.
**Dann:** Der produktive App-Service enthält Symfony, FrankenPHP, Mercure, statisches Frontend, Worker, Wartung und SQLite. T3- und Test-Mocks fehlen. Ein T3-Ausfall erscheint als Verbindungsproblem.

<a id="a20"></a>
## A20 - Neustart und Wiederherstellung mit externer Arbeit

**Gegeben:** Ein T3-Einzelauftrag und ein Backup, das spätere externe Starts nicht kennt.
**Wenn:** Die App neu startet oder ein Backup wiederhergestellt wird.
**Dann:** Vorhandene und erkennbare externe Arbeit wird abgeglichen. Falkenwarte startet sie nicht erneut. Daten und Run-Referenzen bleiben konsistent.

<a id="a21"></a>
## A21 - Bedienung auf Desktop und Smartphone

Der Eigentümer kann eine Aufgabe bei Mobilbreite verknüpfen, ihre Voraussetzung sehen und zum Elternpunkt wechseln. Die Ansicht bleibt innerhalb des Viewports.

<a id="a23"></a>
## A23 - Nachvollziehbare Projekteinrichtung

**Gegeben:** Handbuch, Verträge, Fixtures und laufende Implementierung.
**Wenn:** Ein Mensch oder Coding-Agent bei der Einrichtung beginnt.
**Dann:** T3-Verbindung, Projektbindung, Rollenfreigabe, Agenten-MCP und der erste manuelle Auftrag sind in einer ausführbaren Reihenfolge beschrieben.

<a id="a28"></a>
## A28 - Aufgabenlinks ohne externe Systemanbindung

**Gegeben:** Eine Aufgabe mit Link-Collections für Quellen oder Ergebnisse.
**Wenn:** Ein Agent über MCP einen Referenz- oder Ergebnislink meldet.
**Dann:** Titel, URL, Art, Beziehung, Akteur und Zeitpunkt bleiben sichtbar. Falkenwarte ruft die URL nicht ab, importiert keine Issueinhalte und behauptet keinen Merge- oder PR-Status. Unzulässige URL-Schemata werden abgewiesen.

<a id="a29"></a>
## A29 - T3 verwaltet Provider und Ausführungsdetails

**Gegeben:** Ein Rollenprofil mit einer in T3 verwalteten Providerinstanz und Modellreferenz.
**Wenn:** T3 die referenzierte Ausführungsmöglichkeit ändert oder entfernt.
**Dann:** Falkenwarte zeigt den Konfigurationsbedarf und führt keinen stillen Modellwechsel durch. Die Anwendung bietet keine Provider-, Home- oder API-Key-Konfiguration an.

<a id="a30"></a>
## A30 - Fehler an der tatsächlichen MCP-Protokollgrenze

**Gegeben:** Ein T3-Testdienst mit MCP-Dialekt, Testauthentisierung und Journal.
**Wenn:** Die Suite prüft Handshake, Session, Werkzeugfehler, verlorene Antwort und Agentenbericht.
**Dann:** Der echte Adapter verarbeitet die Unterschiede. Ein HTTP-Erfolg mit MCP-Fehlerinhalt gilt nicht als Erfolg. Unbekannte Requests schlagen fehl und werden nie an echte Dienste weitergeleitet.

<a id="a31"></a>
## A31 - GitHub-Prüfungen und Release

**Gegeben:** GitHub-Repository, Branchregeln und QA-Workflow.
**Wenn:** Ein Pull Request und ein Release Commit die Pipeline durchlaufen.
**Dann:** Der erforderliche Gesamtstatus wird nur bei erfolgreichen Prüfungen grün. Ein veröffentlichtes Image ist einem geprüften Commit und Digest zugeordnet.

<a id="a32"></a>
## A32 - Dokumentation folgt dem Produktstand

**Gegeben:** Ein geändertes Bedienverhalten oder ein öffentlicher Vertrag.
**Wenn:** Ein Pull Request das Verhalten ändert.
**Dann:** Betroffene Benutzer-, Entwickler- und Betriebsdokumente sowie E2E-Fälle werden mit der Änderung aktualisiert. Lokale Abnahmen und historische Belege bleiben von der aktuellen Produktdokumentation getrennt.

<a id="a34"></a>
## A34 - Nur der Eigentümer startet T3

Ein Agent kann eine Aufgabe erfassen und ein freigegebenes Blatt abhaken. Er kann weder eine Freigabe erteilen noch einen T3-Auftrag anfordern. Die Bearbeitung des Baums allein erzeugt keinen T3-Thread.

<a id="a35"></a>
## A35 - Aufgaben als alleinige Arbeitsoberfläche

Aufgaben sind der Einstieg in die Planung. Die abgelösten Board-, Aufgaben-, Label- und Workflowoperationen fehlen im Browser, in der JSON-API und im Werkzeugkatalog.

<a id="a36"></a>
## A36 - Themen schnell erfassen und offene Arbeit projektübergreifend sichten

**Gegeben:** Projekte, projektgebundene MCP-Principals und unzugeordnete Gedanken.
**Wenn:** Eigentümer und Agent Themen erfassen, Projekte filtern und den offenen Themenstand lesen.
**Dann:** Die Schnellerfassung erzeugt ein offenes Thema ohne zugewiesenes Projekt. Ein Token mit ausschließlich `topics.capture` und ohne Projektfreigaben kann Gedanken blind in dieser Ablage einreichen, aber weder Themen noch projektbezogene Inhalte lesen oder anlegen. Themenlisten zeigen offene Arbeit standardmäßig, unterstützen Suche und Projektfilter und halten abgeschlossene Themen auf ausdrückliche Anforderung sichtbar.

<a id="a37"></a>
## A37 - Gemeinsam planen und freigeben

Ein Agent kann beliebig tiefe Unteraufgaben und Voraussetzungen vorschlagen. Der Eigentümer kann einen Zweig oder ein einzelnes Blatt freigeben. Geänderte Inhalte verlangen eine neue Freigabe im richtigen Teilbaum.

<a id="a38"></a>
## A38 - Ausarbeitung und freigegebene Arbeit manuell an T3 übergeben

**Gegeben:** Ein Thema, eine T3-Verbindung und eine zugeordnete Agentrolle.
**Wenn:** Der Eigentümer eine Themenausarbeitung mit eigenem Rechercheauftrag startet und anschließend freigegebene Planarbeit oder eine Feedbackrunde ausdrücklich an eine Rolle übergibt.
**Dann:** Die Recherche darf einen Vorschlag erzeugen, startet aber keine Umsetzung freigegebener Arbeit. Ohne Eigentümerstart entsteht kein T3-Auftrag. Jeder Start übermittelt Thema, Anweisung, Feedbackstand und gewählten Umfang an genau einen Thread der ausgewählten Rolle. Ein technischer Principal kann keinen Lauf starten. Der Agent liest Thema und Plan über MCP und meldet seine Überarbeitung an das gewählte Thema zurück.

<a id="a39"></a>
## A39 - Bilder als Themenbelege gemeinsam prüfen

**Gegeben:** Ein Agent lädt ein Mockup oder einen anderen unterstützten Bildbeleg zu einem Thema oder Task hoch.
**Wenn:** Der Eigentümer das Bild prüft, Feedback gibt, es freigibt oder ablehnt und anschließend eine geänderte Fassung erhält.
**Dann:** Berechtigte Eigentümer und projektgebundene Agents können die passende Bildfassung lesen. Die menschliche Entscheidung bezieht sich auf genau diese Fassung. Eine geänderte oder neu hochgeladene Fassung verlangt eine neue Prüfung; Kommentar und frühere Entscheidungen bleiben nachvollziehbar.

<a id="a40"></a>
## A40 - Themenartwechsel bewahrt erarbeitete Analyse

**Gegeben:** Ein Thema mit konfigurierten Analyseabschnitten, von denen ein Agent bereits einen mit Inhalt gefüllt hat.
**Wenn:** Der Eigentümer die Themenart auf eine Konfiguration wechselt, die einen befüllten Abschnitt nicht mehr enthält.
**Dann:** Falkenwarte weist den Wechsel mit `409` und den betroffenen Abschnittsschlüsseln ab. Themenart und ausgearbeiteter Text bleiben unverändert und lesbar.

<a id="a41"></a>
## A41 - Aufgaben im Kontext bearbeiten

Ein Agent kann vom Blatt zur Wurzel, zu Geschwistern, Voraussetzungen und Details der Aufgabe gelangen. Ein Agentenkommentar, eine Dateireferenz und der Verlauf sind bei der betroffenen Aufgabe lesbar. Formatierte Texte bleiben zwischen Browser und MCP als Markdown erhalten. Projektgrenzen gelten für alle Lesewege.

<a id="a42"></a>
## A42 - Ausarbeitung im Dialog prüfen

Eine konfigurierte Auftragsprüfung vergleicht den Agentenvorschlag mit dem ursprünglichen Auftrag. Eine unvollständige Ausarbeitung liefert Rückfragen. Nach einer Überarbeitung prüft der Agent erneut. Ein Erfolgsbericht setzt eine passende Prüfung für den aktuellen Stand des beauftragten Laufs voraus. Ein Providerfehler, eine Ablehnung und ein veraltetes Ergebnis geben keine Arbeit frei.
