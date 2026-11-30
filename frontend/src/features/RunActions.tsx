import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, formatError, mutationParams, request } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { components } from '@/generated/api'

type Run = components['schemas']['Run']

export default function RunActions({ id }: { id: string }) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['run', id],
    queryFn: () => request(api.GET('/runs/{run_id}', { params: { path: { run_id: id } } })),
    refetchInterval: (q) =>
      q.state.data && ['succeeded', 'failed', 'cancelled', 'abandoned'].includes(q.state.data.state)
        ? false
        : 2500,
  })
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['run', id] }),
      client.invalidateQueries({ queryKey: ['topic'] }),
    ])
  }
  if (!query.data) return query.isError ? <p role="alert">{formatError(query.error)}</p> : null
  return <Controls key={query.data.pending_input?.id ?? id} run={query.data} refresh={refresh} />
}

function Controls({ run, refresh }: { run: Run; refresh: () => Promise<void> }) {
  const [answers, setAnswers] = useState<Record<string, string[]>>({})
  const [custom, setCustom] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [reason, setReason] = useState('')
  const pending = run.pending_input
  const act = useMutation({
    mutationFn: async (action: 'input' | 'cancel' | 'abandon' | 'reconcile') => {
      const params = { path: { run_id: run.id }, ...mutationParams(run.version) }
      if (action === 'cancel') return request(api.POST('/runs/{run_id}/cancel', { params, body: { reason } }))
      if (action === 'abandon')
        return request(api.POST('/runs/{run_id}/abandon', { params, body: { reason } }))
      if (action === 'reconcile') return request(api.POST('/runs/{run_id}/reconcile', { params, body: {} }))
      const body: components['schemas']['RunInput'] =
        pending?.kind === 'question'
          ? {
              type: 'answer_question',
              request_id: pending.id,
              answers: pending.questions.map((q) => ({
                question_id: q.id,
                values: [...(answers[q.id] ?? []), ...(custom[q.id]?.trim() ? [custom[q.id].trim()] : [])],
              })),
            }
          : { type: 'message', message: message.trim() }
      return request(api.POST('/runs/{run_id}/input', { params, body }))
    },
    onSuccess: async () => {
      setMessage('')
      await refresh()
    },
    onError: refresh,
  })
  const terminal = ['succeeded', 'failed', 'cancelled', 'abandoned'].includes(run.state)
  const link = pending?.external_url ?? run.attempts.at(-1)?.external_url
  const allowAnswer = pending?.kind === 'question' && pending.answerable_via_api
  const canAbandon =
    ['auth_blocked', 'reconciling', 'dispatching', 'cancel_requested'].includes(run.state) ||
    (run.state === 'verifying' && !run.report_ids.length && !!run.attempts.at(-1)?.ended_at)
  return (
    <div className="space-y-2 text-sm">
      {run.status_reason && <p>{run.status_reason}</p>}
      {link && (
        <a href={link} target="_blank" rel="noreferrer" className="text-primary underline">
          In T3 öffnen
        </a>
      )}
      {pending && (
        <section className="space-y-2">
          <h3 className="font-medium">
            {pending.kind === 'permission' ? 'Freigabe in T3' : 'Rückfrage zu diesem Auftrag'}
          </h3>
          <p>{pending.summary}</p>
          {allowAnswer &&
            pending.questions.map((q) => (
              <fieldset key={q.id} className="space-y-2">
                <legend>{q.question}</legend>
                {q.options.length > 0 && (
                  <select
                    aria-label={q.question}
                    multiple={q.multi_select}
                    value={q.multi_select ? (answers[q.id] ?? []) : (answers[q.id]?.[0] ?? '')}
                    onChange={(e) =>
                      setAnswers({
                        ...answers,
                        [q.id]: Array.from(e.target.selectedOptions, (o) => o.value).filter(Boolean),
                      })
                    }
                    className="max-w-full rounded border bg-background p-2"
                  >
                    {!q.multi_select && <option value="">Antwort wählen</option>}
                    {q.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                )}
                {(q.allow_custom || !q.options.length) && (
                  <Input
                    aria-label={'Eigene Antwort auf ' + q.question}
                    value={custom[q.id] ?? ''}
                    onChange={(e) => setCustom({ ...custom, [q.id]: e.target.value })}
                  />
                )}
              </fieldset>
            ))}
          {allowAnswer && (
            <Button
              disabled={
                act.isPending ||
                pending.questions.some((q) => !answers[q.id]?.length && !custom[q.id]?.trim())
              }
              onClick={() => act.mutate('input')}
            >
              Antwort senden
            </Button>
          )}
        </section>
      )}
      {run.latest_input_delivery && (
        <p>
          {run.latest_input_delivery.status === 'failed'
            ? 'Zustellung fehlgeschlagen'
            : run.latest_input_delivery.status === 'sent'
              ? 'An T3 zugestellt'
              : 'Antwort wird übertragen'}
        </p>
      )}
      {!terminal && (
        <details>
          <summary className="cursor-pointer text-muted-foreground">Auftrag verwalten</summary>
          <div className="mt-2 space-y-2">
            {!pending && run.state === 'running' && (
              <>
                <Input
                  aria-label="Nachricht an den Agenten"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
                <Button disabled={!message.trim() || act.isPending} onClick={() => act.mutate('input')}>
                  Nachricht senden
                </Button>
              </>
            )}
            <Input
              aria-label="Begründung für Abbruch oder lokales Aufgeben"
              placeholder="Begründung"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={act.isPending}
                onClick={() => act.mutate('reconcile')}
              >
                T3-Status prüfen
              </Button>
              {canAbandon && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!reason.trim() || act.isPending}
                  onClick={() => act.mutate('abandon')}
                >
                  Lokal aufgeben
                </Button>
              )}
              {['queued', 'running', 'dispatching', 'waiting_input'].includes(run.state) && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!reason.trim() || act.isPending}
                  onClick={() => act.mutate('cancel')}
                >
                  Abbrechen
                </Button>
              )}
            </div>
          </div>
        </details>
      )}
      {act.isError && <p role="alert">{formatError(act.error)}</p>}
    </div>
  )
}
