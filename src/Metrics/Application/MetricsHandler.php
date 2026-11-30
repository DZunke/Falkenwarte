<?php

declare(strict_types=1);

namespace App\Metrics\Application;

use App\Shared\Application\Actor;
use App\Shared\Application\OperationHandler;
use App\Shared\Application\Store;
use App\Shared\Domain\Problem;

final readonly class MetricsHandler implements OperationHandler
{
    private const ACTIVE_RUN_STATES = ['queued', 'dispatching', 'running', 'waiting_input', 'auth_blocked', 'reconciling', 'cancel_requested', 'result_reported', 'verifying'];

    private const PROBLEM_RUN_STATES = ['waiting_input', 'auth_blocked', 'failed', 'abandoned'];

    public function __construct(private Store $store)
    {
    }

    public function handles(string $op): bool
    {
        return 'dashboard_get' === $op;
    }

    public function handle(string $op, array $p, array $body, Actor $actor): array
    {
        if (!$this->handles($op)) {
            throw new Problem(404, 'resource_not_found', 'Die angeforderte Übersicht wurde nicht gefunden.');
        }

        $projects = $this->visibleProjects($actor, $p['project_id'] ?? null);
        $projectSummaries = [];
        $activeRuns = [];
        $problemRuns = [];

        foreach ($projects as $project) {
            $projectId = (string) $project['id'];
            $tasks = $this->store->all('tasks', $projectId);
            $runs = $this->store->all('runs', $projectId);
            $activeForProject = 0;
            $completedForProject = 0;
            $problemsForProject = 0;

            foreach ($runs as $run) {
                $state = (string) ($run['state'] ?? 'unknown');
                $report = $this->latestReport($run);
                $hasProblem = in_array($state, self::PROBLEM_RUN_STATES, true)
                    || (null !== $report && in_array($report['outcome'] ?? null, ['needs_changes', 'blocked', 'failed'], true));
                $detail = $this->runSummary($run, $projectId, $report, $hasProblem);

                if (in_array($state, self::ACTIVE_RUN_STATES, true)) {
                    ++$activeForProject;
                    $activeRuns[] = $detail;
                }
                if ('succeeded' === $state) {
                    ++$completedForProject;
                }
                if ($hasProblem) {
                    ++$problemsForProject;
                    $problemRuns[] = $detail;
                }
            }

            $projectSummaries[] = [
                'id' => $projectId,
                'name' => (string) ($project['name'] ?? 'Projekt'),
                'slug' => (string) ($project['slug'] ?? $this->slug((string) ($project['name'] ?? 'projekt'))),
                'icon_key' => (string) ($project['icon_key'] ?? $project['icon'] ?? 'folder'),
                'color' => (string) ($project['color'] ?? '#7C97B6'),
                'open_tasks' => count(array_filter($tasks, static fn (array $task): bool => !in_array($task['status_category'] ?? null, ['done', 'cancelled'], true))),
                'active_runs' => $activeForProject,
                'completed_runs' => $completedForProject,
                'problem_runs' => $problemsForProject,
            ];
        }

        usort($activeRuns, static fn (array $left, array $right): int => strcmp((string) ($right['last_observed_at'] ?? ''), (string) ($left['last_observed_at'] ?? '')));
        usort($problemRuns, static fn (array $left, array $right): int => strcmp((string) ($right['last_observed_at'] ?? ''), (string) ($left['last_observed_at'] ?? '')));

        return [
            'projects' => array_slice($projectSummaries, 0, 100),
            'active_runs' => array_slice($activeRuns, 0, 100),
            'problem_runs' => array_slice($problemRuns, 0, 100),
            'computed_at' => $this->store->now(),
        ];
    }

    /** @return list<array<string, mixed>> */
    private function visibleProjects(Actor $actor, ?string $projectId): array
    {
        if (is_string($projectId) && '' !== $projectId) {
            $actor->requireProject($projectId);
            $project = $this->store->find('projects', $projectId);
            if (null === $project) {
                throw new Problem(404, 'resource_not_found', 'Das Projekt wurde nicht gefunden.');
            }

            return [$project];
        }

        return array_values(array_filter($this->store->all('projects'), static fn (array $project): bool => $actor->canProject((string) $project['id'])));
    }

    /** @return array<string, mixed>|null */
    private function latestReport(array $run): ?array
    {
        foreach (array_reverse($run['report_ids'] ?? []) as $reportId) {
            $report = $this->store->find('run_reports', (string) $reportId);
            if (null !== $report && !empty($report['accepted_for_reconciliation'])) {
                return $report;
            }
        }

        return null;
    }

    /** @return array<string, mixed> */
    private function runSummary(array $run, string $projectId, ?array $report, bool $hasProblem): array
    {
        $topicId = $run['topic_id'] ?? null;
        $subject = $topicId
            ? $this->store->find('topics', $topicId)
            : $this->store->find('tasks', $run['task_id']);
        $profileId = $run['snapshot']['agent_profile_id'] ?? $run['agent_profile_id'] ?? null;
        $profile = null === $profileId ? null : $this->store->find('agent_profiles', $profileId);
        $problem = $hasProblem ? trim((string) ($run['status_reason'] ?? $report['summary'] ?? '')) : '';
        if ('' === $problem && $hasProblem) {
            $problem = match ($run['state'] ?? null) {
                'waiting_input' => 'T3 erwartet eine Antwort.',
                'auth_blocked' => 'Die Anmeldung bei T3 muss geprüft werden.',
                'abandoned' => 'Der T3-Auftrag wurde aufgegeben.',
                'failed' => 'Der T3-Auftrag ist fehlgeschlagen.',
                default => 'Der Agent benötigt eine Überarbeitung.',
            };
        }

        return [
            'id' => (string) $run['id'],
            'project_id' => $projectId,
            'task_id' => $run['task_id'] ?? null,
            'topic_id' => $topicId,
            'task_key' => (string) ($subject['key'] ?? ''),
            'title' => (string) ($subject['title'] ?? 'Aufgabe'),
            'agent_profile_name' => (string) ($profile['name'] ?? $run['agent_profile_name'] ?? 'Agent'),
            'state' => (string) ($run['state'] ?? 'unknown'),
            'last_observed_at' => $run['last_observed_at'] ?? null,
            'problem' => '' === $problem ? null : $problem,
        ];
    }

    private function slug(string $value): string
    {
        $slug = strtolower(trim(preg_replace('/[^A-Za-z0-9]+/', '-', $value) ?? '', '-'));

        return '' === $slug ? 'projekt' : $slug;
    }
}
