<?php

declare(strict_types=1);

namespace App\WorkManagement\Application;

use App\AgentCatalog\Application\AgentCatalogReader;
use App\Shared\Application\Actor;
use App\Shared\Application\OperationHandler;
use App\Shared\Application\Store;
use App\Shared\Domain\Problem;
use Symfony\Component\DependencyInjection\Attribute\AsAlias;

#[AsAlias(TopicReadPort::class)]
final class TopicHandler implements OperationHandler, TopicReadPort
{
    private const OPERATIONS = [
        'topics_list', 'topics_capture', 'topics_get', 'topics_update',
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

        $state = $parameters['state'] ?? 'open';
        if ('all' !== $state) {
            $state = in_array($state, ['open', 'done'], true) ? $state : 'open';
            $topics = array_values(array_filter($topics, static fn (array $topic): bool => ($topic['state'] ?? 'open') === $state));
        }
        if (isset($parameters['topic_type_id']) && is_string($parameters['topic_type_id'])) {
            $topics = array_values(array_filter($topics, static fn (array $topic): bool => ($topic['topic_type_id'] ?? null) === $parameters['topic_type_id']));
        }
        $query = mb_strtolower(trim((string) ($parameters['q'] ?? '')));
        if ('' !== $query) {
            $topics = array_values(array_filter($topics, function (array $topic) use ($query): bool {
                $parts = [$topic['title'] ?? '', $topic['description'] ?? '', $topic['analysis_instructions'] ?? '', ...array_values($topic['analysis'] ?? [])];
                foreach (($topic['plan']['nodes'] ?? []) as $node) {
                    $parts[] = $node['title'] ?? '';
                    $parts[] = $node['description'] ?? '';
                }

                return str_contains(mb_strtolower(implode(' ', $parts)), $query);
            }));
        }

        usort($topics, static fn (array $left, array $right): int => ($right['updated_at'] ?? '') <=> ($left['updated_at'] ?? ''));
        $page = $this->store->page($topics, $parameters);
        $page['items'] = array_map(fn (array $topic): array => $this->summary($topic), $page['items']);

        return $page;
    }

    /** @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function capture(array $body, Actor $actor): array
    {
        $projectId = isset($body['project_id']) && is_string($body['project_id']) ? $body['project_id'] : null;
        $this->requireCapture($actor, $projectId);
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
            'plan' => ['version' => 1, 'nodes' => []],
            'feedback' => [],
        ];
        $topic = $this->store->save('topics', $topic, 'topic.captured');

        return ['topic' => $this->present($topic)];
    }

    /** @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function updateTopic(string $id, array $body, Actor $actor): array
    {
        $topic = $this->topic($id, $actor);
        $reopening = $actor->owner && 'done' === ($topic['state'] ?? 'open') && 'open' === ($body['state'] ?? null);
        if (!$reopening) {
            $this->assertOpen($topic);
        }
        $projectId = $topic['project_id'] ?? null;
        $this->requireWrite($actor, is_string($projectId) ? $projectId : null);
        $beforeContext = $this->contextFingerprint($topic);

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
            $topic['state'] = $body['state'];
        }

        if ($beforeContext !== $this->contextFingerprint($topic)) {
            foreach ($topic['plan']['nodes'] as &$node) {
                $this->clearApproval($node);
                $node['updated_at'] = $this->store->now();
            }
            unset($node);
            ++$topic['plan']['version'];
        }
        $topic = $this->store->save('topics', $topic, 'topic.updated');

        return ['topic' => $this->present($topic)];
    }

    /** @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function addNode(string $topicId, array $body, Actor $actor): array
    {
        $topic = $this->topic($topicId, $actor);
        $this->assertOpen($topic);
        $this->requireWrite($actor, $topic['project_id'] ?? null);
        $kind = $body['kind'] ?? null;
        if (!in_array($kind, ['milestone', 'task'], true)) {
            throw new Problem(422, 'validation_failed', 'Ein Planeintrag muss Meilenstein oder Aufgabe sein.');
        }
        $parentId = $this->nullableId($body['parent_id'] ?? null);
        $this->assertNodePlacement($topic, $kind, $parentId);
        $nodes = $topic['plan']['nodes'] ?? [];
        $position = $this->nextPosition($nodes, $parentId);
        if (array_key_exists('position', $body)) {
            if (!is_int($body['position']) || $body['position'] < 0) {
                throw new Problem(422, 'validation_failed', 'Die Reihenfolge muss eine nicht negative Ganzzahl sein.');
            }
            $position = $body['position'];
        }
        if (count($nodes) >= 500) {
            throw new Problem(409, 'topic_plan_limit', 'Ein Themenplan kann höchstens 500 Meilensteine und Aufgaben enthalten.');
        }
        $node = [
            'id' => $this->store->id(),
            'kind' => $kind,
            'parent_id' => $parentId,
            'title' => $this->requiredText($body, 'title', 300),
            'description' => $this->optionalText($body, 'description', 30000),
            'position' => $position,
            'progress' => 'open',
            'content_version' => 1,
            'approved_version' => null,
            'approved_at' => null,
            'approved_by' => null,
            'completed_at' => null,
            'created_at' => $this->store->now(),
            'updated_at' => $this->store->now(),
        ];
        if (null !== $parentId) {
            $this->revokeMilestoneApproval($nodes, $parentId);
        }
        $nodes[] = $node;
        $topic['plan']['nodes'] = $nodes;
        ++$topic['plan']['version'];
        $topic = $this->store->save('topics', $topic, 'topic.plan_node_added');

        return ['topic' => $this->present($topic)];
    }

    /** @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function updateNode(string $topicId, string $nodeId, array $body, Actor $actor): array
    {
        $topic = $this->topic($topicId, $actor);
        $this->assertOpen($topic);
        $this->requireWrite($actor, $topic['project_id'] ?? null);
        $nodes = $topic['plan']['nodes'] ?? [];
        $index = $this->nodeIndex($nodes, $nodeId);
        $node = $nodes[$index];
        $expected = $body['expected_content_version'] ?? null;
        if (!is_int($expected) || $expected !== ($node['content_version'] ?? 0)) {
            throw new Problem(412, 'topic_node_version_conflict', 'Dieser Planeintrag wurde geändert. Lade ihn erneut, bevor du speicherst.', ['current_content_version' => $node['content_version']]);
        }

        $oldParent = $node['parent_id'] ?? null;
        $newParent = array_key_exists('parent_id', $body) ? $this->nullableId($body['parent_id']) : $oldParent;
        if (array_key_exists('parent_id', $body)) {
            $this->assertNodePlacement($topic, $node['kind'], $newParent, $nodeId);
        }
        $contentChanged = false;
        foreach (['title' => 300, 'description' => 30000] as $field => $maximum) {
            if (!array_key_exists($field, $body)) {
                continue;
            }
            $value = 'title' === $field ? $this->requiredText($body, $field, $maximum) : $this->optionalText($body, $field, $maximum);
            if (($node[$field] ?? '') !== $value) {
                $node[$field] = $value;
                $contentChanged = true;
            }
        }
        if ($newParent !== $oldParent) {
            $node['parent_id'] = $newParent;
            $contentChanged = true;
            if (null !== $oldParent) {
                $this->revokeMilestoneApproval($nodes, $oldParent);
            }
            if (null !== $newParent) {
                $this->revokeMilestoneApproval($nodes, $newParent);
            }
        }
        if (array_key_exists('position', $body)) {
            if (!is_int($body['position']) || $body['position'] < 0) {
                throw new Problem(422, 'validation_failed', 'Die Reihenfolge muss eine nicht negative Ganzzahl sein.');
            }
            $node['position'] = $body['position'];
        }
        if (array_key_exists('progress', $body)) {
            if (!in_array($body['progress'], ['open', 'in_progress', 'done'], true)) {
                throw new Problem(422, 'validation_failed', 'Der Fortschritt muss offen, in Arbeit oder erledigt sein.');
            }
            $hasChildTasks = [] !== array_filter(
                $nodes,
                static fn (array $candidate): bool => ($candidate['parent_id'] ?? null) === $nodeId,
            );
            if ('milestone' === $node['kind'] && $hasChildTasks) {
                throw new Problem(
                    409,
                    'topic_milestone_progress_derived',
                    'Der Fortschritt dieses Meilensteins ergibt sich aus seinen Aufgaben. Ändere stattdessen den Fortschritt der einzelnen Aufgaben.',
                );
            }
            $node['progress'] = $body['progress'];
            $node['completed_at'] = 'done' === $body['progress'] ? ($node['completed_at'] ?? $this->store->now()) : null;
            if (null !== $newParent) {
                $this->touchMilestone($nodes, $newParent);
            }
        }
        if ($contentChanged) {
            ++$node['content_version'];
            $this->clearApproval($node);
            if (null !== ($node['parent_id'] ?? null)) {
                $this->revokeMilestoneApproval($nodes, $node['parent_id']);
            }
        }
        $node['updated_at'] = $this->store->now();
        $nodes[$index] = $node;
        $topic['plan']['nodes'] = $nodes;
        ++$topic['plan']['version'];
        $topic = $this->store->save('topics', $topic, $contentChanged ? 'topic.plan_node_updated' : 'topic.plan_progress_updated');

        return ['topic' => $this->present($topic)];
    }

    /** @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function approveNode(string $topicId, array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $topic = $this->topic($topicId, $actor);
        $this->assertOpen($topic);
        $nodeId = $this->requiredText($body, 'node_id', 64);
        $nodes = $topic['plan']['nodes'] ?? [];
        $index = $this->nodeIndex($nodes, $nodeId);
        $node = $nodes[$index];
        $node['approved_version'] = $node['content_version'];
        $node['approved_at'] = $this->store->now();
        $node['approved_by'] = $actor->ref();
        $node['updated_at'] = $this->store->now();
        $nodes[$index] = $node;
        if ('milestone' === $node['kind']) {
            foreach ($nodes as &$child) {
                if ($child['parent_id'] !== $nodeId) {
                    continue;
                }
                $child['approved_version'] = $child['content_version'];
                $child['approved_at'] = $this->store->now();
                $child['approved_by'] = $actor->ref();
                $child['updated_at'] = $this->store->now();
            }
            unset($child);
        }
        $topic['plan']['nodes'] = $nodes;
        ++$topic['plan']['version'];
        $topic = $this->store->save('topics', $topic, 'topic.plan_node_approved');

        return ['topic' => $this->present($topic)];
    }

    /** @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private function addFeedback(string $topicId, array $body, Actor $actor): array
    {
        $topic = $this->topic($topicId, $actor);
        $this->assertOpen($topic);
        $this->requireWrite($actor, $topic['project_id'] ?? null);
        $nodeId = $this->nullableId($body['node_id'] ?? null);
        if (null !== $nodeId) {
            $this->nodeIndex($topic['plan']['nodes'] ?? [], $nodeId);
        }
        $agentProfileId = isset($body['agent_profile_id']) && is_string($body['agent_profile_id']) && '' !== $body['agent_profile_id'] ? $body['agent_profile_id'] : null;
        $this->assertAssignableProfile($agentProfileId, $topic['project_id'] ?? null);
        $feedback = $topic['feedback'] ?? [];
        if (count($feedback) >= 500) {
            throw new Problem(409, 'topic_feedback_limit', 'Zu diesem Thema können höchstens 500 Rückmeldungen gespeichert werden.');
        }
        $round = 1;
        foreach ($feedback as $entry) {
            if (($entry['node_id'] ?? null) === $nodeId) {
                $round = max($round, ((int) $entry['round']) + 1);
            }
        }
        $feedback[] = [
            'id' => $this->store->id(),
            'node_id' => $nodeId,
            'body' => $this->requiredText($body, 'body', 30000),
            'agent_profile_id' => $agentProfileId,
            'actor' => $actor->ref(),
            'round' => $round,
            'created_at' => $this->store->now(),
        ];
        $topic['feedback'] = $feedback;
        $topic = $this->store->save('topics', $topic, 'topic.feedback_added');

        return ['topic' => $this->present($topic)];
    }

    /** @return array<string, mixed> */
    public function getForRun(string $topicId, Actor $actor): array
    {
        $topic = $this->topic($topicId, $actor);
        $this->assertOpen($topic);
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
        $nodes = $topic['plan']['nodes'] ?? [];
        $node = $this->node($nodes, $nodeId);
        if (!in_array($node['kind'] ?? null, ['milestone', 'task'], true)) {
            throw new Problem(404, 'resource_not_found', 'Der Planeintrag wurde nicht gefunden.');
        }
        if (!$this->isApproved($node, $nodes)) {
            throw new Problem(409, 'topic_node_unapproved', 'Der Planeintrag muss nach seiner letzten Änderung menschlich freigegeben werden.');
        }

        return $node;
    }

    /** @return array<string, mixed> */
    private function topic(string $id, Actor $actor): array
    {
        $topic = $this->store->find('topics', $id);
        if (null === $topic) {
            throw new Problem(404, 'resource_not_found', 'Das Thema wurde nicht gefunden.');
        }
        if (!$actor->owner && null === ($topic['project_id'] ?? null)) {
            throw new Problem(404, 'resource_not_found', 'Das Thema wurde nicht gefunden.');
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
        $nodes = $topic['plan']['nodes'] ?? [];
        foreach ($nodes as &$node) {
            $node['is_approved'] = $this->isApproved($node, $nodes);
        }
        unset($node);
        foreach ($nodes as &$node) {
            if ('milestone' !== ($node['kind'] ?? null)) {
                continue;
            }
            $parentId = $node['id'];
            $children = array_values(array_filter($nodes, static fn (array $candidate): bool => ($candidate['parent_id'] ?? null) === $parentId));
            if ([] !== $children) {
                if (count(array_filter($children, static fn (array $child): bool => 'done' === ($child['progress'] ?? 'open'))) === count($children)) {
                    $node['progress'] = 'done';
                    $node['completed_at'] = $this->latestCompletion($children);
                } elseif (count(array_filter($children, static fn (array $child): bool => 'open' !== ($child['progress'] ?? 'open'))) > 0) {
                    $node['progress'] = 'in_progress';
                    $node['completed_at'] = null;
                } else {
                    $node['progress'] = 'open';
                    $node['completed_at'] = null;
                }
            }
        }
        unset($node);
        usort($nodes, static fn (array $left, array $right): int => (($left['parent_id'] ?? '') <=> ($right['parent_id'] ?? '')) ?: (($left['position'] ?? 0) <=> ($right['position'] ?? 0)));
        $topic['plan'] = ['version' => $topic['plan']['version'] ?? 1, 'nodes' => $nodes];
        $topic['feedback'] ??= [];
        $topic['artifacts'] = $includeActivity ? array_map(static fn (array $artifact): array => array_intersect_key($artifact, array_flip(['id', 'topic_id', 'node_id', 'kind', 'caption', 'mime_type', 'byte_length', 'sha256', 'uploaded_by', 'created_at', 'review'])), array_values(array_filter($this->store->all('topic_artifacts'), static fn (array $artifact): bool => ($artifact['topic_id'] ?? null) === $topic['id']))) : [];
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
            'plan', 'feedback', 'artifacts', 'runs',
        ]));
    }

    /** @param array<string, mixed> $topic
     * @return array<string, mixed>
     */
    private function summary(array $topic): array
    {
        $nodes = $topic['plan']['nodes'] ?? [];
        foreach ($nodes as &$node) {
            $node['is_approved'] = $this->isApproved($node, $nodes);
        }
        unset($node);
        foreach ($nodes as &$node) {
            if ('milestone' !== ($node['kind'] ?? null)) {
                continue;
            }
            $parentId = $node['id'];
            $children = array_values(array_filter($nodes, static fn (array $candidate): bool => ($candidate['parent_id'] ?? null) === $parentId));
            if ([] === $children) {
                continue;
            }
            $done = count(array_filter($children, static fn (array $child): bool => 'done' === ($child['progress'] ?? 'open')));
            $active = count(array_filter($children, static fn (array $child): bool => 'open' !== ($child['progress'] ?? 'open')));
            $node['progress'] = $done === count($children) ? 'done' : ($active > 0 ? 'in_progress' : 'open');
        }
        unset($node);
        $presented = array_intersect_key($topic, array_flip([
            'id', 'version', 'created_at', 'updated_at', 'project_id', 'topic_type_id', 'title', 'description',
            'work_order', 'state', 'agent_profile_id',
        ]));
        $presented['description'] = (string) ($topic['description'] ?? $topic['work_order'] ?? '');
        $presented['work_order'] = $presented['description'];
        $presented['agent_profile_id'] ??= null;
        $presented['open_count'] = count(array_filter($nodes, static fn (array $node): bool => 'task' === $node['kind'] && 'done' !== ($node['progress'] ?? 'open')));
        $presented['plan'] = [
            'version' => $topic['plan']['version'] ?? 1,
            'nodes' => $nodes,
        ];

        return $presented;
    }

    /** @param list<array<string, mixed>> $nodes */
    private function isApproved(array $node, array $nodes): bool
    {
        if (($node['approved_version'] ?? null) === ($node['content_version'] ?? null)) {
            return true;
        }
        if ('milestone' !== ($node['kind'] ?? null)) {
            return false;
        }
        $children = array_values(array_filter($nodes, static fn (array $candidate): bool => ($candidate['parent_id'] ?? null) === ($node['id'] ?? null)));
        if ([] === $children) {
            return false;
        }

        return count(array_filter($children, static fn (array $child): bool => ($child['approved_version'] ?? null) === ($child['content_version'] ?? null))) === count($children);
    }

    /** @param array<string, mixed> $topic */
    private function assertNodePlacement(array $topic, string $kind, ?string $parentId, ?string $selfId = null): void
    {
        if ('milestone' === $kind && null !== $parentId) {
            throw new Problem(422, 'validation_failed', 'Meilensteine können nicht unter anderen Planeinträgen liegen.');
        }
        if (null === $parentId) {
            return;
        }
        if ('task' !== $kind) {
            throw new Problem(422, 'validation_failed', 'Nur Aufgaben können einem Meilenstein zugeordnet werden.');
        }
        $parent = $this->node($topic['plan']['nodes'] ?? [], $parentId);
        if ('milestone' !== ($parent['kind'] ?? null) || $parentId === $selfId) {
            throw new Problem(422, 'validation_failed', 'Aufgaben können nur direkt einem Meilenstein zugeordnet werden.');
        }
    }

    /** @param list<array<string, mixed>> $nodes */
    private function revokeMilestoneApproval(array &$nodes, string $id): void
    {
        foreach ($nodes as &$node) {
            if (($node['id'] ?? null) === $id && 'milestone' === ($node['kind'] ?? null)) {
                $this->clearApproval($node);
                $node['updated_at'] = $this->store->now();
                break;
            }
        }
        unset($node);
    }

    /** @param array<string, mixed> $node */
    private function clearApproval(array &$node): void
    {
        $node['approved_version'] = null;
        $node['approved_at'] = null;
        $node['approved_by'] = null;
    }

    /** @param list<array<string, mixed>> $nodes */
    private function touchMilestone(array &$nodes, string $id): void
    {
        foreach ($nodes as &$node) {
            if (($node['id'] ?? null) === $id && 'milestone' === ($node['kind'] ?? null)) {
                $node['updated_at'] = $this->store->now();
                break;
            }
        }
        unset($node);
    }

    /** @param list<array<string, mixed>> $nodes
     * @return array<string, mixed>
     */
    private function node(array $nodes, string $id): array
    {
        foreach ($nodes as $node) {
            if (($node['id'] ?? null) === $id) {
                return $node;
            }
        }

        throw new Problem(404, 'resource_not_found', 'Der Planeintrag wurde nicht gefunden.');
    }

    /** @param list<array<string, mixed>> $nodes */
    private function nodeIndex(array $nodes, string $id): int
    {
        foreach ($nodes as $index => $node) {
            if (($node['id'] ?? null) === $id) {
                return $index;
            }
        }

        throw new Problem(404, 'resource_not_found', 'Der Planeintrag wurde nicht gefunden.');
    }

    /** @param list<array<string, mixed>> $nodes */
    private function nextPosition(array $nodes, ?string $parentId): int
    {
        $position = 0;
        foreach ($nodes as $node) {
            if (($node['parent_id'] ?? null) === $parentId) {
                $position = max($position, ((int) $node['position']) + 1);
            }
        }

        return $position;
    }

    /** @param list<array<string, mixed>> $children */
    private function latestCompletion(array $children): ?string
    {
        $completed = array_values(array_filter(array_column($children, 'completed_at'), 'is_string'));
        sort($completed);

        return [] === $completed ? null : end($completed);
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
            throw new Problem(403, 'forbidden', 'Dem Token fehlt die Berechtigung, Themen zu erfassen.');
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
            throw new Problem(409, 'project_archived', 'Themen können keinem archivierten Projekt zugeordnet werden.');
        }
    }

    private function requireWrite(Actor $actor, ?string $projectId): void
    {
        if ($actor->owner) {
            return;
        }
        if (null === $projectId) {
            throw new Problem(404, 'resource_not_found', 'Das Thema wurde nicht gefunden.');
        }
        $actor->requireProject($projectId);
        if (!in_array('topics.write', $actor->capabilities, true)) {
            throw new Problem(403, 'forbidden', 'Dem Token fehlt die erforderliche Berechtigung.');
        }
    }

    /** @param array<string, mixed> $topic */
    private function assertOpen(array $topic): void
    {
        if ('done' === ($topic['state'] ?? 'open')) {
            throw new Problem(409, 'topic_closed', 'Dieses Thema ist erledigt. Ein Eigentümer muss es zuerst wieder öffnen.');
        }
    }

    /** @param array<string, mixed> $topic */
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
