<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261130000300 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Bestehende Bilder und gezielte Kommentare ihren Aufgaben zuordnen';
    }

    public function up(Schema $schema): void
    {
        $this->addSql(<<<'SQL'
            UPDATE records AS image
            SET project_id = task.project_id, data = json_set(image.data, '$.project_id', task.project_id)
            FROM records AS task
            WHERE image.type = 'topic_artifacts' AND task.type = 'topics'
              AND task.id = json_extract(image.data, '$.topic_id') AND image.project_id IS NOT task.project_id
            SQL);
        // Existing comments addressed to a child used to live inside the originating task.
        // Move only within the same access scope. Both task views can still resolve the comment.
        $this->addSql(<<<'SQL'
            CREATE TEMP TABLE targeted_comments AS
            SELECT origin.id AS source, target.id AS target, entry.value AS comment
            FROM records AS origin
            JOIN json_each(origin.data, '$.feedback') AS entry
            JOIN records AS target ON target.type = 'topics' AND target.id = json_extract(entry.value, '$.node_id')
            WHERE origin.type = 'topics' AND origin.id != target.id AND origin.project_id IS target.project_id
            SQL);
        $this->addSql(<<<'SQL'
            UPDATE records AS task SET data = json_set(data, '$.feedback', (
                SELECT json_group_array(json(comment)) FROM (
                    SELECT entry.value AS comment FROM json_each(task.data, '$.feedback') AS entry
                    WHERE NOT EXISTS (SELECT 1 FROM targeted_comments AS moved WHERE moved.source = task.id
                        AND json_extract(moved.comment, '$.id') = json_extract(entry.value, '$.id'))
                    UNION ALL
                    SELECT json_set(moved.comment, '$._origin', moved.source) FROM targeted_comments AS moved
                    WHERE moved.target = task.id
                )
            ))
            WHERE task.type = 'topics' AND (task.id IN (SELECT source FROM targeted_comments) OR task.id IN (SELECT target FROM targeted_comments))
            SQL);
        $this->addSql('DROP TABLE targeted_comments');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}
