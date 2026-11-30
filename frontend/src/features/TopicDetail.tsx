import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Check,
  ImagePlus,
  LoaderCircle,
  MessageCircle,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Send,
  X,
} from 'lucide-react'
import type { components } from '@/generated/api'
import { api, formatError, mutationParams, request } from '@/lib/api'
import { fetchAllPages } from '@/lib/queries'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'

type Topic = components['schemas']['Topic']
type TopicNode = components['schemas']['TopicPlanNode']
type TopicType = components['schemas']['TopicType']
type AgentProfile = components['schemas']['AgentProfile']
type TopicArtifact = components['schemas']['TopicArtifact']
type Run = components['schemas']['Run']

const progressNames: Record<TopicNode['progress'], string> = {
  open: 'Ausstehend',
  in_progress: 'In Arbeit',
  done: 'Erledigt',
}

const runNames: Record<string, string> = {
  queued: 'Wartet auf Start',
  dispatching: 'Wird an T3 übergeben',
  running: 'Läuft in T3',
  waiting_input: 'Wartet auf eine Antwort',
  auth_blocked: 'T3-Zugang benötigt',
  reconciling: 'T3-Status wird abgeglichen',
  cancel_requested: 'Abbruch angefordert',
  result_reported: 'Ergebnis gemeldet',
  verifying: 'Bericht wird abgeglichen',
  succeeded: 'Abgeschlossen',
  failed: 'Fehlgeschlagen',
  cancelled: 'Abgebrochen',
  abandoned: 'Aufgegeben',
}
const imageMimeTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
const activeRunStates = new Set([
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

function isApproved(node: TopicNode) {
  return node.is_approved
}

function isPlanNodeApproved(node: TopicNode, nodes: TopicNode[]) {
  if (isApproved(node)) return true
  if (node.kind !== 'milestone') return false
  const children = nodes.filter((candidate) => candidate.parent_id === node.id)
  return children.length > 0 && children.every(isApproved)
}

function feedbackMatchesScope(feedback: TopicFeedback, scope: RunScope, nodes: TopicNode[]) {
  if (scope.kind === 'topic') return true
  if (!scope.nodeId) return false
  const node = nodes.find((candidate) => candidate.id === scope.nodeId)
  if (!node) return false
  if (feedback.node_id === node.id) return true
  if (scope.kind === 'milestone')
    return nodes.some((child) => child.parent_id === node.id && feedback.node_id === child.id)
  return node.parent_id !== null && feedback.node_id === node.parent_id
}

function displayDate(value: string) {
  return new Date(value).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
}

function projectAllows(profile: AgentProfile, projectId: string | null) {
  return (
    profile.enabled &&
    profile.configuration_valid &&
    (!projectId || profile.all_projects || profile.allowed_project_ids.includes(projectId))
  )
}

function imageBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Das Bild konnte nicht gelesen werden.'))
    reader.onload = () => {
      const data = reader.result
      if (typeof data !== 'string') {
        reject(new Error('Das Bild konnte nicht gelesen werden.'))
        return
      }
      resolve(data.slice(data.indexOf(',') + 1))
    }
    reader.readAsDataURL(file)
  })
}

export default function TopicDetail({
  topicId,
  onClose,
  onTopicChanged,
}: {
  topicId: string
  onClose: () => void
  onTopicChanged: () => void
}) {
  const client = useQueryClient()
  const [editingBrief, setEditingBrief] = useState(false)
  const [briefTitle, setBriefTitle] = useState('')
  const [briefDescription, setBriefDescription] = useState('')
  const [briefAnalysisInstructions, setBriefAnalysisInstructions] = useState('')
  const [briefProjectId, setBriefProjectId] = useState('')
  const [briefTopicTypeId, setBriefTopicTypeId] = useState('')
  const [briefAgentProfileId, setBriefAgentProfileId] = useState('')
  const [briefVersion, setBriefVersion] = useState<number | null>(null)
  const [newNodeKind, setNewNodeKind] = useState<TopicNode['kind'] | null>(null)
  const [newNodeParent, setNewNodeParent] = useState<string | null>(null)
  const [newNodeTitle, setNewNodeTitle] = useState('')
  const [newNodeDescription, setNewNodeDescription] = useState('')
  const [editingNode, setEditingNode] = useState<TopicNode | null>(null)
  const [editNodeTitle, setEditNodeTitle] = useState('')
  const [editNodeDescription, setEditNodeDescription] = useState('')
  const [editNodeTopicVersion, setEditNodeTopicVersion] = useState<number | null>(null)
  const [editingAnalysisKey, setEditingAnalysisKey] = useState<string | null>(null)
  const [analysisDraft, setAnalysisDraft] = useState('')
  const [analysisBase, setAnalysisBase] = useState<Record<string, string>>({})
  const [analysisTopicVersion, setAnalysisTopicVersion] = useState<number | null>(null)
  const [feedbackTarget, setFeedbackTarget] = useState<string>('topic')
  const [feedbackProfileId, setFeedbackProfileId] = useState('')
  const [feedbackBody, setFeedbackBody] = useState('')
  const [runScope, setRunScope] = useState<{ kind: 'topic' | 'milestone' | 'task'; nodeId: string | null }>({
    kind: 'topic',
    nodeId: null,
  })
  const [runProfileId, setRunProfileId] = useState('')
  const [runInstruction, setRunInstruction] = useState('')
  const [runFeedbackId, setRunFeedbackId] = useState('')
  const [runTopicRevision, setRunTopicRevision] = useState<number | null>(null)
  const [showRunForm, setShowRunForm] = useState(false)
  const [artifactTarget, setArtifactTarget] = useState<string>('topic')
  const [artifactCaption, setArtifactCaption] = useState('')
  const [artifactFile, setArtifactFile] = useState<File | null>(null)
  const [reviewArtifact, setReviewArtifact] = useState<TopicArtifact | null>(null)
  const [reviewDecision, setReviewDecision] = useState<'approved' | 'rejected'>('approved')
  const [reviewReason, setReviewReason] = useState('')

  const topicQuery = useQuery({
    queryKey: ['topic', topicId],
    queryFn: async () =>
      (await request(api.GET('/topics/{topic_id}', { params: { path: { topic_id: topicId } } }))).topic,
    refetchInterval: (query) =>
      query.state.data?.runs.some((run) => activeRunStates.has(run.state)) ? 3000 : false,
  })
  const topicTypesQuery = useQuery({
    queryKey: ['topic-types'],
    queryFn: () => request(api.GET('/topic-types', { params: { query: { include_inactive: true } } })),
  })
  const profilesQuery = useQuery({
    queryKey: ['agent-profiles', 'all'],
    queryFn: () =>
      fetchAllPages((cursor) =>
        request(api.GET('/agent-profiles', { params: { query: { limit: 100, cursor } } })),
      ),
  })
  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () =>
      fetchAllPages((cursor) => request(api.GET('/projects', { params: { query: { limit: 100, cursor } } }))),
  })
  const bindingQuery = useQuery({
    queryKey: ['project-binding', topicQuery.data?.project_id],
    enabled: Boolean(topicQuery.data?.project_id),
    queryFn: async () => {
      const response = await api.GET('/projects/{project_id}/binding', {
        params: { path: { project_id: topicQuery.data!.project_id! } },
      })
      if (response.response.status === 404) return null
      return request(Promise.resolve(response))
    },
  })

  const topic = topicQuery.data
  const binding = bindingQuery.data?.active ? bindingQuery.data : null
  const topicType =
    topic?.topic_type_snapshot ?? topicTypesQuery.data?.items.find((type) => type.id === topic?.topic_type_id)
  const projectName = projectsQuery.data?.items.find((project) => project.id === topic?.project_id)?.name
  const availableTopicTypes =
    topicTypesQuery.data?.items.filter((type) => type.is_active || type.id === topic?.topic_type_id) ?? []
  const analysisSections: TopicType['sections'] = topicType?.sections ?? [
    {
      key: 'general',
      label: 'Ausarbeitung',
      required: false,
      instructions: 'Arbeite die offenen Fragen, Rechercheergebnisse und den ersten umsetzbaren Planentwurf aus.',
      artifact_kinds: [],
      position: 0,
    },
  ]
  const planNodes = topic?.plan.nodes ?? []
  const milestones = planNodes.filter((node) => node.kind === 'milestone')
  const topLevelTasks = planNodes.filter((node) => node.kind === 'task' && node.parent_id === null)
  const assignedProfile = profilesQuery.data?.items.find((profile) => profile.id === topic?.agent_profile_id)
  const availableProfiles = useMemo(
    () =>
      profilesQuery.data?.items.filter(
        (profile) =>
          projectAllows(profile, topic?.project_id ?? null) &&
          (!binding || profile.connection_id === binding.connection_id),
      ) ?? [],
    [profilesQuery.data?.items, topic?.project_id, binding?.connection_id],
  )
  const assignedProfileAvailable = availableProfiles.some((profile) => profile.id === topic?.agent_profile_id)
  const feedbackRows = topic?.feedback ?? []
  const feedbackRole = feedbackRows.find((entry) => entry.id === runFeedbackId)?.agent_profile_id
  const preferredRunProfileId =
    runProfileId === '__none__' ? '' : runProfileId || feedbackRole || topic?.agent_profile_id || ''
  const selectedRunProfileId = availableProfiles.some((profile) => profile.id === preferredRunProfileId)
    ? preferredRunProfileId
    : ''
  const briefProfiles =
    profilesQuery.data?.items.filter((profile) => projectAllows(profile, briefProjectId || null)) ?? []
  const artifacts = topic?.artifacts ?? []
  const nodeName = (id: string | null) =>
    id === null ? 'Thema' : (planNodes.find((node) => node.id === id)?.title ?? 'Planabschnitt')

  const invalidate = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['topic', topicId] }),
      client.invalidateQueries({ queryKey: ['topics'] }),
      client.invalidateQueries({ queryKey: ['dashboard'] }),
    ])
    onTopicChanged()
  }

  const updateBrief = useMutation({
    mutationFn: () => {
      if (!topic) throw new Error('Das Thema ist noch nicht geladen.')
      return request(
        api.PATCH('/topics/{topic_id}', {
          params: { path: { topic_id: topic.id }, ...mutationParams(briefVersion ?? topic.version) },
          body: {
            title: briefTitle.trim(),
            description: briefDescription.trim(),
            analysis_instructions: briefAnalysisInstructions.trim(),
            project_id: briefProjectId || null,
            topic_type_id: briefTopicTypeId || null,
            agent_profile_id: briefAgentProfileId || null,
          },
        }),
      )
    },
    onSuccess: async () => {
      setEditingBrief(false)
      await invalidate()
    },
    onError: invalidate,
  })

  const addNode = useMutation({
    mutationFn: () => {
      if (!topic || !newNodeKind || !newNodeTitle.trim()) throw new Error('Gib dem neuen Planpunkt einen Titel.')
      return request(
        api.POST('/topics/{topic_id}/plan/nodes', {
          params: { path: { topic_id: topic.id }, ...mutationParams(topic.version) },
          body: {
            kind: newNodeKind,
            parent_id: newNodeParent,
            title: newNodeTitle.trim(),
            description: newNodeDescription.trim(),
          },
        }),
      )
    },
    onSuccess: async () => {
      setNewNodeKind(null)
      setNewNodeParent(null)
      setNewNodeTitle('')
      setNewNodeDescription('')
      await invalidate()
    },
    onError: invalidate,
  })

  const updateNode = useMutation({
    mutationFn: () => {
      if (!topic || !editingNode) throw new Error('Der Planpunkt ist nicht mehr verfügbar.')
      return request(
        api.PATCH('/topics/{topic_id}/plan/nodes/{node_id}', {
          params: {
            path: { topic_id: topic.id, node_id: editingNode.id },
            ...mutationParams(editNodeTopicVersion ?? topic.version),
          },
          body: {
            title: editNodeTitle.trim(),
            description: editNodeDescription.trim(),
            expected_content_version: editingNode.content_version,
          },
        }),
      )
    },
    onSuccess: async () => {
      setEditingNode(null)
      await invalidate()
    },
    onError: invalidate,
  })

  const updateAnalysis = useMutation({
    mutationFn: () => {
      if (!topic || !editingAnalysisKey || analysisTopicVersion === null)
        throw new Error('Der Abschnitt ist nicht mehr verfügbar.')
      return request(
        api.PATCH('/topics/{topic_id}', {
          params: { path: { topic_id: topic.id }, ...mutationParams(analysisTopicVersion) },
          body: { analysis: { ...analysisBase, [editingAnalysisKey]: analysisDraft.trim() } },
        }),
      )
    },
    onSuccess: async () => {
      setEditingAnalysisKey(null)
      await invalidate()
    },
    onError: invalidate,
  })

  const updateProgress = useMutation({
    mutationFn: ({ node, progress }: { node: TopicNode; progress: TopicNode['progress'] }) => {
      if (!topic) throw new Error('Das Thema ist noch nicht geladen.')
      return request(
        api.PATCH('/topics/{topic_id}/plan/nodes/{node_id}', {
          params: { path: { topic_id: topic.id, node_id: node.id }, ...mutationParams(topic.version) },
          body: { progress, expected_content_version: node.content_version },
        }),
      )
    },
    onSuccess: invalidate,
    onError: invalidate,
  })

  const approveNode = useMutation({
    mutationFn: (node: TopicNode) => {
      if (!topic) throw new Error('Das Thema ist noch nicht geladen.')
      return request(
        api.POST('/topics/{topic_id}/plan/approve', {
          params: { path: { topic_id: topic.id }, ...mutationParams(topic.version) },
          body: { node_id: node.id },
        }),
      )
    },
    onSuccess: invalidate,
    onError: invalidate,
  })

  const addFeedback = useMutation({
    mutationFn: () => {
      if (!topic || !feedbackBody.trim()) throw new Error('Schreibe Feedback, bevor du es sendest.')
      return request(
        api.POST('/topics/{topic_id}/feedback', {
          params: { path: { topic_id: topic.id }, ...mutationParams(topic.version) },
          body: {
            node_id: feedbackTarget === 'topic' ? null : feedbackTarget,
            agent_profile_id: feedbackProfileId || null,
            body: feedbackBody.trim(),
          },
        }),
      )
    },
    onSuccess: async () => {
      setFeedbackBody('')
      setFeedbackProfileId('')
      await invalidate()
    },
    onError: invalidate,
  })

  const assignProfile = useMutation({
    mutationFn: (profileId: string) => {
      if (!topic) throw new Error('Das Thema ist noch nicht geladen.')
      return request(
        api.PATCH('/topics/{topic_id}', {
          params: { path: { topic_id: topic.id }, ...mutationParams(topic.version) },
          body: { agent_profile_id: profileId || null },
        }),
      )
    },
    onSuccess: invalidate,
    onError: invalidate,
  })

  const updateTopicState = useMutation({
    mutationFn: (state: Topic['state']) => {
      if (!topic) throw new Error('Das Thema ist noch nicht geladen.')
      return request(
        api.PATCH('/topics/{topic_id}', {
          params: { path: { topic_id: topic.id }, ...mutationParams(topic.version) },
          body: { state },
        }),
      )
    },
    onSuccess: invalidate,
    onError: invalidate,
  })

  const startRun = useMutation({
    mutationFn: () => {
      if (!topic || !selectedRunProfileId) throw new Error('Wähle eine Agentrolle für diesen Auftrag.')
      if (!runInstruction.trim()) throw new Error('Beschreibe den Auftrag für diesen Durchgang.')
      if (runScope.kind !== 'topic' && !runScope.nodeId)
        throw new Error('Wähle einen freigegebenen Planpunkt für diesen Auftrag.')
      const profile = availableProfiles.find((item) => item.id === selectedRunProfileId)
      if (!profile) throw new Error('Die gewählte Agentrolle ist für dieses Projekt nicht freigegeben.')
      const scope =
        runScope.kind === 'topic' ? { kind: 'topic' as const } : { kind: runScope.kind, node_id: runScope.nodeId! }
      return request(
        api.POST('/topics/{topic_id}/runs', {
          params: { path: { topic_id: topic.id }, ...mutationParams(runTopicRevision ?? topic.version) },
          body: {
            agent_profile_id: profile.id,
            topic_revision: runTopicRevision ?? topic.version,
            scope,
            instruction: runInstruction.trim(),
            ...(runFeedbackId ? { feedback_id: runFeedbackId } : {}),
          },
        }),
      )
    },
    onSuccess: async () => {
      setShowRunForm(false)
      setRunInstruction('')
      setRunFeedbackId('')
      await invalidate()
    },
    onError: invalidate,
  })

  const uploadArtifact = useMutation({
    mutationFn: async () => {
      if (!topic || !artifactFile) throw new Error('Wähle ein Bild aus.')
      if (!imageMimeTypes.includes(artifactFile.type as (typeof imageMimeTypes)[number]))
        throw new Error('Erlaubt sind PNG, JPEG, WebP oder GIF.')
      if (artifactFile.size > 4 * 1024 * 1024) throw new Error('Das Bild darf höchstens 4 MB groß sein.')
      return request(
        api.POST('/topics/{topic_id}/artifacts', {
          params: { path: { topic_id: topic.id }, ...mutationParams(topic.version) },
          body: {
            ...(artifactTarget === 'topic' ? {} : { node_id: artifactTarget }),
            kind: 'image',
            caption: artifactCaption.trim(),
            mime_type: artifactFile.type as (typeof imageMimeTypes)[number],
            data_base64: await imageBase64(artifactFile),
          },
        }),
      )
    },
    onSuccess: async () => {
      setArtifactFile(null)
      setArtifactCaption('')
      await invalidate()
    },
    onError: invalidate,
  })

  const reviewImage = useMutation({
    mutationFn: () => {
      if (!topic || !reviewArtifact) throw new Error('Das Bild kann nicht mehr bewertet werden.')
      return request(
        api.POST('/topics/{topic_id}/artifacts/{artifact_id}/review', {
          params: {
            path: { topic_id: topic.id, artifact_id: reviewArtifact.id },
            ...mutationParams(topic.version),
          },
          body: {
            decision: reviewDecision,
            content_version: reviewArtifact.review.content_version,
            ...(reviewReason.trim() ? { reason: reviewReason.trim() } : {}),
          },
        }),
      )
    },
    onSuccess: async () => {
      setReviewArtifact(null)
      setReviewReason('')
      await invalidate()
    },
    onError: invalidate,
  })

  const openBrief = () => {
    if (!topic) return
    setBriefTitle(topic.title)
    setBriefDescription(topic.description)
    setBriefAnalysisInstructions(topic.analysis_instructions ?? '')
    setBriefProjectId(topic.project_id ?? '')
    setBriefTopicTypeId(topic.topic_type_id ?? '')
    setBriefAgentProfileId(topic.agent_profile_id ?? '')
    setBriefVersion(topic.version)
    setEditingBrief(true)
  }

  const openNodeEditor = (node: TopicNode) => {
    setEditingNode(node)
    setEditNodeTitle(node.title)
    setEditNodeDescription(node.description)
    setEditNodeTopicVersion(topic?.version ?? null)
  }

  const openAnalysisEditor = (section: TopicType['sections'][number]) => {
    if (!topic) return
    setEditingAnalysisKey(section.key)
    setAnalysisDraft(topic.analysis[section.key] ?? '')
    setAnalysisBase({ ...topic.analysis })
    setAnalysisTopicVersion(topic.version)
  }

  const addNodeForm = (kind: TopicNode['kind'], parentId: string | null = null) => {
    setNewNodeKind(kind)
    setNewNodeParent(parentId)
    setNewNodeTitle('')
    setNewNodeDescription('')
  }

  const beginRun = (kind: 'topic' | 'milestone' | 'task', nodeId: string | null) => {
    setRunScope({ kind, nodeId })
    setRunProfileId('')
    setRunFeedbackId('')
    setRunTopicRevision(topic?.version ?? null)
    setShowRunForm(true)
  }

  if (topicQuery.isPending) return <Skeleton className="h-96" aria-label="Thema wird geladen" />
  if (topicQuery.isError || !topic)
    return (
      <Card>
        <CardContent className="space-y-3 py-6">
          <h1 className="text-lg font-semibold">Thema konnte nicht geladen werden</h1>
          <p className="text-sm text-muted-foreground">{formatError(topicQuery.error)}</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              <ArrowLeft /> Zur Übersicht
            </Button>
            <Button variant="outline" onClick={() => void topicQuery.refetch()}>
              Erneut laden
            </Button>
          </div>
        </CardContent>
      </Card>
    )

  const childrenFor = (parentId: string) => planNodes.filter((node) => node.parent_id === parentId)
  const topProgress = planNodes.filter((node) => node.kind === 'task')
  const completedTasks = topProgress.filter((node) => node.progress === 'done').length
  const readOnly = topic.state === 'done'

  return (
    <main className="mx-auto min-w-0 max-w-6xl space-y-6 px-3 pb-8 sm:px-6">
      <header className="flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-3">
          <Button variant="ghost" size="sm" onClick={onClose} className="-ml-2 w-fit">
            <ArrowLeft /> Alle Themen
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="min-w-0 break-words text-2xl font-semibold tracking-tight">{topic.title}</h1>
            {topicType && <Badge variant="secondary">{topicType.name}</Badge>}
            <Badge variant={topic.state === 'done' ? 'outline' : 'secondary'}>
              {topic.state === 'done' ? 'Abgeschlossen' : 'Offen'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {projectName ??
              (topic.project_id
                ? projectsQuery.isPending
                  ? 'Projekt wird geladen'
                  : projectsQuery.isError
                    ? 'Projektname nicht verfügbar'
                    : 'Projekt nicht in deiner Projektliste'
                : 'Noch keinem Projekt zugeordnet')}{' '}
            · Stand {displayDate(topic.updated_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => updateTopicState.mutate(topic.state === 'done' ? 'open' : 'done')}
            disabled={updateTopicState.isPending}
          >
            <Check />
            {topic.state === 'done' ? 'Thema wieder öffnen' : 'Thema abschließen'}
          </Button>
          <Button variant="outline" onClick={openBrief} disabled={readOnly}>
            <Pencil /> Auftrag bearbeiten
          </Button>
          <Button onClick={() => beginRun('topic', null)} disabled={readOnly || !topic.project_id || !binding}>
            <Play /> Ausarbeitung starten
          </Button>
        </div>
      </header>

      {readOnly && (
        <p className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
          Dieses Thema ist abgeschlossen und kann nicht mehr geändert werden.
        </p>
      )}
      {!readOnly && !topic.project_id && (
        <p role="status" className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
          Ordne dieses Thema zuerst einem Projekt zu, bevor du einen Agentenauftrag startest.
        </p>
      )}
      {!readOnly && topic.project_id && !binding && !bindingQuery.isPending && (
        <p role="status" className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
          Verbinde dieses Projekt zuerst mit T3 unter{' '}
          <a className="underline underline-offset-4" href="#/agents">
            Agents &amp; T3
          </a>
          . Agentenaufträge sind erst danach möglich.
        </p>
      )}
      {bindingQuery.isError && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          Die T3-Projektverbindung konnte nicht geprüft werden: {formatError(bindingQuery.error)}
        </p>
      )}

      <section className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-start justify-between gap-4 px-4 sm:px-6">
            <div>
              <h2 className="font-semibold">Arbeitsauftrag</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Deine Beschreibung bleibt bei jeder Recherche und Übergabe sichtbar.
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Arbeitsauftrag bearbeiten"
              onClick={openBrief}
              disabled={readOnly}
            >
              <Pencil />
            </Button>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            <p className="whitespace-pre-wrap break-words text-sm leading-6">
              {topic.description || 'Für dieses Thema wurde noch kein Arbeitsauftrag ergänzt.'}
            </p>
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardHeader className="px-4 sm:px-6">
            <h2 className="font-semibold">Bearbeitung</h2>
            <p className="text-xs text-muted-foreground">
              Die Rolle gilt als Vorschlag. Für jeden Auftrag kannst du eine andere wählen.
            </p>
          </CardHeader>
          <CardContent className="space-y-3 px-4 sm:px-6">
            <Label htmlFor="topic-agent-profile">Vorgeschlagene Agentrolle</Label>
            <Select
              value={
                topic.agent_profile_id
                  ? assignedProfileAvailable
                    ? topic.agent_profile_id
                    : '__unavailable__'
                  : '__none__'
              }
              onValueChange={(value) => assignProfile.mutate(value === '__none__' ? '' : value)}
              disabled={readOnly || assignProfile.isPending}
            >
              <SelectTrigger id="topic-agent-profile" aria-label="Vorgeschlagene Agentrolle">
                <SelectValue placeholder="Agent auswählen" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Keine Vorauswahl</SelectItem>
                {topic.agent_profile_id && !assignedProfileAvailable && (
                  <SelectItem value="__unavailable__" disabled>
                    {assignedProfile?.name ?? 'Gespeicherte Rolle'} · nicht startbereit
                  </SelectItem>
                )}
                {availableProfiles.map((profile) => (
                  <SelectItem key={profile.id} value={profile.id}>
                    {profile.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {assignedProfile && <p className="text-xs text-muted-foreground">{assignedProfile.role}</p>}
            {assignProfile.isPending && (
              <p role="status" className="text-xs text-muted-foreground">
                Vorauswahl wird gespeichert…
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      {topic.analysis_instructions && (
        <Card className="min-w-0">
          <CardHeader className="px-4 sm:px-6">
            <h2 className="font-semibold">Zusätzliche Hinweise für die Ausarbeitung</h2>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            <p className="whitespace-pre-wrap break-words text-sm leading-6">{topic.analysis_instructions}</p>
          </CardContent>
        </Card>
      )}

      <Card className="min-w-0">
        <CardHeader className="px-4 sm:px-6">
          <h2 className="font-semibold">Ausarbeitung{topicType ? ` · ${topicType.name}` : ''}</h2>
          <p className="text-xs text-muted-foreground">
            Hier erscheinen Recherche, Klärungen und weitere Ergebnisse. Du kannst jeden Abschnitt selbst ergänzen.
          </p>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-4 px-4 sm:grid-cols-2 sm:px-6">
          {analysisSections.map((section) => (
            <article key={section.key} className="min-w-0 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-medium">{section.label}</h3>
                  {section.required && <Badge variant="outline">Erforderlich</Badge>}
                  {section.artifact_kinds.includes('image') && (
                    <Badge variant="secondary">Bildentwurf möglich</Badge>
                  )}
                </div>
                <Button size="sm" variant="ghost" onClick={() => openAnalysisEditor(section)} disabled={readOnly}>
                  <Pencil /> Bearbeiten
                </Button>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                {section.instructions}
              </p>
              <div className="mt-3 border-t pt-3">
                <p className="text-xs font-medium">Ergebnis</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                  {topic.analysis[section.key] || 'Noch nicht ausgearbeitet'}
                </p>
              </div>
            </article>
          ))}
          {topicType?.default_instructions && (
            <p className="whitespace-pre-wrap text-sm text-muted-foreground sm:col-span-2">
              {topicType.default_instructions}
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader className="flex flex-col gap-3 border-b px-4 sm:flex-row sm:items-end sm:justify-between sm:px-6">
          <div>
            <h2 className="font-semibold">Meilensteine und Aufgaben</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {completedTasks} von {topProgress.length}{' '}
              {topProgress.length === 1 ? 'Aufgabe' : 'Aufgaben'} erledigt.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => addNodeForm('task')} disabled={readOnly}>
              <Plus /> Aufgabe hinzufügen
            </Button>
            <Button onClick={() => addNodeForm('milestone')} disabled={readOnly}>
              <Plus /> Meilenstein hinzufügen
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 px-3 py-4 sm:px-6">
          {planNodes.length === 0 && (
            <div className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
              <p>Der Plan wird hier aufgebaut. Du kannst Meilensteine und Aufgaben auch selbst ergänzen.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => addNodeForm('task')}>
                  <Plus /> Erste Aufgabe
                </Button>
                <Button size="sm" variant="outline" onClick={() => addNodeForm('milestone')}>
                  <Plus /> Ersten Meilenstein
                </Button>
              </div>
            </div>
          )}
          {milestones.map((milestone) => (
            <article key={milestone.id} className="min-w-0 rounded-lg border p-3 sm:p-4">
              <NodeCard
                node={milestone}
                childNodes={childrenFor(milestone.id)}
                onEdit={openNodeEditor}
                onProgress={(progress) => updateProgress.mutate({ node: milestone, progress })}
                onApprove={() => approveNode.mutate(milestone)}
                onRun={() => beginRun('milestone', milestone.id)}
                onAddTask={() => addNodeForm('task', milestone.id)}
                busy={updateProgress.isPending || approveNode.isPending}
                readOnly={readOnly}
                runDisabled={!topic.project_id || !binding}
              />
              <div className="ml-2 mt-4 space-y-3 border-l pl-3 sm:ml-4 sm:pl-4">
                {childrenFor(milestone.id).map((node) => (
                  <NodeCard
                    key={node.id}
                    node={node}
                    onEdit={openNodeEditor}
                    onProgress={(progress) => updateProgress.mutate({ node, progress })}
                    onApprove={() => approveNode.mutate(node)}
                    onRun={() => beginRun('task', node.id)}
                    busy={updateProgress.isPending || approveNode.isPending}
                    readOnly={readOnly}
                    runDisabled={!topic.project_id || !binding}
                  />
                ))}
                {childrenFor(milestone.id).length === 0 && (
                  <p className="text-xs text-muted-foreground">Noch keine Aufgaben in diesem Meilenstein.</p>
                )}
              </div>
            </article>
          ))}
          {topLevelTasks.map((node) => (
            <NodeCard
              key={node.id}
              node={node}
              onEdit={openNodeEditor}
              onProgress={(progress) => updateProgress.mutate({ node, progress })}
              onApprove={() => approveNode.mutate(node)}
              onRun={() => beginRun('task', node.id)}
              busy={updateProgress.isPending || approveNode.isPending}
              readOnly={readOnly}
              runDisabled={!topic.project_id || !binding}
            />
          ))}
        </CardContent>
      </Card>

      {showRunForm && (
        <RunRequestCard
          profiles={availableProfiles}
          nodes={planNodes}
          feedback={feedbackRows}
          defaultProfileId={selectedRunProfileId}
          scope={runScope}
          feedbackId={runFeedbackId}
          instruction={runInstruction}
          canStart={Boolean(binding)}
          onScopeChange={setRunScope}
          onFeedbackChange={setRunFeedbackId}
          onProfileChange={setRunProfileId}
          onInstructionChange={setRunInstruction}
          onStart={() => startRun.mutate()}
          onCancel={() => setShowRunForm(false)}
          pending={startRun.isPending}
        />
      )}

      <section className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between gap-3 px-4 sm:px-6">
            <div>
              <h2 className="flex items-center gap-2 font-semibold">
                <MessageCircle className="size-4" />
                Rückmeldungen
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Feedback bleibt dem Thema oder dem ausgewählten Planpunkt zugeordnet.
              </p>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 px-4 sm:px-6">
            <div className="space-y-3">
              {feedbackRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">Noch keine Rückmeldungen zu diesem Thema.</p>
              ) : (
                feedbackRows.map((feedback) => (
                  <article key={feedback.id} className="rounded-lg bg-muted/40 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">{nodeName(feedback.node_id)}</p>
                      <span className="text-xs text-muted-foreground">
                        Runde {feedback.round} ·{' '}
                        {feedback.actor.display_name ?? (feedback.actor.kind === 'owner' ? 'Du' : 'Agent')}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm">{feedback.body}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {displayDate(feedback.created_at)}
                      {feedback.agent_profile_id
                        ? ` · für ${profilesQuery.data?.items.find((profile) => profile.id === feedback.agent_profile_id)?.name ?? 'Spezialistenrolle'}`
                        : ''}
                    </p>
                  </article>
                ))
              )}
            </div>
            <Separator />
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="topic-feedback-target">Bezieht sich auf</Label>
                <Select value={feedbackTarget} onValueChange={setFeedbackTarget}>
                  <SelectTrigger id="topic-feedback-target">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="topic">Das ganze Thema</SelectItem>
                    {planNodes.map((node) => (
                      <SelectItem key={node.id} value={node.id}>
                        {node.kind === 'milestone' ? 'Meilenstein' : 'Aufgabe'} · {node.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="topic-feedback-agent">Für die nächste Runde (optional)</Label>
                <Select
                  value={feedbackProfileId || '__none__'}
                  onValueChange={(value) => setFeedbackProfileId(value === '__none__' ? '' : value)}
                >
                  <SelectTrigger id="topic-feedback-agent">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Noch keine Rolle festlegen</SelectItem>
                    {availableProfiles.map((profile) => (
                      <SelectItem key={profile.id} value={profile.id}>
                        {profile.name} · {profile.role}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Textarea
                aria-label="Dein Feedback"
                placeholder="Was soll der Agent überarbeiten oder noch klären?"
                value={feedbackBody}
                onChange={(event) => setFeedbackBody(event.target.value)}
                rows={3}
              />
              <Button
                onClick={() => addFeedback.mutate()}
                disabled={readOnly || !feedbackBody.trim() || addFeedback.isPending}
              >
                <Send /> Feedback senden
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="px-4 sm:px-6">
            <h2 className="font-semibold">Bilder und Mockups</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Agenten und du können Bilder an das Thema oder einen Planpunkt hängen. Jedes Bild wird einzeln
              geprüft.
            </p>
          </CardHeader>
          <CardContent className="space-y-4 px-4 sm:px-6">
            {artifacts.length > 0 && (
              <div className="grid min-w-0 grid-cols-2 gap-3">
                {artifacts.map((artifact) => (
                  <ArtifactCard
                    key={artifact.id}
                    topicId={topic.id}
                    artifact={artifact}
                    nodeLabel={nodeName(artifact.node_id)}
                    readOnly={readOnly}
                    onReview={() => {
                      setReviewArtifact(artifact)
                      setReviewDecision('approved')
                    }}
                  />
                ))}
              </div>
            )}
            {artifacts.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Hier erscheinen Mockups, Diagramme und andere Bilder aus der Ausarbeitung.
              </p>
            )}
            <Separator />
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="topic-artifact-target">Bild gehört zu</Label>
                <Select value={artifactTarget} onValueChange={setArtifactTarget}>
                  <SelectTrigger id="topic-artifact-target">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="topic">Dem Thema</SelectItem>
                    {planNodes.map((node) => (
                      <SelectItem key={node.id} value={node.id}>
                        {node.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="topic-artifact-caption">Bildbeschreibung</Label>
                <Input
                  id="topic-artifact-caption"
                  value={artifactCaption}
                  onChange={(event) => setArtifactCaption(event.target.value)}
                  placeholder="Zum Beispiel: Entwurf für die mobile Ausgabe"
                />
              </div>
              <Input
                key={artifactFile ? 'image-selected' : 'image-empty'}
                aria-label="Bild auswählen"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(event) => setArtifactFile(event.target.files?.[0] ?? null)}
              />
              {artifactFile && (
                <p className="text-xs text-muted-foreground">
                  {artifactFile.name} · {Math.ceil(artifactFile.size / 1024)} KB
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                PNG, JPEG, WebP oder GIF · maximal 4 MB. Neue Bilder warten auf deine Prüfung.
              </p>
              <Button
                variant="outline"
                onClick={() => uploadArtifact.mutate()}
                disabled={readOnly || !artifactFile || uploadArtifact.isPending}
              >
                <ImagePlus /> Bild anhängen
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="font-semibold">Agentenaufträge</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Ausarbeitung, Überarbeitung und Umsetzung starten einzeln auf deinen Auftrag.
          </p>
        </div>
        {topic.runs.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Für dieses Thema gibt es noch keine Agentenläufe.
          </p>
        ) : (
          <div className="space-y-3">
            {topic.runs.map((run) => (
              <RunCard key={run.id} run={run} profiles={profilesQuery.data?.items ?? []} nodes={planNodes} />
            ))}
          </div>
        )}
      </section>

      <Dialog open={editingBrief} onOpenChange={setEditingBrief}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Arbeitsauftrag bearbeiten</DialogTitle>
            <DialogDescription>
              Ergänze Ziel und Rahmen. Zusätzliche Hinweise gelten für die nächste Ausarbeitung.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="topic-brief-title">Titel</Label>
              <Input
                id="topic-brief-title"
                value={briefTitle}
                onChange={(event) => setBriefTitle(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="topic-brief-description">Was möchtest du erreichen?</Label>
              <Textarea
                id="topic-brief-description"
                rows={6}
                value={briefDescription}
                onChange={(event) => setBriefDescription(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="topic-brief-project">Projekt</Label>
              <Select
                value={briefProjectId || '__none__'}
                onValueChange={(value) => {
                  const nextProjectId = value === '__none__' ? '' : value
                  setBriefProjectId(nextProjectId)
                  const selectedRole = profilesQuery.data?.items.find(
                    (profile) => profile.id === briefAgentProfileId,
                  )
                  if (selectedRole && !projectAllows(selectedRole, nextProjectId || null))
                    setBriefAgentProfileId('')
                }}
              >
                <SelectTrigger id="topic-brief-project">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Noch keinem Projekt zugeordnet</SelectItem>
                  {projectsQuery.data?.items.map((project) => (
                    <SelectItem key={project.id} value={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {projectsQuery.isError && (
                <p role="alert" className="text-xs text-destructive">
                  Projektliste konnte nicht geladen werden: {formatError(projectsQuery.error)}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="topic-brief-type">Themenart</Label>
              <Select
                value={briefTopicTypeId || '__none__'}
                onValueChange={(value) => setBriefTopicTypeId(value === '__none__' ? '' : value)}
              >
                <SelectTrigger id="topic-brief-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Keine Themenart</SelectItem>
                  {availableTopicTypes.map((type) => (
                    <SelectItem key={type.id} value={type.id}>
                      {type.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {topicTypesQuery.isError && (
                <p role="alert" className="text-xs text-destructive">
                  Themenarten konnten nicht geladen werden: {formatError(topicTypesQuery.error)}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="topic-brief-profile">Vorgeschlagene Agentrolle</Label>
              <Select
                value={briefAgentProfileId || '__none__'}
                onValueChange={(value) => setBriefAgentProfileId(value === '__none__' ? '' : value)}
              >
                <SelectTrigger id="topic-brief-profile">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Keine Vorauswahl</SelectItem>
                  {briefAgentProfileId && !briefProfiles.some((profile) => profile.id === briefAgentProfileId) && (
                    <SelectItem value={briefAgentProfileId} disabled>
                      Gespeicherte Rolle ist für dieses Projekt nicht startbereit
                    </SelectItem>
                  )}
                  {briefProfiles.map((profile) => (
                    <SelectItem key={profile.id} value={profile.id}>
                      {profile.name} · {profile.role}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="topic-brief-instructions">Zusätzliche Hinweise zur Ausarbeitung</Label>
              <Textarea
                id="topic-brief-instructions"
                rows={4}
                value={briefAnalysisInstructions}
                onChange={(event) => setBriefAnalysisInstructions(event.target.value)}
                placeholder="Zum Beispiel: Beziehe Barrierefreiheit ein und nenne bei Rechercheaussagen die Quelle."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingBrief(false)}>
              Abbrechen
            </Button>
            <Button
              onClick={() => updateBrief.mutate()}
              disabled={
                !briefTitle.trim() ||
                updateBrief.isPending ||
                projectsQuery.isPending ||
                topicTypesQuery.isPending ||
                profilesQuery.isPending ||
                Boolean(
                  briefAgentProfileId && !briefProfiles.some((profile) => profile.id === briefAgentProfileId),
                )
              }
            >
              Auftrag speichern
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={newNodeKind !== null}
        onOpenChange={(open) => {
          if (!open) setNewNodeKind(null)
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {newNodeKind === 'milestone' ? 'Meilenstein hinzufügen' : 'Aufgabe hinzufügen'}
            </DialogTitle>
            <DialogDescription>
              {newNodeParent
                ? `Neue Aufgabe für „${nodeName(newNodeParent)}“`
                : 'Füge einen eigenen Planpunkt ein. Du kannst ihn später bearbeiten und freigeben.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="topic-node-title">Titel</Label>
              <Input
                id="topic-node-title"
                autoFocus
                value={newNodeTitle}
                onChange={(event) => setNewNodeTitle(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="topic-node-description">Beschreibung und Ergebnis</Label>
              <Textarea
                id="topic-node-description"
                rows={4}
                value={newNodeDescription}
                onChange={(event) => setNewNodeDescription(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewNodeKind(null)}>
              Abbrechen
            </Button>
            <Button onClick={() => addNode.mutate()} disabled={!newNodeTitle.trim() || addNode.isPending}>
              Hinzufügen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editingAnalysisKey !== null}
        onOpenChange={(open) => {
          if (!open) setEditingAnalysisKey(null)
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {analysisSections.find((section) => section.key === editingAnalysisKey)?.label ??
                'Ausarbeitung bearbeiten'}
            </DialogTitle>
            <DialogDescription>
              Deine Änderung wird mit dem gelesenen Themenstand gespeichert. Bei parallelen Änderungen zeigt
              Falkenwarte den aktuellen Stand an, statt ihn zu überschreiben.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Ergebnis dieses Abschnitts"
            rows={12}
            value={analysisDraft}
            onChange={(event) => setAnalysisDraft(event.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingAnalysisKey(null)}>
              Abbrechen
            </Button>
            <Button onClick={() => updateAnalysis.mutate()} disabled={updateAnalysis.isPending}>
              Abschnitt speichern
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editingNode !== null}
        onOpenChange={(open) => {
          if (!open) setEditingNode(null)
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Planpunkt bearbeiten</DialogTitle>
            <DialogDescription>Eine Inhaltsänderung kann eine erneute Freigabe erfordern.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-topic-node-title">Titel</Label>
              <Input
                id="edit-topic-node-title"
                value={editNodeTitle}
                onChange={(event) => setEditNodeTitle(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-topic-node-description">Beschreibung und Ergebnis</Label>
              <Textarea
                id="edit-topic-node-description"
                rows={4}
                value={editNodeDescription}
                onChange={(event) => setEditNodeDescription(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingNode(null)}>
              Abbrechen
            </Button>
            <Button onClick={() => updateNode.mutate()} disabled={!editNodeTitle.trim() || updateNode.isPending}>
              Änderungen speichern
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={reviewArtifact !== null}
        onOpenChange={(open) => {
          if (!open) setReviewArtifact(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bild prüfen</DialogTitle>
            <DialogDescription>Diese Entscheidung gilt für den aktuellen Bildstand.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex gap-2">
              <Button
                variant={reviewDecision === 'approved' ? 'default' : 'outline'}
                onClick={() => setReviewDecision('approved')}
              >
                <Check /> Freigeben
              </Button>
              <Button
                variant={reviewDecision === 'rejected' ? 'destructive' : 'outline'}
                onClick={() => setReviewDecision('rejected')}
              >
                <X /> Ablehnen
              </Button>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="topic-artifact-review-reason">
                Begründung {reviewDecision === 'rejected' ? '(erforderlich)' : '(optional)'}
              </Label>
              <Textarea
                id="topic-artifact-review-reason"
                value={reviewReason}
                onChange={(event) => setReviewReason(event.target.value)}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewArtifact(null)}>
              Abbrechen
            </Button>
            <Button
              variant={reviewDecision === 'rejected' ? 'destructive' : 'default'}
              onClick={() => reviewImage.mutate()}
              disabled={reviewImage.isPending || (reviewDecision === 'rejected' && !reviewReason.trim())}
            >
              Entscheidung speichern
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FormError error={updateBrief.error} />
      <FormError error={addNode.error} />
      <FormError error={updateNode.error} />
      <FormError error={updateAnalysis.error} />
      <FormError error={updateProgress.error} />
      <FormError error={approveNode.error} />
      <FormError error={addFeedback.error} />
      <FormError error={assignProfile.error} />
      <FormError error={updateTopicState.error} />
      <FormError error={startRun.error} />
      <FormError error={uploadArtifact.error} />
      <FormError error={reviewImage.error} />
    </main>
  )
}

function NodeCard({
  node,
  childNodes,
  onEdit,
  onProgress,
  onApprove,
  onRun,
  onAddTask,
  busy,
  readOnly,
  runDisabled,
}: {
  node: TopicNode
  childNodes?: TopicNode[]
  onEdit: (node: TopicNode) => void
  onProgress: (progress: TopicNode['progress']) => void
  onApprove: () => void
  onRun: () => void
  onAddTask?: () => void
  busy: boolean
  readOnly: boolean
  runDisabled: boolean
}) {
  const approved = isApproved(node)
  const allChildrenApproved = Boolean(childNodes?.length) && (childNodes?.every(isApproved) ?? false)
  const effectiveApproved = approved || allChildrenApproved
  const progressIsDerived = node.kind === 'milestone' && Boolean(childNodes?.length)
  return (
    <div className="min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words font-medium">{node.title}</h3>
            <Badge variant={node.progress === 'done' ? 'outline' : 'secondary'}>
              {progressNames[node.progress]}
            </Badge>
            <Badge variant={effectiveApproved ? 'default' : 'outline'}>
              {effectiveApproved ? 'Freigegeben' : 'Freigabe offen'}
            </Badge>
            {progressIsDerived && <span className="text-xs text-muted-foreground">Fortschritt aus Aufgaben</span>}
          </div>
          {node.description && (
            <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{node.description}</p>
          )}
          {node.progress === 'done' && (
            <p className="text-xs text-muted-foreground">Zuletzt geändert am {displayDate(node.updated_at)}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onEdit(node)}
            aria-label={`${node.title} bearbeiten`}
            disabled={readOnly}
          >
            <Pencil /> Bearbeiten
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={onRun}
            disabled={readOnly || runDisabled || !effectiveApproved || busy}
          >
            <Play /> Agent beauftragen
          </Button>
          {!progressIsDerived && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                onProgress(node.progress === 'done' ? 'open' : node.progress === 'open' ? 'in_progress' : 'done')
              }
              disabled={readOnly || busy}
            >
              {node.progress === 'done' ? <RotateCcw /> : node.progress === 'open' ? <Play /> : <Check />}
              {node.progress === 'done' ? 'Wieder öffnen' : node.progress === 'open' ? 'Beginnen' : 'Erledigt'}
            </Button>
          )}
          {!effectiveApproved && (
            <Button size="sm" onClick={onApprove} disabled={readOnly || busy}>
              <Check />
              {node.kind === 'milestone' && childNodes?.length ? 'Meilenstein + Aufgaben freigeben' : 'Freigeben'}
            </Button>
          )}
          {onAddTask && (
            <Button size="sm" variant="ghost" onClick={onAddTask} disabled={readOnly}>
              <Plus /> Aufgabe
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

type RunScope = { kind: 'topic' | 'milestone' | 'task'; nodeId: string | null }
type TopicFeedback = NonNullable<Topic['feedback']>[number]
type TopicRunSummary = {
  id: string
  state: Run['state']
  created_at: string
  agent_profile_id?: string | null
  topic_scope: { kind: RunScope['kind']; node_id?: string | null }
  subject_instruction?: string
  result_reports?: Array<{ id: string; summary: string; created_at: string }>
}

function RunRequestCard({
  profiles,
  nodes,
  feedback,
  defaultProfileId,
  scope,
  feedbackId,
  instruction,
  canStart,
  onScopeChange,
  onFeedbackChange,
  onProfileChange,
  onInstructionChange,
  onStart,
  onCancel,
  pending,
}: {
  profiles: AgentProfile[]
  nodes: TopicNode[]
  feedback: TopicFeedback[]
  defaultProfileId: string
  scope: RunScope
  feedbackId: string
  instruction: string
  canStart: boolean
  onScopeChange: (scope: RunScope) => void
  onFeedbackChange: (id: string) => void
  onProfileChange: (id: string) => void
  onInstructionChange: (value: string) => void
  onStart: () => void
  onCancel: () => void
  pending: boolean
}) {
  const candidates = nodes.filter((node) => node.kind === scope.kind && isPlanNodeApproved(node, nodes))
  const selectionValid = scope.kind === 'topic' || candidates.some((node) => node.id === scope.nodeId)
  const availableFeedback = feedback.filter((entry) => feedbackMatchesScope(entry, scope, nodes))
  const selectedFeedback = feedback.find((entry) => entry.id === feedbackId)
  const feedbackRoleId = selectedFeedback?.agent_profile_id ?? ''
  const feedbackRoleAvailable = !feedbackRoleId || profiles.some((profile) => profile.id === feedbackRoleId)
  const visibleProfileId = defaultProfileId || '__none__'
  const changeScope = (kind: string) => {
    const nextKind = kind as RunScope['kind']
    const nextScope = { kind: nextKind, nodeId: nextKind === scope.kind ? scope.nodeId : null }
    onScopeChange(nextScope)
    if (selectedFeedback && !feedbackMatchesScope(selectedFeedback, nextScope, nodes)) onFeedbackChange('')
  }

  return (
    <Card className="min-w-0 border-primary/30">
      <CardHeader className="px-4 sm:px-6">
        <h2 className="font-semibold">Agentenauftrag vorbereiten</h2>
        <p className="text-xs text-muted-foreground">
          Du startest jeden Auftrag selbst. Für Meilensteine und Aufgaben ist eine aktuelle Freigabe nötig.
        </p>
      </CardHeader>
      <CardContent className="space-y-4 px-4 sm:px-6">
        {!canStart && (
          <p role="status" className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
            Für dieses Thema fehlt die aktive T3-Projektverbindung. Richte sie unter Agents &amp; T3 ein, bevor du
            den Auftrag startest.
          </p>
        )}
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Arbeitsumfang</Label>
            <Select value={scope.kind} onValueChange={changeScope}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="topic">Thema ausarbeiten oder Feedback bearbeiten</SelectItem>
                <SelectItem value="milestone">Freigegebenen Meilenstein bearbeiten</SelectItem>
                <SelectItem value="task">Freigegebene Aufgabe bearbeiten</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Agentrolle</Label>
            <Select value={visibleProfileId} onValueChange={onProfileChange} disabled={pending}>
              <SelectTrigger>
                <SelectValue placeholder="Agent auswählen" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Agent auswählen</SelectItem>
                {feedbackRoleId && !feedbackRoleAvailable && (
                  <SelectItem value={feedbackRoleId} disabled>
                    Vorgeschlagene Rolle ist nicht startbereit
                  </SelectItem>
                )}
                {profiles.map((profile) => (
                  <SelectItem key={profile.id} value={profile.id}>
                    {profile.name} · {profile.role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {profiles.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Für dieses Projekt ist keine startbereite Agentrolle verfügbar.
              </p>
            )}
            {feedbackRoleId && (
              <p className="text-xs text-muted-foreground">
                {feedbackRoleAvailable
                  ? 'Die Rolle aus dieser Rückmeldung ist vorausgewählt. Du kannst sie ändern.'
                  : 'Die vorgeschlagene Rolle ist für dieses Projekt nicht startbereit. Wähle eine andere Rolle.'}
              </p>
            )}
          </div>
        </div>
        {scope.kind !== 'topic' && (
          <div className="space-y-1.5">
            <Label>{scope.kind === 'milestone' ? 'Freigegebener Meilenstein' : 'Freigegebene Aufgabe'}</Label>
            <Select
              value={scope.nodeId ?? '__none__'}
              onValueChange={(nodeId) => {
                const nextScope = { ...scope, nodeId: nodeId === '__none__' ? null : nodeId }
                onScopeChange(nextScope)
                if (selectedFeedback && !feedbackMatchesScope(selectedFeedback, nextScope, nodes))
                  onFeedbackChange('')
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Planpunkt wählen" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Planpunkt auswählen</SelectItem>
                {candidates.map((node) => (
                  <SelectItem key={node.id} value={node.id}>
                    {node.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {candidates.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Hier gibt es noch keinen aktuell freigegebenen Planpunkt.
              </p>
            )}
          </div>
        )}
        {availableFeedback.length > 0 && (
          <div className="space-y-1.5">
            <Label>Rückmeldung für diese Runde (optional)</Label>
            <Select
              value={feedbackId || '__none__'}
              onValueChange={(value) => onFeedbackChange(value === '__none__' ? '' : value)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Rückmeldung auswählen" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Keine bestimmte Rückmeldung</SelectItem>
                {availableFeedback.map((entry) => (
                  <SelectItem
                    key={entry.id}
                    value={entry.id}
                  >{`Runde ${entry.round} · ${entry.body.slice(0, 90)}${entry.body.length > 90 ? '…' : ''}`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedFeedback && (
              <p className="text-xs text-muted-foreground">
                Bezieht sich auf:{' '}
                {selectedFeedback.node_id
                  ? (nodes.find((node) => node.id === selectedFeedback.node_id)?.title ?? 'Planpunkt')
                  : 'das ganze Thema'}
                . {feedbackRoleId ? 'Diese Rückmeldung wurde einer Spezialistenrolle zugeordnet.' : ''}
              </p>
            )}
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="topic-run-instruction">Auftrag für diesen Durchgang</Label>
          <Textarea
            id="topic-run-instruction"
            rows={4}
            value={instruction}
            onChange={(event) => onInstructionChange(event.target.value)}
            placeholder="Zum Beispiel: Recherchiere die offenen Fragen, nenne Quellen und ergänze einen konkreten Vorschlag."
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={onStart}
            disabled={!canStart || !defaultProfileId || !selectionValid || !instruction.trim() || pending}
          >
            <Play />
            {pending ? 'Wird übertragen…' : 'Auftrag starten'}
          </Button>
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            Abbrechen
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function ArtifactCard({
  topicId,
  artifact,
  nodeLabel,
  onReview,
  readOnly,
}: {
  topicId: string
  artifact: TopicArtifact
  nodeLabel: string
  onReview: () => void
  readOnly: boolean
}) {
  const imageQuery = useQuery({
    queryKey: ['topic-artifact', artifact.id],
    queryFn: () =>
      request(
        api.GET('/topics/{topic_id}/artifacts/{artifact_id}', {
          params: { path: { topic_id: topicId, artifact_id: artifact.id } },
        }),
      ),
  })
  const review = artifact.review
  const source = imageQuery.data?.data_base64
    ? `data:${artifact.mime_type};base64,${imageQuery.data.data_base64}`
    : undefined
  return (
    <article className="min-w-0 overflow-hidden rounded-lg border">
      <div className="aspect-[4/3] bg-muted/40">
        {source ? (
          <img className="size-full object-contain" src={source} alt={artifact.caption || 'Bild zum Thema'} />
        ) : (
          <div className="grid size-full place-items-center">
            {imageQuery.isPending ? (
              <LoaderCircle className="animate-spin" aria-label="Bild wird geladen" />
            ) : (
              <ImagePlus className="text-muted-foreground" />
            )}
          </div>
        )}
      </div>
      <div className="space-y-2 p-3">
        <p className="break-words text-sm font-medium">{artifact.caption || 'Bild ohne Beschreibung'}</p>
        <p className="text-xs text-muted-foreground">
          {nodeLabel} ·{' '}
          {artifact.uploaded_by.display_name ?? (artifact.uploaded_by.kind === 'owner' ? 'Du' : 'Agent')}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge
            variant={
              review.state === 'approved' ? 'default' : review.state === 'rejected' ? 'destructive' : 'outline'
            }
          >
            {review.state === 'approved'
              ? 'Bild freigegeben'
              : review.state === 'rejected'
                ? 'Änderung gewünscht'
                : 'Prüfung offen'}
          </Badge>
          <span className="text-xs text-muted-foreground">{Math.ceil(artifact.byte_length / 1024)} KB</span>
        </div>
        {review.reason && <p className="text-xs text-muted-foreground">{review.reason}</p>}
        {review.reviewed_by && (
          <p className="text-xs text-muted-foreground">
            Geprüft von{' '}
            {review.reviewed_by.display_name ?? (review.reviewed_by.kind === 'owner' ? 'dir' : 'Agent')}
          </p>
        )}
        {imageQuery.isError && (
          <p role="alert" className="text-xs text-destructive">
            Bild konnte nicht geladen werden: {formatError(imageQuery.error)}
          </p>
        )}
        {review.state === 'pending' && !readOnly && (
          <Button size="sm" variant="outline" onClick={onReview}>
            Bild prüfen
          </Button>
        )}
      </div>
    </article>
  )
}

function RunCard({
  run,
  profiles,
  nodes,
}: {
  run: TopicRunSummary
  profiles: AgentProfile[]
  nodes: TopicNode[]
}) {
  const profile = profiles.find((item) => item.id === run.agent_profile_id)
  const scope = run.topic_scope
  const scopeLabel =
    scope.kind === 'topic'
      ? 'Themenausarbeitung'
      : (nodes.find((node) => node.id === scope.node_id)?.title ??
        (scope.kind === 'milestone' ? 'Meilenstein' : 'Aufgabe'))
  return (
    <Card className="min-w-0">
      <CardContent className="space-y-2 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 break-words font-medium">
            {profile?.name ?? 'Agent'} · {scopeLabel}
          </p>
          <Badge
            variant={
              run.state === 'succeeded'
                ? 'default'
                : ['failed', 'cancelled', 'abandoned'].includes(run.state)
                  ? 'destructive'
                  : 'secondary'
            }
          >
            {runNames[run.state] ?? run.state}
          </Badge>
        </div>
        {run.subject_instruction && (
          <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
            {run.subject_instruction}
          </p>
        )}
        {run.result_reports?.map((report) => (
          <div key={report.id} className="rounded-md bg-muted/40 p-3">
            <p className="text-xs font-medium">Ergebnisbericht · {displayDate(report.created_at)}</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">{report.summary}</p>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">{displayDate(run.created_at)}</p>
      </CardContent>
    </Card>
  )
}

function FormError({ error }: { error: Error | null }) {
  return error ? (
    <p
      role="alert"
      className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
    >
      {formatError(error)}
    </p>
  ) : null
}
