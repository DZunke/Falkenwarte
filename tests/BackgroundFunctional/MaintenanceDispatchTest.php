<?php

declare(strict_types=1);

namespace App\BackgroundFunctional;

use App\Kernel;
use App\Shared\Infrastructure\DbalStoreAccess;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Filesystem\Filesystem;
use Symfony\Component\Process\Process;

final class MaintenanceDispatchTest extends TestCase
{
    public function testMaintenanceQueuesDueCommandsAndMarksThemDispatchedAtomically(): void
    {
        $root = dirname(__DIR__, 2);
        $directory = sys_get_temp_dir().'/falkenwarte-dispatch-'.bin2hex(random_bytes(8));
        mkdir($directory, 0700);
        $database = $directory.'/worker.sqlite';
        $environment = ['APP_ENV' => 'test', 'FALKENWARTE_DATA_DIR' => $directory, 'FALKENWARTE_DB' => $database];
        $kernel = new Kernel('test', true);
        $previousDatabase = $_ENV['FALKENWARTE_DB'] ?? null;
        $_ENV['FALKENWARTE_DB'] = $database;

        try {
            (new Process([PHP_BINARY, 'bin/console', 'doctrine:migrations:migrate', '--no-interaction'], $root, $environment))->mustRun();
            $kernel->boot();
            $store = $kernel->getContainer()->get('test.service_container')->get(DbalStoreAccess::class);
            $db = $store->db();
            $first = $store->enqueue('plugin.activate', ['plugin_id' => 'falkenwarte.link-notes']);
            $second = $store->enqueue('plugin.activate', ['plugin_id' => 'falkenwarte.link-notes']);
            $later = $store->enqueue('plugin.activate', ['plugin_id' => 'falkenwarte.link-notes']);
            $db->update('commands', ['due_at' => time() + 3600], ['id' => $later]);
            $maintenance = [PHP_BINARY, 'bin/console', 'app:maintenance', '--once', '--no-interaction'];

            $db->executeStatement("CREATE TRIGGER reject_dispatch BEFORE UPDATE OF dispatched ON commands BEGIN SELECT RAISE(ABORT, 'dispatch fixture'); END");
            $failed = new Process($maintenance, $root, $environment);
            self::assertNotSame(0, $failed->run());
            self::assertStringContainsString('dispatch fixture', $failed->getErrorOutput());
            self::assertEquals(0, $db->fetchOne('SELECT COUNT(*) FROM messenger_messages'));
            self::assertSame([], $db->fetchFirstColumn('SELECT id FROM commands WHERE dispatched=1'));

            $db->executeStatement('DROP TRIGGER reject_dispatch');
            (new Process($maintenance, $root, $environment))->mustRun();
            self::assertSame([$first, $second], $db->fetchFirstColumn('SELECT id FROM commands WHERE dispatched=1 ORDER BY rowid'));
            self::assertEquals(2, $db->fetchOne('SELECT COUNT(*) FROM messenger_messages'));

            (new Process($maintenance, $root, $environment))->mustRun();
            self::assertEquals(2, $db->fetchOne('SELECT COUNT(*) FROM messenger_messages'));
        } finally {
            $kernel->shutdown();
            if (null === $previousDatabase) {
                unset($_ENV['FALKENWARTE_DB']);
            } else {
                $_ENV['FALKENWARTE_DB'] = $previousDatabase;
            }
            (new Filesystem())->remove($directory);
        }
    }
}
