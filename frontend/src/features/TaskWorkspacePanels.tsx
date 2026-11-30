import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import type { components } from '@/generated/api'
import { api, request, formatError, mutationParams } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { MarkdownText } from '@/components/MarkdownText'

type Topic = components['schemas']['Topic']
type Props = { topic: Topic; onChange: () => Promise<void> }

export function TaskFiles({ topic, onChange }: Props) {
  const [path, setPath] = useState('')
  const mutation = useMutation({
    mutationFn: (files: string[]) =>
      request(
        api.PATCH('/topics/{topic_id}', {
          params: { path: { topic_id: topic.id }, ...mutationParams(topic.version) },
          body: { file_references: files },
        }),
      ),
    onSuccess: async () => {
      setPath('')
      await onChange()
    },
    onError: onChange,
  })
  const locked = topic.state === 'done' || mutation.isPending
  return (
    <section className="my-3 space-y-3 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">Dateireferenzen</h2>
      {topic.file_references.map((file) => (
        <div key={file} className="flex items-center justify-between gap-2">
          <code className="min-w-0 break-all text-sm">{file}</code>
          <Button
            size="sm"
            variant="ghost"
            disabled={locked}
            aria-label={'Entfernen: ' + file}
            onClick={() => mutation.mutate(topic.file_references.filter((f) => f !== file))}
          >
            Entfernen
          </Button>
        </div>
      ))}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          mutation.mutate([...topic.file_references, path.trim()])
        }}
      >
        <Input
          aria-label="Projektpfad"
          placeholder="src/Import.php#L12"
          className="min-w-36 flex-1"
          value={path}
          maxLength={1000}
          onChange={(e) => setPath(e.target.value)}
        />
        <Button
          variant="outline"
          disabled={locked || !path.trim() || topic.file_references.includes(path.trim())}
        >
          Datei referenzieren
        </Button>
      </form>
      {mutation.error && <p role="alert">{formatError(mutation.error)}</p>}
    </section>
  )
}

const activities: Record<string, string> = {
  'topic.captured': 'Aufgabe angelegt',
  'topic.updated': 'Aufgabe bearbeitet',
  'topic.plan_node_updated': 'Aufgabe im Plan geändert',
  'topic.branch_updated': 'Unteraufgaben geändert',
  'topic.feedback_added': 'Kommentar hinzugefügt',
  'topic.artifact_uploaded': 'Bild angehängt',
  'topic.artifact_reviewed': 'Bild geprüft',
  'topic.review_requested': 'Aufgabenprüfung eingereicht',
  'topic.review_evaluated': 'Aufgabenprüfung beantwortet',
  'task.link_registered': 'Link hinzugefügt',
  'task.link_updated': 'Link bearbeitet',
  'task.link_removed': 'Link entfernt',
  'task.link_collection_added': 'Linksammlung angelegt',
  'task.link_collection_updated': 'Linksammlung bearbeitet',
  'task.link_collection_removed': 'Linksammlung entfernt',
  'topic.project_changed': 'Projekt geändert',
  'topic.plan_approved': 'Plan freigegeben',
}
const fields: Record<string, string> = {
  title: 'Titel',
  description: 'Beschreibung',
  file_references: 'Dateireferenzen',
  progress: 'Fortschritt',
  parent_id: 'Übergeordnete Aufgabe',
  depends_on: 'Voraussetzungen',
  analysis: 'Ausarbeitung',
  analysis_instructions: 'Analyseauftrag',
  feedback: 'Kommentare',
  references: 'Aufgabenverweise',
  state: 'Status',
  approved_version: 'Freigabe',
}
function displayChange(value: components['schemas']['HistoryValue']) {
  return 'summary' in value ? value.summary : 'value' in value ? String(value.value ?? '—') : 'Geschützt'
}
export function TaskHistory({ topicId, version }: { topicId: string; version: number }) {
  const history = useInfiniteQuery({
    queryKey: ['task-history', topicId, version],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/history', {
          params: { query: { resource_type: 'topic', resource_id: topicId, limit: 20, cursor: pageParam } },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  })
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">Verlauf</h2>
      {history.isPending && <p>Verlauf wird geladen …</p>}
      {history.error && <p role="alert">{formatError(history.error)}</p>}
      <ol className="space-y-3">
        {history.data?.pages
          .flatMap((page) => page.items)
          .map((entry) => (
            <li key={entry.id} className="border-l-2 pl-3">
              <p className="font-medium">{activities[entry.summary] ?? entry.summary}</p>
              <p className="text-xs text-muted-foreground">
                {new Date(entry.recorded_at).toLocaleString('de-DE')} ·{' '}
                {entry.actor.display_name ??
                  { owner: 'Eigentümer', agent: 'Agent', system: 'System', plugin: 'Plugin' }[
                    entry.actor.kind
                  ] ??
                  entry.actor.kind}{' '}
                · Version {entry.resource.version}
              </p>
              {entry.changes.some((change) => fields[change.path.slice(1)]) && (
                <details className="mt-1 text-sm">
                  <summary className="cursor-pointer">Änderungen ansehen</summary>
                  <dl>
                    {entry.changes
                      .filter((change) => fields[change.path.slice(1)])
                      .map((change) => (
                        <div key={change.path} className="mt-1">
                          <dt className="font-medium">{fields[change.path.slice(1)]}</dt>
                          <dd className="whitespace-pre-wrap break-words">
                            {displayChange(change.before)} → {displayChange(change.after)}
                          </dd>
                        </div>
                      ))}
                  </dl>
                </details>
              )}
            </li>
          ))}
      </ol>
      {history.hasNextPage && (
        <Button
          variant="outline"
          disabled={history.isFetchingNextPage}
          onClick={() => history.fetchNextPage()}
        >
          Ältere Änderungen
        </Button>
      )}
    </section>
  )
}
const reviewLabels = {
  not_started: 'Noch nicht geprüft',
  pending: 'Prüfung läuft',
  satisfied: 'Auftrag erfüllt',
  needs_input: 'Rückfragen',
  needs_owner: 'Persönliche Prüfung nötig',
  unavailable: 'Prüfung nicht verfügbar',
  stale: 'Aufgabe geändert',
}
export function TaskReview({ topic, onChange }: Props) {
  const [runId, setRunId] = useState('')
  const [answer, setAnswer] = useState('')
  const review = useQuery({
    queryKey: ['task-review', topic.id, runId, topic.version],
    queryFn: () =>
      request(
        api.GET('/topics/{topic_id}/review', {
          params: { path: { topic_id: topic.id }, query: { run_id: runId || undefined } },
        }),
      ),
    refetchInterval: (query) => (query.state.data?.state === 'pending' ? 1000 : false),
  })
  const previousState = useRef<string | undefined>(undefined)
  useEffect(() => {
    const next = review.data?.state
    if (previousState.current === 'pending' && next && next !== 'pending') void onChange()
    previousState.current = next
  }, [review.data?.state, onChange])
  const submit = useMutation({
    mutationFn: async () => {
      const { topic: current } = await request(
        api.GET('/topics/{topic_id}', { params: { path: { topic_id: topic.id } } }),
      )
      // Review exactly the draft displayed when the owner pressed the button.
      if (current.version !== topic.version) {
        await onChange()
        throw new Error('Die Aufgabe wurde aktualisiert. Prüfe den neuen Stand und reiche erneut ein.')
      }
      return request(
        api.POST('/topics/{topic_id}/review', {
          params: { path: { topic_id: topic.id }, ...mutationParams(topic.version) },
          body: { answer: answer.trim(), run_id: runId || undefined },
        }),
      )
    },
    onSuccess: async () => {
      setAnswer('')
      await onChange()
      await review.refetch()
    },
    onError: onChange,
  })
  const data = review.data
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Auftragsprüfung</h2>
        {data && <Badge variant="outline">{reviewLabels[data.state]}</Badge>}
      </div>
      {review.error && <p role="alert">{formatError(review.error)}</p>}
      {topic.runs.some((run) => run.topic_scope.kind === 'topic') && (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          Prüfung für
          <select
            className="max-w-full rounded border bg-background p-1"
            value={runId}
            onChange={(e) => {
              setRunId(e.target.value)
              setAnswer('')
            }}
          >
            <option value="">Arbeitsauftrag</option>
            {topic.runs
              .filter((run) => run.topic_scope.kind === 'topic')
              .map((run) => (
                <option key={run.id} value={run.id}>
                  Ausarbeitung · {new Date(run.created_at).toLocaleString('de-DE')}
                </option>
              ))}
          </select>
        </label>
      )}
      {data?.rounds.map((round) => (
        <div key={round.round} className="space-y-1 border-l-2 pl-3 text-sm">
          <strong>
            Runde {round.round} · {reviewLabels[round.state]}
          </strong>
          {round.answer && <MarkdownText text={round.answer} />}
          {round.questions.map((q) => (
            <p key={q}>{q}</p>
          ))}
        </div>
      ))}
      {data && !data.configured && (
        <p className="text-sm text-muted-foreground">
          Wähle unter Einstellungen den OpenAI-Schlüssel für die Aufgabenprüfung.
        </p>
      )}
      {data?.configured && topic.state !== 'done' && (
        <>
          <Textarea
            aria-label="Ergänzung zur Auftragsprüfung"
            placeholder="Antwort oder Ergänzung (optional)"
            maxLength={8000}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
          <Button
            variant="outline"
            disabled={submit.isPending || data.state === 'pending'}
            onClick={() => submit.mutate()}
          >
            {data.rounds.length ? 'Erneut prüfen' : 'Auftrag prüfen'}
          </Button>
        </>
      )}
      {submit.error && <p role="alert">{formatError(submit.error)}</p>}
    </section>
  )
}
