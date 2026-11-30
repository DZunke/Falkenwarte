# Falkenwarte weiterentwickeln

Öffne den Falkenwarte-Checkout als Arbeitsprojekt. Codex findet die Entwicklungsskills unter `.agents/skills/`, Claude Code liest dieselben Dateien über `.claude/skills/`. In einem neuen Projektthread kannst du den passenden Skill auch direkt aufrufen, etwa mit `$falkenwarte-qa` in Codex oder `/falkenwarte-qa` in Claude Code. Andere Agents können die verlinkten Dateien direkt lesen.

| Wenn du in Falkenwarte … | Verwende |
| --- | --- |
| Themen, Planfreigaben, Themenarten, eine Fachregel, einen Symfony-Service oder einen öffentlichen API-Vertrag änderst | [falkenwarte-feature](.agents/skills/falkenwarte-feature/SKILL.md) |
| an der Themenübersicht, Schnellerfassung, Themen- oder Planansicht, am Board, Ticket oder an der mobilen Navigation arbeitest | [falkenwarte-frontend](.agents/skills/falkenwarte-frontend/SKILL.md) |
| einen manuellen T3-Start für ein Thema oder Ticket, einen wiederholten Dispatch oder einen fehlenden Ergebnisbericht untersuchst | [falkenwarte-orchestration](.agents/skills/falkenwarte-orchestration/SKILL.md) |
| einen Fehler reproduzierst, den passenden Test auswählst oder ohne Provider-Zugang im Browser prüfst | [falkenwarte-qa](.agents/skills/falkenwarte-qa/SKILL.md) |
| eine Bedienhandlung, einen Fachbegriff oder eine Architekturentscheidung dokumentierst | [falkenwarte-handbook](.agents/skills/falkenwarte-handbook/SKILL.md) |
| einen GitHub-Check, Docker-Buildcache oder die Übergabe des geprüften Images an ein Release bearbeitest | [falkenwarte-delivery](.agents/skills/falkenwarte-delivery/SKILL.md) |

Ein Agent, den du aus einem Thema, einem freigegebenen Planpunkt oder einem Ticket manuell in T3 startest, erhält für das Zielprojekt den Skill `falkenwarte`. Falkenwarte stellt ihn unter **Agents & T3** zum Download bereit. [Agent-Skill im Zielprojekt installieren](docs/user/AGENT_SKILL.md)

## Markdown bearbeiten

Schreibe jeden Prosaabsatz in Markdown auf eine Quellzeile und trenne Absätze durch eine Leerzeile. Erhalte die strukturellen Zeilenumbrüche in Listen, Tabellen, Frontmatter, Codeblöcken und bei ausdrücklichen Markdown-Zeilenumbrüchen. `make docs` prüft die Quellen und baut das Handbuch.
