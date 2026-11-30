<?php

declare(strict_types=1);

namespace App\Classification\Application;

interface DecisionGateway
{
    public function decide(array $input, array $questions, string $secretReferenceId): array;
}
