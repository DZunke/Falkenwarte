import { MarkdownText } from '@/components/MarkdownText'
import { TaskFiles, TaskHistory, TaskReview } from './TaskWorkspacePanels'
import MarkdownEditor from '@/components/MarkdownEditor'
import RunActions from './RunActions'
import TaskSources from './TaskSources'
import { TaskTree } from '@/components/TaskTree'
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

function feedbackMatchesScope(feedback: TopicFeedback, scope: RunScope, nodes: TopicNode[]) {
  if (scope.kind === 'topic' || feedback.node_id === null) return true
  const parents = new Map(nodes.map((node) => [node.id, node.parent_id]))
  const contains = (parent: string | null, child: string | null) => {
    while (child) {
      if (child === parent) return true
      child = parents.get(child) ?? null
    }
    return false
  }
  return contains(scope.nodeId, feedback.node_id) || contains(feedback.node_id, scope.nodeId)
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
  onOpenTask,
}: {
  topicId: string
  onClose: () => void
  onTopicChanged: () => void
  onOpenTask: (id: string) => void
}) {
  const client = useQueryClient()
  const [view, setView] = useState('Plan')
  const [parentDraft, setParentDraft] = useState('')
  const [dependencyDraft, setDependencyDraft] = useState<string[]>([])
  const [relationSearch, setRelationSearch] = useState('')
  const [referencesDraft, setReferencesDraft] = useState<string[]>([])
  const [editingBrief, setEditingBrief] = useState(false)
  const [briefTitle, setBriefTitle] = useState('')
  const [briefDescription, setBriefDescription] = useState('')
  const [briefAnalysisInstructions, setBriefAnalysisInstructions] = useState('')
  const [briefProjectId, setBriefProjectId] = useState('')
  const [briefTopicTypeId, setBriefTopicTypeId] = useState('')
  const [briefAgentProfileId, setBriefAgentProfileId] = useState('')
  const [briefVersion, setBriefVersion] = useState<number | null>(null)
  const [addingNode, setAddingNode] = useState(false)
  const [newNodeParent, setNewNodeParent] = useState<string | null>(null)
  const [newNodeTitle, setNewNodeTitle] = useState('')
  const [newNodeDescription, setNewNodeDescription] = useState('')
  const [editingNode, setEditingNode] = useState<TopicNode | null>(null)
  const [editNodeTopicVersion, setEditNodeTopicVersion] = useState<number | null>(null)
  const [editingAnalysisKey, setEditingAnalysisKey] = useState<string | null>(null)
  const [analysisDraft, setAnalysisDraft] = useState('')
  const [analysisBase, setAnalysisBase] = useState<Record<string, string>>({})
  const [analysisTopicVersion, setAnalysisTopicVersion] = useState<number | null>(null)
  const [feedbackTarget, setFeedbackTarget] = useState<string>('topic')
  const [feedbackProfileId, setFeedbackProfileId] = useState('')
  const [commentKind, setCommentKind] = useState<TopicFeedback['kind']>('comment')
  const [feedbackBody, setFeedbackBody] = useState('')
  const [runScope, setRunScope] = useState<{ kind: 'topic' | 'task'; nodeId: string | null }>({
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
      instructions:
        'Arbeite die offenen Fragen, Rechercheergebnisse und den ersten umsetzbaren Planentwurf aus.',
      artifact_kinds: [],
      position: 0,
    },
  ]
  const planNodes = topic?.plan.nodes ?? []
  const availableProfiles = useMemo(
    () =>
      profilesQuery.data?.items.filter(
        (profile) =>
          projectAllows(profile, topic?.project_id ?? null) &&
          (!binding || profile.connection_id === binding.connection_id),
      ) ?? [],
    [profilesQuery.data?.items, topic?.project_id, binding?.connection_id],
  )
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
    id === null || id === topicId
      ? (topic?.title ?? 'Aufgabe')
      : (planNodes.find((node) => node.id === id)?.title ?? 'Unteraufgabe')

  const invalidate = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['topic'] }),
      client.invalidateQueries({ queryKey: ['projects'] }),
      client.invalidateQueries({ queryKey: ['topics'] }),
      client.invalidateQueries({ queryKey: ['dashboard'] }),
    ])
    onTopicChanged()
  }

  const updateBrief = useMutation({
    mutationFn: () => {
      if (!topic) throw new Error('Die Aufgabe ist noch nicht geladen.')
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
      if (!topic || !addingNode || !newNodeTitle.trim())
        throw new Error('Gib dem neuen Planpunkt einen Titel.')
      return request(
        api.POST('/topics/{topic_id}/plan/nodes', {
          params: { path: { topic_id: topic.id }, ...mutationParams(topic.version) },
          body: {
            parent_id: newNodeParent,
            title: newNodeTitle.trim(),
            description: newNodeDescription.trim(),
          },
        }),
      )
    },
    onSuccess: async () => {
      setAddingNode(false)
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
            expected_content_version: editingNode.content_version,
            parent_id: parentDraft || null,
            depends_on: dependencyDraft,
            references: referencesDraft,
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
      if (!topic) throw new Error('Die Aufgabe ist noch nicht geladen.')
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
      if (!topic) throw new Error('Die Aufgabe ist noch nicht geladen.')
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
            kind: commentKind,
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

  const startRun = useMutation({
    mutationFn: () => {
      if (!topic || !selectedRunProfileId) throw new Error('Wähle eine Agentrolle für diesen Auftrag.')
      if (!runInstruction.trim()) throw new Error('Beschreibe den Auftrag für diesen Durchgang.')
      if (runScope.kind !== 'topic' && !runScope.nodeId)
        throw new Error('Wähle einen freigegebenen Planpunkt für diesen Auftrag.')
      const profile = availableProfiles.find((item) => item.id === selectedRunProfileId)
      if (!profile) throw new Error('Die gewählte Agentrolle ist für dieses Projekt nicht freigegeben.')
      const scope =
        runScope.kind === 'topic'
          ? { kind: 'topic' as const }
          : { kind: runScope.kind, node_id: runScope.nodeId! }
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
    updateNode.reset()
    setParentDraft(node.parent_id ?? '')
    setDependencyDraft(node.depends_on)
    setReferencesDraft(node.references ?? [])
    setRelationSearch('')
    setEditingNode(node)
    setEditNodeTopicVersion(topic?.version ?? null)
  }

  const openAnalysisEditor = (section: TopicType['sections'][number]) => {
    if (!topic) return
    setEditingAnalysisKey(section.key)
    setAnalysisDraft(topic.analysis[section.key] ?? '')
    setAnalysisBase({ ...topic.analysis })
    setAnalysisTopicVersion(topic.version)
  }

  const addNodeForm = (parentId: string) => {
    setAddingNode(true)
    setNewNodeParent(parentId)
    setNewNodeTitle('')
    setNewNodeDescription('')
  }

  const beginRun = (kind: 'topic' | 'task', nodeId: string | null) => {
    setRunScope({ kind, nodeId })
    setRunProfileId('')
    setRunFeedbackId('')
    setRunTopicRevision(topic?.version ?? null)
    setShowRunForm(true)
  }

  if (topicQuery.isPending) return <Skeleton className="h-96" aria-label="Aufgabe wird geladen" />
  if (topicQuery.isError || !topic)
    return (
      <Card>
        <CardContent className="space-y-3 py-6">
          <h1 className="text-lg font-semibold">Aufgabe konnte nicht geladen werden</h1>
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

  const self = topic.plan.self
  const names = new Map(topic.relations.map((item) => [item.id, item.title]))
  const allNodes = [self, ...planNodes]
  const scopedIds = new Set(allNodes.map((node) => node.id))
  const externalBlockers = new Set(
    allNodes.flatMap((node) => node.blocked_by).filter((id) => !scopedIds.has(id)),
  )
  const readOnly = topic.state === 'done'

  return (
    <main className="mx-auto min-w-0 max-w-6xl space-y-6 px-3 pb-8 sm:px-6">
      <header className="space-y-3">
        <button
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"
          onClick={onClose}
        >
          <ArrowLeft size={16} /> Alle Aufgaben
        </button>
        {self.parent_id && (
          <button
            className="text-xs text-muted-foreground underline"
            onClick={() => onOpenTask(self.parent_id!)}
          >
            {names.get(self.parent_id)}
          </button>
        )}
        <h1 className="break-words text-2xl font-semibold tracking-tight">{topic.title}</h1>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{projectName ?? 'Eingang'}</span>
          {topicType && <Badge variant="outline">{topicType.name}</Badge>}
          <Badge variant="secondary">
            {self.blocked_by.length ? 'Blockiert' : progressNames[self.progress]}
          </Badge>
          {self.is_approved && <Badge>Freigegeben</Badge>}
        </div>
        {topic.description && <MarkdownText text={topic.description} />}
      </header>
      <nav aria-label="Aufgabenansicht" className="flex flex-wrap gap-1 border-b pb-2">
        {['Plan', 'Ausarbeitung', 'Kommentare', 'Anhänge', 'Aufträge', 'Verlauf'].map((tab) => (
          <Button
            key={tab}
            size="sm"
            variant={tab === view ? 'secondary' : 'ghost'}
            aria-pressed={view === tab}
            onClick={() => setView(tab)}
          >
            {tab}
          </Button>
        ))}
      </nav>
      {view === 'Plan' && (
        <section className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <Button disabled={self.progress === 'done'} onClick={() => addNodeForm(self.id)}>
              <Plus /> Unteraufgabe
            </Button>
            <Button variant="outline" onClick={() => openNodeEditor(self)}>
              Verbindungen
            </Button>
            {!self.is_approved && (
              <Button
                variant="outline"
                disabled={approveNode.isPending}
                onClick={() => approveNode.mutate(self)}
              >
                <Check /> Freigeben
              </Button>
            )}
            {!self.has_children && self.progress === 'open' && !self.blocked_by.length && (
              <Button
                variant="outline"
                disabled={updateProgress.isPending}
                onClick={() => updateProgress.mutate({ node: self, progress: 'in_progress' })}
              >
                Beginnen
              </Button>
            )}
            {!self.has_children && self.progress === 'in_progress' && (
              <Button
                variant="ghost"
                disabled={updateProgress.isPending}
                onClick={() => updateProgress.mutate({ node: self, progress: 'open' })}
              >
                Zurück auf offen
              </Button>
            )}
            {!self.has_children && (
              <Button
                variant="outline"
                disabled={updateProgress.isPending || (self.progress !== 'done' && !!self.blocked_by.length)}
                onClick={() =>
                  updateProgress.mutate({ node: self, progress: self.progress === 'done' ? 'open' : 'done' })
                }
              >
                {self.progress === 'done' ? 'Wieder öffnen' : 'Erledigen'}
              </Button>
            )}
            <Button variant="ghost" onClick={openBrief}>
              <Pencil /> Bearbeiten
            </Button>
          </div>
          {(
            [
              ['Wartet auf', self.blocked_by],
              ['Voraussetzungen erfüllt', self.depends_on.filter((id) => !self.blocked_by.includes(id))],
              ['Blockiert', self.blocks],
              ['Siehe auch', self.references ?? []],
              ['Hier erwähnt', self.referenced_by ?? []],
            ] as const
          ).map(
            ([label, ids]) =>
              ids.length > 0 && (
                <div key={label} className="flex flex-wrap items-center gap-2 text-sm">
                  <strong>{label}</strong>
                  {ids.map((id) => (
                    <button
                      onClick={() => onOpenTask(id)}
                      className="break-words text-primary underline"
                      key={id}
                    >
                      {names.get(id)}
                    </button>
                  ))}
                </div>
              ),
          )}
          {!!planNodes.length && (
            <div className="rounded-xl border bg-card p-4">
              <h2 className="mb-2 font-semibold">
                Unteraufgaben{' '}
                <span className="text-sm font-normal text-muted-foreground">
                  {self.done_count}/{self.leaf_count}
                </span>
              </h2>
              <TaskTree nodes={planNodes} parent={self.id} onOpen={onOpenTask} />
            </div>
          )}
        </section>
      )}
      {view === 'Ausarbeitung' && (
        <>
          {topic.analysis_instructions && (
            <Card className="min-w-0">
              <CardHeader className="px-4 sm:px-6">
                <h2 className="font-semibold">Zusätzliche Hinweise für die Ausarbeitung</h2>
              </CardHeader>
              <CardContent className="px-4 sm:px-6">
                <p className="whitespace-pre-wrap break-words text-sm leading-6">
                  {topic.analysis_instructions}
                </p>
              </CardContent>
            </Card>
          )}

          <Card className="min-w-0">
            <CardHeader className="px-4 sm:px-6">
              <h2 className="font-semibold">Ausarbeitung{topicType ? ` · ${topicType.name}` : ''}</h2>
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
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openAnalysisEditor(section)}
                      disabled={readOnly}
                    >
                      <Pencil /> Bearbeiten
                    </Button>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                    {section.instructions}
                  </p>
                  <div className="mt-3 border-t pt-3">
                    <p className="text-xs font-medium">Ergebnis</p>
                    <MarkdownText text={topic.analysis[section.key] || 'Noch nicht ausgearbeitet'} />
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

          <TaskReview topic={topic} onChange={invalidate} />
        </>
      )}
      {view === 'Aufträge' && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => beginRun('topic', null)} disabled={readOnly || !binding}>
            Ausarbeitung starten
          </Button>
          <Button
            onClick={() => beginRun('task', self.id)}
            disabled={readOnly || !binding || !self.is_approved || externalBlockers.size > 0}
          >
            Umsetzung starten
          </Button>
          {!binding && (
            <a className="self-center text-sm text-primary underline" href="#/agents">
              Projekt mit T3 verbinden
            </a>
          )}
          {binding && !self.is_approved && (
            <span className="self-center text-xs text-muted-foreground">
              Freigabe für die Umsetzung offen
            </span>
          )}
          {externalBlockers.size > 0 && (
            <span className="self-center text-xs text-muted-foreground">
              Wartet auf {Array.from(externalBlockers, (id) => names.get(id)).join(', ')}
            </span>
          )}
        </div>
      )}
      {view === 'Aufträge' && showRunForm && (
        <RunRequestCard
          profiles={availableProfiles}
          nodes={allNodes}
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

      <section className="min-w-0">
        {view === 'Kommentare' && (
          <Card className="min-w-0">
            <CardHeader className="flex flex-row items-center justify-between gap-3 px-4 sm:px-6">
              <div>
                <h2 className="flex items-center gap-2 font-semibold">
                  <MessageCircle className="size-4" />
                  Rückmeldungen
                </h2>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 px-4 sm:px-6">
              <div className="space-y-3">
                {feedbackRows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Noch keine Rückmeldungen zu dieser Aufgabe.</p>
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
                      <p className="mb-1 text-xs text-muted-foreground">
                        {
                          {
                            comment: 'Kommentar',
                            review: 'Review',
                            addition: 'Ergänzung',
                            question: 'Rückfrage',
                          }[feedback.kind ?? 'comment']
                        }
                      </p>
                      <MarkdownText text={feedback.body} />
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
                      <SelectItem value="topic">Die Aufgabe</SelectItem>
                      {planNodes.map((node) => (
                        <SelectItem key={node.id} value={node.id}>
                          {'Aufgabe'} · {node.title}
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
                <label className="flex items-center gap-2 text-sm">
                  Art des Kommentars
                  <select
                    className="rounded border bg-background px-2 py-1"
                    value={commentKind}
                    onChange={(event) => setCommentKind(event.target.value as TopicFeedback['kind'])}
                  >
                    <option value="comment">Kommentar</option>
                    <option value="review">Review</option>
                    <option value="addition">Ergänzung</option>
                    <option value="question">Rückfrage</option>
                  </select>
                </label>
                <MarkdownEditor
                  id="task-comment"
                  label="Dein Feedback"
                  value={feedbackBody}
                  onChange={setFeedbackBody}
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
        )}

        {view === 'Verlauf' && <TaskHistory topicId={topic.id} version={topic.version} />}
        {view === 'Anhänge' && <TaskSources projectId={topic.project_id} taskId={topic.id} />}
        {view === 'Anhänge' && <TaskFiles topic={topic} onChange={invalidate} />}
        {view === 'Anhänge' && (
          <Card className="min-w-0">
            <CardHeader className="px-4 sm:px-6">
              <h2 className="font-semibold">Bilder und Mockups</h2>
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
                      <SelectItem value="topic">Der Aufgabe</SelectItem>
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
        )}
      </section>

      {view === 'Aufträge' && (
        <section className="space-y-3">
          <div>
            <h2 className="font-semibold">Agentenaufträge</h2>
          </div>
          {topic.runs.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              Für diese Aufgabe gibt es noch keine Agentenläufe.
            </p>
          ) : (
            <div className="space-y-3">
              {topic.runs.map((run) => (
                <RunCard key={run.id} run={run} profiles={profilesQuery.data?.items ?? []} nodes={allNodes} />
              ))}
            </div>
          )}
        </section>
      )}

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
              <MarkdownEditor
                id="topic-brief-description"
                label="Was möchtest du erreichen?"
                value={briefDescription}
                onChange={setBriefDescription}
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
              <Label htmlFor="topic-brief-type">Aufgabentyp</Label>
              <Select
                value={briefTopicTypeId || '__none__'}
                onValueChange={(value) => setBriefTopicTypeId(value === '__none__' ? '' : value)}
              >
                <SelectTrigger id="topic-brief-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Keine Aufgabentyp</SelectItem>
                  {availableTopicTypes.map((type) => (
                    <SelectItem key={type.id} value={type.id}>
                      {type.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {topicTypesQuery.isError && (
                <p role="alert" className="text-xs text-destructive">
                  Aufgabentypen konnten nicht geladen werden: {formatError(topicTypesQuery.error)}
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
                  {briefAgentProfileId &&
                    !briefProfiles.some((profile) => profile.id === briefAgentProfileId) && (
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
        open={addingNode}
        onOpenChange={(open) => {
          if (!open) setAddingNode(false)
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Unteraufgabe hinzufügen</DialogTitle>
            <DialogDescription>
              {newNodeParent ? `Neue Aufgabe für „${nodeName(newNodeParent)}“` : 'Neue Unteraufgabe'}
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
              <MarkdownEditor
                id="topic-node-description"
                label="Beschreibung und Ergebnis"
                value={newNodeDescription}
                onChange={setNewNodeDescription}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddingNode(false)}>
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
          </DialogHeader>
          <MarkdownEditor
            id="task-analysis"
            label="Ergebnis dieses Abschnitts"
            value={analysisDraft}
            onChange={setAnalysisDraft}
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
            <DialogTitle>Verbindungen</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Label htmlFor="task-parent">Gehört zu</Label>
            <select
              id="task-parent"
              className="block w-full rounded-md border bg-background p-2"
              value={parentDraft}
              onChange={(e) => setParentDraft(e.target.value)}
            >
              <option value="">Oberste Ebene</option>
              {topic.relations
                .filter((item) => item.id !== editingNode?.id)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
            </select>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Wartet auf</legend>
              <Input
                aria-label="Voraussetzungen suchen"
                placeholder="Aufgabe suchen"
                value={relationSearch}
                onChange={(e) => setRelationSearch(e.target.value)}
              />
              <div className="max-h-52 space-y-1 overflow-y-auto">
                {topic.relations
                  .filter(
                    (item) =>
                      item.id !== editingNode?.id &&
                      item.title.toLowerCase().includes(relationSearch.toLowerCase()),
                  )
                  .map((item) => (
                    <label key={item.id} className="flex items-center gap-2 p-1 text-sm">
                      <input
                        type="checkbox"
                        checked={dependencyDraft.includes(item.id)}
                        onChange={(e) =>
                          setDependencyDraft((current) =>
                            e.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id),
                          )
                        }
                      />
                      {item.title}
                    </label>
                  ))}
              </div>
            </fieldset>
            <div className="space-y-2">
              <Label htmlFor="task-reference">Siehe auch</Label>
              <select
                id="task-reference"
                className="block w-full rounded-md border bg-background p-2"
                value=""
                onChange={(event) => {
                  if (event.target.value) setReferencesDraft([...referencesDraft, event.target.value])
                }}
              >
                <option value="">Aufgabe verknüpfen</option>
                {topic.relations
                  .filter((item) => item.id !== editingNode?.id && !referencesDraft.includes(item.id))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
              </select>
              {referencesDraft.map((id) => (
                <Button
                  key={id}
                  size="sm"
                  variant="secondary"
                  aria-label={'Verweis entfernen: ' + names.get(id)}
                  onClick={() => setReferencesDraft(referencesDraft.filter((existing) => existing !== id))}
                >
                  {names.get(id)} ×
                </Button>
              ))}
            </div>
            <FormError error={updateNode.error} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingNode(null)}>
              Abbrechen
            </Button>
            <Button onClick={() => updateNode.mutate()} disabled={updateNode.isPending}>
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
      <FormError error={startRun.error} />
      <FormError error={uploadArtifact.error} />
      <FormError error={reviewImage.error} />
    </main>
  )
}

type RunScope = { kind: 'topic' | 'task'; nodeId: string | null }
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
  const candidates = nodes.filter((node) => node.is_approved && node.progress !== 'done')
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
      </CardHeader>
      <CardContent className="space-y-4 px-4 sm:px-6">
        {!canStart && (
          <p role="status" className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
            Für diese Aufgabe fehlt die aktive T3-Projektverbindung. Richte sie unter Agents &amp; T3 ein,
            bevor du den Auftrag startest.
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
                <SelectItem value="topic">Ausarbeiten</SelectItem>

                <SelectItem value="task">Freigegebene Aufgabe bearbeiten</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Agentrolle</Label>
            <Select value={visibleProfileId} onValueChange={onProfileChange} disabled={pending}>
              <SelectTrigger aria-label="Agentrolle">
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
            <Label>{'Freigegebene Aufgabe'}</Label>
            <Select
              value={scope.nodeId ?? '__none__'}
              onValueChange={(nodeId) => {
                const nextScope = { ...scope, nodeId: nodeId === '__none__' ? null : nodeId }
                onScopeChange(nextScope)
                if (selectedFeedback && !feedbackMatchesScope(selectedFeedback, nextScope, nodes))
                  onFeedbackChange('')
              }}
            >
              <SelectTrigger aria-label="Aufgabe wählen">
                <SelectValue placeholder="Aufgabe wählen" />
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
                  : 'die Aufgabe'}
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
          <img
            className="size-full object-contain"
            src={source}
            alt={artifact.caption || 'Bild zur Aufgabe'}
          />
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
              review.state === 'approved'
                ? 'default'
                : review.state === 'rejected'
                  ? 'destructive'
                  : 'outline'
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
      ? 'Ausarbeitung'
      : (nodes.find((node) => node.id === scope.node_id)?.title ?? 'Aufgabe')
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
        <RunActions id={run.id} />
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
