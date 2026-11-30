<?php

declare(strict_types=1);

namespace App\Orchestration\Application;

use App\AgentCatalog\Application\AgentCatalogReader;
use App\Orchestration\Domain\DispatchRequest;
use App\Shared\Application\Actor;
use App\Shared\Application\OperationHandler;
use App\Shared\Application\Store;
use App\Shared\Domain\CanonicalData;
use App\Shared\Domain\Problem;
use App\WorkManagement\Application\TopicReadPort;
use Symfony\Component\Uid\Uuid;

final class RunHandler implements OperationHandler
{
    private const ACTIVE_RUN_STATES = ['queued', 'dispatching', 'running', 'waiting_input', 'auth_blocked', 'reconciling', 'cancel_requested', 'result_reported', 'verifying'];

    private readonly AgentExecutionBridge $bridge;

    public function __construct(
        public Store $store,
        AgentExecutionBridge $bridge,
        private readonly AgentCatalogReader $agentCatalog,
        private readonly TopicReadPort $topics,
    ) {
        $this->bridge = $bridge;
    }

    public function handles(string $op): bool
    {
        return in_array($op, [
            'runs_list', 'runs_get', 'runs_request', 'topic_runs_request', 'runs_cancel', 'runs_input', 'runs_reconcile', 'runs_abandon', 'runs_report_result', 'run_result_report_get',
            'task_handoff_get',
            'recovery_inventory_get', 'recovery_inventory_decide',
        ], true);
    }

    /** @param array<string, mixed> $p @param array<string, mixed> $body @return array<string, mixed> */
    public function handle(string $op, array $p, array $body, Actor $actor): array
    {
        return match ($op) {
            'runs_list' => $this->listRuns($p, $actor),
            'runs_get' => $this->getRun($this->pathId($p, 'run_id'), $actor),
            'runs_request' => $this->requestRun($this->pathId($p, 'task_id'), $body, $actor),
            'topic_runs_request' => $this->requestTopicRun($this->pathId($p, 'topic_id'), $body, $actor),
            'runs_cancel' => $this->cancelRun($this->pathId($p, 'run_id'), $body, $actor),
            'runs_input' => $this->sendInput($this->pathId($p, 'run_id'), $body, $actor),
            'runs_reconcile' => $this->reconcileRun($this->pathId($p, 'run_id'), $body, $actor),
            'runs_abandon' => $this->abandonRun($this->pathId($p, 'run_id'), $body, $actor),
            'runs_report_result' => $this->reportResult($this->pathId($p, 'run_id'), $body, $actor),
            'run_result_report_get' => $this->getReport($this->pathId($p, 'run_id'), $this->pathId($p, 'report_id'), $actor),
            'task_handoff_get' => $this->getHandoff($this->pathId($p, 'task_id'), $p, $actor),
            'recovery_inventory_get' => $this->getRecoveryInventory($actor),
            'recovery_inventory_decide' => $this->decideRecoveryInventory($body, $actor),
            default => throw new Problem(404, 'operation_not_found', 'Unbekannte Orchestrierungsoperation.'),
        };
    }

    public function work(string $kind, array $payload): void
    {
        match ($kind) {
            'run.dispatch' => $this->dispatch($this->jobId($payload, 'run_id')),
            'run.observe', 'run.reconcile' => $this->observe($this->jobId($payload, 'run_id')),
            'run.cancel' => $this->performCancel($this->jobId($payload, 'run_id')),
            'run.input' => $this->performInput($this->jobId($payload, 'run_id'), $this->jobId($payload, 'input_id')),
            'run.restore_inventory' => $this->restoreInventory($payload),
            'recovery.entry.observe' => $this->observeRecoveryEntry($this->jobId($payload, 'entry_id')),
            default => throw new Problem(422, 'unsupported_job', 'Unbekannter Orchestrierungsauftrag.'),
        };
    }

    public function scheduleDue(): void
    {
        $now = $this->store->now();
        $this->store->atomic(function () use ($now): void {
            foreach ($this->store->all('run_observation_schedules') as $schedule) {
                if ($schedule['next_due_at'] > $now) {
                    continue;
                }
                $run = $this->store->find('runs', (string) $schedule['run_id']);
                if (null === $run || !in_array($run['state'], self::ACTIVE_RUN_STATES, true)) {
                    $this->store->remove('run_observation_schedules', $schedule['id'], 'run.observation_schedule_removed');
                    continue;
                }
                $schedule['next_due_at'] = (new \DateTimeImmutable($now))->modify('+5 seconds')->format(DATE_ATOM);
                $this->store->save('run_observation_schedules', $schedule, 'run.observation_scheduled');
                $this->store->enqueue('run.observe', ['run_id' => $run['id']]);
            }
            foreach ($this->store->all('recovery_observation_schedules') as $schedule) {
                if ($schedule['next_due_at'] > $now) {
                    continue;
                }
                $entry = $this->store->find('recovery_entries', (string) $schedule['entry_id']);
                if (null === $entry || in_array($entry['status'] ?? null, ['resolved', 'stopped'], true) || empty($entry['external_thread_id'])) {
                    $this->store->remove('recovery_observation_schedules', $schedule['id'], 'recovery.observation_schedule_removed');
                    continue;
                }
                $schedule['next_due_at'] = (new \DateTimeImmutable($now))->modify('+5 seconds')->format(DATE_ATOM);
                $this->store->save('recovery_observation_schedules', $schedule, 'recovery.observation_scheduled');
                $this->store->enqueue('recovery.entry.observe', ['entry_id' => $entry['id']]);
            }
        });
    }

    /** @param array<string, mixed> $p @return array<string, mixed> */
    private function listRuns(array $p, Actor $actor): array
    {
        $items = $this->store->all('runs');
        if (isset($p['project_id'])) {
            $actor->requireProject((string) $p['project_id']);
            $items = array_values(array_filter($items, static fn (array $run): bool => $run['project_id'] === $p['project_id']));
        } elseif (!$actor->owner) {
            $items = array_values(array_filter($items, function (array $run) use ($actor): bool {
                try {
                    $actor->requireProject((string) $run['project_id']);

                    return true;
                } catch (Problem) {
                    return false;
                }
            }));
        }
        foreach (['task_id', 'topic_id', 'agent_profile_id', 'state'] as $filter) {
            if (isset($p[$filter])) {
                $items = array_values(array_filter(
                    $items,
                    static fn (array $run): bool => ('agent_profile_id' === $filter
                        ? ($run['snapshot']['agent_profile_id'] ?? null)
                        : $run[$filter] ?? null) === $p[$filter],
                ));
            }
        }
        usort($items, static fn (array $a, array $b): int => strcmp((string) $b['created_at'], (string) $a['created_at']));

        return $this->store->page($items, $p);
    }

    /** @return array<string, mixed> */
    private function getRun(string $id, Actor $actor): array
    {
        $run = $this->record('runs', $id);
        $actor->requireProject((string) $run['project_id']);
        $run['latest_input_delivery'] = $this->latestInputDelivery($id);

        return $run;
    }

    /** @return array{status: string, failure_reason?: string, created_at?: string, sent_at?: string}|null */
    private function latestInputDelivery(string $runId): ?array
    {
        $inputs = array_values(array_filter(
            $this->store->all('run_inputs'),
            static fn (array $input): bool => $input['run_id'] === $runId,
        ));
        usort($inputs, static fn (array $a, array $b): int => strcmp((string) ($b['created_at'] ?? ''), (string) ($a['created_at'] ?? '')) ?: strcmp((string) $b['id'], (string) $a['id']));
        $latest = $inputs[0] ?? null;
        if (null === $latest) {
            return null;
        }

        $delivery = ['status' => (string) $latest['status']];
        foreach (['failure_reason', 'created_at', 'sent_at'] as $field) {
            if (isset($latest[$field])) {
                $delivery[$field] = (string) $latest[$field];
            }
        }

        return $delivery;
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function requestRun(string $taskId, array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $task = $this->record('tasks', $taskId);
        $projectId = (string) $task['project_id'];
        $actor->requireProject($projectId);
        $this->assertTaskCanStart($task);
        if ((int) $task['version'] !== (int) $body['task_revision']) {
            throw new Problem(412, 'version_conflict', 'Die Aufgabe hat sich seit dem gelesenen Stand geändert.');
        }

        return $this->store->atomic(function () use ($task, $body, $projectId, $actor): array {
            $task = $this->record('tasks', (string) $task['id']);
            if ((int) $task['version'] !== (int) $body['task_revision']) {
                throw new Problem(412, 'version_conflict', 'Die Aufgabe hat sich seit dem gelesenen Stand geändert.');
            }
            $this->assertTaskCanStart($task);
            $profile = $this->agentCatalog->profile((string) $body['agent_profile_id']);
            if (!$profile['enabled'] || !$profile['configuration_valid']) {
                throw new Problem(409, 'agent_profile_unavailable', (string) ($profile['configuration_error'] ?? 'Das Agentprofil ist nicht startbereit.'));
            }
            $providerId = $profile['bridge_plugin_id'] ?? null;
            if (!is_string($providerId) || '' === $providerId || !$this->agentCatalog->providerEnabled($providerId)) {
                throw new Problem(409, 'capability_unavailable', 'Der registrierte Ausführungsprovider nimmt keine neuen T3-Aufträge an.');
            }
            if (!$this->agentCatalog->profileAllowsProject($profile, $projectId)) {
                throw new Problem(403, 'forbidden', 'Dieses Agentprofil ist für das Projekt nicht freigegeben.');
            }
            $binding = $this->agentCatalog->bindingForProject($projectId);
            if (null === $binding) {
                throw new Problem(409, 't3_project_unbound', 'Das Projekt ist noch keinem vorhandenen T3-Projekt zugeordnet.');
            }
            $connection = $this->agentCatalog->connection((string) $binding['connection_id']);
            if ('valid' !== $connection['auth_status'] || 'incompatible' === $connection['health']) {
                throw new Problem(409, 't3_connection_unavailable', 'Die T3-Verbindung ist nicht startbereit. Prüfe Verbindung und Anmeldung.');
            }
            if (($profile['connection_id'] ?? null) !== $connection['id']) {
                throw new Problem(409, 'agent_connection_mismatch', 'Agentprofil und Projektbindung verwenden unterschiedliche T3-Verbindungen.');
            }
            $this->assertCapabilities($connection, ['t3_thread_launch', 't3_thread_read']);

            foreach ($this->store->all('runs') as $existing) {
                if (($existing['snapshot']['project_binding_id'] ?? null) === $binding['id'] && in_array($existing['state'], self::ACTIVE_RUN_STATES, true)) {
                    throw new Problem(409, 'execution_slot_occupied', 'Für dieses T3-Projekt ist bereits ein Auftrag aktiv oder ungeklärt.');
                }
            }

            $runId = $this->store->id();
            $dispatchId = $this->store->id();
            $run = $this->store->save('runs', [
                'id' => $runId,
                'project_id' => $projectId,
                'task_id' => $task['id'],
                'state' => 'queued',
                'snapshot' => [
                    'task_revision' => (int) $task['version'],
                    'title' => (string) $task['title'],
                    'description' => (string) $task['description'],
                    'criteria' => array_values($task['criteria'] ?? []),
                    'agent_profile_id' => $profile['id'],
                    'agent_profile_version' => (int) $profile['version'],
                    'project_binding_id' => $binding['id'],
                    'prompt_template_version' => (int) $profile['prompt_template_version'],
                    'execution_target' => $profile['execution_target'],
                    'bridge_plugin_id' => $profile['bridge_plugin_id'] ?? null,
                ],
                'attempt_no' => 1,
                'attempts' => [[
                    'attempt_no' => 1,
                    'dispatch_id' => $dispatchId,
                    'connection_id' => $connection['id'],
                    'auth_epoch' => max(1, (int) $connection['auth_epoch']),
                    'external_thread_id' => null,
                    'external_dispatch_run_id' => null,
                    'external_observed_run_id' => null,
                    'external_result_run_id' => null,
                    'external_message_id' => null,
                    'external_url' => null,
                    'remote_status' => null,
                    'last_observed_at' => null,
                    'started_at' => null,
                    'ended_at' => null,
                    'request_sha256' => hash('sha256', ''),
                ]],
                '_requested_by' => $actor->ref(),
                '_prompt_template' => (string) ($profile['prompt_template'] ?? ''),
                'pending_input' => null,
                'result_digest' => null,
                'evidence_ids' => [],
                'report_ids' => [],
                'last_observed_at' => null,
                'status_reason' => null,
                '_dispatch_request' => null,
            ], 'run.queued');
            $this->store->enqueue('run.dispatch', ['run_id' => $run['id']]);

            return $this->store->accepted(['resource_type' => 'run', 'id' => $run['id']], $run['id']);
        });
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function requestTopicRun(string $topicId, array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $scope = $this->normalizeTopicScope($body['scope'] ?? null);

        return $this->store->atomic(function () use ($topicId, $body, $scope, $actor): array {
            $topic = $this->topics->getForRun($topicId, $actor);
            $projectId = $topic['project_id'] ?? null;
            if (!is_string($projectId) || '' === $projectId) {
                throw new Problem(409, 'topic_project_required', 'Ein Thema muss einem Projekt zugeordnet sein, bevor ein T3-Auftrag starten kann.');
            }
            $actor->requireProject($projectId);
            $this->assertTopicRevision($topic, (int) $body['topic_revision']);
            $node = $this->topics->assertRunnableNode($topic, $scope['node_id']);
            if (null !== $node && ($node['kind'] ?? null) !== $scope['kind']) {
                throw new Problem(404, 'resource_not_found', 'Der angeforderte Knoten gehört nicht zu diesem Themenbereich.');
            }
            $feedback = $this->topicFeedback($topic, $body['feedback_id'] ?? null, $scope);
            $profile = $this->agentCatalog->profile((string) $body['agent_profile_id']);
            if (!$profile['enabled'] || !$profile['configuration_valid']) {
                throw new Problem(409, 'agent_profile_unavailable', (string) ($profile['configuration_error'] ?? 'Das Agentprofil ist nicht startbereit.'));
            }
            $providerId = $profile['bridge_plugin_id'] ?? null;
            if (!is_string($providerId) || '' === $providerId || !$this->agentCatalog->providerEnabled($providerId)) {
                throw new Problem(409, 'capability_unavailable', 'Der registrierte Ausführungsprovider nimmt keine neuen T3-Aufträge an.');
            }
            if (!$this->agentCatalog->profileAllowsProject($profile, $projectId)) {
                throw new Problem(403, 'forbidden', 'Dieses Agentprofil ist für das Projekt nicht freigegeben.');
            }
            $binding = $this->agentCatalog->bindingForProject($projectId);
            if (null === $binding) {
                throw new Problem(409, 't3_project_unbound', 'Das Projekt ist noch keinem vorhandenen T3-Projekt zugeordnet.');
            }
            $connection = $this->agentCatalog->connection((string) $binding['connection_id']);
            if ('valid' !== $connection['auth_status'] || 'incompatible' === $connection['health']) {
                throw new Problem(409, 't3_connection_unavailable', 'Die T3-Verbindung ist nicht startbereit. Prüfe Verbindung und Anmeldung.');
            }
            if (($profile['connection_id'] ?? null) !== $connection['id']) {
                throw new Problem(409, 'agent_connection_mismatch', 'Agentprofil und Projektbindung verwenden unterschiedliche T3-Verbindungen.');
            }
            $this->assertCapabilities($connection, ['t3_thread_launch', 't3_thread_read']);

            foreach ($this->store->all('runs') as $existing) {
                if (($existing['snapshot']['project_binding_id'] ?? null) === $binding['id'] && in_array($existing['state'], self::ACTIVE_RUN_STATES, true)) {
                    throw new Problem(409, 'execution_slot_occupied', 'Für dieses T3-Projekt ist bereits ein Auftrag aktiv oder ungeklärt.');
                }
            }

            $subjectRevision = (int) $topic['version'];
            $nodeSnapshot = null === $node ? null : $this->topicNodeSnapshot($node);
            $scopeNodes = $this->topicScopeNodes($topic, $scope, $node);
            $instruction = trim((string) $body['instruction']);
            $snapshot = [
                'subject_revision' => $subjectRevision,
                'topic_id' => $topicId,
                'topic_title' => (string) ($topic['title'] ?? 'Thema'),
                'topic_description' => (string) ($topic['work_order'] ?? $topic['description'] ?? ''),
                'analysis' => $topic['analysis'] ?? [],
                'analysis_instructions' => (string) ($topic['analysis_instructions'] ?? ''),
                'topic_type_id' => $topic['topic_type_id'] ?? null,
                'topic_type_snapshot' => $topic['topic_type_snapshot'] ?? null,
                'topic_scope' => $scope,
                'node' => $nodeSnapshot,
                'scope_nodes' => $scopeNodes,
                'instruction' => $instruction,
                'feedback' => $feedback,
                'suggested_agent_profile_id' => $topic['agent_profile_id'] ?? null,
                'agent_profile_id' => $profile['id'],
                'agent_profile_version' => (int) $profile['version'],
                'project_binding_id' => $binding['id'],
                'prompt_template_version' => (int) $profile['prompt_template_version'],
                'execution_target' => $profile['execution_target'],
                'bridge_plugin_id' => $profile['bridge_plugin_id'] ?? null,
            ];
            $runId = $this->store->id();
            $dispatchId = $this->store->id();
            $run = $this->store->save('runs', [
                'id' => $runId,
                'project_id' => $projectId,
                'task_id' => null,
                'topic_id' => $topicId,
                'topic_scope' => $scope,
                'subject_revision' => $subjectRevision,
                'state' => 'queued',
                'snapshot' => $snapshot,
                'attempt_no' => 1,
                'attempts' => [[
                    'attempt_no' => 1,
                    'dispatch_id' => $dispatchId,
                    'connection_id' => $connection['id'],
                    'auth_epoch' => max(1, (int) $connection['auth_epoch']),
                    'external_thread_id' => null,
                    'external_dispatch_run_id' => null,
                    'external_observed_run_id' => null,
                    'external_result_run_id' => null,
                    'external_message_id' => null,
                    'external_url' => null,
                    'remote_status' => null,
                    'last_observed_at' => null,
                    'started_at' => null,
                    'ended_at' => null,
                    'request_sha256' => hash('sha256', ''),
                ]],
                '_requested_by' => $actor->ref(),
                '_prompt_template' => (string) ($profile['prompt_template'] ?? ''),
                'pending_input' => null,
                'result_digest' => null,
                'evidence_ids' => [],
                'report_ids' => [],
                'last_observed_at' => null,
                'status_reason' => null,
                '_dispatch_request' => null,
            ], 'run.topic_queued');
            $this->store->enqueue('run.dispatch', ['run_id' => $run['id']]);

            return $this->store->accepted(['resource_type' => 'run', 'id' => $run['id']], $run['id']);
        });
    }

    /** @return array{kind: 'topic'|'milestone'|'task', node_id: ?string} */
    private function normalizeTopicScope(mixed $raw): array
    {
        if (!is_array($raw) || !in_array($raw['kind'] ?? null, ['topic', 'milestone', 'task'], true)) {
            throw new Problem(422, 'validation_failed', 'Der Themenlauf benötigt einen gültigen Themenbereich.');
        }
        $kind = $raw['kind'];
        $nodeId = $raw['node_id'] ?? null;
        if ('topic' === $kind && null !== $nodeId) {
            throw new Problem(422, 'validation_failed', 'Ein Themenlauf darf keinen Meilenstein oder Task als Knoten enthalten.');
        }
        if ('topic' !== $kind && (!is_string($nodeId) || !Uuid::isValid($nodeId))) {
            throw new Problem(422, 'validation_failed', 'Ein Meilenstein- oder Tasklauf benötigt eine gültige Knoten-ID.');
        }

        return ['kind' => $kind, 'node_id' => $nodeId];
    }

    /** @param array<string, mixed> $topic */
    private function assertTopicRevision(array $topic, int $revision): void
    {
        if ($revision < 1 || (int) ($topic['version'] ?? 0) !== $revision) {
            throw new Problem(412, 'version_conflict', 'Das Thema hat sich seit dem gelesenen Stand geändert.');
        }
    }

    /** @param array<string, mixed> $topic @return array<string, mixed>|null */
    private function topicFeedback(array $topic, mixed $feedbackId, array $scope): ?array
    {
        if (null === $feedbackId) {
            return null;
        }
        if (!is_string($feedbackId) || !Uuid::isValid($feedbackId)) {
            throw new Problem(422, 'validation_failed', 'Die Rückmeldung benötigt eine gültige ID.');
        }
        foreach (($topic['feedback'] ?? []) as $feedback) {
            if (($feedback['id'] ?? null) === $feedbackId) {
                $feedbackNodeId = $feedback['node_id'] ?? null;
                if ('topic' !== $scope['kind'] && null !== $feedbackNodeId) {
                    $scopeNodeId = $scope['node_id'] ?? null;
                    $relevantNode = $feedbackNodeId === $scopeNodeId;
                    if (!$relevantNode && 'task' === $scope['kind']) {
                        foreach (($topic['plan']['nodes'] ?? []) as $candidate) {
                            if (($candidate['id'] ?? null) === $scopeNodeId && ($candidate['parent_id'] ?? null) === $feedbackNodeId) {
                                $relevantNode = true;
                                break;
                            }
                        }
                    }
                    if (!$relevantNode && 'milestone' === $scope['kind']) {
                        foreach (($topic['plan']['nodes'] ?? []) as $candidate) {
                            if (($candidate['id'] ?? null) === $feedbackNodeId && ($candidate['parent_id'] ?? null) === $scopeNodeId) {
                                $relevantNode = true;
                                break;
                            }
                        }
                    }
                    if (!$relevantNode) {
                        throw new Problem(409, 'feedback_scope_mismatch', 'Die ausgewählte Rückmeldung bezieht sich auf einen anderen Planbereich.');
                    }
                }

                return array_intersect_key($feedback, array_flip(['id', 'node_id', 'round', 'body', 'agent_profile_id', 'actor', 'created_at']));
            }
        }

        throw new Problem(404, 'resource_not_found', 'Die ausgewählte Rückmeldung gehört nicht zu diesem Thema.');
    }

    /** @param array<string, mixed> $node @return array<string, mixed> */
    private function topicNodeSnapshot(array $node): array
    {
        return array_intersect_key($node, array_flip(['id', 'kind', 'parent_id', 'title', 'description', 'position', 'progress', 'content_version', 'approved_version', 'is_approved', 'approved_at', 'approved_by', 'created_at', 'updated_at', 'completed_at']));
    }

    /** @param array<string, mixed> $topic @param array{kind: 'topic'|'milestone'|'task', node_id: ?string} $scope @param array<string, mixed>|null $node @return list<array<string, mixed>> */
    private function topicScopeNodes(array $topic, array $scope, ?array $node): array
    {
        if (null === $node) {
            return [];
        }
        if ('task' === $scope['kind']) {
            return [$this->topicNodeSnapshot($node)];
        }
        if ('milestone' !== $scope['kind']) {
            return [];
        }

        $children = array_values(array_filter(
            $topic['plan']['nodes'] ?? [],
            static fn (array $candidate): bool => 'task' === ($candidate['kind'] ?? null)
                && ($candidate['parent_id'] ?? null) === $node['id'],
        ));

        return array_map($this->topicNodeSnapshot(...), $children);
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function cancelRun(string $id, array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $run = $this->record('runs', $id);
        $actor->requireProject((string) $run['project_id']);
        if (!in_array($run['state'], ['queued', 'dispatching', 'running', 'waiting_input', 'auth_blocked', 'reconciling', 'cancel_requested', 'result_reported', 'verifying'], true)) {
            throw new Problem(409, 'run_transition_invalid', 'Dieser Lauf kann aus seinem aktuellen Zustand nicht abgebrochen werden.');
        }
        $run = $this->requestCancellation($run, trim((string) $body['reason']), 'run.cancel_requested');
        $this->store->enqueue('run.cancel', ['run_id' => $id]);

        return $this->store->accepted(['resource_type' => 'run', 'id' => $id], $id);
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function sendInput(string $id, array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $run = $this->record('runs', $id);
        $actor->requireProject((string) $run['project_id']);
        if (!in_array($run['state'], ['waiting_input', 'running'], true)) {
            throw new Problem(409, 'run_input_not_pending', 'Dieser Lauf wartet derzeit nicht auf eine Eingabe.');
        }
        if (($body['type'] ?? null) === 'answer_question') {
            if (($run['pending_input']['kind'] ?? null) === 'permission' || ($run['pending_input']['answerable_via_api'] ?? true) === false) {
                throw new Problem(403, 'run_permission_in_t3', 'Berechtigungsfreigaben müssen in der zugehörigen T3-Oberfläche entschieden werden.');
            }
            $allowed = array_column($run['pending_input']['questions'] ?? [], 'id');
            foreach ($body['answers'] as $answer) {
                if (!in_array($answer['question_id'], $allowed, true)) {
                    throw new Problem(422, 'validation_failed', 'Die Antwort enthält eine Frage, die für diesen Lauf nicht offen ist.');
                }
            }
        }
        $input = $this->store->save('run_inputs', ['run_id' => $id, 'attempt_no' => $run['attempt_no'], 'body' => $body, 'status' => 'queued'], 'run.input_queued');
        $this->store->enqueue('run.input', ['run_id' => $id, 'input_id' => $input['id']]);

        return $this->store->accepted(['resource_type' => 'run', 'id' => $id], $id);
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function reconcileRun(string $id, array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $run = $this->record('runs', $id);
        $actor->requireProject((string) $run['project_id']);
        if (in_array($run['state'], ['succeeded', 'failed', 'cancelled'], true)) {
            throw new Problem(409, 'run_terminal', 'Ein geklärter Lauf benötigt keinen weiteren Abgleich.');
        }
        unset($run['_dispatch_retryable']);
        $run['state'] = 'reconciling';
        $run['status_reason'] = isset($body['reason']) ? trim((string) $body['reason']) : 'T3-Zustand wird abgeglichen.';
        $this->store->save('runs', $run, 'run.reconciliation_requested');
        $this->store->enqueue('run.reconcile', ['run_id' => $id]);

        return $this->store->accepted(['resource_type' => 'run', 'id' => $id], $id);
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function abandonRun(string $id, array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $run = $this->record('runs', $id);
        $attempt = $this->attempt($run, (int) $run['attempt_no']);
        $remoteStatus = strtolower((string) ($attempt['remote_status'] ?? ''));
        $remoteIsTerminal = null !== ($attempt['ended_at'] ?? null)
            && in_array($remoteStatus, ['completed', 'succeeded', 'success', 'failed', 'error', 'cancelled', 'canceled', 'interrupted'], true);
        $terminalWithoutCurrentReport = in_array($run['state'], ['verifying', 'result_reported'], true)
            && $remoteIsTerminal
            && null === $this->currentReport($run, false);
        if (!in_array($run['state'], ['auth_blocked', 'reconciling', 'dispatching', 'cancel_requested'], true) && !$terminalWithoutCurrentReport) {
            throw new Problem(409, 'run_transition_invalid', 'Dieser Lauf kann aus seinem aktuellen T3-Zustand nicht aufgegeben werden.');
        }
        $run['state'] = 'abandoned';
        unset($run['_dispatch_retryable']);
        $run['status_reason'] = trim((string) $body['reason']);
        $run = $this->store->save('runs', $run, 'run.abandoned');

        return $this->store->accepted(['resource_type' => 'run', 'id' => $id], $id);
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function reportResult(string $id, array $body, Actor $actor): array
    {
        $run = $this->record('runs', $id);
        $actor->requireProject((string) $run['project_id']);
        $attempt = $this->attempt($run, (int) $body['attempt_no']);
        $topicRun = is_string($run['topic_id'] ?? null);
        $revisionField = $topicRun ? 'subject_revision' : 'task_revision';
        $otherRevisionField = $topicRun ? 'task_revision' : 'subject_revision';
        if (!isset($body[$revisionField]) || array_key_exists($otherRevisionField, $body)) {
            throw new Problem(422, 'validation_failed', 'Der Ergebnisbericht muss die passende Fachrevision des Laufs enthalten.');
        }
        $reportRevision = (int) $body[$revisionField];
        $task = $topicRun ? [] : $this->record('tasks', (string) $run['task_id']);
        $encoding = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR;
        $digest = hash('sha256', json_encode(CanonicalData::sorted($body), $encoding));
        $reportId = (string) $body['report_id'];
        $prior = $this->store->find('run_reports', $reportId);
        if (null !== $prior) {
            $expected = isset($prior['_reporter_id']) ? $digest : hash('sha256', json_encode($body, $encoding));
            if ($prior['run_id'] !== $id || ($prior['_reporter_id'] ?? $actor->id) !== $actor->id || ($prior['_digest'] ?? null) !== $expected) {
                throw new Problem(409, 'idempotency_conflict', 'Diese Report-ID wurde bereits mit anderem Inhalt verwendet.');
            }

            return $this->store->accepted(['resource_type' => 'run', 'id' => $id], $id);
        }
        $snapshotCriteriaIds = [];
        foreach (($topicRun ? [] : ($run['snapshot']['criteria'] ?? [])) as $criterion) {
            if (isset($criterion['id']) && is_string($criterion['id'])) {
                $snapshotCriteriaIds[strtolower($criterion['id'])] = $criterion['id'];
            }
        }
        $artifacts = $body['artifacts'] ?? [];
        if (!is_array($artifacts) || !array_is_list($artifacts) || count($artifacts) > 100) {
            throw new Problem(422, 'validation_failed', 'Der Bericht darf höchstens 100 Nachweise als Liste enthalten.');
        }
        if ($topicRun && [] !== $artifacts) {
            throw new Problem(422, 'validation_failed', 'Themenartefakte müssen über topic_artifact_upload angelegt werden, nicht als Ticketnachweise.');
        }
        $artifactCriterionIds = [];
        foreach ($artifacts as $artifact) {
            $criterionIds = $artifact['criterion_ids'] ?? [];
            if (!is_array($criterionIds) || !array_is_list($criterionIds) || count($criterionIds) > 100) {
                throw new Problem(422, 'validation_failed', 'criterion_ids muss eine Liste mit höchstens 100 UUIDs sein.');
            }
            $seenCriterionIds = [];
            $normalizedCriterionIds = [];
            foreach ($criterionIds as $criterionId) {
                if (!is_string($criterionId) || !Uuid::isValid($criterionId)) {
                    throw new Problem(422, 'validation_failed', 'criterion_ids muss eindeutige UUIDs enthalten.');
                }
                $normalizedCriterionId = strtolower($criterionId);
                if (isset($seenCriterionIds[$normalizedCriterionId])) {
                    throw new Problem(422, 'validation_failed', 'criterion_ids muss eindeutige UUIDs enthalten.');
                }
                if (!isset($snapshotCriteriaIds[$normalizedCriterionId])) {
                    throw new Problem(409, 'criterion_not_found', 'Ein Nachweis verweist auf ein unbekanntes Kriterium im eingefrorenen Run-Snapshot.');
                }
                $seenCriterionIds[$normalizedCriterionId] = true;
                $normalizedCriterionIds[] = $snapshotCriteriaIds[$normalizedCriterionId];
            }
            $artifactCriterionIds[] = $normalizedCriterionIds;
        }
        $isCurrent = $reportRevision === (int) ($topicRun ? $run['snapshot']['subject_revision'] : $run['snapshot']['task_revision'])
            && ($topicRun || $reportRevision === (int) $task['version'])
            && $attempt['attempt_no'] === (int) $run['attempt_no']
            && !in_array($run['state'], ['succeeded', 'failed', 'cancelled', 'abandoned'], true);
        $linksById = [];
        foreach ($topicRun ? [] : $artifacts as $artifact) {
            foreach (($artifact['link_ids'] ?? []) as $linkId) {
                $linksById[$linkId] ??= $this->taskLink((string) $task['id'], (string) $linkId);
            }
        }
        $evidenceIds = [];
        foreach ($topicRun ? [] : $artifacts as $artifactIndex => $artifact) {
            $artifactLinks = $artifact['link_ids'] ?? [];
            $evidence = $this->store->save('evidence', [
                'project_id' => $run['project_id'], 'task_id' => $run['task_id'], 'run_id' => $id,
                'attempt_no' => $attempt['attempt_no'], 'task_revision' => (int) $body['task_revision'],
                'kind' => (string) $artifact['kind'], 'label' => trim((string) $artifact['label']),
                'text' => $artifact['text'] ?? null, 'link_ids' => $artifactLinks, 'review_status' => 'reported',
                'reported_by' => $actor->ref(),
                'reviewed_at' => null, 'reviewed_by' => null, 'review_reason' => null,
                'criterion_ids' => $artifactCriterionIds[$artifactIndex],
                'link_snapshot' => array_map(static fn (string $linkId): array => $linksById[$linkId], $artifactLinks),
            ], 'evidence.reported');
            $evidenceIds[] = $evidence['id'];
        }
        $report = [
            'id' => $reportId,
            'run_id' => $id,
            'attempt_no' => (int) $body['attempt_no'],
            'outcome' => (string) $body['outcome'],
            'summary' => trim((string) $body['summary']),
            'evidence_ids' => $evidenceIds,
            'received_at' => $this->store->now(),
            'rejection_reason' => $isCurrent ? null : 'Die Meldung bezieht sich auf einen überholten oder beendeten Versuch.',
            'accepted_for_reconciliation' => $isCurrent,
            '_digest' => $digest,
            '_reporter_id' => $actor->id,
            '_open_questions' => array_values($body['open_questions'] ?? []),
        ];
        $report[$revisionField] = $reportRevision;
        $this->store->save('run_reports', $report, 'run.result_reported');
        if ($isCurrent) {
            $run['state'] = 'result_reported';
            $run['result_digest'] = $digest;
            $run['report_ids'][] = $reportId;
            $run['evidence_ids'] = array_values(array_unique(array_merge($run['evidence_ids'] ?? [], $evidenceIds)));
            $run['status_reason'] = null;
            $this->store->save('runs', $run, 'run.result_reported');
            $this->store->enqueue('run.reconcile', ['run_id' => $id]);
        }

        return $this->store->accepted(['resource_type' => 'run', 'id' => $id], $id);
    }

    /** @return array<string, mixed> */
    private function getReport(string $runId, string $reportId, Actor $actor): array
    {
        $run = $this->record('runs', $runId);
        $actor->requireProject((string) $run['project_id']);
        $report = $this->record('run_reports', $reportId);
        if ($report['run_id'] !== $runId) {
            throw new Problem(404, 'resource_not_found', 'Der Ergebnisbericht gehört nicht zu diesem Lauf.');
        }

        return $report;
    }

    private function dispatch(string $runId): void
    {
        $run = $this->record('runs', $runId);
        if (($run['_requested_by']['kind'] ?? null) !== 'owner') {
            return;
        }
        $dispatchAllowed = 'queued' === $run['state']
            || (in_array($run['state'], ['dispatching', 'reconciling', 'result_reported'], true) && !empty($run['_dispatch_retryable']));
        if (!$dispatchAllowed) {
            return;
        }
        $attempt = $this->attempt($run, (int) $run['attempt_no']);
        $topicRun = is_string($run['topic_id'] ?? null);
        if ($topicRun) {
            // Once a dispatch payload is frozen, a retry may be resolving an
            // accepted T3 launch whose response was lost. Topic edits made by
            // that already-running agent must not invalidate or replace it.
            if (null === $attempt['external_thread_id']
                && !is_array($run['_dispatch_request'] ?? null)
                && !$this->topicRunIsCurrentForDispatch($run)) {
                return;
            }
            $task = null;
        } else {
            $task = $this->record('tasks', (string) $run['task_id']);
            if ((int) $task['version'] !== (int) $run['snapshot']['task_revision']) {
                $run['state'] = 'failed';
                unset($run['_dispatch_retryable']);
                $run['status_reason'] = 'Die Aufgabe wurde nach Annahme des Auftrags geändert. Der eingefrorene Auftrag wurde nicht gestartet.';
                $this->store->save('runs', $run, 'run.dispatch_rejected_stale_task');

                return;
            }
        }
        if (null !== $attempt['external_thread_id']) {
            $this->observe($runId);

            return;
        }
        if (null !== $this->activeRecoveryGate()) {
            $this->stopDispatchForOwnerReview(
                $run,
                'Die Wiederherstellungsinventur sperrt den T3-Start. Prüfe den Auftrag in T3, bevor du einen neuen Lauf anforderst.',
                'run.recovery_inventory_manual_review_required',
            );

            return;
        }
        if ($this->maintenanceMode()) {
            $this->stopDispatchForOwnerReview(
                $run,
                'Der Wartungsmodus hat den T3-Start angehalten. Prüfe den Auftrag in T3, bevor du einen neuen Lauf anforderst.',
                'run.maintenance_dispatch_blocked',
            );

            return;
        }
        if (!$this->providerEnabledForRun($run, $attempt)) {
            $this->stopDispatchForOwnerReview(
                $run,
                'Der T3-Provider ist nicht verfügbar. Prüfe den Auftrag in T3, bevor du nach der Behebung einen neuen Lauf anforderst.',
                'run.bridge_provider_unavailable',
            );

            return;
        }
        $connection = $this->agentCatalog->connection((string) $attempt['connection_id']);
        if ('valid' !== $connection['auth_status']) {
            $run['state'] = 'auth_blocked';
            unset($run['_dispatch_retryable']);
            $run['status_reason'] = 'Die T3-Anmeldung fehlt oder ist abgelaufen. Melde dich erneut bei T3 an.';
            $this->store->save('runs', $run, 'run.auth_blocked');

            return;
        }
        if ((int) ($attempt['auth_epoch'] ?? 0) !== (int) $connection['auth_epoch']) {
            $run['state'] = 'reconciling';
            unset($run['_dispatch_retryable']);
            $run['status_reason'] = 'Seit der ungeklärten T3-Annahme wurde eine neue OAuth-Session eingerichtet. Der alte Start darf nicht in einem anderen T3-Namespace wiederholt werden.';
            $this->store->save('runs', $run, 'run.new_auth_namespace_reconciliation_required');
            $this->removeObservationSchedule($runId);

            return;
        }
        $binding = $this->agentCatalog->binding((string) $run['snapshot']['project_binding_id']);
        $payload = $run['_dispatch_request'] ?? null;
        if (!is_array($payload)) {
            $template = $run['_prompt_template'] ?? $this->agentCatalog->profile((string) $run['snapshot']['agent_profile_id'])['prompt_template'] ?? '';
            $message = $topicRun
                ? $this->topicDispatchMessage($run, (string) $template)
                : $this->dispatchMessage($run, (string) $task['key'], (string) $template);
            $payload = [
                'projectId' => (string) $binding['external_project_id'],
                'title' => ($topicRun
                    ? 'Falkenwarte · '.(string) $run['snapshot']['topic_title']
                    : 'Falkenwarte '.$task['key'])
                    .' · Versuch '.$attempt['attempt_no'],
                'message' => $message,
                'clientRequestId' => (string) $attempt['dispatch_id'],
            ];
            $target = $run['snapshot']['execution_target'];
            if (($target['mode'] ?? null) === 't3_reference_thread') {
                try {
                    $reference = $this->bridge->readThread($connection, $this->connectionToken($connection), (string) $target['reference_thread_id']);
                } catch (T3BridgeException $exception) {
                    $this->setRunBridgeFailure($run, $exception, true);
                    if (!$exception->authenticationFailure) {
                        throw $exception;
                    }

                    return;
                }
                if (($reference['projectId'] ?? $reference['project_id'] ?? null) !== $binding['external_project_id']) {
                    $run['state'] = 'auth_blocked';
                    unset($run['_dispatch_retryable']);
                    $run['status_reason'] = 'Der Referenzthread gehört nicht zum gebundenen T3-Projekt.';
                    $this->store->save('runs', $run, 'run.reference_target_invalid');

                    return;
                }
                $modelSelection = $reference['modelSelection'] ?? null;
                if (!is_array($modelSelection)
                    || !is_string($modelSelection['instanceId'] ?? null)
                    || '' === trim($modelSelection['instanceId'])
                    || !is_string($modelSelection['model'] ?? null)
                    || '' === trim($modelSelection['model'])
                    || $modelSelection['model'] !== trim($modelSelection['model'])) {
                    $run['state'] = 'auth_blocked';
                    unset($run['_dispatch_retryable']);
                    $run['status_reason'] = 'T3 liefert für den Referenzthread keine belegten Provider- und Modellreferenzen.';
                    $this->store->save('runs', $run, 'run.reference_target_invalid');

                    return;
                }
                $payload['modelSelection'] = ['instanceId' => $modelSelection['instanceId'], 'model' => $modelSelection['model']];
            } elseif (($target['mode'] ?? null) === 't3_provider_instance') {
                $instanceId = $target['provider_instance_id'] ?? null;
                $modelId = $target['model'] ?? null;
                $expectedRunVersion = (int) $run['version'];
                $expectedAttemptNo = (int) $attempt['attempt_no'];
                $expectedDispatchId = (string) $attempt['dispatch_id'];
                if (!is_string($instanceId) || '' === $instanceId || !is_string($modelId) || '' === $modelId) {
                    $this->failUnstartedProviderSelection(
                        $runId,
                        $expectedRunVersion,
                        $expectedAttemptNo,
                        $expectedDispatchId,
                    );

                    return;
                }
                $hasReasoningChoice = array_key_exists('reasoning', $target);
                $reasoningChoice = $target['reasoning'] ?? null;
                $reasoningOptionId = is_array($reasoningChoice) ? ($reasoningChoice['option_id'] ?? null) : null;
                $reasoningValue = is_array($reasoningChoice) ? ($reasoningChoice['value'] ?? null) : null;
                if ($hasReasoningChoice && (
                    !is_string($reasoningOptionId)
                    || '' === trim($reasoningOptionId)
                    || $reasoningOptionId !== trim($reasoningOptionId)
                    || mb_strlen($reasoningOptionId) > 128
                    || !is_string($reasoningValue)
                    || '' === trim($reasoningValue)
                    || $reasoningValue !== trim($reasoningValue)
                    || mb_strlen($reasoningValue) > 128
                )) {
                    $this->failUnstartedProviderSelection(
                        $runId,
                        $expectedRunVersion,
                        $expectedAttemptNo,
                        $expectedDispatchId,
                        'Die Reasoning-Auswahl der Agentrolle ist ungültig. Passe die Agentrolle an und starte einen neuen Auftrag.',
                    );

                    return;
                }

                try {
                    $token = $this->connectionToken($connection);
                    $capabilities = $this->bridge->capabilities($connection, $token);
                    $providers = $capabilities['providers'] ?? [];
                    $selection = $this->providerSelectionStatus($instanceId, $modelId, $providers);
                    if (!$selection['model_available'] && $selection['may_search']) {
                        $capabilities = $this->bridge->capabilities($connection, $token, mb_substr($modelId, 0, 200));
                        $providers = $capabilities['providers'] ?? [];
                        $selection = $this->providerSelectionStatus($instanceId, $modelId, $providers);
                    }
                } catch (T3BridgeException $exception) {
                    $currentRun = $this->currentProviderDispatchRun(
                        $runId,
                        $expectedRunVersion,
                        $expectedAttemptNo,
                        $expectedDispatchId,
                    );
                    if (null === $currentRun) {
                        return;
                    }
                    $this->setRunBridgeFailure($currentRun, $exception, true);
                    if (!$exception->authenticationFailure) {
                        throw $exception;
                    }

                    return;
                }

                $currentRun = $this->currentProviderDispatchRun(
                    $runId,
                    $expectedRunVersion,
                    $expectedAttemptNo,
                    $expectedDispatchId,
                );
                if (null === $currentRun) {
                    return;
                }
                if (!$selection['model_available']) {
                    $this->failUnstartedProviderSelection(
                        $runId,
                        $expectedRunVersion,
                        $expectedAttemptNo,
                        $expectedDispatchId,
                    );

                    return;
                }

                if ($hasReasoningChoice && !$this->providerModelSupportsReasoning(
                    $selection['reasoning'] ?? null,
                    (string) $reasoningOptionId,
                    (string) $reasoningValue,
                )) {
                    $this->failUnstartedProviderSelection(
                        $runId,
                        $expectedRunVersion,
                        $expectedAttemptNo,
                        $expectedDispatchId,
                        'Die gewählte Reasoning-Stufe ist für das bestätigte T3-Modell nicht mehr verfügbar. Passe die Agentrolle an und starte einen neuen Auftrag.',
                    );

                    return;
                }

                $run = $currentRun;
                $attempt = $this->attempt($run, $expectedAttemptNo);
                $payload['modelSelection'] = ['instanceId' => $instanceId, 'model' => $modelId];
                if ($hasReasoningChoice) {
                    $payload['modelSelection']['options'] = [[
                        'id' => $reasoningOptionId,
                        'value' => $reasoningValue,
                    ]];
                }
            }
            $dispatchRequest = DispatchRequest::fromPayload($payload);
            $payload = $dispatchRequest->payload;
            if ($topicRun) {
                $run = $this->store->atomic(function () use ($runId, $dispatchRequest, $attempt): ?array {
                    $current = $this->store->find('runs', $runId);
                    if (null === $current
                        || (int) $current['attempt_no'] !== (int) $attempt['attempt_no']
                        || !in_array($current['state'], ['queued', 'dispatching', 'reconciling', 'result_reported'], true)
                        || (in_array($current['state'], ['dispatching', 'reconciling', 'result_reported'], true) && empty($current['_dispatch_retryable']))) {
                        return null;
                    }

                    $currentAttempt = $this->attempt($current, (int) $current['attempt_no']);
                    if (($currentAttempt['dispatch_id'] ?? null) !== ($attempt['dispatch_id'] ?? null)
                        || null !== ($currentAttempt['external_thread_id'] ?? null)) {
                        return null;
                    }

                    // A concurrent dispatcher may already have frozen this
                    // attempt. Its exact payload and key are authoritative.
                    if (is_array($current['_dispatch_request'] ?? null)) {
                        return $current;
                    }

                    // Revalidate approval and topic revision in the same
                    // transaction that freezes the first external payload.
                    if (!$this->topicRunIsCurrentForDispatch($current)) {
                        return null;
                    }

                    $currentAttempt['request_sha256'] = $dispatchRequest->sha256();
                    $attempts = $current['attempts'];
                    $attempts[$currentAttempt['attempt_no'] - 1] = $currentAttempt;
                    $current['attempts'] = $attempts;
                    $current['_dispatch_request'] = $dispatchRequest->payload;
                    $current['state'] = 'dispatching';
                    $current['_dispatch_retryable'] = true;
                    $current['status_reason'] = null;

                    return $this->store->save('runs', $current, 'run.dispatch_prepared');
                });
                if (null === $run) {
                    return;
                }
                $attempt = $this->attempt($run, (int) $run['attempt_no']);
                $payload = $run['_dispatch_request'];
            } else {
                $attempt['request_sha256'] = $dispatchRequest->sha256();
                $attempts = $run['attempts'];
                $attempts[$attempt['attempt_no'] - 1] = $attempt;
                $run['attempts'] = $attempts;
                $run['_dispatch_request'] = $payload;
                $run['state'] = 'dispatching';
                $run['_dispatch_retryable'] = true;
                $run['status_reason'] = null;
                $run = $this->store->save('runs', $run, 'run.dispatch_prepared');
            }
        }
        $dispatchRequest = DispatchRequest::fromPayload($payload);
        if (!hash_equals((string) $attempt['request_sha256'], $dispatchRequest->sha256())) {
            $run['state'] = 'reconciling';
            unset($run['_dispatch_retryable']);
            $run['status_reason'] = 'Der gespeicherte T3-Dispatch stimmt nicht mehr mit seinem unveränderlichen Requesthash überein.';
            $this->store->save('runs', $run, 'run.dispatch_payload_conflict');

            return;
        }
        $payload = $dispatchRequest->payload;
        $run['state'] = 'dispatching';
        $run['_dispatch_retryable'] = true;
        $this->store->save('runs', $run, 'run.dispatch_attempted');

        try {
            $result = $this->bridge->launch($connection, $this->connectionToken($connection), $payload);
        } catch (T3BridgeException $exception) {
            $this->setRunBridgeFailure($run, $exception, true);
            if (!$exception->authenticationFailure) {
                throw $exception;
            }

            return;
        }
        $threadId = $result['threadId'] ?? $result['thread_id'] ?? null;
        if (!is_string($threadId) || '' === $threadId) {
            $run['state'] = 'reconciling';
            unset($run['_dispatch_retryable']);
            $run['status_reason'] = 'T3 hat die Anfrage ohne gültige Threadreferenz beantwortet.';
            $this->store->save('runs', $run, 'run.launch_response_invalid');
            throw new T3BridgeException('T3 hat keine gültige Thread-ID geliefert.');
        }
        if (($result['projectId'] ?? $result['project_id'] ?? $binding['external_project_id']) !== $binding['external_project_id']) {
            $run['state'] = 'reconciling';
            unset($run['_dispatch_retryable']);
            $run['status_reason'] = 'Die T3-Antwort verweist auf ein anderes Projekt als der eingefrorene Dispatch.';
            $this->store->save('runs', $run, 'run.launch_response_mismatch');
            throw new T3BridgeException('Die T3-Antwort stimmt nicht mit dem ProjectBinding überein.');
        }
        $current = $this->record('runs', $runId);
        $currentAttempt = $this->attempt($current, (int) $attempt['attempt_no']);
        $currentAttempt['external_thread_id'] = $threadId;
        $currentAttempt['external_dispatch_run_id'] = isset($result['runId']) ? (string) $result['runId'] : (isset($result['run_id']) ? (string) $result['run_id'] : null);
        $currentAttempt['remote_status'] = (string) ($result['status'] ?? 'unknown');
        $currentAttempt['started_at'] = $this->store->now();
        $attempts = $current['attempts'];
        $attempts[$currentAttempt['attempt_no'] - 1] = $currentAttempt;
        $current['attempts'] = $attempts;
        unset($current['_dispatch_retryable']);
        $current['state'] = !empty($current['report_ids']) ? 'result_reported' : 'running';
        $current['status_reason'] = null;
        $this->store->save('runs', $current, 'run.external_launch_accepted');
        $this->scheduleObservation($runId);
        $this->store->enqueue('run.observe', ['run_id' => $runId]);
    }

    /** @param list<array<string, mixed>> $providers @return array{model_available: bool, may_search: bool, reasoning?: array<string, mixed>} */
    private function providerSelectionStatus(string $instanceId, string $modelId, array $providers): array
    {
        foreach ($providers as $provider) {
            if (($provider['provider_instance_id'] ?? null) !== $instanceId) {
                continue;
            }

            $available = true === ($provider['available'] ?? false);
            $modelAvailable = false;
            $reasoning = null;
            foreach (($provider['models'] ?? []) as $model) {
                if (is_array($model) && ($model['id'] ?? null) === $modelId) {
                    $modelAvailable = true;
                    $reasoning = is_array($model['reasoning'] ?? null) ? $model['reasoning'] : null;
                    break;
                }
            }
            $omittedModels = $provider['omitted_models'] ?? null;

            $status = [
                'model_available' => $available && $modelAvailable,
                // T3 omits the field when its complete catalog contains no more models.
                'may_search' => $available && is_int($omittedModels) && $omittedModels > 0,
            ];
            if (null !== $reasoning) {
                $status['reasoning'] = $reasoning;
            }

            return $status;
        }

        return ['model_available' => false, 'may_search' => false];
    }

    private function providerModelSupportsReasoning(mixed $reasoning, string $optionId, string $value): bool
    {
        return is_array($reasoning)
            && ($reasoning['option_id'] ?? null) === $optionId
            && is_array($reasoning['values'] ?? null)
            && in_array($value, $reasoning['values'], true);
    }

    /** @return array<string, mixed>|null */
    private function currentProviderDispatchRun(
        string $runId,
        int $expectedRunVersion,
        int $expectedAttemptNo,
        string $expectedDispatchId,
    ): ?array {
        $run = $this->store->find('runs', $runId);
        if (null === $run
            || (int) $run['version'] !== $expectedRunVersion
            || (int) $run['attempt_no'] !== $expectedAttemptNo
            || !in_array($run['state'], ['queued', 'dispatching', 'reconciling', 'result_reported'], true)
            || is_array($run['_dispatch_request'] ?? null)) {
            return null;
        }

        $attempt = $this->attempt($run, $expectedAttemptNo);
        if (($attempt['dispatch_id'] ?? null) !== $expectedDispatchId || null !== ($attempt['external_thread_id'] ?? null)) {
            return null;
        }

        return $run;
    }

    private function failUnstartedProviderSelection(
        string $runId,
        int $expectedRunVersion,
        int $expectedAttemptNo,
        string $expectedDispatchId,
        ?string $statusReason = null,
    ): void {
        $this->store->atomic(function () use ($runId, $expectedRunVersion, $expectedAttemptNo, $expectedDispatchId, $statusReason): void {
            $run = $this->currentProviderDispatchRun($runId, $expectedRunVersion, $expectedAttemptNo, $expectedDispatchId);
            if (null === $run) {
                return;
            }

            $run['state'] = 'failed';
            unset($run['_dispatch_retryable']);
            $run['status_reason'] = $statusReason ?? 'Die gewählte T3-Providerinstanz oder das Modell ist in der gebundenen Verbindung nicht mehr verfügbar. Passe die Agentrolle an und starte einen neuen Auftrag.';
            $attempt = $this->attempt($run, $expectedAttemptNo);
            $attempt['ended_at'] ??= $this->store->now();
            $attempts = $run['attempts'];
            $attempts[$attempt['attempt_no'] - 1] = $attempt;
            $run['attempts'] = $attempts;
            $run = $this->store->save('runs', $run, 'run.dispatch_rejected_provider_selection');
            $this->removeObservationSchedule((string) $run['id']);
        });
    }

    /** @param array<string, mixed> $run */
    private function stopDispatchForOwnerReview(array $run, string $reason, string $event): void
    {
        $current = $this->record('runs', (string) $run['id']);
        $attempt = $this->attempt($current, (int) $current['attempt_no']);
        $requestMayHaveReachedT3 = is_array($current['_dispatch_request'] ?? null)
            || null !== ($attempt['external_thread_id'] ?? null);
        unset($current['_dispatch_retryable']);
        $current['state'] = $requestMayHaveReachedT3 ? 'reconciling' : 'failed';
        $current['status_reason'] = $reason;
        $this->store->save('runs', $current, $event);
        $this->removeObservationSchedule((string) $current['id']);
    }

    private function observe(string $runId): void
    {
        $run = $this->record('runs', $runId);
        if (!in_array($run['state'], self::ACTIVE_RUN_STATES, true)) {
            return;
        }
        $cancelIntent = $run['_cancel_intent'] ?? null;
        $attempt = $this->attempt($run, (int) $run['attempt_no']);
        if (
            is_array($cancelIntent)
            && 'requested' === ($cancelIntent['state'] ?? null)
            && null !== $attempt['external_thread_id']
        ) {
            return;
        }
        if (
            in_array($run['state'], ['verifying', 'result_reported'], true)
            && !is_array($cancelIntent)
            && null !== ($attempt['ended_at'] ?? null)
            && in_array(strtolower((string) $attempt['remote_status']), ['completed', 'succeeded', 'success'], true)
        ) {
            // T3 has settled this attempt. Only local reports, evidence and decisions can advance it.
            $this->store->atomic(function () use ($runId, $run): void {
                $current = $this->record('runs', $runId);
                if ($current['version'] === $run['version']) {
                    $this->completeRunIfReported($current);
                }
            });

            return;
        }
        if (null === $attempt['external_thread_id']) {
            if (is_array($cancelIntent) && 'requested' === ($cancelIntent['state'] ?? null)) {
                $run['_cancel_requested_unknown_external'] = true;
                $run['_cancel_intent']['state'] = 'unknown_external';
                $run['state'] = 'reconciling';
                $run['status_reason'] = 'Der externe Startausgang ist ungeklärt. Abbruchwirkung wird vor einer Freigabe des Ausführungsplatzes abgeglichen.';
                $this->store->save('runs', $run, 'run.cancel_reconciliation_required');
                $this->store->enqueue('run.reconcile', ['run_id' => $runId]);
                $this->removeObservationSchedule($runId);

                return;
            }
            if (!empty($run['_cancel_requested_unknown_external'])) {
                // Replaying a keyed launch could start work the owner already asked to stop.
                $this->removeObservationSchedule($runId);

                return;
            }
            if (in_array($run['state'], ['queued', 'dispatching'], true)) {
                return;
            }
            $connection = $this->agentCatalog->connection((string) $attempt['connection_id']);
            if (null !== $this->activeRecoveryGate()) {
                $run['state'] = 'reconciling';
                $run['status_reason'] = 'Der externe Start besitzt keine bestätigte T3-Threadreferenz. Die Wiederherstellungsinventur benötigt eine ausdrückliche Eigentümerklärung.';
                $this->store->save('runs', $run, 'run.recovery_inventory_manual_review_required');
                $this->removeObservationSchedule($runId);

                return;
            }
            if ((int) ($attempt['auth_epoch'] ?? 0) !== (int) $connection['auth_epoch']) {
                $run['state'] = 'reconciling';
                $run['status_reason'] = 'Seit der ungeklärten T3-Annahme wurde eine neue OAuth-Session eingerichtet. Der alte Start darf nicht in einem anderen T3-Namespace wiederholt werden.';
                $this->store->save('runs', $run, 'run.new_auth_namespace_reconciliation_required');
                $this->removeObservationSchedule($runId);

                return;
            }
            $run['status_reason'] = 'Der T3-Start hat noch keine bestätigte Threadreferenz. Falkenwarte startet den Auftrag nicht erneut. Prüfe den Ausgang in T3 und gib diesen Lauf danach bei Bedarf auf.';
            $this->store->save('runs', $run, 'run.dispatch_owner_review_required');
            $this->removeObservationSchedule($runId);

            return;
        }
        $connection = $this->agentCatalog->connection((string) $attempt['connection_id']);
        try {
            $remote = $this->bridge->readThread(
                $connection,
                $this->connectionToken($connection),
                (string) $attempt['external_thread_id'],
                isset($attempt['external_dispatch_run_id']) ? (string) $attempt['external_dispatch_run_id'] : null,
            );
        } catch (T3BridgeException $exception) {
            $this->setRunBridgeFailure($run, $exception);
            if (!$exception->authenticationFailure) {
                throw $exception;
            }

            return;
        }
        $readCancelIntentId = is_array($cancelIntent) ? ($cancelIntent['id'] ?? null) : null;
        $readCancelIntentState = is_array($cancelIntent) ? ($cancelIntent['state'] ?? null) : null;
        $readCancelStatus = is_array($cancelIntent) ? ($cancelIntent['interrupt_status'] ?? null) : null;
        $this->store->atomic(function () use ($runId, $remote, $readCancelIntentId, $readCancelIntentState, $readCancelStatus): void {
            $run = $this->record('runs', $runId);
            if (!in_array($run['state'], self::ACTIVE_RUN_STATES, true)) {
                return;
            }
            $currentCancelIntent = $run['_cancel_intent'] ?? null;
            if (
                (is_array($currentCancelIntent) ? ($currentCancelIntent['id'] ?? null) : null) !== $readCancelIntentId
                || (is_array($currentCancelIntent) ? ($currentCancelIntent['state'] ?? null) : null) !== $readCancelIntentState
                || (is_array($currentCancelIntent) ? ($currentCancelIntent['interrupt_status'] ?? null) : null) !== $readCancelStatus
            ) {
                // The external read began before a new cancellation request or before its interrupt was sent.
                return;
            }
            $awaitingCancelConfirmation = is_array($currentCancelIntent) && 'awaiting_confirmation' === ($currentCancelIntent['state'] ?? null);
            $attempt = $this->attempt($run, (int) $run['attempt_no']);
            $observedStatus = (string) ($remote['status'] ?? $remote['run']['status'] ?? 'unknown');
            $interruptConfirmedCancellation = $awaitingCancelConfirmation && in_array($readCancelStatus, ['cancelled', 'canceled', 'interrupted'], true);
            $attempt['remote_status'] = $interruptConfirmedCancellation ? $readCancelStatus : $observedStatus;
            $attempt['external_observed_run_id'] = isset($remote['runId'])
                ? (string) $remote['runId']
                : (isset($remote['run']['id'])
                    ? (string) $remote['run']['id']
                    : $attempt['external_dispatch_run_id']);
            $attempt['last_observed_at'] = $this->store->now();
            $attempts = $run['attempts'];
            $attempts[$attempt['attempt_no'] - 1] = $attempt;
            $run['attempts'] = $attempts;
            $run['last_observed_at'] = $attempt['last_observed_at'];
            $run = $this->store->save('runs', $run, 'run.external_observed');
            $status = strtolower((string) $attempt['remote_status']);
            $remoteStillActive = in_array($status, [
                'running', 'in_progress', 'streaming', 'queued', 'pending', 'accepted',
                'cancel_requested', 'interrupt_requested', 'waiting_input', 'needs_input', 'input_required',
            ], true);
            if ($awaitingCancelConfirmation && $remoteStillActive) {
                $run['state'] = 'cancel_requested';
                $run['status_reason'] = 'T3 hat den angeforderten Abbruch noch nicht bestätigt.';
            } elseif (in_array($status, ['running', 'in_progress', 'streaming'], true)) {
                $run['state'] = 'running';
                $run['status_reason'] = null;
            } elseif (in_array($status, ['queued', 'pending', 'accepted'], true)) {
                $run['state'] = 'queued';
                $run['status_reason'] = null;
            } elseif (in_array($status, ['waiting_input', 'needs_input', 'input_required'], true)) {
                $run['state'] = 'waiting_input';
                $pending = $remote['pendingInput'] ?? $remote['pending_input'] ?? null;
                if (is_array($pending)) {
                    $run['pending_input'] = $this->normalizePendingInput($pending);
                }
                $run['status_reason'] = 'T3 wartet auf eine Eingabe. Berechtigungsanfragen müssen in T3 beantwortet werden.';
            } elseif (in_array($status, ['completed', 'succeeded', 'success'], true)) {
                unset($run['_cancel_intent']);
                $run['state'] = 'verifying';
                $attempt['ended_at'] = $this->store->now();
                $attempts = $run['attempts'];
                $attempts[$attempt['attempt_no'] - 1] = $attempt;
                $run['attempts'] = $attempts;
                $run['status_reason'] = 'T3 hat den Lauf beendet. Die passende Agentmeldung wird noch abgeglichen.';
            } elseif (in_array($status, ['failed', 'error'], true)) {
                unset($run['_cancel_intent']);
                $run['state'] = 'failed';
                $run['status_reason'] = 'T3 hat einen Fehler gemeldet.';
                $attempt['ended_at'] = $this->store->now();
                $attempts = $run['attempts'];
                $attempts[$attempt['attempt_no'] - 1] = $attempt;
                $run['attempts'] = $attempts;
            } elseif (in_array($status, ['cancelled', 'canceled', 'interrupted'], true)) {
                unset($run['_cancel_intent']);
                $run['state'] = 'cancelled';
                $run['status_reason'] = 'T3 hat den Abbruch bestätigt.';
                $attempt['ended_at'] = $this->store->now();
                $attempts = $run['attempts'];
                $attempts[$attempt['attempt_no'] - 1] = $attempt;
                $run['attempts'] = $attempts;
            } else {
                $run['state'] = 'reconciling';
                $run['status_reason'] = 'T3 meldet einen unbekannten Zustand. Der Ausführungsplatz bleibt bis zur Klärung belegt.';
            }
            $run = $this->store->save('runs', $run, 'run.state_observed');
            if ('verifying' === $run['state']) {
                $this->completeRunIfReported($run);
            }
            $current = $this->store->find('runs', $runId);
            if (null !== $current && in_array($current['state'], self::ACTIVE_RUN_STATES, true)) {
                $this->scheduleObservation($runId);
            } else {
                $this->removeObservationSchedule($runId);
            }
        });
    }

    private function performCancel(string $runId): void
    {
        $run = $this->record('runs', $runId);
        if (!in_array($run['state'], self::ACTIVE_RUN_STATES, true)) {
            return;
        }
        $attempt = $this->attempt($run, (int) $run['attempt_no']);
        $cancelIntent = $run['_cancel_intent'] ?? null;
        if (!is_array($cancelIntent) || (int) ($cancelIntent['attempt_no'] ?? 0) !== (int) $run['attempt_no']) {
            $run = $this->requestCancellation($run, (string) ($run['status_reason'] ?? 'T3-Abbruch angefordert.'), 'run.cancel_intent_recorded');
            $cancelIntent = $run['_cancel_intent'];
        }
        if ('awaiting_confirmation' === ($cancelIntent['state'] ?? null)) {
            return;
        }
        if (null === $attempt['external_thread_id'] || null === $attempt['external_dispatch_run_id']) {
            $run['_cancel_requested_unknown_external'] = true;
            $run['_cancel_intent']['state'] = 'unknown_external';
            $run['state'] = 'reconciling';
            $run['status_reason'] = 'Der externe Startausgang ist ungeklärt. Abbruchwirkung wird vor einer Freigabe des Ausführungsplatzes abgeglichen.';
            $this->store->save('runs', $run, 'run.cancel_reconciliation_required');
            $this->store->enqueue('run.reconcile', ['run_id' => $runId]);

            return;
        }
        if (null !== $this->activeRecoveryGate()) {
            $run['status_reason'] = 'Die Wiederherstellungsinventur hält den T3-Abbruch an. Der Abbruch bleibt offen; fordere ihn nach der Inventur erneut an.';
            $this->store->save('runs', $run, 'run.cancel_blocked_for_recovery');

            return;
        }
        if (!$this->canSendCancellation($run, $attempt)) {
            $run['status_reason'] = 'Der T3-Provider ist nicht verfügbar. Der Abbruch bleibt offen und wurde nicht zugestellt; fordere ihn nach der Behebung erneut an.';
            $this->store->save('runs', $run, 'run.cancel_provider_unavailable');

            return;
        }
        $connection = $this->agentCatalog->connection((string) $attempt['connection_id']);
        try {
            $interrupt = $this->bridge->interrupt($connection, $this->connectionToken($connection), (string) $attempt['external_thread_id'], (string) $attempt['external_dispatch_run_id']);
        } catch (T3BridgeException $exception) {
            $this->setRunBridgeFailure($run, $exception);
            if (!$exception->authenticationFailure) {
                throw $exception;
            }

            return;
        }
        $interruptStatus = strtolower((string) ($interrupt['status'] ?? ''));
        $interruptMatchesAttempt = ($interrupt['threadId'] ?? null) === $attempt['external_thread_id']
            && ($interrupt['runId'] ?? null) === $attempt['external_dispatch_run_id'];
        $startedIntentState = $cancelIntent['state'] ?? null;
        $this->store->atomic(function () use ($runId, $attempt, $cancelIntent, $startedIntentState, $interruptStatus, $interruptMatchesAttempt): void {
            $current = $this->record('runs', $runId);
            if (!in_array($current['state'], self::ACTIVE_RUN_STATES, true)) {
                return;
            }
            $currentIntent = $current['_cancel_intent'] ?? null;
            if (!is_array($currentIntent) || ($currentIntent['id'] ?? null) !== ($cancelIntent['id'] ?? null)) {
                return;
            }
            $currentAttempt = $this->attempt($current, (int) $current['attempt_no']);
            if ($currentAttempt['external_thread_id'] !== $attempt['external_thread_id']
                || $currentAttempt['external_dispatch_run_id'] !== $attempt['external_dispatch_run_id']) {
                return;
            }
            $replyConfirmsCancellation = $interruptMatchesAttempt && in_array($interruptStatus, ['cancelled', 'canceled', 'interrupted'], true);
            if ('awaiting_confirmation' === ($currentIntent['state'] ?? null)) {
                $alreadyConfirmed = in_array($currentIntent['interrupt_status'] ?? null, ['cancelled', 'canceled', 'interrupted'], true);
                if (!$alreadyConfirmed && $replyConfirmsCancellation) {
                    $current['_cancel_intent']['interrupt_status'] = $interruptStatus;
                }
            } elseif (($currentIntent['state'] ?? null) === $startedIntentState) {
                $current['_cancel_intent']['state'] = 'awaiting_confirmation';
                $current['_cancel_intent']['interrupt_status'] = $interruptMatchesAttempt && '' !== $interruptStatus ? $interruptStatus : null;
                $current['_cancel_intent']['interrupt_sent_at'] = $this->store->now();
                $current['state'] = 'cancel_requested';
            } else {
                return;
            }
            $this->store->save('runs', $current, 'run.cancel_awaiting_confirmation');
            $this->store->enqueue('run.observe', ['run_id' => $runId]);
        });
    }

    /** @param array<string, mixed> $run @return array<string, mixed> */
    private function requestCancellation(array $run, string $reason, string $event): array
    {
        unset($run['_dispatch_retryable']);
        $attemptNo = (int) $run['attempt_no'];
        $intent = $run['_cancel_intent'] ?? null;
        if (!is_array($intent) || (int) ($intent['attempt_no'] ?? 0) !== $attemptNo) {
            $run['_cancel_intent'] = [
                'id' => $this->store->id(),
                'attempt_no' => $attemptNo,
                'state' => 'requested',
            ];
        }
        $run['state'] = 'cancel_requested';
        $run['status_reason'] = $reason;

        return $this->store->save('runs', $run, $event);
    }

    /** Request confirmed T3 cancellation for active runs owned by a draining provider. */
    public function requestCancelForProvider(string $providerId, string $reason): int
    {
        if (!$this->agentCatalog->providerAllowsDrainCancellation($providerId)) {
            return 0;
        }

        return $this->store->atomic(function () use ($providerId, $reason): int {
            $requested = 0;
            foreach ($this->store->all('runs') as $run) {
                if (($run['snapshot']['bridge_plugin_id'] ?? null) !== $providerId
                    || !in_array($run['state'] ?? null, self::ACTIVE_RUN_STATES, true)) {
                    continue;
                }
                if (!empty($run['_provider_drain_cancel_requested'])) {
                    continue;
                }

                $run['_provider_drain_cancel_requested'] = true;
                $this->requestCancellation($run, $reason, 'run.provider_drain_cancel_requested');
                $this->store->enqueue('run.cancel', ['run_id' => $run['id']]);
                ++$requested;
            }

            return $requested;
        });
    }

    private function performInput(string $runId, string $inputId): void
    {
        $run = $this->record('runs', $runId);
        $input = $this->record('run_inputs', $inputId);
        if ($input['run_id'] !== $runId || 'queued' !== $input['status']) {
            return;
        }
        if (!in_array($run['state'], ['waiting_input', 'running'], true)) {
            $reason = 'Der Lauf nimmt keine Eingaben mehr an. Die Eingabe wurde nicht zugestellt; prüfe den Lauf und sende sie bei Bedarf erneut.';
            $run['status_reason'] = $reason;
            $this->store->save('runs', $run, 'run.input_not_pending');
            $this->failInputDelivery($run, $input, $reason);

            return;
        }
        $attempt = $this->attempt($run, (int) $input['attempt_no']);
        if (null === $attempt['external_thread_id']) {
            $reason = 'Die T3-Threadzuordnung fehlt. Die Antwort wurde nicht zugestellt; kläre zuerst den Lauf und sende sie danach erneut.';
            $run['state'] = 'reconciling';
            $run['status_reason'] = $reason;
            $this->store->save('runs', $run, 'run.input_reconciliation_required');
            $this->failInputDelivery($run, $input, $reason);
            $this->store->enqueue('run.reconcile', ['run_id' => $runId]);
            throw new T3BridgeException('Es gibt noch keine bestätigte T3-Threadzuordnung für die Eingabe.');
        }
        $body = $input['body'];
        $message = ($body['type'] ?? null) === 'message'
            ? (string) $body['message']
            : "Antwort auf die Falkenwarte-Rückfrage:\n".implode("\n", array_map(static fn (array $answer): string => $answer['question_id'].': '.implode('; ', $answer['values']), $body['answers']));
        $connection = $this->agentCatalog->connection((string) $attempt['connection_id']);
        if (!$this->providerEnabledForRun($run, $attempt)) {
            $reason = 'Der T3-Provider ist nicht verfügbar. Die Eingabe wurde nicht zugestellt und wird nicht automatisch nachgesendet.';
            $run['status_reason'] = $reason;
            $this->store->save('runs', $run, 'run.input_provider_unavailable');
            $this->failInputDelivery($run, $input, $reason);

            return;
        }
        try {
            $result = $this->bridge->send($connection, $this->connectionToken($connection), (string) $attempt['external_thread_id'], $message, (string) $input['id']);
        } catch (T3BridgeException $exception) {
            $this->setRunBridgeFailure($run, $exception);
            if ($exception->authenticationFailure) {
                $this->failInputDelivery($run, $input, 'Die T3-Anmeldung fehlt oder ist abgelaufen. Die Eingabe wurde nicht zugestellt; melde dich erneut an und sende sie danach erneut.');
            } else {
                throw $exception;
            }

            return;
        }
        $input['status'] = 'sent';
        $input['failure_reason'] = null;
        $input['sent_at'] = $this->store->now();
        $input['external_message_id'] = $result['messageId'] ?? $result['message_id'] ?? null;
        $this->store->save('run_inputs', $input, 'run.input_sent');
        if (isset($result['runId']) || isset($result['run_id'])) {
            $attempt['external_dispatch_run_id'] = (string) ($result['runId'] ?? $result['run_id']);
            $attempts = $run['attempts'];
            $attempts[$attempt['attempt_no'] - 1] = $attempt;
            $run['attempts'] = $attempts;
        }
        $run['state'] = 'running';
        $run['pending_input'] = null;
        $run['status_reason'] = null;
        $this->store->save('runs', $run, 'run.input_delivered');
        $this->store->enqueue('run.observe', ['run_id' => $runId]);
    }

    /** @param array<string, mixed> $run @param array<string, mixed> $input */
    private function failInputDelivery(array $run, array $input, string $reason): void
    {
        $input['status'] = 'failed';
        $input['failure_reason'] = $reason;
        $this->store->save('run_inputs', $input, 'run.input_failed');
    }

    private function completeRunIfReported(array $run): void
    {
        $report = $this->currentReport($run, false);
        if (null === $report) {
            $run['state'] = 'verifying';
            $run['status_reason'] = 'T3 hat den Lauf beendet. Die Agentmeldung steht noch aus.';
            $this->store->save('runs', $run, 'run.report_required');

            return;
        }

        $attempt = $this->attempt($run, (int) $run['attempt_no']);
        $attempt['ended_at'] ??= $this->store->now();
        $attempts = $run['attempts'];
        $attempts[$attempt['attempt_no'] - 1] = $attempt;
        $run['attempts'] = $attempts;
        if (empty($report['accepted_for_reconciliation'])) {
            $run['state'] = 'failed';
            $run['status_reason'] = isset($run['topic_id'])
                ? 'Die Agentmeldung bezieht sich nicht auf die unveränderliche Themenrevision dieses Laufs.'
                : 'Die Agentmeldung bezieht sich auf einen überholten Ticketstand.';
            $this->store->save('runs', $run, 'run.report_stale');

            return;
        }

        if ('reported_success' !== ($report['outcome'] ?? null)) {
            $run['state'] = 'failed';
            $run['status_reason'] = match ($report['outcome'] ?? null) {
                'needs_changes' => 'Der Agent meldet, dass weitere Änderungen erforderlich sind.',
                'blocked' => 'Der Agent meldet, dass die Aufgabe blockiert ist.',
                default => 'Der Agent meldet, dass die Ausführung fehlgeschlagen ist.',
            };
            $this->store->save('runs', $run, 'run.report_requires_owner_follow_up');

            return;
        }

        $run['state'] = 'succeeded';
        $run['status_reason'] = null;
        $this->store->save('runs', $run, 'run.succeeded');
    }

    private function setRunBridgeFailure(array $run, T3BridgeException $exception, bool $dispatchRetryable = false): void
    {
        $run['state'] = $exception->authenticationFailure ? 'auth_blocked' : 'reconciling';
        if ($dispatchRetryable && !$exception->authenticationFailure) {
            $run['_dispatch_retryable'] = true;
        } else {
            unset($run['_dispatch_retryable']);
        }
        $run['status_reason'] = $exception->getMessage();
        $this->store->save('runs', $run, $exception->authenticationFailure ? 'run.auth_blocked' : 'run.reconciliation_required');
        if ($exception->authenticationFailure) {
            $this->removeObservationSchedule((string) $run['id']);
        }
    }

    /** @param array<string, mixed> $p @return array<string, mixed> */
    private function getHandoff(string $taskId, array $p, Actor $actor): array
    {
        $task = $this->record('tasks', $taskId);
        $actor->requireProject((string) $task['project_id']);
        $run = isset($p['source_run_id']) ? $this->store->find('runs', (string) $p['source_run_id']) : null;
        if (isset($p['source_run_id']) && (null === $run || $run['task_id'] !== $taskId || $run['project_id'] !== $task['project_id'])) {
            throw new Problem(404, 'resource_not_found', 'Der angeforderte Ausgangslauf gehört nicht zu dieser Aufgabe.');
        }
        $report = null === $run ? null : $this->currentReport($run, false);
        $evidence = array_values(array_filter(
            $this->store->all('evidence', (string) $task['project_id']),
            static fn (array $item): bool => $item['task_id'] === $taskId
                && (null === $run || $item['run_id'] === $run['id'])
                && 'rejected' !== ($item['review_status'] ?? null),
        ));
        $collections = array_values(array_filter(
            $this->store->all('link_collections', (string) $task['project_id']),
            static fn (array $collection): bool => $collection['task_id'] === $taskId,
        ));
        $taskFields = [
            'id', 'project_id', 'key', 'title', 'description', 'task_type', 'priority', 'due_at',
            'status_id', 'status_category', 'criteria', 'depends_on_task_ids', 'blocked', 'blocker_reason',
            'requested_role', 'agent_profile_id', 'custom_fields', 'link_collection_ids', 'version',
            'created_at', 'updated_at',
        ];
        $publicTask = $this->store->redact(array_intersect_key($task, array_flip($taskFields)));
        $publicReport = null === $report ? null : [
            'id' => $report['id'],
            'outcome' => $report['outcome'],
            'summary' => $report['summary'],
            'evidence_ids' => array_values($report['evidence_ids'] ?? []),
            'open_questions' => array_values($report['_open_questions'] ?? []),
        ];

        return [
            'task' => $publicTask,
            'source_run_id' => $run['id'] ?? null,
            'previous_report' => $publicReport,
            'context_summary' => trim((string) $task['title']."\n\n".(string) $task['description']),
            'reported_evidence' => array_map($this->store->redact(...), $evidence),
            'link_collections' => array_map($this->store->redact(...), $collections),
        ];
    }

    /** @param array<string, mixed> $payload */
    private function restoreInventory(array $payload): void
    {
        $this->store->atomic(function () use ($payload): void {
            $requestId = (string) ($payload['request_id'] ?? $payload['backup_id'] ?? 'restore-unknown');
            foreach ($this->store->all('recovery_gates') as $existing) {
                if (($existing['request_id'] ?? null) === $requestId) {
                    return;
                }
            }
            $gate = $this->store->save('recovery_gates', [
                'request_id' => $requestId, 'backup_id' => $payload['backup_id'] ?? null,
                'reason' => $payload['reason'] ?? 'Wiederherstellung abgeschlossen.',
                'requested_by' => $payload['requested_by'] ?? null, 'requested_at' => $payload['requested_at'] ?? $this->store->now(),
                'completed_at' => $payload['completed_at'] ?? $this->store->now(), 'database_sha256' => $payload['database_sha256'] ?? null,
                'status' => 'inventory_required', 'inventory_confirmed_at' => null, 'released_at' => null,
            ], 'recovery.inventory_required');
            foreach ($this->store->all('runs') as $run) {
                if (!in_array($run['state'], self::ACTIVE_RUN_STATES, true)) {
                    continue;
                }
                $run['state'] = 'reconciling';
                $run['status_reason'] = 'Nach einer Wiederherstellung wird der externe T3-Lauf abgeglichen.';
                $this->store->save('runs', $run, 'run.reconciliation_required');
                $attempt = $run['attempts'][$run['attempt_no'] - 1] ?? [];
                $entry = $this->store->save('recovery_entries', [
                    'gate_id' => $gate['id'], 'project_id' => $run['project_id'], 'connection_id' => $attempt['connection_id'] ?? null,
                    'bridge_plugin_id' => $run['snapshot']['bridge_plugin_id']
                        ?? (is_string($attempt['connection_id'] ?? null)
                            ? $this->agentCatalog->providerIdForConnection($attempt['connection_id'])
                            : null),
                    'run_id' => $run['id'],
                    'external_thread_id' => $attempt['external_thread_id'] ?? null,
                    'external_run_id' => $attempt['external_dispatch_run_id'] ?? null,
                    'entry_kind' => 'known_run',
                    'status' => 'pending',
                    'disposition' => null,
                    'reason' => null,
                ], 'recovery.known_run_added');
                if (is_string($attempt['external_thread_id'] ?? null) && '' !== $attempt['external_thread_id']) {
                    $this->store->enqueue('run.reconcile', ['run_id' => $run['id']]);
                }
            }
            foreach ($this->agentCatalog->activeBindings() as $binding) {
                if (!$binding['active']) {
                    continue;
                }
                $this->store->save('recovery_entries', [
                    'gate_id' => $gate['id'], 'project_id' => $binding['project_id'], 'connection_id' => $binding['connection_id'],
                    'bridge_plugin_id' => $this->agentCatalog->providerIdForConnection((string) $binding['connection_id']),
                    'external_project_id' => $binding['external_project_id'], 'entry_kind' => 'unlisted_external_activity',
                    'status' => 'owner_review_required', 'disposition' => null,
                    'reason' => 'Der T3-Vertrag stellt in der festgelegten MCP-Baseline keine allgemeine Threadinventarliste bereit. Prüfe das Projekt in T3 und registriere unbekannte aktive Aufträge.',
                ], 'recovery.external_inventory_required');
            }
        });
    }

    /** @return array<string, mixed> */
    private function getRecoveryInventory(Actor $actor): array
    {
        $actor->requireOwner();
        $gate = $this->activeRecoveryGate();
        if (null === $gate) {
            return ['status' => 'clear', 'entries' => []];
        }
        $entries = array_values(array_filter($this->store->all('recovery_entries'), static fn (array $entry): bool => $entry['gate_id'] === $gate['id']));

        return ['gate' => $this->publicRecord($gate), 'entries' => array_map($this->publicRecord(...), $entries)];
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function decideRecoveryInventory(array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $gate = $this->activeRecoveryGate();
        if (null === $gate) {
            throw new Problem(409, 'recovery_not_active', 'Es ist keine Wiederherstellungsinventur offen.');
        }
        if ('register_external_start' === $body['action']) {
            $start = $body['external_start'];
            $project = $this->record('projects', (string) $start['project_id']);
            $binding = $this->agentCatalog->bindingForProject((string) $project['id']);
            if (null === $binding || $binding['connection_id'] !== $start['connection_id'] || $binding['external_project_id'] !== $start['external_project_id']) {
                throw new Problem(409, 'run_context_mismatch', 'Der registrierte T3-Lauf passt nicht zum aktiven Projektbinding.');
            }
            $entry = $this->store->save('recovery_entries', [
                'gate_id' => $gate['id'], 'project_id' => $project['id'], 'connection_id' => $binding['connection_id'],
                'bridge_plugin_id' => $this->agentCatalog->providerIdForConnection((string) $binding['connection_id']),
                'external_project_id' => $binding['external_project_id'], 'external_thread_id' => $start['thread_id'],
                'external_run_id' => $start['run_id'] ?? null, 'entry_kind' => 'registered_external_start',
                'status' => 'pending', 'disposition' => null, 'reason' => trim((string) ($body['reason'] ?? '')),
            ], 'recovery.external_start_registered');
            if (is_string($entry['external_thread_id']) && '' !== $entry['external_thread_id']) {
                $this->store->enqueue('recovery.entry.observe', ['entry_id' => $entry['id']]);
            }
        } elseif ('resolve_entry' === $body['action']) {
            $entry = $this->record('recovery_entries', (string) $body['entry_id']);
            if ($entry['gate_id'] !== $gate['id']) {
                throw new Problem(404, 'resource_not_found', 'Der Eintrag gehört nicht zur offenen Wiederherstellungsinventur.');
            }
            $disposition = (string) $body['disposition'];
            if ('known_run' === $entry['entry_kind']) {
                if (!in_array($disposition, ['confirmed_stopped_in_t3', 'confirmed_not_started'], true)) {
                    throw new Problem(422, 'validation_failed', 'Ein bekannter Lauf darf nur nach bestätigtem T3-Stopp oder bestätigtem Nichtstart aufgelöst werden.');
                }
                $run = $this->record('runs', (string) $entry['run_id']);
                if (in_array($run['state'], self::ACTIVE_RUN_STATES, true)) {
                    throw new Problem(409, 'run_still_active', 'Der bekannte Lauf muss zuerst über T3 abgeglichen und beendet werden.');
                }
            } elseif ('unlisted_external_activity' === $entry['entry_kind']) {
                if ('reviewed_no_additional_runs' !== $disposition) {
                    throw new Problem(422, 'validation_failed', 'Der Inventurhinweis kann nur nach manueller Prüfung der T3-Projektaktivität bestätigt werden.');
                }
            } else {
                if (!in_array($disposition, ['confirmed_stopped_in_t3', 'confirmed_not_started'], true)) {
                    throw new Problem(422, 'validation_failed', 'Ein registrierter externer Lauf benötigt eine bestätigte Klärung in T3.');
                }
                if ('stopped' !== $entry['status']) {
                    throw new Problem(409, 'run_still_active', 'Der registrierte T3-Lauf wurde noch nicht als beendet beobachtet.');
                }
            }
            $entry['status'] = 'resolved';
            $entry['disposition'] = $disposition;
            $entry['reason'] = trim((string) $body['reason']);
            $entry['resolved_by'] = $actor->ref();
            $entry['resolved_at'] = $this->store->now();
            $this->store->save('recovery_entries', $entry, 'recovery.entry_resolved');
        } elseif ('confirm_inventory' === $body['action']) {
            $entries = array_values(array_filter($this->store->all('recovery_entries'), static fn (array $entry): bool => $entry['gate_id'] === $gate['id']));
            if (array_filter($entries, static fn (array $entry): bool => 'resolved' !== $entry['status'])) {
                throw new Problem(409, 'recovery_inventory_incomplete', 'Alle bekannten Läufe und Hinweise auf unbekannte T3-Aktivität müssen zuerst geklärt werden.');
            }
            $gate['status'] = 'released';
            $gate['inventory_confirmed_at'] = $this->store->now();
            $gate['released_at'] = $this->store->now();
            $gate['resolved_by'] = $actor->ref();
            $gate['resolution_reason'] = trim((string) $body['reason']);
            $this->store->save('recovery_gates', $gate, 'recovery.inventory_released');
        }

        return $this->getRecoveryInventory($actor);
    }

    private function observeRecoveryEntry(string $entryId): void
    {
        $entry = $this->record('recovery_entries', $entryId);
        if ('resolved' === $entry['status'] || !isset($entry['external_thread_id'])) {
            return;
        }
        $connection = $this->agentCatalog->connection((string) $entry['connection_id']);
        try {
            $remote = $this->bridge->readThread(
                $connection,
                $this->connectionToken($connection),
                (string) $entry['external_thread_id'],
                isset($entry['external_run_id']) ? (string) $entry['external_run_id'] : null,
            );
        } catch (T3BridgeException $exception) {
            $entry['last_error'] = $exception->getMessage();
            $this->store->save('recovery_entries', $entry, 'recovery.entry_observation_failed');
            if (!$exception->authenticationFailure) {
                throw $exception;
            }

            return;
        }
        $remoteStatus = strtolower((string) ($remote['status'] ?? $remote['run']['status'] ?? 'unknown'));
        $entry['observed_status'] = $remoteStatus;
        $entry['last_observed_at'] = $this->store->now();
        if (in_array($remoteStatus, ['completed', 'succeeded', 'success', 'failed', 'error', 'cancelled', 'canceled', 'interrupted'], true)) {
            $entry['status'] = 'stopped';
        } else {
            $entry['status'] = 'pending';
        }
        $this->store->save('recovery_entries', $entry, 'recovery.external_activity_observed');
        if ('pending' === $entry['status']) {
            $this->scheduleRecoveryObservation($entryId);
        }
    }

    private function scheduleObservation(string $runId): void
    {
        $schedule = null;
        foreach ($this->store->all('run_observation_schedules') as $candidate) {
            if ($candidate['run_id'] === $runId) {
                $schedule = $candidate;
                break;
            }
        }
        $nextDue = (new \DateTimeImmutable($this->store->now()))->modify('+5 seconds')->format(DATE_ATOM);
        $record = [
            'run_id' => $runId,
            'next_due_at' => $nextDue,
        ];
        if (null !== $schedule) {
            $record['id'] = $schedule['id'];
        }
        $this->store->save('run_observation_schedules', $record, 'run.observation_scheduled');
    }

    private function removeObservationSchedule(string $runId): void
    {
        foreach ($this->store->all('run_observation_schedules') as $schedule) {
            if ($schedule['run_id'] === $runId) {
                $this->store->remove('run_observation_schedules', $schedule['id'], 'run.observation_schedule_removed');
            }
        }
    }

    private function scheduleRecoveryObservation(string $entryId): void
    {
        $schedule = null;
        foreach ($this->store->all('recovery_observation_schedules') as $candidate) {
            if ($candidate['entry_id'] === $entryId) {
                $schedule = $candidate;
                break;
            }
        }
        $record = [
            'entry_id' => $entryId,
            'next_due_at' => (new \DateTimeImmutable($this->store->now()))->modify('+5 seconds')->format(DATE_ATOM),
        ];
        if (null !== $schedule) {
            $record['id'] = $schedule['id'];
        }
        $this->store->save('recovery_observation_schedules', $record, 'recovery.observation_scheduled');
    }

    private function record(string $type, string $id): array
    {
        return $this->store->find($type, $id)
            ?? throw new Problem(404, 'resource_not_found', 'Der angeforderte Eintrag wurde nicht gefunden.');
    }

    private function pathId(array $parameters, string $name): string
    {
        $id = $parameters[$name] ?? null;
        if (!is_string($id) || '' === $id) {
            throw new Problem(422, 'validation_failed', 'Der Ressourcenbezeichner fehlt.');
        }

        return $id;
    }

    private function jobId(array $payload, string $name): string
    {
        $id = $payload[$name] ?? null;
        if (!is_string($id) || '' === $id) {
            throw new Problem(422, 'invalid_job', 'Der dauerhafte Auftrag enthält keine Ressourcenkennung.');
        }

        return $id;
    }

    private function publicRecord(array $record): array
    {
        return $this->store->redact($record);
    }

    private function connectionToken(array $connection): string
    {
        $token = $this->agentCatalog->accessToken((string) $connection['id']);
        if (!is_string($token) || '' === $token) {
            throw new T3BridgeException('Das lokal gespeicherte T3-Credential ist nicht verfügbar.', true);
        }

        return $token;
    }

    private function assertCapabilities(array $connection, array $required): void
    {
        $snapshotId = $connection['capability_snapshot_id'] ?? null;
        $snapshot = is_string($snapshotId) ? $this->agentCatalog->capabilitySnapshot($snapshotId) : null;
        $tools = $snapshot['tools'] ?? [];
        $missing = array_values(array_diff($required, $tools));
        if (null === $snapshot || !$snapshot['compatible'] || [] !== $missing) {
            throw new Problem(409, 'capability_unavailable', 'Die letzte T3-Prüfung bestätigt nicht alle für diesen Auftrag benötigten Fähigkeiten.');
        }
    }

    /** @param array<string, mixed> $run @param array<string, mixed> $attempt */
    private function canSendCancellation(array $run, array $attempt): bool
    {
        $providerId = $run['snapshot']['bridge_plugin_id'] ?? null;
        $drainCancellationAllowed = !empty($run['_provider_drain_cancel_requested'])
            && is_string($providerId)
            && $this->agentCatalog->providerAllowsDrainCancellation($providerId);

        return $drainCancellationAllowed || $this->providerEnabledForRun($run, $attempt);
    }

    private function providerEnabledForRun(array $run, array $attempt): bool
    {
        $providerId = $run['snapshot']['bridge_plugin_id'] ?? null;
        if (!is_string($providerId) || '' === $providerId) {
            $providerId = $this->agentCatalog->providerIdForConnection((string) $attempt['connection_id']);
        }

        return is_string($providerId) && '' !== $providerId && $this->agentCatalog->providerEnabled($providerId);
    }

    private function assertTaskCanStart(array $task): void
    {
        if ($this->maintenanceMode()) {
            throw new Problem(409, 'maintenance_mode', 'Der Wartungsmodus hält neue Agentenläufe vorübergehend an. Beobachtung und Wiederherstellung bleiben verfügbar.');
        }
        $project = $this->record('projects', (string) $task['project_id']);
        if (!empty($project['archived'])) {
            throw new Problem(409, 'project_archived', 'In einem archivierten Projekt kann kein neuer Auftrag gestartet werden.');
        }
        if (!empty($task['blocked'])) {
            throw new Problem(409, 'task_blocked', 'Die Aufgabe ist blockiert und kann nicht gestartet werden.');
        }
        if (!in_array($task['status_category'], ['ready', 'active', 'review'], true)) {
            throw new Problem(409, 'task_not_ready', 'Die Aufgabe muss zuerst in einen bearbeitbaren Projektstatus verschoben werden.');
        }
        if (null !== $this->activeRecoveryGate()) {
            throw new Problem(409, 'recovery_inventory_required', 'Nach der Wiederherstellung muss zuerst die externe T3-Inventur ausdrücklich abgeschlossen werden.');
        }
    }

    private function maintenanceMode(): bool
    {
        $settings = $this->store->find('settings', '00000000-0000-4000-8000-000000000001');

        return null !== $settings && !empty($settings['maintenance_mode']);
    }

    private function activeRecoveryGate(): ?array
    {
        $gates = array_values(array_filter($this->store->all('recovery_gates'), static fn (array $gate): bool => ($gate['status'] ?? null) !== 'released'));
        usort($gates, static fn (array $a, array $b): int => strcmp((string) $b['created_at'], (string) $a['created_at']));

        return $gates[0] ?? null;
    }

    /** @return array<string, mixed> */
    private function attempt(array $run, int $number): array
    {
        foreach (($run['attempts'] ?? []) as $attempt) {
            if ((int) $attempt['attempt_no'] === $number) {
                return $attempt;
            }
        }

        throw new Problem(409, 'run_attempt_missing', 'Der erwartete Versuch gehört nicht zu diesem Lauf.');
    }

    private function normalizePendingInput(array $pending): array
    {
        $permission = ($pending['kind'] ?? $pending['type'] ?? null) === 'permission';
        $questions = [];
        $rawQuestions = $pending['questions'] ?? [];
        $rawQuestions = is_array($rawQuestions) ? array_values($rawQuestions) : [];
        foreach (array_slice($rawQuestions, 0, 20) as $question) {
            if (!is_array($question) || !is_scalar($question['id'] ?? null)) {
                continue;
            }
            $questionId = trim((string) $question['id']);
            if ('' === $questionId) {
                continue;
            }
            $options = [];
            $rawOptions = $question['options'] ?? [];
            $rawOptions = is_array($rawOptions) ? array_values($rawOptions) : [];
            foreach (array_slice($rawOptions, 0, 30) as $option) {
                if (is_string($option) && '' !== trim($option)) {
                    $options[] = ['value' => mb_substr($option, 0, 200), 'label' => mb_substr($option, 0, 300)];
                    continue;
                }
                if (!is_array($option)) {
                    continue;
                }
                $value = $option['value'] ?? null;
                $label = $option['label'] ?? $value;
                if (!is_string($value) || '' === trim($value) || !is_string($label) || '' === trim($label)) {
                    continue;
                }
                $options[] = ['value' => mb_substr($value, 0, 200), 'label' => mb_substr($label, 0, 300)];
            }
            $rawQuestion = $question['question'] ?? $question['prompt'] ?? '';
            $questions[] = [
                'id' => mb_substr($questionId, 0, 128),
                'question' => mb_substr(is_scalar($rawQuestion) ? (string) $rawQuestion : '', 0, 2000),
                'options' => $options,
                'multi_select' => (bool) ($question['multi_select'] ?? $question['multiSelect'] ?? $question['allowMultiple'] ?? false),
                'allow_custom' => (bool) ($question['allow_custom'] ?? $question['allowCustom'] ?? false),
            ];
        }

        $rawPendingId = $pending['id'] ?? $pending['requestId'] ?? null;
        $pendingId = is_scalar($rawPendingId) && '' !== trim((string) $rawPendingId) ? (string) $rawPendingId : $this->store->id();
        $externalUrl = $pending['url'] ?? null;
        if (!is_string($externalUrl) || false === filter_var($externalUrl, FILTER_VALIDATE_URL)) {
            $externalUrl = null;
        }
        $rawSummary = $pending['summary'] ?? $pending['message'] ?? 'T3 benötigt eine Eingabe.';

        return [
            'id' => mb_substr($pendingId, 0, 128),
            'kind' => $permission ? 'permission' : 'question',
            'summary' => mb_substr(is_scalar($rawSummary) ? (string) $rawSummary : 'T3 benötigt eine Eingabe.', 0, 2000),
            'questions' => $questions,
            'external_url' => $externalUrl,
            'answerable_via_api' => !$permission && (bool) ($pending['answerableViaApi'] ?? true),
            'addressed_to' => $permission || ($pending['addressedTo'] ?? null) === 'owner' ? 'owner' : 'requester',
        ];
    }

    private function currentReport(array $run, bool $required = true): ?array
    {
        $revisionField = isset($run['topic_id']) ? 'subject_revision' : 'task_revision';
        $snapshotRevision = $run['snapshot'][$revisionField] ?? null;
        foreach (array_reverse($run['report_ids'] ?? []) as $reportId) {
            $report = $this->store->find('run_reports', (string) $reportId);
            if (null !== $report && (int) $report['attempt_no'] === (int) $run['attempt_no'] && (int) ($report[$revisionField] ?? 0) === (int) $snapshotRevision) {
                return $report;
            }
        }
        if ($required) {
            throw new Problem(409, 'run_report_missing', 'Für den aktuellen Versuch liegt kein passender Ergebnisbericht vor.');
        }

        return null;
    }

    private function taskLink(string $taskId, string $linkId): array
    {
        $task = $this->record('tasks', $taskId);
        foreach ($this->store->all('link_collections', (string) $task['project_id']) as $collection) {
            if ($collection['task_id'] !== $taskId) {
                continue;
            }
            foreach (($collection['links'] ?? []) as $link) {
                if (($link['id'] ?? null) === $linkId) {
                    return $link;
                }
            }
        }

        throw new Problem(422, 'resource_not_found', 'Ein gemeldeter Ergebnislink gehört nicht zu diesem Aufgabenkontext.');
    }

    private function dispatchMessage(array $run, string $taskKey, string $template): string
    {
        $snapshot = $run['snapshot'];
        $template = strtr($template, ['{{task.title}}' => (string) $snapshot['title'], '{{task.description}}' => (string) $snapshot['description']]);
        $criteria = array_map(static fn (array $criterion): string => '- '.$criterion['text'].' (ID: '.$criterion['id'].')', $snapshot['criteria'] ?? []);
        $handoffArguments = 'task_id='.(string) $run['task_id'];
        $body = "Falkenwarte-Auftrag\n"
            ."Projekt-ID: {$run['project_id']}\n"
            ."Ticket-ID: {$run['task_id']}\n"
            ."Ticket-Key: {$taskKey}\n"
            ."Run-ID: {$run['id']}\n"
            ."Versuch: {$run['attempt_no']}\n"
            ."Aufgabenrevision: {$snapshot['task_revision']}\n\n"
            ."Aufgabe: {$snapshot['title']}\n\n"
            .(string) $snapshot['description'];
        if ([] !== $criteria) {
            $body .= "\n\nAkzeptanzkriterien:\n".implode("\n", $criteria);
            $body .= "\nOrdne jeden Nachweis unter artifacts[].criterion_ids den Kriterien zu, die er tatsächlich belegt. Nenne ausgeführte Prüfungen mit ihren tatsächlichen Ergebnissen.";
        }
        if ('' !== trim($template)) {
            $body .= "\n\nRollenhinweise:\n".$template;
        }
        $body .= "\n\nArbeitsbeginn:\n"
            .'Nutze den Skill falkenwarte, falls er in deiner T3-Umgebung verfügbar ist; andernfalls arbeite anhand dieses Auftrags weiter.'
            ."\nMit tasks.read: task_handoff_get({$handoffArguments}) liest das Ticket und den ausgewählten Kontext."
            .' Wenn der Auftrag ausdrücklich frühere Arbeit einbezieht, ermittle passende frühere Läufe mit runs_list(task_id='.$run['task_id'].') und lies den vom Auftrag gemeinten Bericht über task_handoff_get(task_id='.$run['task_id'].', source_run_id=<run-id>). Frühere Läufe sind kein automatischer Teil dieses Auftrags.'
            .' Zum Berichten nutze runs.read: runs_get(run_id='.$run['id'].') für expected_version; sende deinen Ergebnisbericht mit runs.report an '
            .'runs_report_result mit run_id='.$run['id'].', attempt_no='.$run['attempt_no'].', task_revision='.$snapshot['task_revision']
            .'. Berichte nur tatsächlich ausgeführte Arbeiten und Prüfungen.';

        return $body;
    }

    /** @param array<string, mixed> $run */
    private function topicRunIsCurrentForDispatch(array $run): bool
    {
        try {
            // A queued run was explicitly approved by the owner; this internal read revalidates that exact state before T3 sees it.
            $topic = $this->topics->getForRun((string) $run['topic_id'], new Actor('system', true));
            $this->assertTopicRevision($topic, (int) $run['snapshot']['subject_revision']);
            $scope = $this->normalizeTopicScope($run['topic_scope'] ?? null);
            $node = $this->topics->assertRunnableNode($topic, $scope['node_id']);
            if (null !== $node && ($node['kind'] ?? null) !== $scope['kind']) {
                throw new Problem(409, 'topic_node_unapproved', 'Der Themenknoten passt nicht mehr zum gestarteten Auftrag.');
            }
            $nodeSnapshot = null === $node ? null : $this->topicNodeSnapshot($node);
            $scopeNodes = $this->topicScopeNodes($topic, $scope, $node);
            if ($nodeSnapshot !== ($run['snapshot']['node'] ?? null) || $scopeNodes !== ($run['snapshot']['scope_nodes'] ?? [])) {
                throw new Problem(409, 'topic_node_unapproved', 'Der Themenknoten wurde nach dem Start geändert. Der eingefrorene Auftrag wurde nicht an T3 gesendet.');
            }

            return true;
        } catch (Problem $problem) {
            $run['state'] = 'failed';
            unset($run['_dispatch_retryable']);
            $run['status_reason'] = 'Themenauftrag nicht gestartet: '.$problem->getMessage();
            $this->store->save('runs', $run, 'run.topic_dispatch_rejected_stale');

            return false;
        }
    }

    /** @param array<string, mixed> $run */
    private function topicDispatchMessage(array $run, string $template): string
    {
        $snapshot = $run['snapshot'];
        $topicId = (string) $run['topic_id'];
        $scope = $snapshot['topic_scope'];
        $node = $snapshot['node'] ?? null;
        $template = strtr($template, [
            '{{topic.title}}' => (string) $snapshot['topic_title'],
            '{{topic.description}}' => (string) $snapshot['topic_description'],
            '{{task.title}}' => (string) $snapshot['topic_title'],
            '{{task.description}}' => (string) $snapshot['topic_description'],
        ]);
        $scopeName = match ($scope['kind']) {
            'milestone' => 'Meilenstein',
            'task' => 'Task',
            default => 'Thema / Analyse',
        };
        $body = "Falkenwarte-Themenauftrag\n"
            .'Projekt-ID: '.$run['project_id']."\n"
            .'Thema-ID: '.$topicId."\n"
            .'Run-ID: '.$run['id']."\n"
            .'Versuch: '.$run['attempt_no']."\n"
            .'Themenrevision: '.$snapshot['subject_revision']."\n"
            .'Bereich: '.$scopeName."\n";
        if (is_array($node)) {
            $body .= 'Knoten-ID: '.(string) $node['id']."\n"
                .'Knotentyp: '.(string) $node['kind']."\n"
                .'Knotentitel: '.(string) ($node['title'] ?? '')."\n";
        }
        $body .= "\nThema: ".(string) $snapshot['topic_title']."\n\n"
            .'Arbeitsauftrag:'."\n".(string) $snapshot['topic_description'];
        if (is_array($node)) {
            $nodeContent = $node['description'] ?? null;
            if (is_string($nodeContent) && '' !== trim($nodeContent)) {
                $body .= "\n\nAuftrag des ausgewählten Knotens:\n".$nodeContent;
            }
        }
        if ([] !== ($snapshot['scope_nodes'] ?? [])) {
            $body .= "\n\nFreigegebene Tasks dieses Auftrags:\n";
            foreach ($snapshot['scope_nodes'] as $scopeNode) {
                if (!is_array($scopeNode)) {
                    continue;
                }
                $body .= "\n- Task-ID: ".(string) ($scopeNode['id'] ?? '')
                    .' · '.(string) ($scopeNode['title'] ?? 'Task')."\n"
                    .(string) ($scopeNode['description'] ?? '');
            }
        }
        $body .= "\n\nZusätzliche Anweisung des Eigentümers:\n".(string) $snapshot['instruction'];
        if (is_string($snapshot['suggested_agent_profile_id'] ?? null)) {
            $body .= "\n\nVorgeschlagenes Agentprofil des Themas:\n".$snapshot['suggested_agent_profile_id'];
        }
        if ('' !== trim((string) ($snapshot['analysis_instructions'] ?? ''))) {
            $body .= "\n\nKonfigurierte Analyseanweisung:\n".(string) $snapshot['analysis_instructions'];
        }
        if (is_array($snapshot['analysis'] ?? null) && [] !== $snapshot['analysis']) {
            $body .= "\n\nBisherige strukturierte Ausarbeitung:\n".json_encode($snapshot['analysis'], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        }
        if (is_array($snapshot['topic_type_snapshot'] ?? null)) {
            $type = $snapshot['topic_type_snapshot'];
            $body .= "\n\nVorgaben der Themenart:\n"
                .'Themenart: '.(string) ($type['name'] ?? $type['slug'] ?? 'Themenart')."\n"
                .(string) ($type['description'] ?? '');
            if ('' !== trim((string) ($type['default_instructions'] ?? ''))) {
                $body .= "\n".(string) $type['default_instructions'];
            }
            foreach (($type['sections'] ?? []) as $section) {
                if (!is_array($section)) {
                    continue;
                }
                $body .= "\n\nBestandteil: ".(string) ($section['label'] ?? $section['key'] ?? 'Ausarbeitung')
                    .' · '.(!empty($section['required']) ? 'erforderlich' : 'optional');
                if ('' !== trim((string) ($section['instructions'] ?? ''))) {
                    $body .= "\n".(string) $section['instructions'];
                }
                if ([] !== ($section['artifact_kinds'] ?? [])) {
                    $body .= "\nErlaubte Anlagen: ".implode(', ', $section['artifact_kinds']);
                }
            }
        }
        if (is_array($snapshot['feedback'] ?? null)) {
            $feedback = $snapshot['feedback'];
            $body .= "\n\nAusgewählte Rückmeldung:\n"
                .'Rückmeldungs-ID: '.(string) ($feedback['id'] ?? '')."\n"
                .'Runde: '.(string) ($feedback['round'] ?? 1)."\n"
                .'Zugehöriger Plan-Knoten: '.(string) ($feedback['node_id'] ?? 'gesamtes Thema')."\n"
                .'Ursprünglich vorgeschlagenes Agentprofil für diese Rückmeldung: '.(string) ($feedback['agent_profile_id'] ?? 'keins')."\n"
                .'Rückmeldung: '.(string) ($feedback['body'] ?? '');
        }
        if ('' !== trim($template)) {
            $body .= "\n\nRollenhinweise:\n".$template;
        }
        $body .= "\n\nArbeitsbeginn:\n"
            .'Nutze den Skill falkenwarte, wenn er in deiner T3-Umgebung verfügbar ist. Lies zuerst topics_get(topic_id='.$topicId.') und prüfe den Plan, die Analyse, das Feedback und die vorhandenen topic_artifacts.';
        if ('topic' === $scope['kind']) {
            $body .= ' Dies ist eine Analyse- und Planungsrunde. Recherchiere im Projektcode und, wenn der Auftrag es verlangt, im Internet. Ändere keine Projektdateien. Schreibe die Ergebnisse in die konfigurierten Analyseabschnitte mit topics_update(topic_id='.$topicId.', analysis={...}); ergänze oder überarbeite den Plan mit topic_plan_add/topic_plan_update und halte offene Fragen oder gewünschtes Feedback mit topic_feedback_add fest. Belege externe Aussagen im Analyse- oder Feedbacktext mit Quellentitel, URL und Abrufdatum.';
        } elseif ('milestone' === $scope['kind']) {
            $body .= ' Dies ist ein Implementierungsauftrag für den freigegebenen Meilenstein. Arbeite nur die im eingefrorenen Auftrag enthaltenen freigegebenen Tasks im Projektcode ab. Setze den jeweiligen Task vor Beginn auf in_progress, prüfe die Änderungen mit passenden Tests und setze ihn erst nach erfolgreicher Umsetzung auf done. Aktualisiere den Fortschritt mit topic_plan_update(progress="in_progress"|"done", expected_content_version=...).';
        } else {
            $body .= ' Dies ist ein Implementierungsauftrag für genau den freigegebenen Task. Setze ihn vor Beginn auf in_progress. Implementiere ihn im Projektcode, führe passende Prüfungen aus und setze ihn erst nach erfolgreicher Umsetzung auf done. Aktualisiere den Fortschritt mit topic_plan_update(progress="in_progress"|"done", expected_content_version=...).';
        }
        $body .= ' Nichts davon genehmigt einen Plan oder ändert eine Genehmigung; das bleibt dem Eigentümer vorbehalten. Erzeuge kein Ticket und keine task evidence für diesen Themenauftrag.'
            .' Hänge ausschließlich Bilder und Mockups am Thema mit topic_artifact_upload(topic_id='.$topicId.', ...) an; Quellen und Text gehören in die Analyse oder Rückmeldung. Vorhandene Bilder lassen sich mit topic_artifact_get lesen.'
            .' Für den Lauf lies runs_get(run_id='.$run['id'].') und verwende dessen aktuelle version als expected_version sowie die unveränderliche subject_revision dieses Auftrags.'
            .' Melde dein tatsächliches Ergebnis mit runs_report_result für run_id='.$run['id'].', attempt_no='.$run['attempt_no'].', subject_revision='.$snapshot['subject_revision'].', expected_version=<aktuelle Run-Version>, frischer report_id und client_request_id, outcome, summary und artifacts=[]. Bei einer verlorenen Antwort wiederhole exakt dieselbe Meldung mit denselben IDs.'
            .' Nenne im summary die erledigten Schritte, geprüften Quellen/Dateien und Ergebnisse, offene Fragen, neu angelegte oder geänderte Plan-IDs sowie hochgeladene topic_artifact-IDs. Berichte nur tatsächlich ausgeführte Arbeiten.';

        return $body;
    }
}
