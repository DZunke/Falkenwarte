---
name: falkenwarte-frontend
description: Ändere einen Bedienablauf an Projektboard, Ticket, Agentenauswahl oder manuellem T3-Auftrag.
---

# Am Falkenwarte-Frontend arbeiten

## Von der sichtbaren Ansicht zum Code

Öffne das Projektboard und folge dem Ticketlink. Das Board öffnet das Ticket-Sheet mit **Details** und **Ausführung**. In **Ausführung → Aufträge dieses Tickets** stehen aktuelle und frühere Läufe mit ihren Berichten. Die Agentzuordnung merkt eine Rolle vor und startet keinen T3-Auftrag. Nur die ausdrückliche Aktion **Auftrag starten** sendet eine Aufgabe an T3. [App](../../../frontend/src/App.tsx) · [Projektboard](../../../frontend/src/components/ProjectBoard.tsx) · [Ticket-Sheet](../../../frontend/src/components/TaskSheet.tsx)

## Daten lesen und aktualisieren

Verwende den typisierten API-Client und die vorhandenen Query-Schlüssel. Invalidiere nach einer Änderung die betroffenen Ticket- oder Boardabfragen. Mercure sendet Hinweise auf Änderungen. Der Live-Hook lädt den maßgeblichen Stand auch nach einem Wiederverbinden erneut. [Abfragen](../../../frontend/src/lib/queries.ts) · [Live-Hinweise](../../../frontend/src/lib/use-live.ts)

Zeige leere Listen erst nach erfolgreicher Abfrage. Gib beim Laden und im Fehlerfall den jeweiligen Zustand aus. Ein Agentenbericht und ein T3-Status sind unterschiedliche Informationen; bezeichne beides entsprechend.

## Im Browser prüfen

Teste Ticketdetails, Agentenauswahl, manuellen Start, Bericht und Abnahme am gestarteten Frontend. Prüfe schmale Viewports, Tastaturbedienung, langen Berichtstext und sichtbare Fehlerzustände. Warte auf den tatsächlichen API- und UI-Zustand, statt Browserprüfungen durch feste Verzögerungen zu stabilisieren. [Browsertests](../../../tests/e2e/tests/) · [QA-Skill](../falkenwarte-qa/SKILL.md)
