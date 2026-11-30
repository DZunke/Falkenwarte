import { useEffect, useMemo, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  ArrowRight,
  BookOpen,
  Check,
  Circle,
  CircleCheck,
  FolderKanban,
  ImagePlus,
  ListTodo,
  LoaderCircle,
  Plus,
  Search,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react'
import { api, formatError, mutationParams, request, type Project } from '@/lib/api'
import { useProjects } from '@/lib/queries'
import type { components } from '@/generated/api'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'

type TopicNode = components['schemas']['TopicPlanNode']
type TopicSummary = components['schemas']['TopicSummary']
type TopicTypeSection = components['schemas']['TopicTypeSectionInput']
type TopicType = components['schemas']['TopicType']

const allValue = '__all__'
const inboxValue = '__inbox__'
const noTypeValue = '__none__'

function useTopicTypes(includeInactive = true) {
  return useQuery({
    queryKey: ['topic-types', includeInactive],
    queryFn: () => request(api.GET('/topic-types', { params: { query: { include_inactive: includeInactive } } })),
  })
}

function projectName(projects: Project[], projectId: string | null) {
  return projectId ? (projects.find((project) => project.id === projectId)?.name ?? 'Projekt') : 'Ohne Projekt'
}

function typeName(types: TopicType[], typeId: string | null) {
  return typeId ? (types.find((type) => type.id === typeId)?.name ?? 'Themenart') : undefined
}

function topicsPath(filters: { projectId: string; state: string; typeId: string; search: string }) {
  const query = new URLSearchParams()
  if (filters.projectId === inboxValue) query.set('inbox', 'true')
  else if (filters.projectId !== allValue) query.set('project', filters.projectId)
  if (filters.state !== 'open') query.set('state', filters.state)
  if (filters.typeId !== allValue) query.set('type', filters.typeId)
  if (filters.search.trim()) query.set('q', filters.search.trim())
  const suffix = query.toString()
  return `topics${suffix ? `?${suffix}` : ''}`
}

export default function TopicsView({
  initialProjectId,
  initialInbox = false,
  initialState = 'open',
  initialTypeId,
  initialSearch = '',
  onOpenTopic,
  onOpenBoard,
}: {
  initialProjectId?: string
  initialInbox?: boolean
  initialState?: 'open' | 'done' | 'all'
  initialTypeId?: string
  initialSearch?: string
  onOpenTopic: (topicId: string, returnTo?: string) => void
  onOpenBoard: (projectId: string) => void
}) {
  const projectsQuery = useProjects()
  const typesQuery = useTopicTypes()
  const projects = projectsQuery.data?.items ?? []
  const types = typesQuery.data?.items ?? []
  const [projectFilter, setProjectFilter] = useState(initialInbox ? inboxValue : (initialProjectId ?? allValue))
  const [stateFilter, setStateFilter] = useState(initialState)
  const [typeFilter, setTypeFilter] = useState(initialTypeId ?? allValue)
  const [search, setSearch] = useState(initialSearch)
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch)
  const [createOpen, setCreateOpen] = useState(false)

  useEffect(() => {
    setProjectFilter(initialInbox ? inboxValue : (initialProjectId ?? allValue))
  }, [initialInbox, initialProjectId])
  useEffect(() => {
    setStateFilter(initialState)
  }, [initialState])
  useEffect(() => {
    setTypeFilter(initialTypeId ?? allValue)
  }, [initialTypeId])
  useEffect(() => {
    setSearch(initialSearch)
    setDebouncedSearch(initialSearch)
  }, [initialSearch])
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearch(search.trim()), 220)
    return () => window.clearTimeout(timeout)
  }, [search])

  const topicQuery = useInfiniteQuery({
    queryKey: ['topics', 'list', projectFilter, stateFilter, typeFilter, debouncedSearch],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/topics', {
          params: {
            query: {
              limit: 30,
              state: stateFilter,
              ...(projectFilter === inboxValue
                ? { inbox: true }
                : projectFilter !== allValue
                  ? { project_id: projectFilter }
                  : {}),
              ...(typeFilter !== allValue ? { topic_type_id: typeFilter } : {}),
              ...(debouncedSearch ? { q: debouncedSearch } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  })
  const topics = topicQuery.data?.pages.flatMap((page) => page.items) ?? []
  const selectedProjectId = projectFilter !== allValue && projectFilter !== inboxValue ? projectFilter : undefined
  const selectedProject = projects.find((project) => project.id === selectedProjectId)
  const filters = { projectId: projectFilter, state: stateFilter, typeId: typeFilter, search }
  const openTopic = (topicId: string) => onOpenTopic(topicId, topicsPath(filters))

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight">Themen</h1>
          <p className="mt-1 text-sm text-muted-foreground">Ideen, Vorhaben und offene Aufgaben an einem Ort.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {selectedProject && (
            <Button variant="outline" onClick={() => onOpenBoard(selectedProject.id)}>
              <FolderKanban />
              Board öffnen
            </Button>
          )}
          <Button onClick={() => setCreateOpen(true)}>
            <Plus />
            Thema anlegen
          </Button>
        </div>
      </header>

      <TopicQuickCapture initialProjectId={selectedProjectId} />

      <section aria-label="Themen filtern" className="rounded-xl border bg-card p-3 sm:p-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(12rem,1.4fr)_minmax(10rem,1fr)_minmax(10rem,1fr)_minmax(12rem,1.4fr)]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Themen und Aufgaben suchen"
              className="pl-9"
              placeholder="Themen und Aufgaben suchen"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Select value={projectFilter} onValueChange={setProjectFilter}>
            <SelectTrigger aria-label="Projekt filtern">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={allValue}>Alle Projekte</SelectItem>
              <SelectItem value={inboxValue}>Ohne Projekt</SelectItem>
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                  {project.archived ? ' · Archiv' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger aria-label="Themenart filtern">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={allValue}>Alle Themenarten</SelectItem>
              {types.map((type) => (
                <SelectItem key={type.id} value={type.id}>
                  {type.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={stateFilter} onValueChange={(value) => setStateFilter(value as 'open' | 'done' | 'all')}>
            <SelectTrigger aria-label="Themenstatus filtern">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="open">Offen</SelectItem>
              <SelectItem value="done">Erledigt</SelectItem>
              <SelectItem value="all">Alle Themen</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {topicQuery.isPending
              ? 'Themen werden geladen…'
              : `${topics.length}${topicQuery.hasNextPage ? '+' : ''} ${topics.length === 1 ? 'Thema' : 'Themen'}`}
          </span>
          {(projectFilter !== allValue || stateFilter !== 'open' || typeFilter !== allValue || search) && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2"
              onClick={() => {
                setProjectFilter(allValue)
                setStateFilter('open')
                setTypeFilter(allValue)
                setSearch('')
              }}
            >
              <X />
              Filter zurücksetzen
            </Button>
          )}
        </div>
      </section>

      {topicQuery.isPending ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      ) : topicQuery.isError ? (
        <Card>
          <CardContent className="p-6">
            <p role="alert" className="text-sm text-destructive">
              {formatError(topicQuery.error)}
            </p>
            <Button
              variant="outline"
              className="mt-4"
              onClick={() => {
                void topicQuery.refetch()
              }}
            >
              Erneut laden
            </Button>
          </CardContent>
        </Card>
      ) : topics.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex min-h-64 flex-col items-center justify-center p-8 text-center">
            <span className="mb-3 grid size-12 place-items-center rounded-xl bg-accent text-primary">
              <ListTodo />
            </span>
            <h2 className="font-semibold">
              {debouncedSearch || projectFilter !== allValue || typeFilter !== allValue || stateFilter !== 'open'
                ? 'Keine passenden Themen'
                : 'Noch keine offenen Themen'}
            </h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              {stateFilter === 'open'
                ? 'Erfasse eine Idee direkt oben oder beginne mit einem ausführlichen Thema.'
                : 'Passe die Suche oder Filter an, um weitere Themen zu finden.'}
            </p>
            <Button className="mt-4" onClick={() => setCreateOpen(true)}>
              <Plus />
              Thema anlegen
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
          {topics.map((topic) => (
            <TopicCard
              key={topic.id}
              topic={topic}
              projects={projects}
              types={types}
              stateFilter={stateFilter}
              search={debouncedSearch}
              onOpen={() => openTopic(topic.id)}
            />
          ))}
        </div>
      )}

      {topicQuery.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            onClick={() => {
              void topicQuery.fetchNextPage()
            }}
            disabled={topicQuery.isFetchingNextPage}
          >
            {topicQuery.isFetchingNextPage ? <LoaderCircle className="animate-spin" /> : <ArrowRight />}
            {topicQuery.isFetchingNextPage ? 'Lädt…' : 'Weitere Themen laden'}
          </Button>
        </div>
      )}

      <TopicCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projects={projects}
        types={types}
        onCreated={(topicId) => {
          void topicQuery.refetch()
          openTopic(topicId)
        }}
      />
    </div>
  )
}

function TopicCard({
  topic,
  projects,
  types,
  stateFilter,
  search,
  onOpen,
}: {
  topic: TopicSummary
  projects: Project[]
  types: TopicType[]
  stateFilter: string
  search: string
  onOpen: () => void
}) {
  const nodes = [...topic.plan.nodes].sort((left, right) => left.position - right.position)
  const milestones = nodes.filter((node) => node.kind === 'milestone')
  const allTasks = nodes.filter((node) => node.kind === 'task')
  const searchText = search.trim().toLocaleLowerCase()
  const matchedIds = new Set(
    searchText
      ? nodes
          .filter((node) => `${node.title} ${node.description}`.toLocaleLowerCase().includes(searchText))
          .map((node) => node.id)
      : [],
  )
  const visibleIds = new Set<string>()
  if (matchedIds.size > 0) {
    for (const node of nodes) {
      if (!matchedIds.has(node.id)) continue
      visibleIds.add(node.id)
      if (node.kind === 'task' && node.parent_id) visibleIds.add(node.parent_id)
      if (node.kind === 'milestone')
        for (const task of allTasks) if (task.parent_id === node.id) visibleIds.add(task.id)
    }
  } else if (!searchText && stateFilter === 'open') {
    for (const task of allTasks) if (task.progress !== 'done') visibleIds.add(task.id)
    for (const milestone of milestones) {
      const children = allTasks.filter((task) => task.parent_id === milestone.id)
      if (
        children.some((task) => task.progress !== 'done') ||
        (children.length === 0 && milestone.progress !== 'done')
      )
        visibleIds.add(milestone.id)
    }
  } else {
    for (const node of nodes) visibleIds.add(node.id)
  }
  const visibleNodes = nodes.filter((node) => visibleIds.has(node.id))
  const visibleMilestones = visibleNodes.filter((node) => node.kind === 'milestone')
  const directTasks = visibleNodes.filter((node) => node.kind === 'task' && !node.parent_id)
  const parentedTasks = visibleNodes.filter((node) => node.kind === 'task' && node.parent_id)
  const looseTasks = parentedTasks.filter(
    (node) => !visibleMilestones.some((milestone) => milestone.id === node.parent_id),
  )
  const sections = visibleMilestones.map((milestone) => ({
    milestone,
    tasks: parentedTasks.filter((task) => task.parent_id === milestone.id),
  }))
  const nodeCount = nodes.length
  const type = typeName(types, topic.topic_type_id)

  return (
    <Card className="min-w-0 overflow-hidden transition-shadow hover:shadow-sm">
      <CardHeader className="gap-3 px-4 pb-3 pt-4 sm:px-5">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <button
              onClick={onOpen}
              className="block max-w-full text-left text-base font-semibold leading-snug hover:text-primary focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {topic.title}
            </button>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">{projectName(projects, topic.project_id)}</Badge>
              {type && <Badge variant="outline">{type}</Badge>}
              {topic.state === 'done' && (
                <Badge variant="outline">
                  <Check className="mr-1 size-3" />
                  Erledigt
                </Badge>
              )}
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Thema ${topic.title} öffnen`}
            className="-mr-2 -mt-2 shrink-0"
            onClick={onOpen}
          >
            <ArrowRight />
          </Button>
        </div>
        {topic.description && (
          <p className="line-clamp-2 text-sm leading-5 text-muted-foreground">{topic.description}</p>
        )}
        {nodeCount > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {allTasks.length > 0 && (
              <span>
                {topic.open_count} von {allTasks.length}{' '}
                {allTasks.length === 1 ? 'Aufgabe offen' : 'Aufgaben offen'}
              </span>
            )}
            {milestones.length > 0 && (
              <span>
                {milestones.length} {milestones.length === 1 ? 'Meilenstein' : 'Meilensteine'}
              </span>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent className="min-w-0 border-t px-4 py-3 sm:px-5">
        {nodeCount === 0 ? (
          <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
            <Sparkles className="size-4" />
            Plan noch nicht erarbeitet
          </div>
        ) : visibleNodes.length === 0 ? (
          <div className="py-2 text-sm text-muted-foreground">Keine offenen Planpunkte</div>
        ) : (
          <div className="space-y-2.5">
            {sections.map(({ milestone, tasks }) => (
              <div key={milestone.id} className="min-w-0">
                <NodeRow node={milestone} onOpen={onOpen} matched={matchedIds.has(milestone.id)} />
                {tasks.length > 0 && (
                  <div className="ml-3 mt-1 space-y-1 border-l pl-3">
                    {tasks.map((task) => (
                      <NodeRow
                        key={task.id}
                        node={task}
                        onOpen={onOpen}
                        nested
                        matched={matchedIds.has(task.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
            {directTasks.map((task) => (
              <NodeRow key={task.id} node={task} onOpen={onOpen} matched={matchedIds.has(task.id)} />
            ))}
            {looseTasks.map((task) => (
              <NodeRow key={task.id} node={task} onOpen={onOpen} matched={matchedIds.has(task.id)} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function NodeRow({
  node,
  onOpen,
  nested = false,
  matched = false,
}: {
  node: TopicNode
  onOpen: () => void
  nested?: boolean
  matched?: boolean
}) {
  const milestone = node.kind === 'milestone'
  const approved = node.is_approved
  const staleApproval = node.approved_version !== null && !approved
  const ProgressIcon =
    node.progress === 'done' ? CircleCheck : node.progress === 'in_progress' ? LoaderCircle : Circle
  return (
    <button
      onClick={onOpen}
      className={`group flex w-full min-w-0 items-center gap-2 rounded-md py-1 text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${nested ? 'text-[13px]' : 'text-sm'}`}
    >
      <span
        className={`grid size-5 shrink-0 place-items-center rounded ${milestone ? 'bg-accent text-primary' : 'text-muted-foreground'}`}
      >
        {milestone ? (
          <BookOpen className="size-3.5" />
        ) : (
          <ProgressIcon className={`size-3.5 ${node.progress === 'in_progress' ? 'animate-spin' : ''}`} />
        )}
      </span>
      <span
        className={`min-w-0 flex-1 truncate ${milestone ? 'font-medium' : ''} ${matched ? 'rounded bg-accent px-1 text-accent-foreground' : ''}`}
      >
        {node.title}
      </span>
      {matched && (
        <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]">
          Treffer
        </Badge>
      )}
      {approved && (
        <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
          Freigegeben
        </Badge>
      )}
      {staleApproval && (
        <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
          Veraltet
        </Badge>
      )}
      <span className="shrink-0 text-[10px] text-muted-foreground">
        {node.progress === 'done' ? 'Erledigt' : node.progress === 'in_progress' ? 'In Arbeit' : 'Offen'}
      </span>
    </button>
  )
}

export function TopicQuickCapture({ initialProjectId }: { initialProjectId?: string }) {
  const queryClient = useQueryClient()
  const projectsQuery = useProjects()
  const typesQuery = useTopicTypes()
  const projects = projectsQuery.data?.items ?? []
  const types = (typesQuery.data?.items ?? []).filter((type) => type.is_active)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [projectId, setProjectId] = useState(initialProjectId ?? noTypeValue)
  const [typeId, setTypeId] = useState(noTypeValue)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (!initialProjectId) {
      setProjectId(noTypeValue)
      return
    }
    const selected = projects.find((project) => project.id === initialProjectId)
    setProjectId(selected?.archived ? noTypeValue : initialProjectId)
  }, [initialProjectId, projects])

  const create = useMutation({
    mutationFn: () =>
      request(
        api.POST('/topics', {
          params: mutationParams(),
          body: {
            title: title.trim(),
            ...(description.trim() ? { description: description.trim() } : {}),
            ...(projectId !== noTypeValue ? { project_id: projectId } : {}),
            ...(typeId !== noTypeValue ? { topic_type_id: typeId } : {}),
          },
        }),
      ),
    onSuccess: async () => {
      setTitle('')
      setDescription('')
      setExpanded(false)
      setTypeId(noTypeValue)
      await queryClient.invalidateQueries({ queryKey: ['topics'] })
      toast.success('Thema erfasst')
    },
    onError: (error) => toast.error(formatError(error)),
  })

  return (
    <Card className="border-primary/20 bg-primary/[0.025]">
      <CardContent className="p-3 sm:p-4">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (title.trim()) create.mutate()
          }}
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              aria-label="Neues Thema"
              placeholder="Was möchtest du als Nächstes angehen?"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={240}
            />
            <Button type="submit" className="shrink-0" disabled={!title.trim() || create.isPending}>
              {create.isPending ? <LoaderCircle className="animate-spin" /> : <Plus />}
              {create.isPending ? 'Wird erfasst…' : 'Erfassen'}
            </Button>
          </div>
          {expanded && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="quick-topic-description">
                  Beschreibung <span className="font-normal text-muted-foreground">· optional</span>
                </Label>
                <Textarea
                  id="quick-topic-description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={3}
                  maxLength={20000}
                  placeholder="Ein Satz reicht fürs Erste."
                />
              </div>
              <div className="grid content-start gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="quick-topic-project">
                    Projekt <span className="font-normal text-muted-foreground">· optional</span>
                  </Label>
                  <Select value={projectId} onValueChange={setProjectId}>
                    <SelectTrigger id="quick-topic-project">
                      <SelectValue placeholder="Kein Projekt" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={noTypeValue}>Ohne Projekt</SelectItem>
                      {projects
                        .filter((project) => !project.archived)
                        .map((project) => (
                          <SelectItem key={project.id} value={project.id}>
                            {project.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="quick-topic-type">
                    Themenart <span className="font-normal text-muted-foreground">· optional</span>
                  </Label>
                  <Select value={typeId} onValueChange={setTypeId}>
                    <SelectTrigger id="quick-topic-type">
                      <SelectValue placeholder="Keine Themenart" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={noTypeValue}>Ohne Themenart</SelectItem>
                      {types.map((type) => (
                        <SelectItem key={type.id} value={type.id}>
                          {type.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Du kannst Details und Zuordnung später ergänzen.</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? 'Weniger' : 'Details hinzufügen'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function TopicCreateDialog({
  open,
  onOpenChange,
  projects,
  types,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  projects: Project[]
  types: TopicType[]
  onCreated: (topicId: string) => void
}) {
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [analysisInstructions, setAnalysisInstructions] = useState('')
  const [projectId, setProjectId] = useState(noTypeValue)
  const [typeId, setTypeId] = useState(noTypeValue)
  const activeTypes = types.filter((type) => type.is_active)

  useEffect(() => {
    if (open) {
      setTitle('')
      setDescription('')
      setAnalysisInstructions('')
      setProjectId(noTypeValue)
      setTypeId(noTypeValue)
    }
  }, [open])
  const create = useMutation({
    mutationFn: () =>
      request(
        api.POST('/topics', {
          params: mutationParams(),
          body: {
            title: title.trim(),
            description: description.trim(),
            ...(projectId !== noTypeValue ? { project_id: projectId } : {}),
            ...(typeId !== noTypeValue ? { topic_type_id: typeId } : {}),
            ...(analysisInstructions.trim() ? { analysis_instructions: analysisInstructions.trim() } : {}),
          },
        }),
      ),
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: ['topics'] })
      onOpenChange(false)
      toast.success('Thema angelegt')
      onCreated(response.topic.id)
    },
    onError: (error) => toast.error(formatError(error)),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Neues Thema</DialogTitle>
          <DialogDescription>
            Beschreibe den Arbeitsauftrag. Projekt und Themenart kannst du später ändern.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (title.trim()) create.mutate()
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="new-topic-title">Titel</Label>
            <Input
              id="new-topic-title"
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={240}
              required
              placeholder="Was soll erarbeitet werden?"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-topic-description">Arbeitsauftrag</Label>
            <Textarea
              id="new-topic-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={5}
              maxLength={20000}
              placeholder="Ziel, Kontext und wichtige Randbedingungen"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="new-topic-project">Projekt</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger id="new-topic-project">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={noTypeValue}>Ohne Projekt</SelectItem>
                  {projects
                    .filter((project) => !project.archived)
                    .map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        {project.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-topic-type">Themenart</Label>
              <Select value={typeId} onValueChange={setTypeId}>
                <SelectTrigger id="new-topic-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={noTypeValue}>Keine Themenart</SelectItem>
                  {activeTypes.map((type) => (
                    <SelectItem key={type.id} value={type.id}>
                      {type.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {typeId !== noTypeValue && (
            <p className="-mt-2 text-xs text-muted-foreground">
              {activeTypes.find((type) => type.id === typeId)?.description ||
                'Die gewählte Themenart legt fest, welche Bestandteile die Analyse ausarbeiten soll.'}
            </p>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="new-topic-analysis">
              Zusätzlicher Analyseauftrag <span className="font-normal text-muted-foreground">· optional</span>
            </Label>
            <Textarea
              id="new-topic-analysis"
              value={analysisInstructions}
              onChange={(event) => setAnalysisInstructions(event.target.value)}
              rows={3}
              maxLength={8000}
              placeholder="Was soll der Agent besonders untersuchen?"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Abbrechen
            </Button>
            <Button type="submit" disabled={!title.trim() || create.isPending}>
              {create.isPending ? 'Wird angelegt…' : 'Thema anlegen'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const emptySection = (): TopicTypeSection => ({
  key: '',
  label: '',
  required: true,
  instructions: '',
  artifact_kinds: [],
  position: 0,
})

export function TopicTypesView() {
  const queryClient = useQueryClient()
  const typesQuery = useTopicTypes()
  const types = typesQuery.data?.items ?? []
  const [editing, setEditing] = useState<TopicType | null>(null)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [description, setDescription] = useState('')
  const [defaultInstructions, setDefaultInstructions] = useState('')
  const [active, setActive] = useState(true)
  const [editorOpen, setEditorOpen] = useState(false)
  const [sections, setSections] = useState<TopicTypeSection[]>([])
  const sortedSections = useMemo(
    () => [...sections].sort((left, right) => (left.position ?? 0) - (right.position ?? 0)),
    [sections],
  )

  function beginCreate() {
    setEditing(null)
    setName('')
    setSlug('')
    setDescription('')
    setDefaultInstructions('')
    setActive(true)
    setSections([emptySection()])
    setEditorOpen(true)
  }
  function beginEdit(type: TopicType) {
    setEditing(type)
    setName(type.name)
    setSlug(type.slug)
    setDescription(type.description)
    setDefaultInstructions(type.default_instructions)
    setActive(type.is_active)
    setSections(
      [...type.sections]
        .sort((left, right) => left.position - right.position)
        .map((section) => ({ ...section, artifact_kinds: [...section.artifact_kinds] })),
    )
    setEditorOpen(true)
  }
  function clear() {
    setEditorOpen(false)
    setEditing(null)
    setName('')
    setSlug('')
    setDescription('')
    setDefaultInstructions('')
    setActive(true)
    setSections([])
  }
  function patchSection(index: number, patch: Partial<TopicTypeSection>) {
    setSections((current) =>
      current.map((section, itemIndex) => (itemIndex === index ? { ...section, ...patch } : section)),
    )
  }

  const save = useMutation({
    mutationFn: () => {
      const usedKeys = new Set<string>()
      const sectionInputs = sortedSections
        .filter((section) => section.label.trim())
        .map((section, position) => {
          const base = /^[a-z][a-z0-9_]{0,47}$/.test(section.key) ? section.key : sectionKey(section.label)
          let key = base
          let suffix = 2
          while (usedKeys.has(key)) {
            const marker = `_${suffix++}`
            key = `${base.slice(0, 48 - marker.length)}${marker}`
          }
          usedKeys.add(key)
          return {
            key,
            label: section.label.trim(),
            required: section.required,
            instructions: section.instructions?.trim() ?? '',
            artifact_kinds: section.artifact_kinds ?? [],
            position,
          }
        })
      const body = {
        slug: slug.trim(),
        name: name.trim(),
        description: description.trim(),
        default_instructions: defaultInstructions.trim(),
        is_active: active,
        sections: sectionInputs,
      }
      return editing?.id
        ? request(
            api.PATCH('/topic-types/{topic_type_id}', {
              params: { path: { topic_type_id: editing.id }, ...mutationParams(editing.version) },
              body,
            }),
          )
        : request(api.POST('/topic-types', { params: mutationParams(), body }))
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['topic-types'] })
      clear()
      toast.success('Themenart gespeichert')
    },
    onError: (error) => toast.error(formatError(error)),
  })

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Themenarten</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Lege fest, welche Bestandteile ein Analyse-Agent für einen Arbeitsauftrag ausarbeitet.
          </p>
        </div>
        <Button onClick={beginCreate}>
          <Plus />
          Themenart anlegen
        </Button>
      </header>
      {typesQuery.isPending ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-52" />
          <Skeleton className="h-52" />
        </div>
      ) : typesQuery.isError ? (
        <Card>
          <CardContent className="p-6">
            <p role="alert" className="text-sm text-destructive">
              {formatError(typesQuery.error)}
            </p>
          </CardContent>
        </Card>
      ) : types.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="p-8 text-center">
            <h2 className="font-semibold">Noch keine Themenarten</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Erstelle Themenarten für wiederkehrende Arbeitsaufträge.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {types.map((type) => (
            <Card key={type.id} className="min-w-0">
              <CardHeader className="flex-row items-start justify-between gap-3 px-5 pb-3 pt-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold">{type.name}</h2>
                    <Badge variant="outline">{type.slug}</Badge>
                    {!type.is_active && <Badge variant="secondary">Inaktiv</Badge>}
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">{type.description || 'Keine Beschreibung'}</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => beginEdit(type)}>
                  <Settings2 />
                  Bearbeiten
                </Button>
              </CardHeader>
              <CardContent className="border-t px-5 py-4">
                <p className="text-xs text-muted-foreground">
                  {type.sections.length} Bestandteile
                  {type.sections.filter((section) => section.required).length
                    ? ` · ${type.sections.filter((section) => section.required).length} erforderlich`
                    : ''}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {type.sections.map((section) => (
                    <Badge key={section.key} variant="secondary">
                      {section.label}
                      {section.artifact_kinds.includes('image') && <ImagePlus className="ml-1 size-3" />}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={editorOpen}
        onOpenChange={(open) => {
          if (!open) clear()
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editing?.id ? 'Themenart bearbeiten' : 'Themenart anlegen'}</DialogTitle>
            <DialogDescription>
              Themenarten helfen dem Analyse-Agenten, die passende Ausarbeitung zu erstellen.
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              save.mutate()
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="type-name">Name</Label>
                <Input
                  id="type-name"
                  value={name}
                  maxLength={100}
                  onChange={(event) => {
                    setName(event.target.value)
                    if (!editing?.id) setSlug(slugify(event.target.value))
                  }}
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="type-slug">Kurzname</Label>
                <Input
                  id="type-slug"
                  value={slug}
                  maxLength={64}
                  onChange={(event) => setSlug(event.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">Bleibt stabil, auch wenn du den Namen änderst.</p>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="type-description">Beschreibung</Label>
              <Textarea
                id="type-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={2}
                maxLength={500}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="type-instructions">Grundauftrag für die Analyse</Label>
              <Textarea
                id="type-instructions"
                value={defaultInstructions}
                onChange={(event) => setDefaultInstructions(event.target.value)}
                rows={4}
                maxLength={8000}
                placeholder="Was soll bei jedem Thema dieser Themenart untersucht werden?"
              />
            </div>
            <section className="space-y-3 rounded-xl border p-3 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-medium">Bestandteile der Ausarbeitung</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Der Agent arbeitet diese Abschnitte aus. Bildnachweise können als Mockup oder Skizze angehängt
                    werden.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setSections((current) =>
                      current.length < 20
                        ? [...current, { ...emptySection(), position: current.length }]
                        : current,
                    )
                  }
                  disabled={sections.length >= 20}
                >
                  <Plus />
                  Abschnitt
                </Button>
              </div>
              {sortedSections.map((section, index) => (
                <div
                  key={`${section.key}-${index}`}
                  className="grid gap-3 rounded-lg bg-muted/30 p-3 sm:grid-cols-[minmax(8rem,0.8fr)_minmax(12rem,1.5fr)_auto]"
                >
                  <div className="grid gap-1.5">
                    <Label htmlFor={`type-section-label-${index}`}>Abschnitt</Label>
                    <Input
                      id={`type-section-label-${index}`}
                      value={section.label}
                      maxLength={100}
                      onChange={(event) =>
                        patchSection(index, { label: event.target.value, key: sectionKey(event.target.value) })
                      }
                      placeholder="z. B. Fachregeln"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor={`type-section-instructions-${index}`}>Arbeitsauftrag</Label>
                    <Textarea
                      id={`type-section-instructions-${index}`}
                      value={section.instructions ?? ''}
                      onChange={(event) => patchSection(index, { instructions: event.target.value })}
                      rows={2}
                      maxLength={2000}
                      placeholder="Was gehört in diesen Abschnitt?"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4 sm:flex-col sm:items-start sm:justify-center">
                    <label className="flex items-center gap-2 text-xs">
                      <Checkbox
                        checked={section.required}
                        onCheckedChange={(checked) => patchSection(index, { required: checked === true })}
                      />
                      Erforderlich
                    </label>
                    <label className="flex items-center gap-2 text-xs">
                      <Checkbox
                        checked={section.artifact_kinds?.includes('image') ?? false}
                        onCheckedChange={(checked) =>
                          patchSection(index, { artifact_kinds: checked ? ['image' as const] : [] })
                        }
                      />
                      Bild / Mockup
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs text-muted-foreground"
                      onClick={() =>
                        setSections((current) => current.filter((_, itemIndex) => itemIndex !== index))
                      }
                    >
                      <X />
                      Entfernen
                    </Button>
                  </div>
                </div>
              ))}
            </section>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={active} onCheckedChange={(checked) => setActive(checked === true)} />
              Für neue Themen verfügbar
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={clear}>
                Abbrechen
              </Button>
              <Button
                type="submit"
                disabled={
                  !name.trim() ||
                  !slug.trim() ||
                  !sections.some((section) => section.label.trim()) ||
                  save.isPending
                }
              >
                {save.isPending ? 'Speichert…' : editing?.id ? 'Änderungen speichern' : 'Themenart anlegen'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function slugify(value: string) {
  return value
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '')
}

function sectionKey(value: string) {
  const normalized = value
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return (
    `${/^[a-z]/.test(normalized) ? '' : 'section_'}${normalized}`.slice(0, 48).replace(/_+$/g, '') || 'section'
  )
}
