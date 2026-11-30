<?php

declare(strict_types=1);

namespace App\Classification\Infrastructure;

use App\Classification\Application\DecisionGateway;
use Symfony\AI\Platform\PlatformInterface;
use Symfony\Component\DependencyInjection\Attribute\AsAlias;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Keeps application handlers on the DecisionGateway port and invokes the named Decisions platform.
 */
#[AsAlias(DecisionGateway::class)]
final readonly class SymfonyAiDecisionAdapter implements DecisionGateway
{
    public function __construct(#[Autowire(service: 'ai.platform.openai.decisions')] private PlatformInterface $platform)
    {
    }

    public function decide(array $input, array $questions, string $secretReferenceId): array
    {
        $result = $this->platform->invoke('gpt-6-luna', $input, [
            'questions' => $questions,
            'secret_reference_id' => $secretReferenceId,
        ]);

        $content = $result->asObject();

        return is_object($content) ? get_object_vars($content) : $content;
    }
}
