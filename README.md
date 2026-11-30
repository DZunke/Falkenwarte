# Falkenwarte

Falkenwarte ist ein privater Arbeitsbereich für Projekte und Tickets. Du richtest ausgewählte T3-Agenten ein, startest Aufträge selbst im Ticket und prüfst ihre Ergebnisberichte.

## Lokal starten

Du brauchst Linux, Git, Docker mit Compose und Make. Starte die Anwendung im ausgecheckten Repository und kopiere ihr lokales Stammzertifikat.

```sh
make app-up
docker compose exec -T app cat /certs/root.crt > ~/falkenwarte-root.crt
```

Importiere das Zertifikat in den Vertrauensspeicher deines Browsers. Öffne anschließend [Falkenwarte auf localhost](https://localhost:8443). Beim ersten Start fragt die Anwendung nach dem einmaligen Einrichtungstoken. Lies es im lokalen Terminal aus.

```sh
docker compose exec -T app cat /data/setup-token
```

Nach der Einrichtung kannst du dein erstes Projekt anlegen, T3 verbinden und einen Agenten für eine einzelne Aufgabe starten. [Erste Schritte und Bedienung](docs/USER_GUIDE.md) · [Von der Einrichtung zum ersten T3-Auftrag](docs/user/FIRST_AGENT_TASK.md) · [Betrieb und Konfiguration](docs/OPERATIONS.md)

## Im Projekt arbeiten

| Ich möchte … | Einstieg |
| --- | --- |
| Meinen T3-Agents beibringen, Falkenwarte zu verwenden | [Agent-Skill im eigenen Projekt installieren](docs/user/AGENT_SKILL.md) |
| Mit einem Agenten an Falkenwarte selbst entwickeln | [Projektskills für die Arbeit im Falkenwarte-Checkout](AGENTS.md) |
| Einen Arbeitsablauf im Handbuch nachschlagen | [Handbuch](docs/README.md) |
| Eine Fachregel ändern und das zuständige Modul finden | [Architektur](docs/ARCHITECTURE.md) und [Fachmodell](docs/domain/BOUNDED_CONTEXTS.md) |
| Einen Client oder ein MCP-Werkzeug anbinden | [Öffentliche Verträge](contracts/README.md) |
| Eine Änderung lokal prüfen | [Tests und QA](docs/TESTING.md) |
| Eine Anleitung ändern und im Browser lesen | [Dokumentationspflege](docs/DOCUMENTATION.md) |

`make install` installiert die Entwicklungsabhängigkeiten. `make check` prüft unter anderem die PHP-Formatierung, den Symfony-Container, das Frontend und das Handbuch. `make qa` führt zusätzlich die Docker- und Browserprüfungen aus. Alle Ziele zeigt `make help`.
