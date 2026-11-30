import type { components } from '@/generated/api'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, formatError, mutationParams, request } from '@/lib/api'
import { useTaskLinks } from '@/lib/queries'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import LinkNotesPanel from './plugins/LinkNotesPanel'

export default function TaskSources({ taskId, projectId }: { taskId: string; projectId: string | null }) {
  const links = useTaskLinks(taskId)
  const client = useQueryClient()
  const plugin = useQuery({
    queryKey: ['plugin', 'falkenwarte.link-notes'],
    queryFn: () =>
      request(api.GET('/plugins/{plugin_id}', { params: { path: { plugin_id: 'falkenwarte.link-notes' } } })),
  })
  const [kind, setKind] = useState<components['schemas']['TaskLinkKind']>('documentation')
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const save = useMutation({
    mutationFn: async () => {
      const path = { task_id: taskId }
      const list = await request(api.GET('/tasks/{task_id}/link-collections', { params: { path } }))
      const collection =
        list.items.find((c) => c.kind === 'source') ??
        (await request(
          api.POST('/tasks/{task_id}/link-collections', {
            params: { path, ...mutationParams(list.task_version) },
            body: { kind: 'source', name: 'Quellen' },
          }),
        ))
      return request(
        api.POST('/tasks/{task_id}/link-collections/{collection_id}/links', {
          params: {
            path: { ...path, collection_id: collection.id },
            ...mutationParams(collection.task_version),
          },
          body: { url, title, kind, relation: 'source' },
        }),
      )
    },
    onSuccess: async () => {
      setUrl('')
      setTitle('')
      await Promise.all([links.refetch(), client.invalidateQueries({ queryKey: ['topic', taskId] })])
    },
  })
  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-medium">Quellen</summary>
      <div className="mt-3 space-y-3">
        {links.isError && <p role="alert">{formatError(links.error)}</p>}
        {links.data?.items
          .flatMap((collection) => collection.links)
          .map((link) => (
            <a
              className="block break-words text-sm text-primary underline"
              key={link.id}
              href={link.url}
              target="_blank"
              rel="noreferrer"
            >
              {link.title}
            </a>
          ))}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <Input
            aria-label="Quellentitel"
            className="min-w-36 flex-1"
            placeholder="Titel"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Input
            aria-label="Quellenadresse"
            className="min-w-36 flex-1"
            type="url"
            placeholder="https://…"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <select
            className="rounded border bg-background px-2 text-sm"
            aria-label="Quellenart"
            value={kind}
            onChange={(event) => setKind(event.target.value as typeof kind)}
          >
            <option value="documentation">Dokumentation / Wiki</option>
            <option value="source_issue">Issue / Jira</option>
            <option value="pull_request">Pull Request</option>
            <option value="merge_request">Merge Request</option>
            <option value="other">Sonstiger Link</option>
          </select>
          <Button variant="outline" disabled={save.isPending}>
            Link hinzufügen
          </Button>
        </form>
        {save.isError && <p role="alert">{formatError(save.error)}</p>}
        {projectId &&
          plugin.data &&
          ['enabled', 'installed_disabled', 'disabled', 'draining'].includes(plugin.data.state) && (
            <LinkNotesPanel taskId={taskId} />
          )}
      </div>
    </details>
  )
}
