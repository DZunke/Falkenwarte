<?php

declare(strict_types=1);

namespace App\WorkManagement\Application;

use App\Shared\Application\Actor;
use App\Shared\Application\OperationHandler;
use App\Shared\Application\Store;
use App\Shared\Domain\Problem;

final readonly class TopicArtifactHandler implements OperationHandler
{
    private const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

    private const MAX_BASE64_BYTES = 5_592_408;

    private const MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

    public function __construct(private Store $store, private TopicReadPort $topics)
    {
    }

    public function handles(string $operation): bool
    {
        return in_array($operation, ['topic_artifact_upload', 'topic_artifact_get', 'topic_artifact_review'], true);
    }

    /** @param array<string, mixed> $parameters @param array<string, mixed> $body @return array<string, mixed> */
    public function handle(string $operation, array $parameters, array $body, Actor $actor): array
    {
        return match ($operation) {
            'topic_artifact_upload' => $this->upload($this->id($parameters, 'topic_id'), $body, $actor),
            'topic_artifact_get' => $this->get($this->id($parameters, 'topic_id'), $this->id($parameters, 'artifact_id'), $actor),
            'topic_artifact_review' => $this->review($this->id($parameters, 'topic_id'), $this->id($parameters, 'artifact_id'), $body, $actor),
            default => throw new Problem(404, 'operation_not_found', 'Unbekannte Anhangsoperation.'),
        };
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function upload(string $topicId, array $body, Actor $actor): array
    {
        $topic = $this->topic($topicId, $actor);
        $this->assertWritable($topic, $actor);
        $nodeId = $body['node_id'] ?? null;
        if (null !== $nodeId) {
            if (!is_string($nodeId) || !\Symfony\Component\Uid\Uuid::isValid($nodeId) || !$this->hasNode($topic, $nodeId)) {
                throw new Problem(422, 'topic_node_not_found', 'Der Anhang kann keinem Bestandteil dieses Themas zugeordnet werden.');
            }
        }

        if (null !== $nodeId && $nodeId !== $topicId) {
            $this->topics->ensureOpen($this->topic($nodeId, $actor));
        }

        $kind = $body['kind'] ?? null;
        $caption = $body['caption'] ?? '';
        $declaredMime = $body['mime_type'] ?? null;
        $base64 = $body['data_base64'] ?? null;
        if ('image' !== $kind || !is_string($caption) || mb_strlen($caption) > 2000) {
            throw new Problem(422, 'invalid_topic_artifact', 'Der Bildanhang braucht eine Bildart und eine Bildunterschrift mit höchstens 2.000 Zeichen.');
        }
        if (!is_string($declaredMime) || !in_array($declaredMime, self::MIME_TYPES, true)) {
            throw new Problem(422, 'unsupported_image_type', 'Unterstützt werden PNG, JPEG, WebP und GIF.');
        }
        if (!is_string($base64) || '' === $base64 || strlen($base64) > self::MAX_BASE64_BYTES) {
            throw new Problem(413, 'image_too_large', 'Ein Bild darf höchstens 4 MiB groß sein.');
        }
        $bytes = base64_decode($base64, true);
        if (false === $bytes || base64_encode($bytes) !== $base64) {
            throw new Problem(422, 'invalid_image_data', 'Der Bildinhalt muss streng Base64-kodiert sein.');
        }
        if (strlen($bytes) > self::MAX_IMAGE_BYTES) {
            throw new Problem(413, 'image_too_large', 'Ein Bild darf höchstens 4 MiB groß sein.');
        }
        $mime = $this->verifiedMime($bytes);
        if ($mime !== $declaredMime) {
            throw new Problem(422, 'image_type_mismatch', 'Der angegebene Bildtyp passt nicht zum Inhalt der Datei.');
        }

        $id = $this->store->id();
        $record = [
            'id' => $id,
            'project_id' => $topic['project_id'],
            'topic_id' => $topicId,
            'node_id' => $nodeId,
            'kind' => 'image',
            'caption' => trim($caption),
            'mime_type' => $mime,
            'byte_length' => strlen($bytes),
            'sha256' => hash('sha256', $bytes),
            'uploaded_by' => $actor->ref(),
            'review' => [
                'state' => 'pending',
                'content_version' => 1,
                'reviewed_at' => null,
                'reviewed_by' => null,
                'reason' => null,
            ],
        ];

        $this->store->putSecret($this->secretRef($id), $bytes);
        $artifact = $this->store->save('topic_artifacts', $record, 'topic_artifact.uploaded');
        $topic = $this->store->save('topics', $topic, 'topic.artifact_uploaded');
        if (null !== $nodeId && $nodeId !== $topicId) {
            $this->store->save('topics', $this->store->get('topics', $nodeId), 'topic.artifact_uploaded');
        }

        return ['artifact' => $this->present($artifact), 'version' => $topic['version']];
    }

    /** @return array<string, mixed> */
    private function get(string $topicId, string $artifactId, Actor $actor): array
    {
        $topic = $this->topic($topicId, $actor);
        $artifact = $this->store->find('topic_artifacts', $artifactId);
        if (null === $artifact || $artifact['project_id'] !== $topic['project_id'] || ($artifact['topic_id'] !== $topicId && ($artifact['node_id'] ?? null) !== $topicId)) {
            throw new Problem(404, 'resource_not_found', 'Der Bildanhang wurde nicht gefunden.');
        }

        try {
            $bytes = $this->store->secret($this->secretRef($artifactId));
        } catch (Problem $problem) {
            if ('secret_unconfigured' === $problem->problemCode) {
                throw new Problem(503, 'artifact_unavailable', 'Der gespeicherte Bildanhang ist nicht verfügbar.');
            }
            throw $problem;
        }
        if (strlen($bytes) !== $artifact['byte_length'] || !hash_equals($artifact['sha256'], hash('sha256', $bytes)) || $this->verifiedMime($bytes) !== $artifact['mime_type']) {
            throw new Problem(503, 'artifact_unavailable', 'Der gespeicherte Bildanhang konnte nicht sicher geprüft werden.');
        }

        return ['artifact' => $this->present($artifact), 'data_base64' => base64_encode($bytes), 'version' => $topic['version']];
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    private function review(string $topicId, string $artifactId, array $body, Actor $actor): array
    {
        $actor->requireOwner();
        $topic = $this->topic($topicId, $actor);
        $this->assertWritable($topic, $actor);
        $artifact = $this->store->find('topic_artifacts', $artifactId);
        if (null === $artifact || $artifact['project_id'] !== $topic['project_id'] || ($artifact['topic_id'] !== $topicId && ($artifact['node_id'] ?? null) !== $topicId)) {
            throw new Problem(404, 'resource_not_found', 'Der Bildanhang wurde nicht gefunden.');
        }
        $targetId = $artifact['node_id'] ?? $artifact['topic_id'];
        if ($targetId !== $topicId) {
            $this->topics->ensureOpen($this->topic($targetId, $actor));
        }
        $decision = $body['decision'] ?? null;
        $contentVersion = $body['content_version'] ?? null;
        $reason = $body['reason'] ?? '';
        if (!in_array($decision, ['approved', 'rejected'], true) || !is_int($contentVersion) || !is_string($reason) || mb_strlen($reason) > 2000) {
            throw new Problem(422, 'invalid_artifact_review', 'Gib eine gültige Freigabe oder Ablehnung für die Bildfassung an.');
        }
        if ($contentVersion !== $artifact['review']['content_version']) {
            throw new Problem(409, 'artifact_version_conflict', 'Die Bildfassung hat sich geändert. Lade den aktuellen Stand neu.');
        }
        if ('rejected' === $decision && '' === trim($reason)) {
            throw new Problem(422, 'review_reason_required', 'Eine Ablehnung braucht eine kurze Begründung.');
        }

        $artifact['review'] = [
            'state' => $decision,
            'content_version' => $contentVersion,
            'reviewed_at' => $this->store->now(),
            'reviewed_by' => $actor->ref(),
            'reason' => '' === trim($reason) ? null : trim($reason),
        ];
        $artifact = $this->store->save('topic_artifacts', $artifact, 'topic_artifact.reviewed');
        $topic = $this->store->save('topics', $topic, 'topic.artifact_reviewed');
        foreach (array_unique([$artifact['topic_id'], $targetId]) as $affectedId) {
            if ($affectedId !== $topicId) {
                $this->store->save('topics', $this->topic($affectedId, $actor), 'topic.artifact_reviewed');
            }
        }

        return ['artifact' => $this->present($artifact), 'version' => $topic['version']];
    }

    /** @return array<string, mixed> */
    private function topic(string $topicId, Actor $actor): array
    {
        $topic = $this->store->find('topics', $topicId);
        if (null === $topic) {
            throw new Problem(404, 'resource_not_found', 'Das Thema wurde nicht gefunden.');
        }
        $projectId = $topic['project_id'] ?? null;
        if (is_string($projectId) && '' !== $projectId) {
            $actor->requireProject($projectId);
        } elseif (!$actor->owner) {
            throw new Problem(404, 'resource_not_found', 'Das Thema wurde nicht gefunden.');
        }

        return $topic;
    }

    /** @param array<string, mixed> $topic */
    private function assertWritable(array $topic, Actor $actor): void
    {
        $this->topics->ensureOpen($topic);
        if ($actor->owner) {
            return;
        }

        if (!is_string($topic['project_id'] ?? null)) {
            throw new Problem(404, 'resource_not_found', 'Das Thema wurde nicht gefunden.');
        }
        $actor->requireProject($topic['project_id']);
        if (!in_array('topics.write', $actor->capabilities, true)) {
            throw new Problem(403, 'forbidden', 'Dem Token fehlt die Berechtigung, Themen zu bearbeiten.');
        }
    }

    /** @param array<string, mixed> $topic */
    private function hasNode(array $topic, string $nodeId): bool
    {
        $current = $this->store->find('topics', $nodeId);
        while (null !== $current && $current['project_id'] === $topic['project_id']) {
            if ($current['id'] === $topic['id']) {
                return true;
            }
            $parent = $current['parent_id'] ?? null;
            $current = null === $parent ? null : $this->store->find('topics', $parent);
        }

        return false;
    }

    private function verifiedMime(string $bytes): string
    {
        $image = @getimagesizefromstring($bytes);
        if (false === $image || !in_array($image['mime'], self::MIME_TYPES, true)) {
            throw new Problem(422, 'invalid_image_data', 'Der Inhalt ist kein unterstütztes Rasterbild.');
        }
        if ($image[0] < 1 || $image[1] < 1 || $image[0] > 12_000 || $image[1] > 12_000 || $image[0] * $image[1] > 24_000_000) {
            throw new Problem(422, 'image_dimensions_invalid', 'Das Bild überschreitet die erlaubte Auflösung von 24 Megapixeln.');
        }
        $finfo = new \finfo(FILEINFO_MIME_TYPE);
        $detectedMime = $finfo->buffer($bytes);
        if (!is_string($detectedMime) || $detectedMime !== $image['mime']) {
            throw new Problem(422, 'invalid_image_data', 'Der Bildtyp konnte nicht sicher erkannt werden.');
        }

        return $detectedMime;
    }

    /** @param array<string, mixed> $artifact @return array<string, mixed> */
    private function present(array $artifact): array
    {
        return array_intersect_key($artifact, array_flip([
            'id', 'topic_id', 'node_id', 'kind', 'caption', 'mime_type', 'byte_length', 'sha256',
            'uploaded_by', 'created_at', 'review',
        ]));
    }

    private function secretRef(string $id): string
    {
        return 'topic-artifact/'.$id;
    }

    /** @param array<string, mixed> $parameters */
    private function id(array $parameters, string $key): string
    {
        $id = $parameters[$key] ?? null;
        if (!is_string($id) || !\Symfony\Component\Uid\Uuid::isValid($id)) {
            throw new Problem(400, 'invalid_identifier', 'Eine gültige Anhangs- oder Themen-ID fehlt.');
        }

        return $id;
    }
}
