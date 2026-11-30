# Abnahme von Falkenwarte

Diese Prüfspezifikation beschreibt die aktuell unterstützten Arbeitsabläufe. Sie ist kein Nachweis ausgeführter Tests; historische Ergebnisse stehen getrennt unter [qa/evidence/](../evidence/README.md).

Die fachlichen Abläufe werden mit Playwright gegen das laufende Produkt über Browser, JSON und MCP geprüft. `A03` und Betriebs-, Dokumentations- und Lieferkettenregeln erhalten statische beziehungsweise operative Nachweise. Für wiederaufnehmbare Hintergrundjobs sind ergänzende Funktionstests zulässig. Die Auswahl eines Agenten und jeder T3-Start erfolgen ausdrücklich durch den Eigentümer.

<a id="a01"></a>
## A01 - Projekt und manuelles Board

**Gegeben:** Zwei Projekte mit eigenen Tickets und Boards.
**Wenn:** Der Eigentümer ein Projekt anlegt, ein Board einrichtet und Tickets zwischen seinen Spalten verschiebt.
**Dann:** Projekt, Ticket und Status bleiben im richtigen Projekt sichtbar. Andere Projekte bleiben unverändert. Ein Statuswechsel startet keinen Agenten.

<a id="a02"></a>
## A02 - Projektgrenzen über UI, JSON und MCP

**Gegeben:** Ein technischer Principal darf nur Projekt A bearbeiten.
**Wenn:** Er liest oder verändert ein Ticket, eine Link-Collection, Historie oder Live-Ereignisse aus Projekt B.
**Dann:** HTTP und MCP verweigern Zugriff und Mutation. Listen und Live-Topics geben keine Daten aus B preis. Der Eigentümer behält den Gesamtzugang.

<a id="a03"></a>
## A03 - Architektur und ORM-Abwesenheit

**Gegeben:** Abhängigkeitsgraph, Quellstruktur und öffentliche Verträge.
**Wenn:** Die statische Qualitätsprüfung läuft.
**Dann:** Es gibt keine ORM-Laufzeitabhängigkeit und keine verbotenen Schichtimporte.

<a id="a04"></a>
## A04 - Änderungen mit vollständiger Historie

**Gegeben:** Eine Ticketänderung über die öffentliche API und ein testexklusiver Fehlerpunkt vor dem Commit.
**Wenn:** Eine gültige Änderung und ein absichtlich abgewiesener Schreibversuch ausgeführt werden.
**Dann:** Erfolgreiche Werte, neue Revision, Ereignis und Aktion stimmen überein. Ein abgewiesener Versuch hinterlässt keine Teiländerung. Der Zustand bleibt nach Neustart konsistent.

<a id="a05"></a>
## A05 - Wiederaufnahme angenommener Hintergrundarbeit

**Gegeben:** Ein dauerhaft angenommener Hintergrundauftrag und der echte Worker.
**Wenn:** Der Test-Harness den Worker an einer definierten Grenze unterbricht und dieselbe Nachricht erneut zustellt.
**Dann:** Der Command lässt sich wieder aufnehmen. Lokale Wirkung und nachfolgende Zustellung entstehen genau einmal. Für diese Hintergrundgrenze ist ein ergänzender Funktionstest zulässig.

<a id="a06"></a>
## A06 - Objektverlauf und Wiederherstellung

**Gegeben:** Mehrere Ticketrevisionen.
**Wenn:** Der Eigentümer eine frühere fachliche Revision wiederherstellt.
**Dann:** Die alte Revision bleibt erhalten und eine neue Revision enthält Akteur und Grund. Externe Agentenarbeit wird nicht als rückgängig gemacht ausgegeben. Secrets fehlen im Verlauf.

<a id="a07"></a>
## A07 - Mehrere manuelle Boards

**Gegeben:** Zwei Boards mit unterschiedlichen Filtern und Reihenfolgen.
**Wenn:** Eine Aufgabe auf einem Board verschoben oder umgeordnet wird.
**Dann:** Der fachliche Status stimmt in beiden Ansichten. Die Reihenfolge des anderen Boards bleibt unabhängig.

<a id="a08"></a>
## A08 - Gleichzeitige Änderungen und Boardgrenzen

**Gegeben:** Eine freie WIP-Position und zwei gleichzeitig arbeitende Clients.
**Wenn:** Beide dieselbe Position belegen wollen oder ein Client mit einer veralteten Revision schreibt.
**Dann:** Die WIP-Grenze wird transaktional durchgesetzt und Versionskonflikte werden sichtbar. Fehlende Boardangaben umgehen die Grenze nicht.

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
## A12 - Einzelauftrag, Agentenbericht und menschliche Abnahme

**Gegeben:** Ein konkreter T3-Lauf und sein eingefrorener Ticketstand.
**Wenn:** Der Agent Ergebnis und Belege über MCP meldet und der Eigentümer sie prüft.
**Dann:** Doppelte Meldungen werden dedupliziert und falsche Lauf- oder Ticketzuordnungen abgewiesen. Falkenwarte unterscheidet externen Status, Agentenmeldung, menschliche Kriterienbestätigung und Ticketabschluss. Fehlt bei beendetem T3-Lauf ein aktueller Bericht, bleibt der Lauf in Prüfung, bis der Eigentümer ihn mit Begründung ausdrücklich aufgibt; ein Folgelauf startet nicht automatisch. Nicht ausgeführte Prüfungen werden nicht behauptet.

<a id="a13"></a>
## A13 - Gemeinsame Regeln für JSON und MCP

**Gegeben:** Derselbe Principal und dieselbe Ticketänderung.
**Wenn:** Sie in getrennten Testläufen über JSON und MCP ausgeführt wird.
**Dann:** Fachwerte, Revisionen, Historie und Fehlersemantik stimmen überein. Ein Agent kann keine Eigentümerentscheidung ausführen.

<a id="a14"></a>
## A14 - Veraltete Oberfläche und Versionskonflikt

**Gegeben:** Ein geöffnetes Ticket und eine parallele Änderung.
**Wenn:** Der Eigentümer die alte Revision speichert.
**Dann:** Die Oberfläche meldet den Konflikt und lädt den aktuellen Stand. Die abgewiesene Änderung erscheint nicht als Erfolg.

<a id="a15"></a>
## A15 - Private Live-Aktualisierung und Wiederverbindung

**Gegeben:** Zwei autorisierte Browserkontexte mit getrennten Rechten.
**Wenn:** Ein Ticket geändert, die Verbindung unterbrochen oder ein Subscriber erneuert wird.
**Dann:** Erlaubte Ansichten laden den aktuellen JSON-Stand nach. Unberechtigte Projekt-Topics bleiben gesperrt. Secrets erreichen den Browser nicht.

<a id="a16"></a>
## A16 - Projektübersicht aus gespeicherten Daten

**Gegeben:** Projekte mit offenen Tickets sowie manuell gestarteten Agentenläufen.
**Wenn:** Der Eigentümer die Projektübersicht öffnet.
**Dann:** Offene Ticketzahlen und aktive, abgeschlossene oder problematische Läufe entsprechen dem gespeicherten Stand. Das Lesen der Übersicht startet keinen Agenten.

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
## A21 - Menschlich bedienbare Oberfläche

**Gegeben:** Desktop und schmale Ansichten mit vergrößerter Schrift.
**Wenn:** Der Eigentümer Projekte, Boards, Tickets und Agentrollen verwaltet.
**Dann:** Bedienung per Tastatur, sichtbarer Fokus, verständliche Fehler und lesbare Inhalte bleiben erhalten. Nicht angebotene Funktionen erscheinen auch nicht als leere oder defekte Navigation.

<a id="a23"></a>
## A23 - Nachvollziehbare Projekteinrichtung

**Gegeben:** Handbuch, Verträge, Fixtures und laufende Implementierung.
**Wenn:** Ein Mensch oder Coding-Agent bei der Einrichtung beginnt.
**Dann:** T3-Verbindung, Projektbindung, Rollenfreigabe, Agenten-MCP und der erste manuelle Auftrag sind in einer ausführbaren Reihenfolge beschrieben.

<a id="a28"></a>
## A28 - Ticketlinks ohne externe Systemanbindung

**Gegeben:** Ein Ticket mit Link-Collections für Quellen oder Ergebnisse.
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
## A34 - Nur der ausdrückliche Eigentümerstart startet T3

**Gegeben:** Ein mit T3 verbundenes Projekt und eine startbereite Agentrolle.
**Wenn:** Ein Ticket erstellt, verschoben oder über MCP gemeldet wird und danach der Eigentümer einen einzelnen Lauf ausdrücklich startet. Bei einer Rückfrage antwortet der Eigentümer im selben Lauf.
**Dann:** Erstellung, Statusänderung und Agentenbericht starten keinen Lauf. Ein technischer Agent kann ein Ticket weder direkt in **Erledigt** anlegen noch dorthin verschieben. Der eindeutige Eigentümerstart erzeugt genau einen T3-Auftrag; eine ausdrückliche Antwort setzt diesen Lauf fort. Der Abschluss startet keinen Folgeauftrag.

<a id="a35"></a>
## A35 - Workflow- und Labeloberflächen sind entfernt

**Gegeben:** Eine eingerichtete Falkenwarte mit Projekten, Tickets und Agentrollen.
**Wenn:** Der Eigentümer die Navigation und Ticketoberfläche öffnet und ein Agent die verfügbaren MCP-Werkzeuge abfragt.
**Dann:** Workflow- und Labelverwaltung sowie deren öffentlichen JSON- und MCP-Operationen sind nicht verfügbar. Projekt-, Ticket-, Agenten- und T3-Werkzeuge bleiben verwendbar.

<a id="a36"></a>
## A36 - Themen schnell erfassen und offene Arbeit projektübergreifend sichten

**Gegeben:** Projekte, projektgebundene MCP-Principals und unzugeordnete Gedanken.
**Wenn:** Eigentümer und Agent Themen erfassen, Projekte filtern und den offenen Themenstand lesen.
**Dann:** Die Schnellerfassung erzeugt ein offenes Thema ohne zugewiesenes Projekt. Ein Token mit ausschließlich `topics.capture` und ohne Projektfreigaben kann Gedanken blind in dieser Ablage einreichen, aber weder Themen noch projektbezogene Inhalte lesen oder anlegen. Themenlisten zeigen offene Arbeit standardmäßig, unterstützen Suche und Projektfilter und halten abgeschlossene Themen auf ausdrückliche Anforderung sichtbar.

<a id="a37"></a>
## A37 - Mensch und Agent erarbeiten, ändern und genehmigen einen Plan gemeinsam

**Gegeben:** Ein Thema mit einem Agentenauftrag und einem Plan aus Meilensteinen und Tasks.
**Wenn:** Der Agent einen Plan vorschlägt, der Eigentümer Meilensteine und Tasks ergänzt, Einzeltasks oder einen ganzen Meilenstein freigibt und genehmigte Inhalte später geändert werden.
**Dann:** Jeder Eintrag lässt sich separat pflegen. Eine Planänderung mit veralteter Themenversion wird über MCP und HTTP mit `412` abgewiesen, ohne den neueren Planstand zu überschreiben. Die Freigabe eines Meilensteins umfasst seine Tasks; die Freigabe eines einzelnen Tasks betrifft nur diesen Task. Sind alle Tasks auf ihrem aktuellen Inhaltsstand genehmigt, gilt auch der Meilenstein als genehmigt. Eine Änderung entzieht die betroffene Freigabe und setzt die Ableitung des Meilensteins neu fest.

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
