<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/** Give each existing plan entry its own task identity, keeping links to feedback and images valid. */
final class Version20261130000200 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Aufgaben als rekursive, einzeln adressierbare Arbeitsaufträge speichern';
    }

    public function up(Schema $schema): void
    {
        foreach ($this->connection->fetchFirstColumn("SELECT data FROM records WHERE type='topics'") as $json) {
            $root = json_decode($json, true, flags: JSON_THROW_ON_ERROR);
            $nodes = $root['plan']['nodes'] ?? [];
            unset($root['plan']);
            $this->addSql("UPDATE records SET data=? WHERE type='topics' AND id=?", [json_encode($root, JSON_THROW_ON_ERROR), $root['id']]);
            foreach ($nodes as $node) {
                $node['parent_id'] ??= $root['id'];
                unset($node['kind']);
                $node += [
                    'version' => 1, 'project_id' => $root['project_id'], 'topic_type_id' => null,
                    'agent_profile_id' => null, 'work_order' => $node['description'], 'analysis' => ['general' => ''],
                    'state' => 'done' === $node['progress'] ? 'done' : 'open',
                ];
                $this->addSql("INSERT INTO records(type,id,project_id,data) VALUES ('topics',?,?,?)", [$node['id'], $node['project_id'], json_encode($node, JSON_THROW_ON_ERROR)]);
            }
        }
        foreach ([
            'Meilensteine und Tasks' => 'Aufgabenplan',
            'Meilensteinen und kleinen, überprüfbaren Tasks' => 'überprüfbaren Unteraufgaben',
            'sinnvolle Meilensteine und einzeln überprüfbare Tasks' => 'einzeln überprüfbare Unteraufgaben',
            'Meilensteine, Tasks und Erfolgskriterien' => 'Unteraufgaben und Erfolgskriterien',
            'Schlage kleine Tasks vor' => 'Schlage kleine Unteraufgaben vor',
        ] as $previous => $replacement) {
            $this->addSql(
                "UPDATE records SET data=replace(data,?,?) WHERE type='topic_types' AND json_extract(data,'$.version')=1 AND id IN ('019aab3a-18ab-7d5a-9b80-0a8bc68b34a1','019aab3a-18ab-7d5a-9b80-0a8bc68b34a2','019aab3a-18ab-7d5a-9b80-0a8bc68b34a3')",
                [$previous, $replacement],
            );
        }

        // Only former board tickets and their queued work are retired. Task-tree runs have a topic_id.
        $legacyRuns = "SELECT id FROM records WHERE type='runs' AND json_extract(data,'$.topic_id') IS NULL";
        $this->addSql("DELETE FROM commands WHERE json_extract(payload,'$.run_id') IN ($legacyRuns)");
        $this->addSql("DELETE FROM records WHERE type='run_reports' AND json_extract(data,'$.run_id') IN ($legacyRuns)");
        $this->addSql("DELETE FROM records WHERE type='runs' AND id IN ($legacyRuns)");
        $this->addSql("DELETE FROM records WHERE type='link_collections' AND json_extract(data,'$.task_id') IN (SELECT id FROM records WHERE type='tasks')");
        $this->addSql("DELETE FROM records WHERE type IN ('tasks','boards','board_positions','task_statuses','statuses','custom_fields','evidence')");
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}
