<?php

declare(strict_types=1);

namespace App\WorkManagement\Application;

use App\Shared\Application\Actor;

interface TopicReviewPort
{
    public function configured(): bool;

    public function requireSatisfied(array $run, Actor $actor): void;
}
