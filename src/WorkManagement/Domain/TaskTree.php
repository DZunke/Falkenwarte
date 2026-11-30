<?php

declare(strict_types=1);

namespace App\WorkManagement\Domain;

use App\Shared\Domain\Problem;

/** A forest of tasks in one project (or the owner's inbox). */
final class TaskTree
{
    private array $tasks = [];

    private array $children = [];

    private array $dependents = [];

    private array $summaries = [];

    private array $comments = [];

    private array $referencedBy = [];

    public function __construct(array $tasks)
    {
        foreach ($tasks as $task) {
            $id = $task['id'];
            $this->tasks[$id] = $task;
            foreach ($task['feedback'] ?? [] as $comment) {
                $origin = $comment['_origin'] ?? $id;
                $target = $comment['node_id'] ?? $id;
                unset($comment['_origin']);
                $comment += ['kind' => 'comment'];
                $this->comments[$target][$comment['id']] = $comment;
                $this->comments[$origin][$comment['id']] = $comment;
            }
            $this->children[$task['parent_id'] ?? ''][] = $id;
            foreach ($task['references'] ?? [] as $reference) {
                $this->referencedBy[$reference][] = $id;
            }
            foreach ($task['depends_on'] ?? [] as $prerequisite) {
                $this->dependents[$prerequisite][] = $id;
            }
        }
        foreach ($this->children as &$group) {
            usort($group, fn (string $a, string $b): int => [$this->tasks[$a]['position'] ?? 0, $a] <=> [$this->tasks[$b]['position'] ?? 0, $b]);
        }
        unset($group);
    }

    public function ids(): array
    {
        return array_keys($this->tasks);
    }

    public function children(?string $parent): array
    {
        return $this->children[$parent ?? ''] ?? [];
    }

    public function ancestors(string $id): array
    {
        $ancestors = [];
        while (null !== ($id = $this->tasks[$id]['parent_id'] ?? null)) {
            $ancestors[] = $id;
        }

        return $ancestors;
    }

    /** Preorder keeps the children in their stored sibling order. */
    public function branch(string $id): array
    {
        $result = [];
        $pending = [$id];
        while ([] !== $pending) {
            $current = array_pop($pending);
            $result[] = $current;
            foreach (array_reverse($this->children($current)) as $child) {
                $pending[] = $child;
            }
        }

        return $result;
    }

    /** Validate both structural and scheduling edges, including inherited prerequisites. */
    public function validate(): void
    {
        $waits = [];
        foreach ($this->tasks as $id => $task) {
            foreach ($task['references'] ?? [] as $reference) {
                $this->requireNode($reference);
                if ($reference === $id) {
                    throw new Problem(422, 'task_self_reference', 'Wähle eine andere Aufgabe für den Verweis.');
                }
            }
            $begin = 'start:'.$id;
            $waits[$id][] = $begin;
            if (null !== ($parent = $task['parent_id'] ?? null)) {
                $this->requireNode($parent);
                $waits[$begin][] = 'start:'.$parent;
                $waits[$parent][] = $id;
            }
            foreach ($task['depends_on'] ?? [] as $dependency) {
                $this->requireNode($dependency);
                $waits[$begin][] = $dependency;
            }
        }
        $state = [];
        foreach (array_keys($waits) as $event) {
            $this->checkEvent($event, $waits, $state);
        }
    }

    /** Started leaves must retain the prerequisites that made their start possible. */
    public function validateProgress(): void
    {
        foreach ($this->tasks as $id => $task) {
            if ([] !== $this->children($id) || 'open' === ($task['progress'] ?? 'open')) {
                continue;
            }
            $blocked = $this->blockedBy($id);
            if ([] !== $blocked) {
                throw new Problem(409, 'task_dependency_in_use', 'Öffne zuerst die abhängige Aufgabe wieder.', ['task_id' => $id, 'blocked_by' => $blocked]);
            }
        }
    }

    private function requireNode(string $id): void
    {
        if (!isset($this->tasks[$id])) {
            throw new Problem(422, 'task_relation_unavailable', 'Wähle eine Aufgabe aus demselben Projekt oder Eingang.');
        }
    }

    private function checkEvent(string $event, array &$waits, array &$state): void
    {
        if (2 === ($state[$event] ?? 0)) {
            return;
        }
        if (1 === ($state[$event] ?? 0)) {
            throw new Problem(409, 'task_cycle', 'Diese Verbindung erzeugt einen Kreis im Aufgabenplan.');
        }
        $state[$event] = 1;
        foreach ($waits[$event] ?? [] as $prior) {
            $this->checkEvent($prior, $waits, $state);
        }
        $state[$event] = 2;
    }

    /** Returns derived progress and approval, counting each leaf exactly once. */
    private function summary(string $id): array
    {
        if (isset($this->summaries[$id])) {
            return $this->summaries[$id];
        }
        $task = $this->tasks[$id];
        $children = $this->children($id);
        $progress = $task['progress'] ?? ('done' === ($task['state'] ?? '') ? 'done' : 'open');
        $approved = ($task['approved_version'] ?? null) === ($task['content_version'] ?? 1);
        $total = 1;
        $done = (int) ('done' === $progress);
        $completed = $task['completed_at'] ?? null;
        if ([] !== $children) {
            $total = $done = 0;
            $active = false;
            $approved = !($task['needs_review'] ?? false);
            $completed = null;
            foreach ($children as $childId) {
                $child = $this->summary($childId);
                $total += $child['total'];
                $done += $child['done'];
                $active = $active || 'open' !== $child['progress'];
                $approved = $approved && $child['approved'];
                $completed = max($completed, $child['completed']);
            }
            $progress = $total === $done ? 'done' : ($active ? 'in_progress' : 'open');
        }

        return $this->summaries[$id] = ['total' => $total, 'done' => $done, 'progress' => $progress, 'approved' => $approved, 'completed' => 'done' === $progress ? $completed : null];
    }

    private function blockedBy(string $id): array
    {
        $waiting = [];
        foreach ([$id, ...$this->ancestors($id)] as $part) {
            foreach ($this->tasks[$part]['depends_on'] ?? [] as $dependency) {
                if ('done' !== $this->summary($dependency)['progress']) {
                    $waiting[$dependency] = true;
                }
            }
        }

        return array_keys($waiting);
    }

    public function feedback(string $id): array
    {
        $items = array_values($this->comments[$id] ?? []);
        usort($items, static fn (array $a, array $b): int => [$a['created_at'], $a['id']] <=> [$b['created_at'], $b['id']]);

        return $items;
    }

    public function reviewNode(string $id): array
    {
        return array_intersect_key($this->tasks[$id], array_flip(['id', 'parent_id', 'title', 'description', 'depends_on', 'references', 'file_references', 'analysis']));
    }

    public function node(string $id): array
    {
        $this->requireNode($id);
        $task = $this->tasks[$id];
        $summary = $this->summary($id);

        return [
            ...(!empty($task['references']) ? ['references' => $task['references']] : []),
            ...(!empty($this->referencedBy[$id]) ? ['referenced_by' => $this->referencedBy[$id]] : []),
            'id' => $id, 'kind' => 'task', 'parent_id' => $task['parent_id'] ?? null,
            'title' => $task['title'], 'description' => $task['description'] ?? '',
            'position' => $task['position'] ?? 0, 'progress' => $summary['progress'],
            'content_version' => $task['content_version'] ?? 1, 'approved_version' => $task['approved_version'] ?? null,
            'approved_at' => $task['approved_at'] ?? null, 'approved_by' => $task['approved_by'] ?? null,
            'is_approved' => $summary['approved'], 'completed_at' => $summary['completed'],
            'depends_on' => $task['depends_on'] ?? [], 'blocks' => $this->dependents[$id] ?? [],
            'blocked_by' => $this->blockedBy($id), 'has_children' => [] !== $this->children($id),
            'leaf_count' => $summary['total'], 'done_count' => $summary['done'],
            'created_at' => $task['created_at'], 'updated_at' => $task['updated_at'],
        ];
    }
}
