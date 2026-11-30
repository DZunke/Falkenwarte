---
name: falkenwarte-frontend
description: Ändere die Aufgabenliste, den rekursiven Aufgabenbaum, die Projektansicht oder einen manuellen T3-Auftrag.
---

# An der Aufgabenansicht arbeiten

Die Startseite und **Aufgaben** öffnen die projektübergreifende Liste. Die Standardansicht zeigt offene Aufgaben. Eine Aufgabe hat auf jeder Ebene dieselbe Detailansicht. Speichere die Filter im Rücksprungpfad, wenn du die Navigation änderst. [Navigation](../../../frontend/src/App.tsx) · [Aufgabenliste](../../../frontend/src/features/topics.tsx)

Verwende den gemeinsamen Baum für Liste und Detail. Der Server liefert für eine Wurzel die Nachfahren in stabiler Reihenfolge und die passenden IDs eines Filters. Zeige bei verschachtelten Treffern auch den Weg zum Treffer. Verwende ein zugängliches Steuerelement für das Ein- und Ausklappen und begrenze die optische Einrückung auf kleinen Bildschirmen. [Aufgabenbaum](../../../frontend/src/components/TaskTree.tsx)

Unter **Plan** liegen Unteraufgaben, Verbindungen, Freigabe und Fortschritt. Recherche, Bilder, Feedback und T3-Aufträge haben eigene Ansichten. Aktionen tragen die Bezeichnung des nächsten Schritts. Zeige eine Erklärung dort, wo eine konkrete Blockade aufzulösen ist. [Aufgabendetail](../../../frontend/src/features/TopicDetail.tsx)

Verwende den typisierten Client. Ein Query-Schlüssel muss für alle Verwender dieselbe Datenform liefern. Lade nach einer Bearbeitung auch betroffene Listen und Vorfahren neu. Prüfe den Browserfall über einen echten Klick und bei Mobilbreite. [QA-Skill](../falkenwarte-qa/SKILL.md)
