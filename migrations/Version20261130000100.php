<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261130000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Themenarten mit konfigurierbaren Analyseabschnitten und Bildanhängen';
    }

    public function up(Schema $schema): void
    {
        $now = '2026-11-30T00:00:00+00:00';
        foreach ($this->defaultTypes($now) as $type) {
            foreach ($type['sections'] as $position => $section) {
                $type['sections'][$position]['position'] = $position;
            }
            $this->addSql(
                'INSERT INTO records(type,id,project_id,data) VALUES (?,?,NULL,?)',
                ['topic_types', $type['id'], json_encode($type, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)],
            );
        }
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }

    /** @return list<array<string, mixed>> */
    private function defaultTypes(string $now): array
    {
        return [
            [
                'id' => '019aab3a-18ab-7d5a-9b80-0a8bc68b34a1',
                'version' => 1,
                'slug' => 'feature',
                'name' => 'Feature',
                'description' => 'Neue Funktion oder Verbesserung als abgestimmten Arbeitsplan ausarbeiten.',
                'default_instructions' => 'Untersuche bei einem zugeordneten Projekt zuerst die vorhandene Dokumentation und den betroffenen Code. Recherchiere externe Quellen, wenn Anforderungen, Standards oder aktueller Stand davon abhängen. Erstelle einen umsetzbaren Plan aus Meilensteinen und kleinen, überprüfbaren Tasks. Nenne Quellen, Annahmen, Risiken und offene Fragen. Ändere während der Ausarbeitung keine Projektdateien.',
                'is_active' => true,
                'sections' => [
                    $this->section('outcome', 'Ziel und Ergebnis', true, 'Beschreibe den gewünschten Nutzen und woran ein fertiges Ergebnis erkennbar ist.'),
                    $this->section('context', 'Kontext und Recherche', true, 'Fasse die fachlichen Begriffe, bestehenden Lösungen und relevante Quellen zusammen.'),
                    $this->section('plan', 'Meilensteine und Tasks', true, 'Gliedere die Umsetzung in sinnvolle Meilensteine und einzeln überprüfbare Tasks.'),
                    $this->section('risks', 'Risiken und offene Fragen', false, 'Nenne Abhängigkeiten, Risiken, Annahmen und Fragen, die eine menschliche Entscheidung brauchen.'),
                    $this->section('acceptance', 'Erfolgskriterien', true, 'Formuliere prüfbare Bedingungen für das Ergebnis.'),
                ],
                'created_at' => $now,
                'updated_at' => $now,
                'allowed_actions' => [],
            ],
            [
                'id' => '019aab3a-18ab-7d5a-9b80-0a8bc68b34a2',
                'version' => 1,
                'slug' => 'bug',
                'name' => 'Bug',
                'description' => 'Ein Fehlverhalten nachvollziehbar eingrenzen und einen geprüften Lösungsplan erstellen.',
                'default_instructions' => 'Untersuche das gemeldete Verhalten anhand der Projektdokumentation und des Codes. Suche nach verwandten Fehlern oder Änderungen und prüfe externe Quellen nur, wenn sie für die Diagnose nötig sind. Trenne bestätigte Beobachtungen von Vermutungen. Ändere während der Ausarbeitung keine Projektdateien.',
                'is_active' => true,
                'sections' => [
                    $this->section('observed', 'Beobachtetes Verhalten', true, 'Halte fest, was tatsächlich passiert und was stattdessen erwartet wird.'),
                    $this->section('reproduction', 'Reproduktion und Umfang', true, 'Dokumentiere Schritte, Voraussetzungen, Häufigkeit und betroffene Bereiche.'),
                    $this->section('investigation', 'Untersuchung und Ursache', true, 'Verknüpfe Beobachtungen mit relevanten Codepfaden und trenne Belege von Hypothesen.'),
                    $this->section('fix', 'Lösungsplan', true, 'Schlage kleine Tasks vor und nenne mögliche Nebenwirkungen sowie einen Rückweg.'),
                    $this->section('verification', 'Verifikation', true, 'Nenne die Prüfungen, die den Fehler reproduzieren und die Korrektur absichern.'),
                ],
                'created_at' => $now,
                'updated_at' => $now,
                'allowed_actions' => [],
            ],
            [
                'id' => '019aab3a-18ab-7d5a-9b80-0a8bc68b34a3',
                'version' => 1,
                'slug' => 'ux-ui',
                'name' => 'UX / UI',
                'description' => 'Nutzerbedürfnis, Bedienablauf und visuelle Entwürfe gemeinsam erarbeiten.',
                'default_instructions' => 'Untersuche Zielgruppe, Nutzungskontext und vorhandene Oberflächen. Erarbeite konkrete Entwurfsvarianten und hänge Mockups als Bildanhänge an passende Planbestandteile. Prüfe Zugänglichkeit und mobile Nutzung. Ändere während der Ausarbeitung keine Produktdateien. Jeder Mockup-Anhang braucht eine menschliche Freigabe.',
                'is_active' => true,
                'sections' => [
                    $this->section('user_need', 'Nutzerbedürfnis', true, 'Beschreibe Zielgruppe, Nutzungssituation und das zu lösende Problem.'),
                    $this->section('current_experience', 'Heutige Bedienung', true, 'Untersuche bestehende Abläufe und nenne die beobachteten Reibungspunkte.'),
                    $this->section('design', 'Entwurfsvarianten', true, 'Vergleiche mögliche Abläufe und begründe den empfohlenen Entwurf.'),
                    $this->section('mockups', 'Mockups', true, 'Erstelle mindestens einen verständlich beschrifteten Mockup als Bildanhang und verknüpfe ihn mit diesem Bestandteil.', ['image']),
                    $this->section('accessibility', 'Zugänglichkeit und Nutzung', true, 'Berücksichtige Tastatur, Lesbarkeit, mobile Ansichten und relevante Barrierefreiheitsanforderungen.'),
                    $this->section('plan', 'Umsetzungsplan', true, 'Leite aus dem freizugebenden Entwurf konkrete Meilensteine, Tasks und Erfolgskriterien ab.'),
                ],
                'created_at' => $now,
                'updated_at' => $now,
                'allowed_actions' => [],
            ],
        ];
    }

    /** @return array{key: string, label: string, required: bool, instructions: string, artifact_kinds: list<string>, position: int} */
    private function section(string $key, string $label, bool $required, string $instructions, array $artifactKinds = []): array
    {
        return [
            'key' => $key,
            'label' => $label,
            'required' => $required,
            'instructions' => $instructions,
            'artifact_kinds' => $artifactKinds,
            'position' => 0,
        ];
    }
}
