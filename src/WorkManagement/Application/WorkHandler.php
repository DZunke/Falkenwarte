<?php

declare(strict_types=1);

namespace App\WorkManagement\Application;

use App\Shared\Application\Actor;
use App\Shared\Application\OperationHandler;
use App\Shared\Application\Store;
use App\Shared\Domain\CustomFieldHistory;
use App\Shared\Domain\Problem;
use App\WorkManagement\Domain\TaskLinkPolicy;

final class WorkHandler implements OperationHandler
{
    public function __construct(private readonly Store $store, private readonly TaskLinkPolicy $linkPolicy)
    {
    }

    public function handles(string $op): bool
    {
        return in_array($op, ['tasks_links_list', 'tasks_link_collection_create', 'tasks_link_collection_update', 'tasks_link_collection_remove', 'tasks_link_register', 'tasks_link_update', 'tasks_link_remove', 'history_get', 'history_revision_get', 'history_restore'], true);
    }

    public function handle(string $op, array $p, array $body, Actor $actor): array
    {
        return match ($op) {
            'tasks_links_list' => $this->listLinkCollections($this->pathId($p, 'task_id'), $actor),
            'tasks_link_collection_create' => $this->createLinkCollection($this->pathId($p, 'task_id'), $body, $actor),
            'tasks_link_collection_update' => $this->updateLinkCollection($this->pathId($p, 'task_id'), $this->pathId($p, 'collection_id'), $body, $actor),
            'tasks_link_collection_remove' => $this->removeLinkCollection($this->pathId($p, 'task_id'), $this->pathId($p, 'collection_id'), $actor),
            'tasks_link_register' => $this->registerLink($this->pathId($p, 'task_id'), $this->pathId($p, 'collection_id'), $body, $actor),
            'tasks_link_update' => $this->updateLink($this->pathId($p, 'task_id'), $this->pathId($p, 'collection_id'), $this->pathId($p, 'link_id'), $body, $actor),
            'tasks_link_remove' => $this->removeLink($this->pathId($p, 'task_id'), $this->pathId($p, 'collection_id'), $this->pathId($p, 'link_id'), $actor),
            'history_get' => $this->listHistory($p, $actor),
            'history_revision_get' => $this->getRevision($this->pathId($p, 'revision_id'), $actor),
            'history_restore' => $this->restoreRevision($this->pathId($p, 'revision_id'), $body, $actor),
            default => throw new Problem(404, 'operation_not_found', 'Unbekannte Arbeitsmanagement-Operation.'),
        };
    }

    private function listLinkCollections(string $taskId, Actor $actor): array
    {
        $task = $this->task($taskId, $actor);

        return [
            'task_id' => $taskId,
            'task_version' => $task['version'],
            'items' => array_map(
                fn (array $collection): array => $this->presentCollection($collection, $task['version']),
                $this->collectionsForTask($taskId),
            ),
        ];
    }

    private function createLinkCollection(string $taskId, array $body, Actor $actor): array
    {
        $task = $this->task($taskId, $actor);
        if (count($task['link_collection_ids'] ?? []) >= 30) {
            throw new Problem(409, 'collection_limit', 'Eine Aufgabe kann höchstens 30 Link-Collections enthalten.');
        }
        $collection = $this->store->save('link_collections', [
            'project_id' => $task['project_id'], 'task_id' => $taskId,
            'name' => trim($body['name']), 'kind' => $body['kind'], 'links' => [],
        ], 'task.link_collection_created');
        $task['link_collection_ids'][] = $collection['id'];
        $task = $this->store->save('topics', $task, 'task.link_collection_added');
        $collection['task_version'] = $task['version'];
        $collection = $this->store->save('link_collections', $collection, 'task.link_collection_versioned');

        return $this->presentCollection($collection, $task['version']);
    }

    private function updateLinkCollection(string $taskId, string $collectionId, array $body, Actor $actor): array
    {
        $task = $this->task($taskId, $actor);
        $collection = $this->collection($taskId, $collectionId);
        $collection['name'] = trim($body['name']);
        $collection['kind'] = $body['kind'];
        $task = $this->store->save('topics', $task, 'task.link_collection_updated');
        $collection['task_version'] = $task['version'];
        $collection = $this->store->save('link_collections', $collection, 'task.link_collection_updated');

        return $this->presentCollection($collection, $task['version']);
    }

    private function removeLinkCollection(string $taskId, string $collectionId, Actor $actor): array
    {
        $task = $this->task($taskId, $actor);
        $collection = $this->collection($taskId, $collectionId);
        $task['link_collection_ids'] = array_values(array_filter($task['link_collection_ids'] ?? [], static fn (string $id): bool => $id !== $collectionId));
        $task = $this->store->save('topics', $task, 'task.link_collection_removed');
        $this->store->remove('link_collections', $collectionId, 'task.link_collection_removed');

        return $this->listLinkCollections($taskId, $actor);
    }

    private function registerLink(string $taskId, string $collectionId, array $body, Actor $actor): array
    {
        $task = $this->task($taskId, $actor);
        $collection = $this->collection($taskId, $collectionId);
        if (count($collection['links']) >= 200) {
            throw new Problem(409, 'link_limit', 'Eine Link-Collection kann höchstens 200 Referenzen enthalten.');
        }
        $link = $this->newLink($body, $actor);
        $collection['links'][] = $link;
        $task = $this->store->save('topics', $task, 'task.link_registered');
        $collection['task_version'] = $task['version'];
        $collection = $this->store->save('link_collections', $collection, 'work.link_registered');

        return $this->presentCollection($collection, $task['version']);
    }

    private function updateLink(string $taskId, string $collectionId, string $linkId, array $body, Actor $actor): array
    {
        $task = $this->task($taskId, $actor);
        $collection = $this->collection($taskId, $collectionId);
        $found = false;
        foreach ($collection['links'] as $index => $existing) {
            if ($existing['id'] !== $linkId) {
                continue;
            }
            $replacement = $this->newLink($body, $actor, $existing);
            $replacement['id'] = $linkId;
            $replacement['registered_by'] = $existing['registered_by'];
            $replacement['registered_at'] = $existing['registered_at'];
            $collection['links'][$index] = $replacement;
            $found = true;
            break;
        }
        if (!$found) {
            throw new Problem(404, 'resource_not_found', 'Link wurde in dieser Collection nicht gefunden.');
        }
        $task = $this->store->save('topics', $task, 'task.link_updated');
        $collection['task_version'] = $task['version'];
        $collection = $this->store->save('link_collections', $collection, 'work.link_updated');

        return $this->presentCollection($collection, $task['version']);
    }

    private function removeLink(string $taskId, string $collectionId, string $linkId, Actor $actor): array
    {
        $task = $this->task($taskId, $actor);
        $collection = $this->collection($taskId, $collectionId);
        $beforeCount = count($collection['links']);
        $collection['links'] = array_values(array_filter($collection['links'], static fn (array $link): bool => $link['id'] !== $linkId));
        if (count($collection['links']) === $beforeCount) {
            throw new Problem(404, 'resource_not_found', 'Link wurde in dieser Collection nicht gefunden.');
        }
        $task = $this->store->save('topics', $task, 'task.link_removed');
        $collection['task_version'] = $task['version'];
        $collection = $this->store->save('link_collections', $collection, 'work.link_removed');

        return $this->presentCollection($collection, $task['version']);
    }

    private function listHistory(array $p, Actor $actor): array
    {
        $projectId = isset($p['project_id']) ? (string) $p['project_id'] : null;
        if (null !== $projectId) {
            $actor->requireProject($projectId);
        }
        $revisions = $this->store->all('revisions', $projectId);
        if (isset($p['resource_type'])) {
            $revisions = array_values(array_filter($revisions, static fn (array $revision): bool => ($revision['resource']['resource_type'] ?? null) === $p['resource_type']));
        }
        if (isset($p['resource_id'])) {
            $revisions = array_values(array_filter($revisions, static fn (array $revision): bool => ($revision['resource']['id'] ?? null) === $p['resource_id']));
        }
        if (isset($p['action_id'])) {
            $revisions = array_values(array_filter($revisions, static fn (array $revision): bool => $revision['action_id'] === $p['action_id']));
        }
        $revisions = array_values(array_filter($revisions, static fn (array $revision): bool => null === $revision['project_id'] ? $actor->owner : $actor->canProject($revision['project_id'])
        ));
        usort($revisions, static fn (array $a, array $b): int => strcmp($b['recorded_at'], $a['recorded_at']));
        $revisions = array_map($this->presentRevision(...), $revisions);

        return $this->store->page($revisions, $p);
    }

    private function getRevision(string $id, Actor $actor): array
    {
        $revision = $this->store->find('revisions', $id);
        if (null === $revision) {
            throw new Problem(404, 'resource_not_found', 'Revision wurde nicht gefunden.');
        }
        if (null === $revision['project_id'] && !$actor->owner) {
            throw new Problem(404, 'resource_not_found', 'Revision wurde nicht gefunden.');
        }
        if (null !== $revision['project_id']) {
            $actor->requireProject($revision['project_id']);
        }

        return $this->presentRevision($revision);
    }

    private function restoreRevision(string $revisionId, array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $revision = $this->getRevision($revisionId, $actor);
        if (empty($revision['restorable']) || !isset($revision['_snapshot'])) {
            throw new Problem(409, 'revision_not_restorable', 'Diese Revision enthält keine wiederherstellbaren Fachfelder.');
        }
        $snapshot = $revision['_snapshot'];
        $type = $revision['resource']['resource_type'] ?? null;
        $resourceId = $revision['resource']['id'] ?? null;
        if (!is_string($resourceId) || !is_string($type)) {
            throw new Problem(409, 'revision_not_restorable', 'Die Zielressource der Revision ist unvollständig.');
        }
        if ('project' === $type) {
            $current = $this->store->get('projects', $resourceId);
            foreach (['name', 'description', 'icon_key', 'color'] as $field) {
                if (array_key_exists($field, $snapshot)) {
                    $current[$field] = $snapshot[$field];
                }
            }
            $restored = $this->store->save('projects', $current, 'project.history_restored');
            $this->recordRestoreReason('project', $restored['id'], $restored['id'], (string) $body['reason']);

            return $this->store->accepted([
                'resource_type' => 'project',
                'id' => $restored['id'],
                'version' => $restored['version'],
            ]);
        }
        throw new Problem(409, 'revision_not_restorable', 'Diese Ressourcenart unterstützt keine fachliche Wiederherstellung.');
    }

    private function recordRestoreReason(string $resourceType, string $resourceId, string $projectId, string $reason): void
    {
        $revisions = array_reverse($this->store->all('revisions', $projectId));
        foreach ($revisions as $revision) {
            if (($revision['resource']['resource_type'] ?? null) !== $resourceType
                || ($revision['resource']['id'] ?? null) !== $resourceId
                || ($revision['action_id'] ?? null) !== $this->store->actionId()
            ) {
                continue;
            }
            $this->store->save('history_restore_notes', [
                'id' => $revision['id'],
                'project_id' => $projectId,
                'revision_id' => $revision['id'],
                'reason' => trim($reason),
            ], 'history.restore_reason_recorded');

            return;
        }
        throw new Problem(500, 'history_revision_missing', 'Die Wiederherstellungsrevision konnte nicht zugeordnet werden.');
    }

    private function presentRevision(array $revision): array
    {
        if ('task' === ($revision['resource']['resource_type'] ?? null)) {
            $revision['custom_field_values'] ??= CustomFieldHistory::snapshot($revision['_snapshot']['custom_fields'] ?? []);
        }
        $note = $this->store->find('history_restore_notes', $revision['id']);
        if (null !== $note) {
            $revision['reason'] = $note['reason'];
        }

        return $revision;
    }

    private function newLink(array $input, Actor $actor, ?array $existing = null): array
    {
        $url = $this->linkPolicy->validateUrl((string) $input['url']);

        return [
            'id' => $existing['id'] ?? $this->store->id(),
            'title' => trim((string) $input['title']),
            'url' => $url,
            'kind' => $input['kind'],
            'relation' => $input['relation'],
            'registered_by' => $existing['registered_by'] ?? $this->actorRef($actor),
            'registered_at' => $existing['registered_at'] ?? $this->store->now(),
            'updated_at' => $this->store->now(),
            'provenance' => 'registered_reference',
        ];
    }

    private function collectionsForTask(string $taskId): array
    {
        $items = $this->store->all('link_collections');
        $items = array_values(array_filter($items, static fn (array $collection): bool => $collection['task_id'] === $taskId));
        usort($items, static fn (array $a, array $b): int => strcmp($a['created_at'], $b['created_at']));

        return $items;
    }

    private function presentCollection(array $collection, int $taskVersion): array
    {
        return [
            'id' => $collection['id'],
            'task_id' => $collection['task_id'],
            'task_version' => $taskVersion,
            'name' => $collection['name'],
            'kind' => $collection['kind'],
            'links' => $collection['links'],
        ];
    }

    private function collection(string $taskId, string $collectionId): array
    {
        $collection = $this->store->find('link_collections', $collectionId);
        if (null === $collection || $collection['task_id'] !== $taskId) {
            throw new Problem(404, 'resource_not_found', 'Link-Collection wurde nicht gefunden.');
        }

        return $collection;
    }

    private function task(string $id, Actor $actor): array
    {
        $task = $this->store->find('topics', $id);
        if (null === $task) {
            throw new Problem(404, 'resource_not_found', 'Aufgabe wurde nicht gefunden.');
        }
        if (null === $task['project_id']) {
            $actor->requireOwner();
        } else {
            $actor->requireProject($task['project_id']);
        }

        return $task;
    }

    private function actorRef(Actor $actor): array
    {
        return $actor->ref();
    }

    private function pathId(array $p, string $key): string
    {
        $value = $p[$key] ?? null;
        if (!is_string($value) || '' === $value) {
            throw new Problem(400, 'validation_failed', 'Pfad-ID fehlt.');
        }

        return $value;
    }
}
