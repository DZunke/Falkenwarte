import { useMemo, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, Circle, CircleDot, LockKeyhole } from 'lucide-react'
import type { components } from '@/generated/api'

type Node = components['schemas']['TopicPlanNode']

export function TaskTree({
  nodes,
  parent,
  onOpen,
  matches,
  expandMatches = false,
}: {
  nodes: Node[]
  parent: string | null
  onOpen: (id: string) => void
  matches?: string[]
  expandMatches?: boolean
}) {
  const [expansion, setExpansion] = useState<Record<string, boolean>>({})
  const children = useMemo(() => {
    const groups = new Map<string | null, Node[]>()
    for (const node of nodes) {
      const group = groups.get(node.parent_id) ?? []
      group.push(node)
      groups.set(node.parent_id, group)
    }
    return groups
  }, [nodes])
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const visible = new Set<string>()
  for (const match of matches ?? byId.keys()) {
    let id: string | null = match
    while (id && !visible.has(id)) {
      visible.add(id)
      id = byId.get(id)?.parent_id ?? null
    }
  }
  function rows(parentId: string | null, depth: number): React.ReactNode {
    return children
      .get(parentId)
      ?.filter((node) => visible.has(node.id))
      .map((node) => {
        const branches = children.get(node.id)?.some((child) => visible.has(child.id))
        const expanded = expandMatches || (expansion[node.id] ?? depth === 0)
        const Icon =
          node.progress === 'done'
            ? CheckCircle2
            : node.blocked_by.length
              ? LockKeyhole
              : node.progress === 'in_progress'
                ? CircleDot
                : Circle
        const status =
          node.progress === 'done'
            ? 'Erledigt'
            : node.blocked_by.length
              ? 'Blockiert'
              : node.progress === 'in_progress'
                ? 'In Arbeit'
                : 'Offen'
        return (
          <li key={node.id} className="min-w-0">
            <div className="flex min-w-0 items-center gap-1 rounded-md hover:bg-muted/50">
              {branches ? (
                <button
                  type="button"
                  className="grid size-8 shrink-0 place-items-center"
                  aria-label={node.title + (expanded ? ' einklappen' : ' ausklappen')}
                  aria-expanded={expanded}
                  onClick={() => setExpansion((current) => ({ ...current, [node.id]: !expanded }))}
                >
                  {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </button>
              ) : (
                <span className="w-8 shrink-0" />
              )}
              <button
                onClick={() => onOpen(node.id)}
                className="flex min-w-0 flex-1 items-center gap-2 py-2 pr-2 text-left"
              >
                <Icon
                  aria-label={status}
                  className={`size-4 shrink-0 ${node.progress === 'done' ? 'text-primary' : 'text-muted-foreground'}`}
                />
                <span className="min-w-0 flex-1 break-words text-sm">{node.title}</span>
                {node.has_children && (
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {node.done_count}/{node.leaf_count}
                  </span>
                )}
              </button>
            </div>
            {branches && expanded && (
              <ul className={depth < 5 ? 'ml-3 border-l pl-1 sm:ml-4' : ''}>{rows(node.id, depth + 1)}</ul>
            )}
          </li>
        )
      })
  }
  return (
    <ul aria-label="Aufgabenbaum" className="min-w-0">
      {rows(parent, 0)}
    </ul>
  )
}
