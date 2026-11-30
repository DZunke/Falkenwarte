import { type ReactNode } from 'react'
import { ArrowRight, CheckCheck, CircleAlert, FolderKanban, Play } from 'lucide-react'
import { useDashboard, useProjects } from '@/lib/queries'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import ProjectIcon from '@/components/ProjectIcon'
import { formatError } from '@/lib/api'
import { TopicQuickCapture } from '@/features/topics'

const runLabels: Record<string, string> = {
  queued: 'Wartet', dispatching: 'Startet', running: 'Läuft', waiting_input: 'Wartet auf Antwort',
  auth_blocked: 'Zugang benötigt', reconciling: 'Im Abgleich', cancel_requested: 'Abbruch angefragt',
  result_reported: 'Ergebnis gemeldet', verifying: 'Agentenbericht wird abgeglichen',
  abandoned: 'Aufgegeben', failed: 'Fehlgeschlagen', cancelled: 'Abgebrochen',
}
const time = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function Section({ title, icon, link, children }: { title: string; icon: ReactNode; link?: ReactNode; children: ReactNode }) {
  return <Card className="min-w-0 gap-0 py-0">
    <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-4 py-3.5">
      <h2 className="flex items-center gap-2 font-semibold">{icon}{title}</h2>{link}
    </CardHeader>
    <CardContent className="min-w-0 divide-y px-4">{children}</CardContent>
  </Card>
}

export default function DashboardView({ onOpenTopic, onOpenTopics, onOpenBoard }: { onOpenTopic: (topicId: string) => void; onOpenTopics: () => void; onOpenBoard: (projectId: string) => void }) {
  const query = useDashboard()
  const projectsQuery = useProjects()
  if (query.isPending || projectsQuery.isPending) return <Skeleton aria-label="Übersicht wird geladen" className="h-32" />
  if (query.isError || projectsQuery.isError) return <Card><CardContent><h2 className="font-semibold">Übersicht konnte nicht geladen werden</h2><p className="mt-2 text-sm text-muted-foreground">{formatError(query.error ?? projectsQuery.error)}</p><Button className="mt-4" variant="outline" onClick={() => { void query.refetch(); void projectsQuery.refetch() }}>Erneut laden</Button></CardContent></Card>
  const dashboard = query.data
  const projects = projectsQuery.data.items
  const projectStats = new Map(dashboard.projects.map((project) => [project.id, project]))
  const openTasks = dashboard.projects.reduce((total, project) => total + project.open_tasks, 0)
  const completedRuns = dashboard.projects.reduce((total, project) => total + project.completed_runs, 0)
  const runLink = (run: (typeof dashboard.active_runs)[number]) => {
    if (run.topic_id) return { label: 'Thema öffnen', onClick: () => onOpenTopic(run.topic_id!) }
    if (run.project_id && run.task_id) return { label: 'Ticket öffnen', onClick: () => { window.location.hash = `#/project/${run.project_id}/board?task=${run.task_id}` } }
    return { label: 'Themen öffnen', onClick: onOpenTopics }
  }

  return <div className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold tracking-tight">Übersicht</h1><p className="mt-1 text-sm text-muted-foreground">Deine Projekte und manuell gestarteten T3-Aufträge.</p></div>
      <Button variant="outline" onClick={onOpenTopics}>Alle Themen ansehen<ArrowRight /></Button>
    </header>
    <TopicQuickCapture />
    <dl aria-label="Arbeitsstand" className="grid grid-cols-2 divide-x divide-y overflow-hidden rounded-xl border bg-card sm:grid-cols-4 sm:divide-y-0">
      {[
        ['Offene Tickets', openTasks],
        ['Aktive T3-Aufträge', dashboard.active_runs.length],
        ['Abgeschlossene Aufträge', completedRuns],
        ['T3-Aufträge mit Problem', dashboard.problem_runs.length],
      ].map(([title, value]) => <div className="min-w-0 px-4 py-3 sm:px-5" key={title}><dt className="text-xs text-muted-foreground">{title}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd></div>)}
    </dl>
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
      <Section title="Projekte" icon={<FolderKanban className="size-4 text-primary" />} link={<a href="#/projects" className="flex items-center gap-1 text-xs text-primary hover:underline">Alle Projekte <ArrowRight className="size-3" /></a>}>
        {projects.map((project) => { const summary = projectStats.get(project.id); return <div key={project.id} className="flex min-w-0 items-center gap-3 py-3">
          <a href={`#/topics?project=${project.id}`} className="group flex min-w-0 flex-1 items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg border" style={{ color: project.color, backgroundColor: `${project.color}14`, borderColor: `${project.color}40` }}><ProjectIcon iconKey={project.icon_key} className="size-4" /></span>
            <div className="min-w-0">
              <p className="truncate font-medium group-hover:text-primary">{project.name}{project.archived && <Badge variant="outline" className="ml-2">Archiv</Badge>}</p>
              <p className="text-xs text-muted-foreground">{summary?.open_tasks ?? 0} {summary?.open_tasks === 1 ? 'offenes Ticket' : 'offene Tickets'} · Aufträge: {summary?.active_runs ?? 0} aktiv · {summary?.completed_runs ?? 0} abgeschlossen</p>
              {project.description && <p className="truncate text-xs text-muted-foreground">{project.description}</p>}
            </div>
          </a>
          {summary && summary.problem_runs > 0 && <Badge variant="destructive">{summary.problem_runs} Problem{summary.problem_runs === 1 ? '' : 'e'}</Badge>}
          <Button variant="ghost" size="sm" className="shrink-0 px-2 text-xs" onClick={() => onOpenBoard(project.id)}>Board</Button>
        </div>})}
        {!projects.length && <p className="py-4 text-sm text-muted-foreground">Lege ein Projekt an, um Themen zuzuordnen.</p>}
      </Section>
      <div className="min-w-0 space-y-5">
        <Section title="Aktive T3-Aufträge" icon={<Play className="size-4 text-primary" />}>
          {dashboard.active_runs.map((run) => { const link = runLink(run); return <div key={run.id} className="flex min-w-0 items-center justify-between gap-3 py-3"><button onClick={link.onClick} className="min-w-0 text-left hover:text-primary"><p className="truncate font-medium">{run.title}</p><p className="mt-1 truncate text-xs text-muted-foreground">{[run.task_key, run.agent_profile_name, run.state].filter(Boolean).join(' · ')}</p></button><Badge variant="secondary">{runLabels[run.state] ?? run.state}</Badge></div>})}
          {!dashboard.active_runs.length && <p className="flex gap-2 py-4 text-sm text-muted-foreground"><CheckCheck className="size-4 text-primary" />Derzeit laufen keine T3-Aufträge.</p>}
        </Section>
        <Section title="T3-Aufträge mit Problem" icon={<CircleAlert className="size-4 text-amber-600" />}>
          {dashboard.problem_runs.map((run) => { const link = runLink(run); return <div key={run.id} className="block min-w-0 break-words py-3"><button onClick={link.onClick} className="text-left hover:text-primary"><p className="font-medium">{run.task_key ? `${run.task_key} · ` : ''}{run.title}</p><p className="mt-1 text-xs text-muted-foreground">{[run.agent_profile_name, run.state, run.last_observed_at ? time.format(new Date(run.last_observed_at)) : undefined].filter(Boolean).join(' · ')}</p></button>
            {run.problem && <p className="mt-2 whitespace-pre-wrap text-sm text-foreground">{run.problem}</p>}
          </div>})}
          {!dashboard.problem_runs.length && <p className="flex gap-2 py-4 text-sm text-muted-foreground"><CheckCheck className="size-4 text-primary" />Keine gemeldeten T3-Probleme.</p>}
        </Section>
      </div>
    </div>
    <p className="text-xs text-muted-foreground">Datenstand {time.format(new Date(dashboard.computed_at))}</p>
  </div>
}
