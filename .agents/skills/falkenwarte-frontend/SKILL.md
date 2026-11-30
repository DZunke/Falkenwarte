---
name: falkenwarte-frontend
description: Ändere einen Bedienablauf an der Themenübersicht, Themenausarbeitung, Projektansicht, einem Ticket oder einem manuellen T3-Auftrag.
---

# Am Falkenwarte-Frontend arbeiten

## Themen sind der Einstieg

`#/` und die Navigation **Themen** führen zur projektübergreifenden Arbeitsübersicht. Standardmäßig stehen offene Themen im Fokus. Suche und Filter betreffen Themen sowie ihre Meilensteine und Tasks; der Projektfilter kann auch **Ohne Projekt** zeigen. **Übersicht** ist die Statistikseite mit derselben Schnellerfassung. Projektseiten führen zu gefilterten Themen; das alte **Board** bleibt eine ausdrücklich erreichbare Ticketansicht.

Die Themenansicht bietet eine Schnellerfassung und ein ausführliches Formular. Beim Öffnen eines Themas müssen Arbeitsauftrag, getrennte Analyseabschnitte, Plan-Knoten, zugeordnete Rückmeldungen, Bildfassungen und Agentenläufe unterscheidbar bleiben. Eine Änderung des Analyseabschnitts darf nicht als Änderung einer Planfreigabe dargestellt werden. Agentenläufe werden nur durch eine Owner-Aktion gestartet; eine Themenausarbeitung darf nicht automatisch Planpunkte ausführen.

## Von der sichtbaren Ansicht zum Code

Öffne zuerst **Themen** und folge einer Themenkarte. Dort liegen die Listen-, Schnellerfassungs- und Themenarten-Ansichten in `features/topics.tsx`; die Einzelansicht liegt in `features/TopicDetail.tsx`. Ein Board ist weiterhin unter dem Projekt erreichbar und öffnet das Ticket-Sheet mit **Details** und **Ausführung**. Dort startet nur die ausdrückliche Owner-Aktion einen T3-Auftrag. [App](../../../frontend/src/App.tsx) · [Themen](../../../frontend/src/features/topics.tsx) · [Themadetails](../../../frontend/src/features/TopicDetail.tsx) · [Projektboard](../../../frontend/src/components/ProjectBoard.tsx) · [Ticket-Sheet](../../../frontend/src/components/TaskSheet.tsx)

## Daten lesen und aktualisieren

Verwende den typisierten API-Client und die vorhandenen Query-Schlüssel. Invalidiere nach einer Änderung die betroffenen Themen-, Plan-, Themenart-, Ticket- oder Boardabfragen. Mercure sendet Hinweise auf Änderungen. Der Live-Hook lädt den maßgeblichen Stand auch nach einem Wiederverbinden erneut. [Abfragen](../../../frontend/src/lib/queries.ts) · [Live-Hinweise](../../../frontend/src/lib/use-live.ts)

Zeige leere Listen erst nach erfolgreicher Abfrage. Gib beim Laden und im Fehlerfall den jeweiligen Zustand aus. Ein Agentenbericht und ein T3-Status sind unterschiedliche Informationen; bezeichne beides entsprechend.

## Im Browser prüfen

Teste Themen-Schnellerfassung, offene Standardliste, Suche über Planpunkte, Projekt-/Themenarten-/Statusfilter, Themenarten-Konfiguration, Analysefeedback, Planfreigabe, Bildprüfung und manuelle Runs. Prüfe danach weiterhin Ticketdetails, Agentenauswahl, manuellen Start und Bericht. Prüfe schmale Viewports, Tastaturbedienung, lange Titel und Berichte sowie sichtbare Fehlerzustände. Warte auf den tatsächlichen API- und UI-Zustand, statt Browserprüfungen durch feste Verzögerungen zu stabilisieren. [Browsertests](../../../tests/e2e/tests/) · [QA-Skill](../falkenwarte-qa/SKILL.md)
