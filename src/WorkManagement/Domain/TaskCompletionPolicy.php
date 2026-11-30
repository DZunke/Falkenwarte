<?php

declare(strict_types=1);

namespace App\WorkManagement\Domain;

use App\Shared\Domain\Problem;

final class TaskCompletionPolicy
{
    /** @param array<string, mixed> $task @param list<array<string, mixed>> $runs */
    public function assertSatisfied(array $task, array $runs): void
    {
        foreach ($runs as $run) {
            if ($run['task_id'] === $task['id'] && !in_array($run['state'], ['succeeded', 'failed', 'cancelled', 'abandoned'], true)) {
                throw new Problem(409, 'completion_policy_unsatisfied', 'Ein laufender oder ungeklärter Agentauftrag verhindert den Ticketabschluss.');
            }
        }

        foreach ($task['criteria'] as $criterion) {
            if ($criterion['is_required'] && 'human_confirmed' !== $criterion['state']) {
                throw new Problem(409, 'completion_policy_unsatisfied', 'Alle erforderlichen Kriterien benötigen eine menschliche Bestätigung.');
            }
        }
    }
}
