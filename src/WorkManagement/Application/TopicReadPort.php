<?php

declare(strict_types=1);

namespace App\WorkManagement\Application;

use App\Shared\Application\Actor;

/** Authorized topic read operations shared with orchestration. */
interface TopicReadPort
{
    public function ensureOpen(array $task): void;

    public function reviewPlan(array $task): array;

    public function openCount(?string $projectId): int;

    /** @return array<string, mixed> */
    public function getForRun(string $topicId, Actor $actor): array;

    /** @param array<string, mixed> $topic
     * @return array<string, mixed>|null
     */
    public function assertRunnableNode(array $topic, ?string $nodeId): ?array;
}
