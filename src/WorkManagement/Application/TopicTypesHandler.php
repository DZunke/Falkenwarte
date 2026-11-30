<?php

declare(strict_types=1);

namespace App\WorkManagement\Application;

use App\Shared\Application\Actor;
use App\Shared\Application\OperationHandler;
use App\Shared\Application\Store;
use App\Shared\Domain\Problem;

final class TopicTypesHandler implements OperationHandler
{
    public function __construct(private readonly Store $store)
    {
    }

    public function handles(string $operation): bool
    {
        return in_array($operation, ['topic_types_list', 'topic_types_create', 'topic_types_update'], true);
    }

    /** @param array<string, mixed> $parameters @param array<string, mixed> $body @return array<string, mixed> */
    public function handle(string $operation, array $parameters, array $body, Actor $actor): array
    {
        if ('topic_types_list' === $operation) {
            return $this->list($parameters, $actor);
        }

        $actor->requireOwner();

        return match ($operation) {
            'topic_types_create' => $this->create($body),
            'topic_types_update' => $this->update($this->id($parameters, 'topic_type_id'), $body),
            default => throw new Problem(404, 'operation_not_found', 'Unbekannte Themenart-Operation.'),
        };
    }

    /** @param array<string, mixed> $parameters @return array{items: list<array<string, mixed>>} */
    private function list(array $parameters, Actor $actor): array
    {
        if (!$actor->owner && !in_array('topics.read', $actor->capabilities, true)) {
            throw new Problem(403, 'forbidden', 'Dem Token fehlt die Berechtigung, Themenarten zu lesen.');
        }

        $items = array_values(array_filter($this->store->all('topic_types'), static fn (array $type): bool => ($type['is_active'] ?? false) || filter_var($parameters['include_inactive'] ?? false, FILTER_VALIDATE_BOOLEAN)));
        usort($items, static fn (array $left, array $right): int => [$left['name'], $left['id']] <=> [$right['name'], $right['id']]);

        return ['items' => $items];
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function create(array $body): array
    {
        $fields = $this->editableFields($body, true);

        return $this->store->atomic(function () use ($fields): array {
            foreach ($this->store->all('topic_types') as $type) {
                if ($type['slug'] === $fields['slug']) {
                    throw new Problem(409, 'topic_type_slug_conflict', 'Diese Kennung wird bereits für eine Themenart verwendet.');
                }
            }

            return $this->store->save('topic_types', [
                'id' => $this->store->id(),
                ...$fields,
            ], 'topic_type.created');
        });
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function update(string $id, array $body): array
    {
        return $this->store->atomic(function () use ($id, $body): array {
            $current = $this->store->get('topic_types', $id);
            $fields = $this->editableFields($body, false) + [
                'slug' => $current['slug'],
                'name' => $current['name'],
                'description' => $current['description'],
                'default_instructions' => $current['default_instructions'],
                'sections' => $current['sections'],
                'is_active' => $current['is_active'],
            ];
            if ([] === $body) {
                throw new Problem(400, 'invalid_topic_type', 'Ändere mindestens ein Feld der Themenart.');
            }
            foreach ($this->store->all('topic_types') as $type) {
                if ($type['id'] !== $id && $type['slug'] === $fields['slug']) {
                    throw new Problem(409, 'topic_type_slug_conflict', 'Diese Kennung wird bereits für eine Themenart verwendet.');
                }
            }

            return $this->store->save('topic_types', array_replace($current, $fields), 'topic_type.updated');
        });
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function editableFields(array $body, bool $required): array
    {
        $result = [];
        foreach (['slug', 'name', 'description', 'default_instructions', 'sections', 'is_active'] as $field) {
            if (!array_key_exists($field, $body)) {
                if ($required) {
                    throw new Problem(400, 'invalid_topic_type', sprintf('Das Feld „%s“ fehlt.', $field));
                }
                continue;
            }

            $result[$field] = $body[$field];
        }
        if (array_key_exists('slug', $result) && !is_string($result['slug'])) {
            throw new Problem(400, 'invalid_topic_type', 'Die Themenart-Kennung muss Text sein.');
        }

        if (array_key_exists('slug', $result) && (!preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $result['slug']) || strlen($result['slug']) > 64)) {
            throw new Problem(400, 'invalid_topic_type', 'Die Themenart-Kennung darf nur Kleinbuchstaben, Ziffern und Bindestriche enthalten.');
        }
        if (array_key_exists('name', $result) && (!is_string($result['name']) || '' === trim($result['name']) || mb_strlen($result['name']) > 100)) {
            throw new Problem(400, 'invalid_topic_type', 'Gib einen Namen mit höchstens 100 Zeichen ein.');
        }
        if (array_key_exists('description', $result) && (!is_string($result['description']) || mb_strlen($result['description']) > 500)) {
            throw new Problem(400, 'invalid_topic_type', 'Die Beschreibung darf höchstens 500 Zeichen lang sein.');
        }
        if (array_key_exists('default_instructions', $result) && (!is_string($result['default_instructions']) || mb_strlen($result['default_instructions']) > 8000)) {
            throw new Problem(400, 'invalid_topic_type', 'Die Arbeitsanweisung darf höchstens 8.000 Zeichen lang sein.');
        }
        if (array_key_exists('is_active', $result) && !is_bool($result['is_active'])) {
            throw new Problem(400, 'invalid_topic_type', 'Der Aktivstatus muss wahr oder falsch sein.');
        }
        if (array_key_exists('sections', $result)) {
            $result['sections'] = $this->sections($result['sections']);
        }
        if ($required && (!isset($result['sections']) || [] === $result['sections'])) {
            throw new Problem(400, 'invalid_topic_type', 'Eine Themenart braucht mindestens einen Bestandteil für die Ausarbeitung.');
        }

        return $result;
    }

    /** @return list<array{key: string, label: string, required: bool, instructions: string, artifact_kinds: list<string>, position: int}> */
    private function sections(mixed $sections): array
    {
        if (!is_array($sections) || !array_is_list($sections) || [] === $sections || count($sections) > 20) {
            throw new Problem(400, 'invalid_topic_type', 'Die Bestandteile der Ausarbeitung müssen eine Liste mit höchstens 20 Einträgen sein.');
        }

        $result = [];
        $keys = [];
        foreach ($sections as $position => $section) {
            if (!is_array($section)) {
                throw new Problem(400, 'invalid_topic_type', 'Jeder Bestandteil der Ausarbeitung braucht ein Objekt.');
            }
            $key = $section['key'] ?? null;
            $label = $section['label'] ?? null;
            $required = $section['required'] ?? null;
            $instructions = $section['instructions'] ?? '';
            $artifactKinds = array_key_exists('artifact_kinds', $section) ? $section['artifact_kinds'] : [];
            if (!is_string($key) || !preg_match('/^[a-z][a-z0-9_]{0,47}$/D', $key) || isset($keys[$key])) {
                throw new Problem(400, 'invalid_topic_type', 'Jeder Bestandteil braucht eine eindeutige Kennung aus Kleinbuchstaben und Unterstrichen.');
            }
            if (!is_string($label) || '' === trim($label) || mb_strlen($label) > 100) {
                throw new Problem(400, 'invalid_topic_type', 'Jeder Bestandteil braucht einen Namen mit höchstens 100 Zeichen.');
            }
            if (!is_bool($required)) {
                throw new Problem(400, 'invalid_topic_type', 'Jeder Bestandteil muss als erforderlich oder optional markiert sein.');
            }
            if (!is_string($instructions) || mb_strlen($instructions) > 2000) {
                throw new Problem(400, 'invalid_topic_type', 'Die Anweisung eines Bestandteils darf höchstens 2.000 Zeichen lang sein.');
            }
            if (!is_array($artifactKinds) || !array_is_list($artifactKinds) || [] !== array_filter($artifactKinds, static fn (mixed $kind): bool => !is_string($kind) || 'image' !== $kind)) {
                throw new Problem(400, 'invalid_topic_type', 'Als Anhang kann für Bestandteile derzeit nur „image“ ausgewählt werden.');
            }
            $keys[$key] = true;
            $result[] = [
                'key' => $key,
                'label' => trim($label),
                'required' => $required,
                'instructions' => trim($instructions),
                'artifact_kinds' => array_values(array_unique($artifactKinds)),
                'position' => $position,
            ];
        }

        return $result;
    }

    /** @param array<string, mixed> $parameters */
    private function id(array $parameters, string $key): string
    {
        $id = $parameters[$key] ?? null;
        if (!is_string($id) || !\Symfony\Component\Uid\Uuid::isValid($id)) {
            throw new Problem(400, 'invalid_identifier', 'Eine gültige Themenart-ID fehlt.');
        }

        return $id;
    }
}
