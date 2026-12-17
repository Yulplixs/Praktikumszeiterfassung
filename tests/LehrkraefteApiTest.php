<?php

declare(strict_types=1);

namespace Tests;

/**
 * Prüft die Kürzel-Grenze in src/api/lehrkraefte.php über HTTP.
 * Startet dafür einen PHP-Server auf einer Kopie von src/, deren config.php auf die Testdatenbank zeigt.
 */
final class LehrkraefteApiTest extends DatabaseTestCase
{
    private const HOST = '127.0.0.1';
    private const PORT = 8099;

    private static string $ordner;
    /** @var resource|null */
    private static $server = null;

    public static function setUpBeforeClass(): void
    {
        parent::setUpBeforeClass();

        self::$ordner = sys_get_temp_dir() . '/praktikum_phpunit_' . getmypid();
        foreach (['api', 'repository'] as $teil) {
            mkdir(self::$ordner . "/$teil", 0777, true);
            foreach (glob(__DIR__ . "/../src/$teil/*.php") as $datei) {
                copy($datei, self::$ordner . "/$teil/" . basename($datei));
            }
        }
        file_put_contents(
            self::$ordner . '/config.php',
            "<?php return ['dsn' => 'mysql:host=127.0.0.1;dbname=" . self::TEST_DB . ";charset=utf8mb4'];"
        );

        $log = self::$ordner . '/server.log';
        self::$server = proc_open(
            [PHP_BINARY, '-S', self::HOST . ':' . self::PORT, '-t', self::$ordner],
            [['pipe', 'r'], ['file', $log, 'w'], ['file', $log, 'a']],
            $pipes
        );
        for ($i = 0; $i < 50; $i++) {
            $verbindung = @fsockopen(self::HOST, self::PORT);
            if ($verbindung) {
                fclose($verbindung);
                return;
            }
            usleep(100_000);
        }
        self::fail('Der PHP-Server für den Test startet nicht.');
    }

    public static function tearDownAfterClass(): void
    {
        if (self::$server) {
            proc_terminate(self::$server);
            proc_close(self::$server);
            self::$server = null;
        }
        array_map('unlink', array_merge(glob(self::$ordner . '/*/*.php'), glob(self::$ordner . '/*.*')));
        array_map('rmdir', glob(self::$ordner . '/*'));
        rmdir(self::$ordner);

        parent::tearDownAfterClass();
    }

    public function testKuerzelMitVierZeichenWirdAngelegt(): void
    {
        [$status, $lehrkraft] = $this->sende('POST', 'lehrkraefte.php', ['code' => 'xyzw']);

        self::assertSame(201, $status);
        self::assertSame('XYZW', $lehrkraft['code']);
    }

    public function testAnlegenMitFuenfZeichenWirdAbgelehnt(): void
    {
        self::assertSame(422, $this->sende('POST', 'lehrkraefte.php', ['code' => 'XYZWV'])[0]);
    }

    public function testAendernAufFuenfZeichenWirdAbgelehnt(): void
    {
        $id = $this->pdo->query('SELECT MIN(id) FROM teachers')->fetchColumn();

        self::assertSame(422, $this->sende('PUT', "lehrkraefte.php?id=$id", ['code' => 'XYZWV'])[0]);
    }

    public function testLaengeZaehltNachDerGrossschreibung(): void
    {
        // aus abcß wird ABCSS
        self::assertSame(422, $this->sende('POST', 'lehrkraefte.php', ['code' => 'abcß'])[0]);
    }

    /** @return array{int, mixed} HTTP-Status und JSON-Antwort */
    private function sende(string $methode, string $pfad, array $daten): array
    {
        $antwort = file_get_contents('http://' . self::HOST . ':' . self::PORT . "/api/$pfad", false, stream_context_create(['http' => [
            'method' => $methode,
            'header' => 'Content-Type: application/json',
            'content' => json_encode($daten),
            'ignore_errors' => true,
        ]]));

        return [(int) explode(' ', $http_response_header[0])[1], json_decode((string) $antwort, true)];
    }
}
