# Falkenwarte-Handbuch

Falkenwarte hält Themen, Projekte, Aufgaben und Agentenergebnisse an einem Ort. Du entscheidest, welche Pläne freigegeben werden und wann ein Auftrag an T3 startet.

## Falkenwarte benutzen

- [Themen festhalten und ausarbeiten](user/THEMEN.md)
- [Projekte, Boards und Tickets](user/PROJECTS_AND_TICKETS.md)
- [Von der T3-Einrichtung zur ersten Themenausarbeitung](user/FIRST_AGENT_TASK.md)
- [Den Falkenwarte-Skill und MCP für Agents einrichten](user/AGENT_SKILL.md)
- [Alle Bedienungsanleitungen](USER_GUIDE.md)

## Eine Installation betreiben

- [Die Anwendung starten und konfigurieren](operations/DEPLOYMENT_AND_CONFIGURATION.md)
- [Einem Agenten Zugriff auf ein Projekt geben](operations/ACCESS.md)
- [Daten sichern und wiederherstellen](operations/BACKUP_AND_RESTORE.md)
- [Betrieb und Fehlerdiagnose](OPERATIONS.md)

## Das Fachmodell verstehen

| Frage | Wo du die Antwort findest |
| --- | --- |
| Was unterscheiden Thema, Planfreigabe, Ticket und Run? | [Glossar](domain/GLOSSARY.md) |
| Welches Modul entscheidet über eine Änderung? | [Verantwortung der Fachkontexte](domain/BOUNDED_CONTEXTS.md) |
| Welche Informationen tauschen die Kontexte aus? | [Context Map](domain/CONTEXT_MAP.md) |
| Wann darf ein Thema, Planpunkt, Ticket oder Run abgeschlossen werden? | [Lebenszyklen und Übergänge](domain/LIFECYCLES.md) |
| Was lässt sich aus einem Ereignis ablesen? | [Ereignisse und Objektgeschichte](domain/EVENTS.md) |

## Entwickeln und integrieren

- [Architektur und Weg eines Schreibzugriffs](ARCHITECTURE.md) · [Entscheidungen zur Architektur](DECISIONS.md)
- [HTTP, MCP und öffentliche Schemas](API.md) · [T3-Anbindung](T3_INTEGRATION.md) · [Symfony AI einsetzen](SYMFONY_AI.md)
- [Plugins entwickeln](PLUGIN_SYSTEM.md) · [Live-Updates mit Mercure](LIVE_SERVICES.md)
- [Änderungen prüfen](TESTING.md) · [Fixtures und externe Testdienste](QA_FIXTURES.md)
- [Pull Requests und Releases](GITHUB_DELIVERY.md) · [Das Handbuch bearbeiten](DOCUMENTATION.md)
