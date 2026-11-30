<?php

declare(strict_types=1);

namespace App\Portfolio\Application;

use App\Portfolio\Domain\ProjectSlug;
use App\Shared\Application\Actor;
use App\Shared\Application\OperationHandler;
use App\Shared\Application\Store;
use App\Shared\Domain\Problem;
use App\WorkManagement\Application\TopicReadPort;

final class PortfolioHandler implements OperationHandler
{
    public function __construct(
        private readonly Store $store,
        private readonly TopicReadPort $topics,
    ) {
    }

    public function handles(string $op): bool
    {
        return in_array($op, [
            'projects_list', 'projects_get', 'projects_create', 'projects_update', 'projects_archive',
        ], true);
    }

    /** @param array<string, mixed> $p @param array<string, mixed> $body @return array<string, mixed> */
    public function handle(string $op, array $p, array $body, Actor $actor): array
    {
        return match ($op) {
            'projects_list' => $this->listProjects($p, $actor),
            'projects_get' => $this->getProject($this->pathId($p, 'project_id'), $actor),
            'projects_create' => $this->createProject($body),
            'projects_update' => $this->updateProject($this->pathId($p, 'project_id'), $body, $actor),
            'projects_archive' => $this->archiveProject($this->pathId($p, 'project_id'), $body, $actor),
            default => throw new Problem(404, 'operation_not_found', 'Unbekannte Portfolio-Operation.'),
        };
    }

    /** @param array<string, mixed> $p @return array<string, mixed> */
    private function listProjects(array $p, Actor $actor): array
    {
        $projects = array_values(array_filter($this->store->all('projects'), static fn (array $project): bool => $actor->canProject($project['id'])));
        $query = mb_strtolower(trim((string) ($p['q'] ?? '')));
        if (isset($p['archived'])) {
            $archived = filter_var($p['archived'], FILTER_VALIDATE_BOOLEAN);
            $projects = array_values(array_filter($projects, static fn (array $project): bool => $project['archived'] === $archived));
        }
        if ('' !== $query) {
            $projects = array_values(array_filter($projects, static fn (array $project): bool => str_contains(mb_strtolower($project['name'].' '.$project['slug'].' '.$project['description']), $query)
            ));
        }

        $sort = $p['sort'] ?? 'name';
        usort($projects, static function (array $left, array $right) use ($sort): int {
            $field = in_array($sort, ['updated_at', 'created_at'], true) ? $sort : 'name';

            return strcasecmp((string) ($left[$field] ?? ''), (string) ($right[$field] ?? ''));
        });

        $projects = array_map(fn (array $project): array => $this->withCounts($project), $projects);

        return $this->store->page($projects, $p);
    }

    /** @return array<string, mixed> */
    private function getProject(string $id, Actor $actor): array
    {
        $actor->requireProject($id);

        return $this->withCounts($this->project($id));
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function createProject(array $body): array
    {
        $slug = ProjectSlug::fromString((string) ($body['slug'] ?? ''))->value;
        if (null !== $this->findBySlug($slug)) {
            throw new Problem(409, 'slug_conflict', 'Dieser Projektschlüssel ist bereits vergeben.');
        }

        $project = $this->store->save('projects', [
            'slug' => $slug,
            'name' => trim((string) $body['name']),
            'description' => (string) ($body['description'] ?? ''),
            'icon_key' => (string) $body['icon_key'],
            'color' => strtoupper((string) $body['color']),
            'archived' => false,
            'active_binding_id' => null,
        ], 'project.created');

        return $this->withCounts($project);
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function updateProject(string $id, array $body, Actor $actor): array
    {
        $actor->requireProject($id);
        $project = $this->project($id);
        $project = $this->apply($project, $body, ['name', 'description', 'icon_key', 'color']);
        if (isset($project['color'])) {
            $project['color'] = strtoupper((string) $project['color']);
        }

        return $this->withCounts($this->store->save('projects', $project, 'project.updated'));
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function archiveProject(string $id, array $body, Actor $actor): array
    {
        $actor->requireProject($id);
        $project = $this->project($id);
        $project['archived'] = (bool) $body['archived'];

        return $this->withCounts($this->store->save('projects', $project, $project['archived'] ? 'project.archived' : 'project.reactivated'));
    }

    /** @param array<string, mixed> $project @return array<string, mixed> */
    private function withCounts(array $project): array
    {
        $project['open_task_count'] = $this->topics->openCount($project['id']);
        $project['active_run_count'] = count(array_filter($this->store->all('runs', $project['id']), static fn (array $run): bool => in_array($run['state'] ?? '', ['queued', 'dispatching', 'running', 'waiting_input', 'auth_blocked', 'reconciling', 'cancel_requested'], true)));
        $project['allowed_actions'] = [];

        return $project;
    }

    /** @return array<string, mixed> */
    private function project(string $id): array
    {
        $project = $this->store->find('projects', $id);
        if (null === $project) {
            throw new Problem(404, 'resource_not_found', 'Projekt wurde nicht gefunden.');
        }

        return $project;
    }

    /** @return array<string, mixed>|null */
    private function findBySlug(string $slug): ?array
    {
        foreach ($this->store->all('projects') as $project) {
            if ($project['slug'] === $slug) {
                return $project;
            }
        }

        return null;
    }

    /** @param array<string, mixed> $record @param array<string, mixed> $fields @param list<string> $allowed @return array<string, mixed> */
    private function apply(array $record, array $fields, array $allowed): array
    {
        foreach ($allowed as $field) {
            if (array_key_exists($field, $fields)) {
                $record[$field] = $fields[$field];
            }
        }

        return $record;
    }

    /** @param array<string, mixed> $p */
    private function pathId(array $p, string $key): string
    {
        $value = $p[$key] ?? null;
        if (!is_string($value) || '' === $value) {
            throw new Problem(400, 'validation_failed', 'Pfad-ID fehlt.');
        }

        return $value;
    }
}
