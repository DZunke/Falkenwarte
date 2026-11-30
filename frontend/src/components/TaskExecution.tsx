import { useEffect, useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Play, RefreshCw, Send, Square, UserRound } from 'lucide-react'
import type { components } from '@/generated/api'
import { api, formatError, mutationParams, request, type Project, type Task } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

type Run = components['schemas']['Run']
type Report = components['schemas']['RunResultReport']
type AgentProfile = components['schemas']['AgentProfile']

type TaskExecutionProps = {
  task: Task
  project: Project
  onChanged: () => Promise<void>
}

const activeStates = new Set([
  'queued',
  'dispatching',
  'running',
  'waiting_input',
  'auth_blocked',
  'reconciling',
  'cancel_requested',
  'result_reported',
  'verifying',
])

const cancellableStates = new Set([
  'queued',
  'dispatching',
  'running',
  'waiting_input',
  'auth_blocked',
  'reconciling',
  'cancel_requested',
])

const stateNames: Record<string, string> = {
  queued: 'Wartet auf Start',
  dispatching: 'Wird an T3 übertragen',
  running: 'Läuft in T3',
  waiting_input: 'Wartet auf Antwort',
  auth_blocked: 'T3-Zugang benötigt',
  reconciling: 'T3-Status wird abgeglichen',
  cancel_requested: 'Abbruch angefordert',
  result_reported: 'Ergebnis gemeldet',
  verifying: 'Agentenbericht wird abgeglichen',
  succeeded: 'Abgeschlossen',
  failed: 'Fehlgeschlagen',
  cancelled: 'Abgebrochen',
  abandoned: 'Aufgegeben',
}

const outcomeNames: Record<Report['outcome'], string> = {
  reported_success: 'Erfolg gemeldet',
  needs_changes: 'Änderungen nötig',
  blocked: 'Blockiert',
  failed: 'Fehlgeschlagen',
}

const statusNames: Record<string, string> = {
  backlog: 'Backlog',
  ready: 'Bereit',
  active: 'In Arbeit',
  review: 'Review',
  done: 'Erledigt',
  cancelled: 'Abgebrochen',
}

export default function TaskExecution({ task, project, onChanged }: TaskExecutionProps) {
  const queryClient = useQueryClient()
  const [selectedProfileId, setSelectedProfileId] = useState(task.agent_profile_id ?? '')
  const [selectedRunId, setSelectedRunId] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionReason, setActionReason] = useState('')
  const [message, setMessage] = useState('')
  const [answerValues, setAnswerValues] = useState<Record<string, string[]>>({})
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({})

  const runsQuery = useQuery({
    queryKey: ['task-runs', project.id, task.id],
    queryFn: () =>
      request(
        api.GET('/runs', {
          params: { query: { project_id: project.id, task_id: task.id, limit: 100 } },
        }),
      ),
    refetchInterval: (query) =>
      query.state.data?.items.some((run) => activeStates.has(run.state)) ? 4000 : false,
  })

  const projectRunsQuery = useQuery({
    queryKey: ['project-runs', project.id],
    queryFn: () =>
      request(
        api.GET('/runs', {
          params: { query: { project_id: project.id, limit: 100 } },
        }),
      ),
    refetchInterval: (query) =>
      query.state.data?.items.some((run) => activeStates.has(run.state)) ? 4000 : false,
  })

  const profilesQuery = useQuery({
    queryKey: ['execution-profiles', project.id],
    queryFn: () =>
      request(
        api.GET('/agent-profiles', {
          params: { query: { project_id: project.id, limit: 100 } },
        }),
      ),
  })

  const bindingQuery = useQuery({
    queryKey: ['project-binding', project.id],
    queryFn: async () => {
      const response = await api.GET('/projects/{project_id}/binding', {
        params: { path: { project_id: project.id } },
      })
      if (response.response.status === 404) return null
      return request(Promise.resolve(response))
    },
  })

  useEffect(() => {
    setSelectedProfileId(task.agent_profile_id ?? '')
  }, [task.agent_profile_id])

  const binding = bindingQuery.data?.active ? bindingQuery.data : null
  const profiles = (profilesQuery.data?.items ?? []).filter(
    (profile) =>
      (profile.all_projects || profile.allowed_project_ids.includes(project.id)) &&
      (!binding || profile.connection_id === binding.connection_id),
  )
  const assignedProfile = profiles.find((profile) => profile.id === task.agent_profile_id)
  const selectedProfile = profiles.find((profile) => profile.id === selectedProfileId)

  const targetInventoryQuery = useQuery({
    queryKey: ['execution-provider-inventory', selectedProfile?.connection_id],
    enabled: selectedProfile?.execution_target.mode === 't3_provider_instance',
    queryFn: () =>
      request(
        api.GET('/connections/{connection_id}/providers', {
          params: { path: { connection_id: selectedProfile!.connection_id }, query: {} },
        }),
      ),
  })

  const canAssign = Boolean(
    selectedProfile && selectedProfile.enabled && selectedProfile.configuration_valid,
  )
  const canStartProfile = Boolean(
    assignedProfile && assignedProfile.enabled && assignedProfile.configuration_valid,
  )
  const assignmentIsSaved = selectedProfileId === (task.agent_profile_id ?? '')
  const statusAllowsStart = ['ready', 'active', 'review'].includes(task.status_category)
  const runs = runsQuery.data?.items ?? []
  const activeTicketRun = runs.find((run) => activeStates.has(run.state))
  const activeProjectRun =
    projectRunsQuery.data?.items.find((run) => activeStates.has(run.state)) ?? activeTicketRun
  const hasConnectionMismatch = Boolean(
    binding &&
      profilesQuery.data?.items.some(
        (profile) =>
          (profile.all_projects || profile.allowed_project_ids.includes(project.id)) &&
          profile.connection_id !== binding.connection_id,
      ),
  )

  useEffect(() => {
    if (runs.length > 0 && (!selectedRunId || !runs.some((run) => run.id === selectedRunId))) {
      setSelectedRunId(runs[0].id)
    }
  }, [runs, selectedRunId])

  const selectedSummary = runs.find((run) => run.id === selectedRunId)
  const runQuery = useQuery({
    queryKey: ['run', selectedSummary?.id],
    enabled: Boolean(selectedSummary),
    queryFn: () =>
      request(
        api.GET('/runs/{run_id}', {
          params: { path: { run_id: selectedSummary!.id } },
        }),
      ),
    refetchInterval: (query) =>
      query.state.data && activeStates.has(query.state.data.state) ? 3000 : false,
  })

  const selectedRun = runQuery.data ?? selectedSummary
  const reportQueries = useQueries({
    queries: selectedRun
      ? selectedRun.report_ids.map((reportId) => ({
          queryKey: ['run-report', selectedRun.id, reportId],
          queryFn: () =>
            request(
              api.GET('/runs/{run_id}/result-reports/{report_id}', {
                params: { path: { run_id: selectedRun.id, report_id: reportId } },
              }),
            ),
        }))
      : [],
  })
  const reports = reportQueries.flatMap((query) => (query.data ? [query.data] : []))

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['task-runs', project.id, task.id] }),
      queryClient.invalidateQueries({ queryKey: ['project-runs', project.id] }),
      queryClient.invalidateQueries({ queryKey: ['run'] }),
      queryClient.invalidateQueries({ queryKey: ['run-report'] }),
      queryClient.invalidateQueries({ queryKey: ['task', task.id] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ])
    await onChanged()
  }

  const failed = async (error: unknown) => {
    setActionError(formatError(error))
    await refresh()
  }

  const assignProfile = useMutation({
    mutationFn: () => {
      if (!selectedProfile || !canAssign) {
        throw new Error('Wähle eine startbereite Agentrolle für dieses Projekt aus.')
      }
      return request(
        api.POST('/tasks/{task_id}/assignment', {
          params: { path: { task_id: task.id }, ...mutationParams(task.version) },
          body: { agent_profile_id: selectedProfile.id, requested_role: null },
        }),
      )
    },
    onSuccess: async () => {
      setActionError('')
      await refresh()
    },
    onError: failed,
  })

  const startRun = useMutation({
    mutationFn: () => {
      if (
        !canStartProfile ||
        !assignmentIsSaved ||
        !assignedProfile ||
        !binding ||
        project.archived ||
        task.blocked ||
        !statusAllowsStart ||
        activeProjectRun ||
        projectRunsQuery.isPending ||
        projectRunsQuery.isError ||
        runsQuery.isPending
      ) {
        throw new Error(
          'Speichere die Zuordnung, prüfe Projektbindung und Ticketstatus und warte, bis kein anderer T3-Auftrag im Projekt läuft.',
        )
      }
      return request(
        api.POST('/tasks/{task_id}/runs', {
          params: { path: { task_id: task.id }, ...mutationParams(task.version) },
          body: { agent_profile_id: assignedProfile.id, task_revision: task.version },
        }),
      )
    },
    onSuccess: async () => {
      setActionError('')
      setSelectedRunId('')
      await refresh()
    },
    onError: failed,
  })

  const cancelRun = useMutation({
    mutationFn: () => {
      if (!selectedRun || !actionReason.trim()) {
        throw new Error('Gib einen Grund für den Abbruch an.')
      }
      return request(
        api.POST('/runs/{run_id}/cancel', {
          params: { path: { run_id: selectedRun.id }, ...mutationParams(selectedRun.version) },
          body: { reason: actionReason.trim(), scope: 'run' },
        }),
      )
    },
    onSuccess: async () => {
      setActionError('')
      await refresh()
    },
    onError: failed,
  })

  const reconcileRun = useMutation({
    mutationFn: () => {
      if (!selectedRun) throw new Error('Wähle zuerst einen Auftrag aus.')
      return request(
        api.POST('/runs/{run_id}/reconcile', {
          params: { path: { run_id: selectedRun.id }, ...mutationParams(selectedRun.version) },
          body: actionReason.trim() ? { reason: actionReason.trim() } : {},
        }),
      )
    },
    onSuccess: async () => {
      setActionError('')
      await refresh()
    },
    onError: failed,
  })

  const abandonRun = useMutation({
    mutationFn: () => {
      if (!selectedRun || !actionReason.trim()) {
        throw new Error('Gib einen Grund für das lokale Aufgeben an.')
      }
      return request(
        api.POST('/runs/{run_id}/abandon', {
          params: { path: { run_id: selectedRun.id }, ...mutationParams(selectedRun.version) },
          body: { reason: actionReason.trim() },
        }),
      )
    },
    onSuccess: async () => {
      setActionError('')
      await refresh()
    },
    onError: failed,
  })

  const submitInput = useMutation({
    mutationFn: () => {
      if (!selectedRun) throw new Error('Wähle zuerst einen Auftrag aus.')

      const pending = selectedRun.pending_input
      let body: components['schemas']['RunInput']

      if (pending?.kind === 'question' && pending.answerable_via_api) {
        body = {
          type: 'answer_question',
          request_id: pending.id,
          answers: pending.questions.map((question) => ({
            question_id: question.id,
            values: [
              ...(answerValues[question.id] ?? []),
              ...(customAnswers[question.id]?.trim() ? [customAnswers[question.id].trim()] : []),
            ],
          })),
        }

        if (
          pending.questions.some(
            (question) =>
              !(answerValues[question.id]?.length || customAnswers[question.id]?.trim()),
          )
        ) {
          throw new Error('Beantworte jede offene Frage, bevor du sie sendest.')
        }
      } else {
        if (!message.trim()) throw new Error('Gib eine Nachricht ein, bevor du sie sendest.')
        body = { type: 'message', message: message.trim() }
      }

      return request(
        api.POST('/runs/{run_id}/input', {
          params: { path: { run_id: selectedRun.id }, ...mutationParams(selectedRun.version) },
          body,
        }),
      )
    },
    onSuccess: async () => {
      setActionError('')
      setMessage('')
      setAnswerValues({})
      setCustomAnswers({})
      await refresh()
    },
    onError: failed,
  })

  const profileStatus = (profile: AgentProfile) => {
    if (!profile.enabled) return 'Deaktiviert'
    if (!profile.configuration_valid) return 'Nicht startbereit'
    return 'Startbereit'
  }

  const selectedTarget = selectedProfile?.execution_target
  const provider =
    selectedTarget?.mode === 't3_provider_instance'
      ? targetInventoryQuery.data?.providers.find(
          (item) => item.provider_instance_id === selectedTarget.provider_instance_id,
        )
      : undefined

  let targetSummary = ''
  if (selectedTarget?.mode === 't3_project_default') {
    targetSummary = 'T3-Projektstandard'
  } else if (selectedTarget?.mode === 't3_reference_thread') {
    targetSummary = `Referenzthread ${selectedTarget.reference_thread_id}`
  } else if (selectedTarget?.mode === 't3_provider_instance') {
    const providerName = provider?.display_name?.trim() || selectedTarget.provider_instance_id
    const reasoning = selectedTarget.reasoning?.value ?? 'T3-Standard'
    targetSummary = `${providerName} · ${selectedTarget.model} · Reasoning ${reasoning}`
  }

  const pendingInput = selectedRun?.pending_input
  const isQuestionAnswer = pendingInput?.kind === 'question' && pendingInput.answerable_via_api
  const canSendInput = Boolean(
    selectedRun &&
      ['waiting_input', 'running'].includes(selectedRun.state) &&
      pendingInput?.kind !== 'permission' &&
      !(pendingInput?.kind === 'question' && !pendingInput.answerable_via_api),
  )
  const inputDelivery = selectedRun?.latest_input_delivery
  const inputDeliveryFailed = inputDelivery?.status === 'failed'
  const needsT3Reconcile = Boolean(
    selectedRun &&
      ['auth_blocked', 'reconciling', 'cancel_requested', 'dispatching'].includes(
        selectedRun.state,
      ),
  )
  const canCancelRun = Boolean(selectedRun && cancellableStates.has(selectedRun.state))
  const hasCurrentReport = Boolean(
    selectedRun &&
      reports.some(
        (report) =>
          report.attempt_no === selectedRun.attempt_no && report.task_revision === task.version,
      ),
  )
  const lastAttempt = selectedRun?.attempts.at(-1)
  const canAbandonTerminalRun = Boolean(
    selectedRun &&
      ['result_reported', 'verifying'].includes(selectedRun.state) &&
      lastAttempt?.ended_at &&
      !hasCurrentReport &&
      reportQueries.every((query) => query.isSuccess),
  )
  const canAbandonRun = needsT3Reconcile || canAbandonTerminalRun

  const profileNameForRun = (run: Run) =>
    profilesQuery.data?.items.find((profile) => profile.id === run.snapshot.agent_profile_id)
      ?.name ?? run.snapshot.agent_profile_id

  const reportsLoading = runQuery.isPending || reportQueries.some((query) => query.isPending)

  return (
    <div className="space-y-5 pb-6">
      {actionError && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {actionError}
        </p>
      )}

      {(profilesQuery.isError || bindingQuery.isError || runsQuery.isError) && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {formatError(profilesQuery.error ?? bindingQuery.error ?? runsQuery.error)}
        </p>
      )}

      <section className="space-y-4 rounded-lg border p-4">
        <header>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <UserRound className="size-4 text-primary" />
            Agent für dieses Ticket
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Wähle eine Agentrolle aus. Die Zuordnung startet keinen Auftrag.
          </p>
        </header>

        {!binding && !bindingQuery.isPending && (
          <p className="text-sm text-muted-foreground">
            Verbinde dieses Projekt zuerst mit T3 unter{' '}
            <a className="underline underline-offset-4" href="#/agents">
              Agents &amp; T3
            </a>
            .
          </p>
        )}

        {profilesQuery.isPending || bindingQuery.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Agentrollen und T3-Verbindung werden geladen…
          </p>
        ) : profiles.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {hasConnectionMismatch
              ? 'Die Agentrollen nutzen eine andere T3-Verbindung als dieses Projekt.'
              : 'Für dieses Projekt ist noch keine Agentrolle freigegeben. Lege sie unter Agentrollen an.'}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <div className="grid gap-2">
              <Label htmlFor="execution-profile">Agentrolle</Label>
              <Select value={selectedProfileId} onValueChange={setSelectedProfileId}>
                <SelectTrigger id="execution-profile">
                  <SelectValue placeholder="Agentrolle auswählen" />
                </SelectTrigger>
                <SelectContent>
                  {profiles.map((profile) => (
                    <SelectItem
                      key={profile.id}
                      value={profile.id}
                      disabled={!profile.enabled || !profile.configuration_valid}
                    >
                      {profile.name} · {profileStatus(profile)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedProfile?.configuration_error && (
                <p className="text-xs text-amber-900">{selectedProfile.configuration_error}</p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => assignProfile.mutate()}
                disabled={!canAssign || assignmentIsSaved || assignProfile.isPending || !binding}
              >
                {assignProfile.isPending
                  ? 'Wird zugeordnet…'
                  : task.agent_profile_id
                    ? 'Agent ändern'
                    : 'Agent zuordnen'}
              </Button>
              {!assignmentIsSaved && (
                <Button
                  variant="ghost"
                  onClick={() => setSelectedProfileId(task.agent_profile_id ?? '')}
                >
                  Auswahl verwerfen
                </Button>
              )}
            </div>
          </div>
        )}

        {task.agent_profile_id && !assignedProfile && !profilesQuery.isPending && (
          <p role="status" className="text-sm text-amber-900">
            Die gespeicherte Agentrolle ist für dieses Projekt oder dessen T3-Verbindung nicht mehr
            verfügbar. Wähle eine andere Agentrolle aus.
          </p>
        )}

        {assignedProfile && !canStartProfile && (
          <p role="status" className="text-sm text-amber-900">
            Die zugeordnete Agentrolle ist deaktiviert oder nicht startbereit. Wähle eine verfügbare
            Rolle und speichere die Zuordnung.
          </p>
        )}

        {selectedProfile && (
          <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
            <p>
              {selectedProfile.id === task.agent_profile_id
                ? 'Zugeordnet'
                : 'Ausgewählt, noch nicht zugeordnet'}
              : <span className="font-medium">{selectedProfile.name}</span> ·{' '}
              {profileStatus(selectedProfile)}
            </p>
            <p className="mt-1 break-words text-xs text-muted-foreground">
              T3-Ziel: {targetSummary}
              {targetInventoryQuery.isFetching ? ' · Lade Providerdetails…' : ''}
            </p>
            {targetInventoryQuery.isError && (
              <p className="mt-1 text-xs text-amber-900">
                Providerdetails konnten nicht geladen werden. Das gespeicherte T3-Ziel wird
                angezeigt.
              </p>
            )}
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-lg border p-4">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Play className="size-4 text-primary" />
              Auftrag starten
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Falkenwarte übergibt Ticket, Beschreibung und Erfolgskriterien an die zugeordnete
              Rolle.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void refresh()}>
            <RefreshCw />
            Aktualisieren
          </Button>
        </header>

        {project.archived && (
          <p role="status" className="text-sm text-amber-900">
            Das Projekt ist archiviert. Neue Aufträge sind gesperrt.
          </p>
        )}
        {task.blocked && (
          <p role="status" className="text-sm text-amber-900">
            Dieses Ticket ist blockiert{task.blocker_reason ? `: ${task.blocker_reason}` : '.'}
          </p>
        )}
        {!statusAllowsStart && (
          <p role="status" className="text-sm text-amber-900">
            Ticketstatus „{statusNames[task.status_category] ?? task.status_category}“ erlaubt
            keinen Start. Setze den Status auf Bereit, In Arbeit oder Review.
          </p>
        )}
        {!assignmentIsSaved && (
          <p role="status" className="text-sm text-amber-900">
            Die neue Agentrolle ist noch nicht gespeichert. Speichere die Zuordnung oder verwirf die
            Auswahl, bevor du startest.
          </p>
        )}

        {projectRunsQuery.isPending || runsQuery.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Projektbelegung wird geprüft…
          </p>
        ) : (
          projectRunsQuery.isError && (
            <p role="alert" className="text-sm text-destructive">
              Die Projektbelegung konnte nicht geprüft werden. Klicke auf „Aktualisieren“, bevor du
              startest.
            </p>
          )
        )}

        {activeProjectRun && (
          <p role="status" className="text-sm text-amber-900">
            Der Projektplatz ist belegt: „{'topic_title' in activeProjectRun.snapshot ? activeProjectRun.snapshot.topic_title : activeProjectRun.snapshot.title}“ läuft bereits. Warte,
            bis dieser Auftrag beendet ist.
          </p>
        )}
        {!project.archived && !task.blocked && !canStartProfile && (
          <p role="status" className="text-sm text-muted-foreground">
            Ordne zuerst eine startbereite Agentrolle zu.
          </p>
        )}

        <div className="flex justify-end">
          <Button
            onClick={() => startRun.mutate()}
            disabled={
              !canStartProfile ||
              !assignmentIsSaved ||
              !binding ||
              project.archived ||
              task.blocked ||
              !statusAllowsStart ||
              Boolean(activeProjectRun) ||
              projectRunsQuery.isPending ||
              projectRunsQuery.isError ||
              runsQuery.isPending ||
              startRun.isPending ||
              bindingQuery.isPending
            }
          >
            <Play />
            {startRun.isPending ? 'Wird gestartet…' : 'Auftrag starten'}
          </Button>
        </div>
      </section>

      <section className="space-y-3">
        <header>
          <h3 className="text-sm font-semibold">Aufträge dieses Tickets</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Berichte und T3-Links findest du beim jeweiligen Auftrag.
          </p>
        </header>

        {runsQuery.isPending ? (
          <p className="text-sm text-muted-foreground">Aufträge werden geladen…</p>
        ) : runs.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Noch kein Agent wurde gestartet.
          </p>
        ) : (
          <div className="space-y-3">
            {runs.map((run) => (
              <RunCard
                key={run.id}
                run={run}
                profileName={profileNameForRun(run)}
                active={run.id === selectedRun?.id}
                onSelect={() => setSelectedRunId(run.id)}
              />
            ))}
          </div>
        )}

        {selectedRun && (
          <SelectedRun
            run={selectedRun}
            profileName={profileNameForRun(selectedRun)}
            reports={reports}
            loading={reportsLoading}
          />
        )}

        {inputDelivery && (!inputDeliveryFailed || pendingInput) && (
          <p
            role="status"
            className={`text-xs ${inputDeliveryFailed ? 'text-destructive' : 'text-muted-foreground'}`}
          >
            <span>
              Letzte Nachricht:{' '}
              {inputDelivery.status === 'queued'
                ? 'Wird an T3 übertragen'
                : inputDelivery.status === 'sent'
                  ? 'An T3 übergeben'
                  : 'Nicht zugestellt'}
            </span>
            {(inputDelivery.sent_at || inputDelivery.created_at) && (
              <>
                {' '}
                ·{' '}
                {new Date(inputDelivery.sent_at ?? inputDelivery.created_at!).toLocaleString(
                  'de-DE',
                )}
              </>
            )}
            {inputDelivery.failure_reason && ` · ${inputDelivery.failure_reason}`}
          </p>
        )}

        {selectedRun && pendingInput && (
          <section className="space-y-3 rounded-lg border p-4">
            <div>
              <h4 className="text-sm font-semibold">Rückfrage zu diesem Auftrag</h4>
              <p className="mt-1 text-sm">{pendingInput.summary}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Adressat: {pendingInput.addressed_to === 'owner' ? 'du' : 'meldender Agent'}
              </p>
            </div>

            {pendingInput.external_url && (
              <a
                className="inline-flex items-center gap-1 text-sm text-primary underline"
                href={pendingInput.external_url}
                target="_blank"
                rel="noreferrer"
              >
                In T3 öffnen <ExternalLink className="size-3" />
              </a>
            )}

            {pendingInput.kind === 'permission' && (
              <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-950">
                Diese Berechtigung musst du in T3 bestätigen. Falkenwarte kann sie nicht
                stellvertretend erteilen.
              </p>
            )}
            {pendingInput.kind === 'question' && !pendingInput.answerable_via_api && (
              <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-950">
                Diese Rückfrage muss in T3 beantwortet werden.
              </p>
            )}

            {canSendInput &&
              isQuestionAnswer &&
              pendingInput.questions.map((question) => (
                <div key={question.id} className="grid gap-2 rounded-md bg-muted/30 p-3">
                  <p className="text-sm font-medium">{question.question}</p>

                  {question.options.length > 0 &&
                    (question.multi_select ? (
                      <div className="grid gap-2">
                        {question.options.map((option) => (
                          <label key={option.value} className="flex items-center gap-2 text-sm">
                            <Checkbox
                              checked={(answerValues[question.id] ?? []).includes(option.value)}
                              onCheckedChange={(checked) =>
                                setAnswerValues((current) => ({
                                  ...current,
                                  [question.id]:
                                    checked === true
                                      ? [
                                          ...new Set([
                                            ...(current[question.id] ?? []),
                                            option.value,
                                          ]),
                                        ]
                                      : (current[question.id] ?? []).filter(
                                          (value) => value !== option.value,
                                        ),
                                }))
                              }
                            />
                            <span>{option.label}</span>
                          </label>
                        ))}
                      </div>
                    ) : (
                      <Select
                        value={(answerValues[question.id] ?? [])[0] ?? ''}
                        onValueChange={(value) =>
                          setAnswerValues((current) => ({
                            ...current,
                            [question.id]: [value],
                          }))
                        }
                      >
                        <SelectTrigger aria-label={question.question}>
                          <SelectValue placeholder="Antwort auswählen" />
                        </SelectTrigger>
                        <SelectContent>
                          {question.options.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ))}

                  {question.allow_custom && (
                    <Textarea
                      aria-label={`Eigene Antwort: ${question.question}`}
                      value={customAnswers[question.id] ?? ''}
                      onChange={(event) =>
                        setCustomAnswers((current) => ({
                          ...current,
                          [question.id]: event.target.value,
                        }))
                      }
                      rows={2}
                      maxLength={4000}
                      placeholder="Eigene Antwort"
                    />
                  )}
                </div>
              ))}

            {canSendInput && !isQuestionAnswer && (
              <div className="grid gap-2">
                <Label htmlFor="run-message">Nachricht an den Agenten</Label>
                <Textarea
                  id="run-message"
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  rows={3}
                  maxLength={30000}
                  placeholder="Zusätzlichen Kontext an den laufenden Auftrag senden"
                />
              </div>
            )}

            {canSendInput && (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={() => submitInput.mutate()}
                  disabled={
                    submitInput.isPending ||
                    (!isQuestionAnswer && !message.trim()) ||
                    (isQuestionAnswer &&
                      pendingInput.questions.some(
                        (question) =>
                          !(
                            answerValues[question.id]?.length || customAnswers[question.id]?.trim()
                          ),
                      ))
                  }
                >
                  <Send />
                  {submitInput.isPending
                    ? 'Wird gesendet…'
                    : isQuestionAnswer
                      ? inputDeliveryFailed
                        ? 'Antwort erneut senden'
                        : 'Antwort senden'
                      : inputDeliveryFailed
                        ? 'Nachricht erneut senden'
                        : 'Nachricht senden'}
                </Button>
              </div>
            )}
          </section>
        )}

        {selectedRun && inputDeliveryFailed && !pendingInput && (
          <section className="space-y-3 rounded-lg border border-destructive/30 p-4">
            <div>
              <h4 className="text-sm font-semibold">Nachricht nicht zugestellt</h4>
              <p className="mt-1 text-sm text-destructive">
                {inputDelivery?.failure_reason || 'T3 hat die letzte Nachricht nicht angenommen.'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Behebe zuerst das T3-Problem und formuliere dann eine neue Nachricht. Falkenwarte
                speichert den vorherigen Nachrichtentext nicht.
              </p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="run-message-retry">Neue Nachricht an den Agenten</Label>
              <Textarea
                id="run-message-retry"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                rows={3}
                maxLength={30000}
              />
            </div>

            <div className="flex justify-end">
              <Button
                size="sm"
                onClick={() => submitInput.mutate()}
                disabled={!message.trim() || submitInput.isPending}
              >
                <Send />
                {submitInput.isPending ? 'Wird gesendet…' : 'Nachricht erneut senden'}
              </Button>
            </div>
          </section>
        )}

        {selectedRun && (canCancelRun || needsT3Reconcile || canAbandonTerminalRun) && (
          <section className="space-y-3 rounded-lg border p-4">
            <div>
              <h4 className="text-sm font-semibold">Auftrag steuern</h4>
              {selectedRun.state === 'auth_blocked' && (
                <p className="mt-1 text-sm text-amber-900">
                  T3 benötigt eine Anmeldung oder Freigabe. Öffne den T3-Thread, erledige sie dort
                  und gleiche danach den Status ab.
                </p>
              )}
              {selectedRun.state === 'cancel_requested' && (
                <p className="mt-1 text-sm text-amber-900">
                  Der Abbruch ist angefragt, aber von T3 noch nicht bestätigt. Du kannst ihn erneut
                  anfragen oder den Auftrag lokal aufgeben.
                </p>
              )}
              {canAbandonTerminalRun && (
                <p className="mt-1 text-sm text-amber-900">
                  T3 hat den Auftrag beendet, aber für die aktuelle Ticketversion liegt noch kein
                  Ergebnisbericht vor. Du kannst den lokalen Lauf mit Begründung aufgeben.
                </p>
              )}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="execution-action-reason">
                Begründung für Abbruch oder lokales Aufgeben
              </Label>
              <Textarea
                id="execution-action-reason"
                value={actionReason}
                onChange={(event) => setActionReason(event.target.value)}
                rows={2}
                maxLength={2000}
                placeholder="Warum ist diese Aktion erforderlich?"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              {canCancelRun && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => cancelRun.mutate()}
                  disabled={!actionReason.trim() || cancelRun.isPending}
                >
                  <Square />
                  {selectedRun.state === 'cancel_requested'
                    ? 'Abbruch erneut anfragen'
                    : 'Abbruch anfordern'}
                </Button>
              )}
              {needsT3Reconcile && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => reconcileRun.mutate()}
                  disabled={reconcileRun.isPending}
                >
                  <RefreshCw />
                  T3-Status abgleichen
                </Button>
              )}
              {canAbandonRun && (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => abandonRun.mutate()}
                  disabled={!actionReason.trim() || abandonRun.isPending}
                >
                  Lokal aufgeben
                </Button>
              )}
            </div>

            {needsT3Reconcile && (
              <p className="text-xs text-muted-foreground">
                „Lokal aufgeben“ beendet keine möglicherweise noch laufende externe T3-Arbeit.
              </p>
            )}
          </section>
        )}
      </section>
    </div>
  )
}

function RunCard({
  run,
  profileName,
  active,
  onSelect,
}: {
  run: Run
  profileName: string
  active: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted/50 ${active ? 'border-primary bg-accent/50' : ''}`}
    >
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{profileName}</span>
        <span className="mt-1 block text-xs text-muted-foreground">
          {new Date(run.created_at).toLocaleString('de-DE')} · Versuch {run.attempt_no}
        </span>
      </span>
      <Badge
        variant={
          run.state === 'failed'
            ? 'destructive'
            : run.state === 'succeeded'
              ? 'secondary'
              : 'outline'
        }
      >
        {stateNames[run.state] ?? run.state}
      </Badge>
    </button>
  )
}

function SelectedRun({
  run,
  profileName,
  reports,
  loading,
}: {
  run: Run
  profileName: string
  reports: Report[]
  loading: boolean
}) {
  const attempt = run.attempts.at(-1)

  return (
    <article className="space-y-3 rounded-lg border p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-medium">Auftragsergebnis</h4>
          <p className="text-xs text-muted-foreground">
            {profileName} · Versuch {run.attempt_no}
          </p>
        </div>
        <Badge
          variant={
            run.state === 'failed'
              ? 'destructive'
              : run.state === 'succeeded'
                ? 'secondary'
                : 'outline'
          }
        >
          {stateNames[run.state] ?? run.state}
        </Badge>
      </header>

      {attempt?.external_url && (
        <a
          className="inline-flex items-center gap-1 text-sm text-primary underline"
          href={attempt.external_url}
          target="_blank"
          rel="noreferrer"
        >
          In T3 öffnen <ExternalLink className="size-3" />
        </a>
      )}

      {run.status_reason && (
        <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">
          {run.status_reason}
        </p>
      )}

      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          Bericht wird geladen…
        </p>
      ) : reports.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Für diesen Auftrag liegt noch kein Ergebnisbericht vor.
        </p>
      ) : (
        <div className="space-y-3">
          {reports.map((report) => (
            <section key={report.id} className="rounded-md bg-muted/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="text-sm font-medium">{outcomeNames[report.outcome]}</h5>
                <time className="text-xs text-muted-foreground">
                  {new Date(report.received_at).toLocaleString('de-DE')}
                </time>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6">{report.summary}</p>
              {report.rejection_reason && (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {report.rejection_reason}
                </p>
              )}
            </section>
          ))}
        </div>
      )}
    </article>
  )
}
