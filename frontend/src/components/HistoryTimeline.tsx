import { useInfiniteQuery } from '@tanstack/react-query'
import { History, RotateCcw } from 'lucide-react'
import type { components } from '@/generated/api'
import { api, formatError, request } from '@/lib/api'
import { Button } from '@/components/ui/button'

type Revision = components['schemas']['Revision']

function formatHistoryValue(value: components['schemas']['HistoryValue']): string {
  switch (value.type) {
    case 'text':
    case 'number':
      return String(value.value)
    case 'boolean':
      return value.value ? 'Ja' : 'Nein'
    case 'null':
      return 'Leer'
    case 'text_list':
      return value.value.length ? value.value.join(' · ') : 'Leer'
    case 'redacted':
      return `Ausgeblendet: ${value.reason}`
    case 'structured_reference':
      return value.summary
  }
}

function actorName(actor: Revision['actor']): string {
  if (actor.display_name) return actor.display_name

  return actor.kind === 'owner' ? 'Eigentümer' : actor.kind === 'system' ? 'System' : actor.kind === 'plugin' ? 'Erweiterung' : 'Agent'
}

export default function HistoryTimeline({ taskId, onRestore, action }: {
  taskId: string
  onRestore?: (revision: Revision) => void
  action?: components['schemas']['Action']
}) {
  const historyQuery = useInfiniteQuery({
    queryKey: ['history', taskId],
    enabled: Boolean(taskId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => request(api.GET('/history', {
      params: {
        query: {
          resource_type: 'task',
          resource_id: taskId,
          limit: 40,
          ...(pageParam ? { cursor: pageParam } : {}),
        },
      },
    })),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  })
  const revisions = historyQuery.data?.pages.flatMap((page) => page.items) ?? []

  return (
    <section className="space-y-5" aria-label="Ticketverlauf">
      {action && <div className={`rounded-lg border p-3 text-sm ${action.status === 'failed' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-primary/20 bg-accent text-accent-foreground'}`} role="status">
        <p className="font-medium">{action.status === 'succeeded' ? 'Wiederherstellung abgeschlossen' : action.status === 'failed' ? 'Wiederherstellung fehlgeschlagen' : 'Wiederherstellung läuft'}</p>
        <p className="mt-1 text-xs">Aktion {action.id}</p>
      </div>}

      {historyQuery.isPending ? <p className="text-sm text-muted-foreground">Verlauf wird geladen…</p> : historyQuery.isError && revisions.length === 0 ? (
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>Der Ticketverlauf konnte nicht geladen werden: {formatError(historyQuery.error)}</p>
          <Button size="sm" variant="outline" onClick={() => void historyQuery.refetch()}>Erneut laden</Button>
        </div>
      ) : revisions.length === 0 ? <p className="text-sm text-muted-foreground">Für dieses Ticket ist noch kein Verlauf vorhanden.</p> : (
        <ol className="space-y-0">
          {revisions.map((revision) => <li key={revision.id} className="relative border-l pb-6 pl-5 last:pb-0">
            <span className="absolute -left-1.5 top-1 size-3 rounded-full border-2 border-primary bg-background" aria-hidden="true" />
            <article className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-medium">{revision.summary}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <time dateTime={revision.recorded_at}>{new Date(revision.recorded_at).toLocaleString('de-DE')}</time>
                    {' · '}{actorName(revision.actor)}
                    {revision.resource.version !== undefined && ` · Version ${revision.resource.version}`}
                  </p>
                </div>
                {revision.restorable && onRestore && <Button size="sm" variant="outline" onClick={() => onRestore(revision)}><RotateCcw />Wiederherstellen</Button>}
              </div>
              {revision.reason && <p className="whitespace-pre-wrap text-sm text-muted-foreground">Grund: {revision.reason}</p>}
              {revision.custom_field_values && revision.custom_field_values.length > 0 && <dl className="grid gap-2 rounded-lg bg-muted/40 p-3 text-sm">
                {revision.custom_field_values.map((field) => <div key={`${revision.id}-${field.key}`} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{field.label}</dt>
                  <dd className="whitespace-pre-wrap break-words">{formatHistoryValue(field.value)}</dd>
                </div>)}
              </dl>}
              {revision.changes.length > 0 && <ul className="space-y-2 rounded-lg bg-muted/40 p-3">
                {revision.changes.map((change, index) => <li key={`${revision.id}-${change.path}-${index}`} className="min-w-0 text-sm">
                  <p className="font-medium">{change.path}</p>
                  <div className="mt-1 grid gap-1 text-xs sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-2">
                    <span className="text-muted-foreground">Vorher</span>
                    <span className="break-words">{formatHistoryValue(change.before)}</span>
                    <span className="text-muted-foreground">Nachher</span>
                    <span className="break-words">{formatHistoryValue(change.after)}</span>
                  </div>
                </li>)}
              </ul>}
            </article>
          </li>)}
        </ol>
      )}

      {historyQuery.hasNextPage && <div className="flex justify-center">
        <Button variant="outline" disabled={historyQuery.isFetchingNextPage} onClick={() => void historyQuery.fetchNextPage()}>
          <History />{historyQuery.isFetchingNextPage ? 'Wird geladen…' : 'Ältere Einträge laden'}
        </Button>
      </div>}
      {historyQuery.isFetchNextPageError && <p role="alert" className="text-center text-sm text-destructive">Ältere Einträge konnten nicht geladen werden: {formatError(historyQuery.error)}</p>}
    </section>
  )
}
