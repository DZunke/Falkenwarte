<?php

declare(strict_types=1);

namespace App\WorkManagement\Application;

use App\AgentCatalog\Application\AgentCatalogReader;
use App\Shared\Application\Actor;
use App\Shared\Application\OperationHandler;
use App\Shared\Application\Store;
use App\Shared\Domain\Problem;
use App\WorkManagement\Domain\TaskTree;
use Symfony\Component\DependencyInjection\Attribute\AsAlias;

#[AsAlias(TopicReadPort::class)]
final class TopicHandler implements OperationHandler, TopicReadPort
{
    private const OPERATIONS = [
        'topics_list', 'topics_capture', 'topics_get', 'topics_update', 'topic_context_get',
        'topic_plan_add', 'topic_plan_update', 'topic_plan_approve', 'topic_feedback_add',
    ];

    public function __construct(
        private readonly Store $store,
        private readonly AgentCatalogReader $agentCatalog,
    ) {
    }

    public function handles(string $operation): bool
    {
        return in_array($operation, self::OPERATIONS, true);
    }

    /** @param array<string, mixed> $parameters
     * @param array<string, mixed> $body
     *
     * @return array<string, mixed>
     */
    public function handle(string $operation, array $parameters, array $body, Actor $actor): array
    {
        return match ($operation) {
            'topics_list' => $this->listTopics($parameters, $actor),
            'topics_capture' => $this->capture($body, $actor),
            'topics_get' => ['topic' => $this->present($this->topic($this->pathId($parameters, 'topic_id'), $actor))],
            'topic_context_get' => $this->context($this->topic($this->pathId($parameters, 'topic_id'), $actor)),
            'topics_update' => $this->updateTopic($this->pathId($parameters, 'topic_id'), $body, $actor),
            'topic_plan_add' => $this->addNode($this->pathId($parameters, 'topic_id'), $body, $actor),
            'topic_plan_update' => $this->updateNode($this->pathId($parameters, 'topic_id'), $this->pathId($parameters, 'node_id'), $body, $actor),
            'topic_plan_approve' => $this->approveNode($this->pathId($parameters, 'topic_id'), $body, $actor),
            'topic_feedback_add' => $this->addFeedback($this->pathId($parameters, 'topic_id'), $body, $actor),
            default => throw new Problem(404, 'operation_not_found', 'Unbekannte Themenoperation.'),
        };
    }

    /** @param array<string, mixed> $parameters
     * @return array<string, mixed>
     */
    private function listTopics(array $parameters, Actor $actor): array
    {
        $projectId = isset($parameters['project_id']) && is_string($parameters['project_id']) ? $parameters['project_id'] : null;
        $inboxOnly = in_array($projectId, ['inbox', 'none', 'unassigned'], true) || !empty($parameters['inbox']);
        if ($inboxOnly) {
            if (!$actor->owner) {
                return $this->store->page([], $parameters);
            }
            $projectId = null;
        } elseif (null !== $projectId) {
            $actor->requireProject($projectId);
        }

        $topics = $this->store->all('topics', $inboxOnly ? null : $projectId);
        $topics = array_values(array_filter($topics, static function (array $topic) use ($actor, $inboxOnly): bool {
            if ($inboxOnly) {
                return null === ($topic['project_id'] ?? null);
            }
            if (!$actor->owner && null === ($topic['project_id'] ?? null)) {
                return false;
            }

            return $actor->owner || $actor->canProject((string) ($topic['project_id'] ?? ''));
        }));

        $groups = [];
        foreach ($topics as $task) {
            $groups[$task['project_id'] ?? ''][] = $task;
        }
        $query = mb_strtolower(trim((string) ($parameters['q'] ?? '')));
        $state = $parameters['state'] ?? 'open';
        $type = $parameters['topic_type_id'] ?? null;
        $items = [];
        foreach ($groups as $records) {
            $tree = new TaskTree($records);
            $byId = array_column($records, null, 'id');
            foreach ($tree->children(null) as $rootId) {
                $branch = $tree->branch($rootId);
                $matches = [];
                foreach ($branch as $id) {
                    $task = $byId[$id];
                    $progress = $tree->node($id)['progress'];
                    if ('all' !== $state && ('done' === $state) !== ('done' === $progress)) {
                        continue;
                    }
                    if (null !== $type && ($task['topic_type_id'] ?? null) !== $type) {
                        continue;
                    }
                    $text = implode(' ', [$task['title'], $task['description'] ?? '', ...array_values($task['analysis'] ?? [])]);
                    if ('' !== $query && !str_contains(mb_strtolower($text), $query)) {
                        continue;
                    }
                    $matches[] = $id;
                }
                if ([] !== $matches) {
                    $items[] = $this->summary($byId[$rootId], $tree) + ['matched_ids' => $matches];
                }
            }
        }
        usort($items, static fn (array $a, array $b): int => [$b['updated_at'], $b['id']] <=> [$a['updated_at'], $a['id']]);
        $page = $this->store->page($items, $parameters);

        return $page;
    }

    /** @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function capture(array $body, Actor $actor): array
    {
        $projectId = isset($body['project_id']) && is_string($body['project_id']) ? $body['project_id'] : null;
        $this->requireCapture($actor, $projectId);
        $topic = $this->createTask($body, $projectId, null);

        return ['topic' => $this->present($topic, $actor->owner || (null !== $projectId && in_array('topics.read', $actor->capabilities, true)))];
    }

    private function createTask(array $body, ?string $projectId, ?string $parentId): array
    {
        $title = $this->requiredText($body, 'title', 300);
        $typeId = isset($body['topic_type_id']) && is_string($body['topic_type_id']) ? $body['topic_type_id'] : null;
        $type = null;
        if (null !== $typeId) {
            $type = $this->type($typeId, true);
        }
        $analysis = [];
        foreach ($this->sectionKeys(null === $type ? [] : ($type['sections'] ?? [])) as $key) {
            $analysis[$key] = '';
        }
        $description = $this->optionalText($body, 'description', 50000);
        $topic = [
            'project_id' => $projectId,
            'topic_type_id' => $typeId,
            'topic_type_snapshot' => null === $type ? null : $this->typeSnapshot($type),
            'title' => $title,
            'description' => $description,
            'work_order' => $description,
            'analysis_instructions' => $this->optionalText($body, 'analysis_instructions', 8000),
            'analysis' => $analysis,
            'state' => 'open',
            'agent_profile_id' => null,
            'parent_id' => $parentId, 'depends_on' => $body['depends_on'] ?? [], 'progress' => 'open',
            'position' => $body['position'] ?? 0, 'content_version' => 1,
            'feedback' => [],
        ];
        $topic['file_references'] = $this->files($body['file_references'] ?? []);
        $topic['references'] = $body['references'] ?? [];
        $topic['_review_brief'] = $this->brief($topic);
        $topic['id'] = $this->store->id();
        $tree = $this->tree($projectId, $topic);
        $tree->validate();
        $tree->validateProgress();
        $topic = $this->store->save('topics', $topic, 'topic.captured');
        $this->touchAncestors($this->tree($projectId)->ancestors($topic['id']));

        return $topic;
    }

    /** @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function updateTopic(string $id, array $body, Actor $actor): array
    {
        $topic = $this->topic($id, $actor);
        $reopening = $actor->owner && 'done' === ($topic['state'] ?? 'open') && 'open' === ($body['state'] ?? null);
        if (!$reopening) {
            $this->ensureOpen($topic);
        }
        $projectId = $topic['project_id'] ?? null;
        $this->requireWrite($actor, is_string($projectId) ? $projectId : null);
        $beforeContext = $this->contextFingerprint($topic);
        $previousBrief = $this->brief($topic);
        $topic['_review_brief'] ??= $previousBrief;
        if (array_key_exists('file_references', $body)) {
            $topic['file_references'] = $this->files($body['file_references']);
        }

        foreach (['title' => 300, 'description' => 50000, 'analysis_instructions' => 8000] as $field => $maximum) {
            if (array_key_exists($field, $body)) {
                $topic[$field] = 'title' === $field ? $this->requiredText($body, $field, $maximum) : $this->optionalText($body, $field, $maximum);
                if ('description' === $field) {
                    $topic['work_order'] = $topic['description'];
                }
            }
        }
        if (array_key_exists('analysis', $body)) {
            $topic['analysis'] = $this->updateAnalysis($topic, $body['analysis']);
        }
        if (array_key_exists('project_id', $body)) {
            $actor->requireOwner();
            $newProject = is_string($body['project_id']) && '' !== $body['project_id'] ? $body['project_id'] : null;
            if (null !== $newProject) {
                $actor->requireProject($newProject);
                $this->assertProjectActive($newProject);
            }
            if (null !== ($topic['agent_profile_id'] ?? null) && null === $newProject) {
                $topic['agent_profile_id'] = null;
            }
            if ($newProject !== $projectId) {
                $tree = $this->tree($projectId);
                $branch = $tree->branch($id);
                if (null !== ($topic['parent_id'] ?? null)) {
                    throw new Problem(409, 'task_project_relation', 'Löse die Aufgabe zuerst von ihrer übergeordneten Aufgabe.');
                }
                foreach ($branch as $memberId) {
                    $node = $tree->node($memberId);
                    if ([] !== array_diff([...$node['depends_on'], ...$node['blocks'], ...($node['references'] ?? []), ...($node['referenced_by'] ?? [])], $branch)) {
                        throw new Problem(409, 'task_project_relation', 'Löse zuerst die Verbindungen zu Aufgaben außerhalb dieses Zweigs.');
                    }
                }
                $members = array_fill_keys($branch, true);
                foreach (['link_collections' => 'task_id', 'topic_artifacts' => 'topic_id'] as $type => $key) {
                    foreach ($this->store->all($type, $projectId) as $attached) {
                        $target = $attached['node_id'] ?? $attached[$key];
                        if (isset($members[$attached[$key]]) !== isset($members[$target])) {
                            $attached[$key] = $target;
                        } elseif (!isset($members[$target])) {
                            continue;
                        }
                        $attached['project_id'] = isset($members[$target]) ? $newProject : $projectId;
                        $this->store->save($type, $attached, 'topic.attachment_project_changed');
                    }
                }
                foreach (array_slice($branch, 1) as $memberId) {
                    $member = $this->store->get('topics', $memberId);
                    unset($member['_reviews']);
                    $member['project_id'] = $newProject;
                    $member['agent_profile_id'] = null;
                    $this->invalidateContent($member);
                    $this->store->save('topics', $member, 'topic.project_changed');
                }
                unset($topic['_reviews']);
                $topic['agent_profile_id'] = null;
            }
            $topic['project_id'] = $newProject;
        }
        if (array_key_exists('topic_type_id', $body)) {
            $actor->requireOwner();
            $newTypeId = is_string($body['topic_type_id']) && '' !== $body['topic_type_id'] ? $body['topic_type_id'] : null;
            if ($newTypeId !== ($topic['topic_type_id'] ?? null)) {
                $type = null === $newTypeId ? null : $this->type($newTypeId, true);
                $nextKeys = $this->sectionKeys(null === $type ? [] : ($type['sections'] ?? []));
                $analysis = $topic['analysis'] ?? [];
                $lostKeys = [];
                foreach ($analysis as $key => $content) {
                    if (is_string($content) && '' !== trim($content) && !in_array($key, $nextKeys, true)) {
                        $lostKeys[] = (string) $key;
                    }
                }
                if ([] !== $lostKeys) {
                    throw new Problem(409, 'topic_type_change_would_lose_analysis', 'Der Typwechsel würde bereits erarbeitete Abschnitte entfernen. Übertrage diese Inhalte zuerst in einen Abschnitt des neuen Typs.', ['analysis_sections_at_risk' => $lostKeys]);
                }
                $topic['topic_type_id'] = $newTypeId;
                $topic['topic_type_snapshot'] = null === $type ? null : $this->typeSnapshot($type);
                $nextAnalysis = [];
                foreach ($nextKeys as $key) {
                    $nextAnalysis[$key] = $analysis[$key] ?? '';
                }
                $topic['analysis'] = $nextAnalysis;
            }
        }
        if (array_key_exists('agent_profile_id', $body)) {
            $actor->requireOwner();
            $profileId = is_string($body['agent_profile_id']) && '' !== $body['agent_profile_id'] ? $body['agent_profile_id'] : null;
            $this->assertAssignableProfile($profileId, $topic['project_id'] ?? null);
            $topic['agent_profile_id'] = $profileId;
        }
        if (array_key_exists('state', $body)) {
            $actor->requireOwner();
            if (!in_array($body['state'], ['open', 'done'], true)) {
                throw new Problem(422, 'validation_failed', 'Der Themenstatus muss offen oder erledigt sein.');
            }
            $this->setProgress($topic, 'done' === $body['state'] ? 'done' : 'open', $actor);
        }

        $this->tree($topic['project_id'], $topic)->validateProgress();
        if ($actor->owner) {
            $topic['_review_brief'] = array_replace($topic['_review_brief'], array_diff_assoc($this->brief($topic), $previousBrief));
        }
        $contentChanged = $beforeContext !== $this->contextFingerprint($topic);
        if ($contentChanged) {
            $this->invalidateContent($topic);
        }
        $topic = $this->store->save('topics', $topic, 'topic.updated');
        $this->touchAncestors($this->tree($topic['project_id'])->ancestors($id), $contentChanged);

        return ['topic' => $this->present($topic)];
    }

    /** @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function addNode(string $topicId, array $body, Actor $actor): array
    {
        $topic = $this->topic($topicId, $actor);
        $this->ensureOpen($topic);
        $this->requireWrite($actor, $topic['project_id'] ?? null);
        $parentId = $body['parent_id'] ?? $topicId;
        $tree = $this->tree($topic['project_id']);
        $this->assertInBranch($tree, $topicId, $parentId);
        $this->createTask($body, $topic['project_id'], $parentId);

        return ['topic' => $this->present($this->topic($topicId, $actor))];
    }

    private function updateNode(string $topicId, string $nodeId, array $body, Actor $actor): array
    {
        $context = $this->topic($topicId, $actor);
        $project = $context['project_id'];
        $this->requireWrite($actor, $project);
        $before = $this->tree($project);
        $this->assertInBranch($before, $topicId, $nodeId);
        $task = $this->topic($nodeId, $actor);
        $version = $task['content_version'] ?? 1;
        if ($body['expected_content_version'] !== $version) {
            throw new Problem(412, 'topic_node_version_conflict', 'Die Aufgabe wurde geändert. Lade sie erneut.', ['current_content_version' => $version]);
        }

        $task['_review_brief'] ??= $this->brief($task);
        $previous = $task;
        foreach (['title' => 300, 'description' => 50000] as $field => $max) {
            if (array_key_exists($field, $body)) {
                $task[$field] = 'title' === $field ? $this->requiredText($body, $field, $max) : $this->optionalText($body, $field, $max);
            }
        }
        foreach (['depends_on', 'parent_id', 'position'] as $field) {
            if (array_key_exists($field, $body)) {
                $task[$field] = $body[$field];
            }
        }
        $task['work_order'] = $task['description'];
        if ($actor->owner) {
            $task['_review_brief'] = array_replace($task['_review_brief'], array_diff_assoc($this->brief($task), $this->brief($previous)));
        }
        $contentChanged = $previous !== $task;
        if (array_key_exists('references', $body)) {
            $task['references'] = $body['references'];
        }
        $after = $this->tree($project, $task);
        $after->validate();
        if ($contentChanged) {
            $this->invalidateContent($task);
        }
        if (array_key_exists('progress', $body)) {
            $this->setProgress($task, $body['progress'], $actor);
        }
        $this->tree($project, $task)->validateProgress();
        $this->store->save('topics', $task, 'topic.plan_node_updated');
        $this->touchAncestors(array_unique([...$before->ancestors($nodeId), ...$after->ancestors($nodeId)]), $contentChanged);

        return ['topic' => $this->present($this->topic($topicId, $actor))];
    }

    private function setProgress(array &$task, string $progress, Actor $actor): void
    {
        $tree = $this->tree($task['project_id'], $task);
        $node = $tree->node($task['id']);
        if ($node['has_children']) {
            throw new Problem(409, 'task_progress_derived', 'Der Fortschritt ergibt sich aus den Unteraufgaben.');
        }
        if ('open' !== $progress && [] !== $node['blocked_by']) {
            throw new Problem(409, 'task_blocked', 'Schließe zuerst die offenen Voraussetzungen ab.', ['blocked_by' => $node['blocked_by']]);
        }
        if (!$actor->owner && !$node['is_approved']) {
            throw new Problem(409, 'topic_node_unapproved', 'Gib die Aufgabe zuerst frei.');
        }
        $task['progress'] = $progress;
        $task['state'] = 'done' === $progress ? 'done' : 'open';
        $task['completed_at'] = 'done' === $progress ? ($task['completed_at'] ?? $this->store->now()) : null;
    }

    private function approveNode(string $topicId, array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $topic = $this->topic($topicId, $actor);
        $tree = $this->tree($topic['project_id']);
        $id = $body['node_id'];
        $this->assertInBranch($tree, $topicId, $id);
        foreach ($tree->branch($id) as $member) {
            $task = $this->store->get('topics', $member);
            $task['approved_version'] = $task['content_version'] ?? 1;
            $task['approved_at'] = $this->store->now();
            $task['approved_by'] = $actor->ref();
            $task['needs_review'] = false;
            $this->store->save('topics', $task, 'topic.plan_approved');
        }
        $this->touchAncestors($tree->ancestors($id), false);

        return ['topic' => $this->present($this->topic($topicId, $actor))];
    }

    /** @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function addFeedback(string $topicId, array $body, Actor $actor): array
    {
        $topic = $this->topic($topicId, $actor);
        $this->ensureOpen($topic);
        $this->requireWrite($actor, $topic['project_id'] ?? null);
        $nodeId = $this->nullableId($body['node_id'] ?? null);
        if (null !== $nodeId) {
            $this->assertInBranch($this->tree($topic['project_id']), $topicId, $nodeId);
        }
        $agentProfileId = isset($body['agent_profile_id']) && is_string($body['agent_profile_id']) && '' !== $body['agent_profile_id'] ? $body['agent_profile_id'] : null;
        $this->assertAssignableProfile($agentProfileId, $topic['project_id'] ?? null);
        $targetId = $nodeId ?? $topicId;
        $target = $targetId === $topicId ? $topic : $this->topic($targetId, $actor);
        $this->ensureOpen($target);
        $feedback = $target['feedback'] ?? [];
        if (count($feedback) >= 500) {
            throw new Problem(409, 'topic_feedback_limit', 'Zu dieser Aufgabe können höchstens 500 Rückmeldungen gespeichert werden.');
        }
        $round = 1;
        foreach ($feedback as $entry) {
            if (($entry['node_id'] ?? null) === $nodeId) {
                $round = max($round, ((int) $entry['round']) + 1);
            }
        }
        $feedback[] = [
            '_origin' => $topicId,
            'id' => $this->store->id(),
            'node_id' => $nodeId,
            'body' => $this->requiredText($body, 'body', 30000),
            'kind' => $body['kind'] ?? 'comment',
            'agent_profile_id' => $agentProfileId,
            'actor' => $actor->ref(),
            'round' => $round,
            'created_at' => $this->store->now(),
        ];
        $target['feedback'] = $feedback;
        $target = $this->store->save('topics', $target, 'topic.feedback_added');
        $topic = $targetId === $topicId ? $target : $this->store->save('topics', $topic, 'topic.feedback_added');

        return ['topic' => $this->present($topic)];
    }

    /** @return array<string, mixed> */
    public function getForRun(string $topicId, Actor $actor): array
    {
        $topic = $this->topic($topicId, $actor);
        $this->ensureOpen($topic);
        if (is_string($topic['project_id'] ?? null)) {
            $this->assertProjectActive($topic['project_id']);
        }

        return $this->present($topic, false);
    }

    /** @param array<string, mixed> $topic
     * @return array<string, mixed>|null
     */
    public function assertRunnableNode(array $topic, ?string $nodeId): ?array
    {
        if (null === $nodeId) {
            return null;
        }
        $tree = $this->tree($topic['project_id']);
        $this->assertInBranch($tree, $topic['id'], $nodeId);
        $node = $tree->node($nodeId);
        if (!$node['is_approved']) {
            throw new Problem(409, 'topic_node_unapproved', 'Gib die Aufgabe zuerst frei.');
        }
        if ('done' === $node['progress']) {
            throw new Problem(409, 'task_completed', 'Diese Aufgabe ist bereits erledigt.');
        }
        $scope = $tree->branch($nodeId);
        foreach ($scope as $member) {
            $part = $tree->node($member);
            $external = array_values(array_diff($part['blocked_by'], $scope));
            if ('done' !== $part['progress'] && [] !== $external) {
                throw new Problem(409, 'task_blocked', 'Eine Voraussetzung außerhalb des Auftrags ist noch offen.', ['blocked_by' => $external]);
            }
        }

        return $node;
    }

    /** @return array<string, mixed> */
    private function topic(string $id, Actor $actor): array
    {
        $topic = $this->store->find('topics', $id);
        if (null === $topic) {
            throw new Problem(404, 'resource_not_found', 'Die Aufgabe wurde nicht gefunden.');
        }
        if (!$actor->owner && null === ($topic['project_id'] ?? null)) {
            throw new Problem(404, 'resource_not_found', 'Die Aufgabe wurde nicht gefunden.');
        }
        if (isset($topic['project_id'])) {
            $actor->requireProject($topic['project_id']);
        }

        return $topic;
    }

    /** @param array<string, mixed> $topic
     * @return array<string, mixed>
     */
    private function present(array $topic, bool $includeActivity = true): array
    {
        $tree = $this->tree($topic['project_id']);
        $topic = array_replace($topic, $this->summary($topic, $tree));
        $topic['relations'] = [];
        if ($includeActivity) {
            foreach ($tree->ids() as $id) {
                $node = $tree->node($id);
                $topic['relations'][] = ['id' => $id, 'title' => $node['title'], 'parent_id' => $node['parent_id']];
            }
        }
        $topic['feedback'] = $tree->feedback($topic['id']);
        $topic['file_references'] ??= [];
        $topic['artifacts'] = [];
        if ($includeActivity) {
            foreach ($this->store->all('topic_artifacts', $topic['project_id']) as $artifact) {
                if ($artifact['project_id'] === $topic['project_id'] && ($artifact['topic_id'] === $topic['id'] || ($artifact['node_id'] ?? null) === $topic['id'])) {
                    $topic['artifacts'][] = array_intersect_key($artifact, array_flip(['id', 'topic_id', 'node_id', 'kind', 'caption', 'mime_type', 'byte_length', 'sha256', 'uploaded_by', 'created_at', 'review']));
                }
            }
        }
        $topic['runs'] = $includeActivity ? $this->topicRuns($topic) : [];
        $topic['description'] = (string) ($topic['description'] ?? $topic['work_order'] ?? '');
        $topic['work_order'] = $topic['description'];
        $topic['analysis'] ??= [];
        $topic['analysis_instructions'] ??= '';
        $topic['agent_profile_id'] ??= null;
        $topic['topic_type_snapshot'] ??= null;

        return array_intersect_key($topic, array_flip([
            'id', 'version', 'created_at', 'updated_at', 'project_id', 'topic_type_id', 'topic_type_snapshot',
            'title', 'description', 'work_order', 'state', 'agent_profile_id', 'analysis_instructions', 'analysis',
            'plan', 'feedback', 'artifacts', 'runs', 'relations', 'file_references',
        ]));
    }

    /** @param array<string, mixed> $topic
     * @return array<string, mixed>
     */
    private function summary(array $topic, TaskTree $tree): array
    {
        $self = $tree->node($topic['id']);
        $view = array_intersect_key($topic, array_flip(['id', 'version', 'created_at', 'updated_at', 'project_id', 'topic_type_id', 'title', 'description', 'agent_profile_id']));
        $view['state'] = 'done' === $self['progress'] ? 'done' : 'open';
        $view['work_order'] = $view['description'];
        $view['open_count'] = $self['leaf_count'] - $self['done_count'];
        $view['plan'] = [
            'version' => $topic['version'], 'self' => $self,
            'nodes' => array_map($tree->node(...), array_slice($tree->branch($topic['id']), 1)),
        ];

        return $view;
    }

    public function openCount(?string $projectId): int
    {
        $tree = $this->tree($projectId);
        $count = 0;
        foreach ($tree->children(null) as $root) {
            $node = $tree->node($root);
            $count += $node['leaf_count'] - $node['done_count'];
        }

        return $count;
    }

    private function tree(?string $project, ?array $replacement = null): TaskTree
    {
        $records = array_filter($this->store->all('topics', $project), static fn (array $row): bool => $row['project_id'] === $project);
        $byId = array_column($records, null, 'id');
        if (null !== $replacement) {
            $byId[$replacement['id']] = $replacement;
        }

        return new TaskTree($byId);
    }

    private function assertInBranch(TaskTree $tree, string $root, string $node): void
    {
        if (!in_array($node, $tree->branch($root), true)) {
            throw new Problem(404, 'resource_not_found', 'Diese Aufgabe gehört nicht zum gewählten Zweig.');
        }
    }

    private function invalidateContent(array &$task): void
    {
        $task['content_version'] = ($task['content_version'] ?? 1) + 1;
        $task['approved_version'] = $task['approved_at'] = $task['approved_by'] = null;
        $task['needs_review'] = [] !== $this->tree($task['project_id'])->children($task['id']);
    }

    private function touchAncestors(array $ids, bool $invalidate = true): void
    {
        foreach ($ids as $id) {
            $parent = $this->store->get('topics', $id);
            if ($invalidate) {
                $parent['approved_version'] = $parent['approved_at'] = $parent['approved_by'] = null;
            }
            $this->store->save('topics', $parent, 'topic.branch_updated');
        }
    }

    /** @return list<array<string, mixed>> */
    private function topicRuns(array $topic): array
    {
        $projectId = $topic['project_id'] ?? null;
        if (!is_string($projectId) || '' === $projectId) {
            return [];
        }
        $runs = array_values(array_filter($this->store->all('runs', $projectId), static fn (array $run): bool => ($run['topic_id'] ?? null) === $topic['id']));
        usort($runs, static fn (array $left, array $right): int => ($right['created_at'] ?? '') <=> ($left['created_at'] ?? ''));
        $runs = array_slice($runs, 0, 100);
        $presented = [];
        foreach ($runs as $run) {
            $reports = [];
            foreach (array_reverse($run['report_ids'] ?? []) as $reportId) {
                $report = $this->store->find('run_reports', (string) $reportId);
                if (null !== $report) {
                    $reports[] = [
                        'id' => $report['id'],
                        'summary' => $report['summary'],
                        'created_at' => $report['received_at'],
                    ];
                }
            }
            $presented[] = [
                'id' => $run['id'],
                'state' => $run['state'],
                'topic_scope' => $run['topic_scope'] ?? ['kind' => 'topic', 'node_id' => null],
                'subject_revision' => $run['subject_revision'] ?? null,
                'agent_profile_id' => $run['snapshot']['agent_profile_id'] ?? null,
                'subject_instruction' => $run['snapshot']['instruction'] ?? null,
                'result_reports' => $reports,
                'created_at' => $run['created_at'],
                'updated_at' => $run['updated_at'],
            ];
        }

        return $presented;
    }

    /** @return array<string, mixed> */
    private function type(string $id, bool $active): array
    {
        $type = $this->store->find('topic_types', $id);
        if (null === $type || ($active && false === ($type['is_active'] ?? true))) {
            throw new Problem(422, 'validation_failed', 'Der ausgewählte Themen-Typ ist nicht verfügbar.');
        }

        return $type;
    }

    /** @param array<string, mixed> $type
     * @return array<string, mixed>
     */
    private function typeSnapshot(array $type): array
    {
        return array_intersect_key($type, array_flip([
            'id', 'version', 'slug', 'name', 'description', 'sections', 'default_instructions', 'is_active', 'created_at', 'updated_at',
        ]));
    }

    private function assertAssignableProfile(?string $profileId, mixed $projectId): void
    {
        if (null === $profileId) {
            return;
        }
        if (!is_string($projectId) || '' === $projectId) {
            throw new Problem(422, 'validation_failed', 'Eine Agentrolle kann erst zugeordnet werden, wenn das Thema einem Projekt gehört.');
        }
        $profile = $this->agentCatalog->profile($profileId);
        if (!$this->agentCatalog->profileAllowsProject($profile, $projectId)) {
            throw new Problem(422, 'validation_failed', 'Die Agentrolle ist für dieses Projekt nicht zugelassen.');
        }
    }

    /** @param list<array<string, mixed>> $sections
     * @return list<string>
     */
    private function sectionKeys(array $sections): array
    {
        $keys = array_values(array_filter(array_map(static fn (array $section): mixed => $section['key'] ?? null, $sections), 'is_string'));

        return [] === $keys ? ['general'] : $keys;
    }

    /** @param array<string, mixed> $topic
     * @return array<string, string>
     */
    private function updateAnalysis(array $topic, mixed $input): array
    {
        if (!is_array($input) || array_is_list($input)) {
            throw new Problem(422, 'validation_failed', 'Die Ausarbeitung muss als Objekt mit Abschnittsschlüsseln gesendet werden.');
        }
        $sections = $topic['topic_type_snapshot']['sections'] ?? [];
        $keys = $this->sectionKeys(is_array($sections) ? $sections : []);
        $analysis = $topic['analysis'] ?? array_fill_keys($keys, '');
        foreach ($input as $key => $content) {
            if (!is_string($key) || !in_array($key, $keys, true)) {
                throw new Problem(422, 'validation_failed', 'Die Ausarbeitung enthält einen Abschnitt, der nicht zur Themenart gehört.');
            }
            if (!is_string($content) || mb_strlen($content) > 30000) {
                throw new Problem(422, 'validation_failed', 'Ein Ausarbeitungsabschnitt muss Text mit höchstens 30.000 Zeichen enthalten.');
            }
            $analysis[$key] = trim($content);
        }

        return $analysis;
    }

    private function requireCapture(Actor $actor, ?string $projectId): void
    {
        if ($actor->owner) {
            if (null !== $projectId) {
                $this->assertProjectActive($projectId);
            }

            return;
        }
        if (!in_array('topics.capture', $actor->capabilities, true)) {
            throw new Problem(403, 'forbidden', 'Dem Token fehlt die Berechtigung, Aufgaben zu erfassen.');
        }
        if (null !== $projectId) {
            $actor->requireProject($projectId);
            $this->assertProjectActive($projectId);
        }
    }

    private function assertProjectActive(string $projectId): void
    {
        $project = $this->store->find('projects', $projectId);
        if (null === $project) {
            throw new Problem(404, 'resource_not_found', 'Das Projekt wurde nicht gefunden.');
        }
        if (!empty($project['archived'])) {
            throw new Problem(409, 'project_archived', 'Aufgaben können keinem archivierten Projekt zugeordnet werden.');
        }
    }

    private function requireWrite(Actor $actor, ?string $projectId): void
    {
        if ($actor->owner) {
            return;
        }
        if (null === $projectId) {
            throw new Problem(404, 'resource_not_found', 'Die Aufgabe wurde nicht gefunden.');
        }
        $actor->requireProject($projectId);
        if (!in_array('topics.write', $actor->capabilities, true)) {
            throw new Problem(403, 'forbidden', 'Dem Token fehlt die erforderliche Berechtigung.');
        }
    }

    /** @param array<string, mixed> $topic */
    public function ensureOpen(array $topic): void
    {
        if ('done' === $this->tree($topic['project_id'])->node($topic['id'])['progress']) {
            throw new Problem(409, 'topic_closed', 'Diese Aufgabe ist erledigt. Ein Eigentümer muss es zuerst wieder öffnen.');
        }
    }

    private function brief(array $task): array
    {
        return array_intersect_key($task, array_flip(['title', 'description', 'analysis_instructions']));
    }

    /** Project-relative file references are plain text. Falkenwarte never opens the path. */
    private function files(array $references): array
    {
        foreach ($references as $path) {
            if ('' === trim($path) || $path !== trim($path) || preg_match('~(?:^[a-z][a-z0-9+.-]*:|^[/\~]|\\\\|(?:^|/)\.\.(?:/|$)|[\x00-\x1f\x7f])~i', $path)) {
                throw new Problem(422, 'invalid_file_reference', 'Gib einen relativen Projektpfad an, zum Beispiel src/Import.php#L12.');
            }
        }

        return $references;
    }

    public function reviewPlan(array $task): array
    {
        $tree = $this->tree($task['project_id']);
        $nodes = [];
        foreach ($tree->branch($task['id']) as $id) {
            $nodes[$id] = $tree->reviewNode($id);
            foreach ($tree->feedback($id) as $comment) {
                if (($comment['node_id'] ?? $id) === $id) {
                    $nodes[$id]['comments'][] = ['kind' => $comment['kind'], 'body' => $comment['body']];
                }
            }
        }
        foreach ($this->store->all('link_collections', $task['project_id']) as $collection) {
            if (isset($nodes[$collection['task_id']])) {
                foreach ($collection['links'] as $link) {
                    $nodes[$collection['task_id']]['sources'][] = ['title' => $link['title'], 'url' => $link['url']];
                }
            }
        }
        foreach ($this->store->all('topic_artifacts', $task['project_id']) as $artifact) {
            $id = $artifact['node_id'] ?? $artifact['topic_id'];
            if (isset($nodes[$id])) {
                $nodes[$id]['images'][] = ['caption' => $artifact['caption'], 'sha256' => $artifact['sha256']];
            }
        }

        return array_values($nodes);
    }

    private function context(array $task): array
    {
        $tree = $this->tree($task['project_id']);
        $ancestors = array_reverse($tree->ancestors($task['id']));
        $root = $ancestors[0] ?? $task['id'];
        $ids = $tree->branch($root);
        $nodes = array_map($tree->node(...), $ids);
        $related = [];
        foreach ($nodes as $node) {
            foreach ([...$node['depends_on'], ...$node['blocked_by'], ...$node['blocks'], ...($node['references'] ?? []), ...($node['referenced_by'] ?? [])] as $id) {
                $related[$id] = true;
            }
        }

        $outside = array_values(array_diff(array_keys($related), $ids));

        return [
            'focus_id' => $task['id'],
            'root_id' => $root,
            'ancestors' => $ancestors,
            'nodes' => $nodes,
            'related' => array_map($tree->node(...), $outside),
        ];
    }

    private function contextFingerprint(array $topic): string
    {
        return hash('sha256', json_encode([
            $topic['title'] ?? '', $topic['description'] ?? '', $topic['analysis_instructions'] ?? '',
            $topic['topic_type_id'] ?? null, $topic['project_id'] ?? null,
        ], JSON_THROW_ON_ERROR));
    }

    /** @param array<string, mixed> $body */
    private function requiredText(array $body, string $field, int $maximum): string
    {
        $value = trim((string) ($body[$field] ?? ''));
        if ('' === $value || mb_strlen($value) > $maximum) {
            throw new Problem(422, 'validation_failed', 'Das Feld '.$field.' darf nicht leer sein und höchstens '.$maximum.' Zeichen enthalten.');
        }

        return $value;
    }

    /** @param array<string, mixed> $body */
    private function optionalText(array $body, string $field, int $maximum): string
    {
        $value = trim((string) ($body[$field] ?? ''));
        if (mb_strlen($value) > $maximum) {
            throw new Problem(422, 'validation_failed', 'Das Feld '.$field.' darf höchstens '.$maximum.' Zeichen enthalten.');
        }

        return $value;
    }

    private function nullableId(mixed $value): ?string
    {
        if (null === $value || '' === $value) {
            return null;
        }
        if (!is_string($value)) {
            throw new Problem(422, 'validation_failed', 'Die Planeintrags-ID ist ungültig.');
        }

        return $value;
    }

    /** @param array<string, mixed> $parameters */
    private function pathId(array $parameters, string $key): string
    {
        if (!isset($parameters[$key]) || !is_string($parameters[$key]) || '' === $parameters[$key]) {
            throw new Problem(400, 'validation_failed', 'Pfad-ID fehlt.');
        }

        return $parameters[$key];
    }
}
