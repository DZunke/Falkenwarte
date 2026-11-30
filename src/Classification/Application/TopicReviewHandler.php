<?php

declare(strict_types=1);

namespace App\Classification\Application;

use App\Classification\Domain\TopicAssessment;
use App\Shared\Application\Actor;
use App\Shared\Application\OperationHandler;
use App\Shared\Application\Store;
use App\Shared\Domain\CanonicalData;
use App\Shared\Domain\Problem;
use App\WorkManagement\Application\TopicReadPort;
use App\WorkManagement\Application\TopicReviewPort;
use Symfony\Component\DependencyInjection\Attribute\AsAlias;

#[AsAlias(TopicReviewPort::class)]
final readonly class TopicReviewHandler implements OperationHandler, TopicReviewPort
{
    public function __construct(private Store $store, private TopicReadPort $topics, private DecisionGateway $decisions)
    {
    }

    public function handles(string $operation): bool
    {
        return in_array($operation, ['topic_review_get', 'topic_review_submit'], true);
    }

    public function configured(): bool
    {
        return null !== $this->credential();
    }

    private function credential(): ?string
    {
        return $this->store->all('settings')[0]['decisions_secret_id'] ?? null;
    }

    public function handle(string $operation, array $parameters, array $body, Actor $actor): array
    {
        $id = $parameters['topic_id'];
        $task = $this->store->get('topics', $id);
        if (null === $task['project_id']) {
            $actor->requireOwner();
        } else {
            $actor->requireProject($task['project_id']);
        }
        $runId = $parameters['run_id'] ?? $body['run_id'] ?? null;
        $run = null === $runId ? null : $this->store->find('runs', $runId);
        if (null !== $runId && (($run['topic_id'] ?? null) !== $id || $run['project_id'] !== $task['project_id'] || 'topic' !== $run['snapshot']['topic_scope']['kind'])) {
            throw new Problem(404, 'review_run_not_found', 'Kein passender Ausarbeitungsauftrag gefunden.');
        }
        $key = $runId ?? 'task';
        $review = $task['_reviews'][$key] ?? [];
        if ('topic_review_get' === $operation) {
            return $this->view($task, $run, $review);
        }
        $this->topics->ensureOpen($task);
        if (!$this->configured()) {
            throw new Problem(409, 'decisions_unconfigured', 'Hinterlege unter Einstellungen einen OpenAI-Schlüssel für die Aufgabenprüfung.');
        }
        $rounds = $review['rounds'] ?? [];
        $last = $rounds[array_key_last($rounds)] ?? [];
        $input = $this->input($task, $run);
        $digest = $this->digest($input);
        if ('pending' === ($last['state'] ?? null) && $digest === $review['digest']) {
            throw new Problem(409, 'review_pending', 'Die Prüfung läuft. Lies den Prüfstand erneut.');
        }
        if ('needs_owner' === ($last['state'] ?? null) && !$actor->owner) {
            throw new Problem(409, 'review_needs_owner', 'Bitte den Eigentümer, die offenen Fragen zu prüfen.');
        }
        $answer = trim($body['answer'] ?? '');
        if ('needs_input' === ($last['state'] ?? null) && '' === $answer && $digest === $review['digest']) {
            throw new Problem(422, 'review_answer_missing', 'Beantworte die Rückfrage oder überarbeite zuerst den Aufgabenplan.');
        }
        // A superseded worker can only update the exact round it was submitted for.
        if ('pending' === ($last['state'] ?? null)) {
            $rounds[array_key_last($rounds)]['state'] = 'stale';
        }
        $round = count($rounds) + 1;
        $input['clarifications'] = array_map(static fn (array $item): array => ['questions' => $item['questions'], 'answer' => $item['answer']], $rounds);
        $input['answer'] = $answer;
        if (strlen(json_encode($input, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)) > 250000) {
            throw new Problem(422, 'review_too_large', 'Der Auftrag ist zu groß für eine Prüfung. Wähle einen kleineren Zweig.');
        }
        $rounds[] = [
            'round' => $round,
            'actor' => $actor->ref(),
            'created_at' => $this->store->now(),
            'answer' => $answer,
            'state' => 'pending',
            'questions' => [],
        ];
        $generation = $this->store->id();
        $previousAttempts = in_array($last['state'] ?? null, ['needs_input', 'pending'], true) ? ($review['agent_rounds'] ?? 0) : 0;
        $task['_reviews'][$key] = [
            'generation' => $generation, 'digest' => $digest,
            'rounds' => $rounds, 'agent_rounds' => $actor->owner ? 0 : $previousAttempts + 1,
        ];
        $this->store->save('topics', $task, 'topic.review_requested');
        $this->store->enqueue('review.evaluate', [
            'task_id' => $id, 'project_id' => $task['project_id'], 'key' => $key,
            'generation' => $generation, 'input' => $input,
        ]);

        return $this->result($runId, $rounds, 'pending');
    }

    public function requireSatisfied(array $run, Actor $actor): void
    {
        $review = $this->handle('topic_review_get', ['topic_id' => $run['topic_id'], 'run_id' => $run['id']], [], $actor);
        if ('satisfied' !== $review['state']) {
            throw new Problem(409, 'topic_review_required', 'Reiche die aktuelle Ausarbeitung mit topic_review_submit ein und lies die Rückfragen mit topic_review_get.', ['review_state' => $review['state']]);
        }
    }

    public function work(string $kind, array $payload): void
    {
        $matches = static function (?array $task) use ($payload): bool {
            $review = $task['_reviews'][$payload['key']] ?? [];
            $last = array_slice($review['rounds'] ?? [], -1)[0] ?? [];

            return null !== $task && $task['project_id'] === $payload['project_id'] && ($review['generation'] ?? null) === $payload['generation'] && 'pending' === ($last['state'] ?? null);
        };
        if (!$matches($this->store->find('topics', $payload['task_id']))) {
            return;
        }
        try {
            $secret = $this->credential();
            if (null === $secret) {
                throw new DecisionProviderException('Kein Schlüssel für die Aufgabenprüfung hinterlegt.', false);
            }
            $input = $payload['input'];
            $criteria = TopicAssessment::criteria($input['type']['sections'] ?? []);
            $response = $this->decisions->decide($input, TopicAssessment::questions($criteria), $secret);
            [$state, $questions] = TopicAssessment::evaluate($response, $criteria, $input['proposal']['analysis']);
        } catch (DecisionProviderException $error) {
            if ($error->retryable && $payload['__attempt'] < 3) {
                throw $error;
            }
            $state = 'unavailable';
            $questions = ['Die Prüfung war nicht verfügbar. Prüfe den OpenAI-Zugang und reiche erneut ein.'];
        } catch (\Throwable) {
            $state = 'unavailable';
            $questions = ['Die Bewertung konnte nicht gelesen werden. Reiche den Stand erneut ein.'];
        }
        $this->store->atomic(function () use ($payload, $matches, $state, $questions): void {
            $task = $this->store->find('topics', $payload['task_id']);
            if (!$matches($task)) {
                return;
            }
            $review = &$task['_reviews'][$payload['key']];
            $last = &$review['rounds'][array_key_last($review['rounds'])];
            $run = 'task' === $payload['key'] ? null : $this->store->get('runs', $payload['key']);
            if ($this->digest($this->input($task, $run)) !== $review['digest']) {
                $state = 'stale';
            } elseif ('needs_input' === $state && $review['agent_rounds'] >= 3) {
                $state = 'needs_owner';
            }
            $last['state'] = $state;
            $last['questions'] = $questions;
            $this->store->save('topics', $task, 'topic.review_evaluated');
        });
    }

    private function view(array $task, ?array $run, array $review): array
    {
        $rounds = $review['rounds'] ?? [];
        $state = $rounds ? $rounds[array_key_last($rounds)]['state'] : 'not_started';
        if ($rounds && $review['digest'] !== $this->digest($this->input($task, $run))) {
            $state = 'stale';
        }

        return $this->result($run['id'] ?? null, $rounds, $state);
    }

    private function result(?string $runId, array $rounds, string $state): array
    {
        return ['configured' => $this->configured(), 'run_id' => $runId, 'state' => $state, 'rounds' => $rounds];
    }

    private function digest(array $input): string
    {
        return hash('sha256', json_encode(CanonicalData::sorted($input), JSON_THROW_ON_ERROR));
    }

    private function input(array $task, ?array $run): array
    {
        $scope = $this->topics->reviewPlan($task);
        $snapshot = $run['snapshot'] ?? null;
        $brief = null === $snapshot ? ($task['_review_brief'] ?? array_intersect_key($task, array_flip(['title', 'description', 'analysis_instructions']))) : [
            'title' => $snapshot['topic_title'], 'description' => $snapshot['topic_description'], 'analysis_instructions' => $snapshot['analysis_instructions'],
            'instruction' => $snapshot['instruction'], 'feedback' => $snapshot['feedback']['body'] ?? null,
        ];

        return [
            'request' => $brief,
            'type' => null === $snapshot ? ($task['topic_type_snapshot'] ?? null) : $snapshot['topic_type_snapshot'],
            'proposal' => [
                'title' => $task['title'], 'description' => $task['description'],
                'analysis' => $task['analysis'] ?? [], 'tasks' => $scope,
            ],
        ];
    }
}
