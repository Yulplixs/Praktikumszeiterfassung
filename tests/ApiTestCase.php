<?php

declare(strict_types=1);

namespace Tests;

use RuntimeException;

/**
 * Basis für Tests der Endpunkte in src/api über HTTP. Je Testlauf startet ein PHP-Server auf einer Kopie von src/,
 * deren config.php auf die Testdatenbank zeigt.
 */
abstract class ApiTestCase extends DatabaseTestCase
{
    private const ADRESSE = '127.0.0.1:8099';

    private static bool $gestartet = false;

    protected function setUp(): void
    {
        parent::setUp();
        if (!self::$gestartet) {
            self::starteServer();
            self::$gestartet = true;
        }
    }

    private static function starteServer(): void
    {
        if (self::erreichbar()) {
            throw new RuntimeException(self::ADRESSE . ' ist belegt, der Testserver kann nicht starten.');
        }

        $ordner = sys_get_temp_dir() . '/praktikum_phpunit_' . getmypid();
        foreach (['api', 'model', 'repository', 'service'] as $teil) {
            mkdir("$ordner/src/$teil", 0777, true);
            foreach (glob(__DIR__ . "/../src/$teil/*.php") as $datei) {
                copy($datei, "$ordner/src/$teil/" . basename($datei));
            }
        }
        file_put_contents(
            "$ordner/src/config.php",
            "<?php return ['dsn' => 'mysql:host=127.0.0.1;dbname=" . self::TEST_DB . ";charset=utf8mb4'];"
        );
        mkdir("$ordner/vendor");
        file_put_contents(
            "$ordner/vendor/autoload.php",
            '<?php require ' . var_export(dirname(__DIR__) . '/vendor/autoload.php', true) . ';'
        );

        $log = "$ordner/server.log";
        $server = proc_open(
            [PHP_BINARY, '-S', self::ADRESSE, '-t', $ordner],
            [['pipe', 'r'], ['file', $log, 'w'], ['file', $log, 'a']],
            $pipes
        );
        // $pipes im Closure halten: sonst schließt PHP die Eingabe des Servers sofort.
        register_shutdown_function(static function () use ($server, $pipes, $ordner): void {
            proc_terminate($server);
            array_map('fclose', $pipes);
            proc_close($server);
            array_map('unlink', array_merge(glob("$ordner/*/*/*.php"), glob("$ordner/*/*.php"), glob("$ordner/*.log")));
            array_map('rmdir', array_merge(glob("$ordner/*/*"), glob("$ordner/*")));
            rmdir($ordner);
        });

        for ($i = 0; $i < 50; $i++) {
            if (self::erreichbar()) {
                return;
            }
            usleep(100_000);
        }
        throw new RuntimeException('Der Testserver startet nicht: ' . file_get_contents($log));
    }

    private static function erreichbar(): bool
    {
        $verbindung = @stream_socket_client('tcp://' . self::ADRESSE, timeout: 1);
        if ($verbindung) {
            fclose($verbindung);
        }

        return $verbindung !== false;
    }

    /**
     * @param array|string|null $daten Array wird als JSON gesendet, ein String unverändert
     * @return array{int, mixed, array<string, string>, string} Status, JSON-Antwort, Header (Namen klein), Rohtext
     */
    protected function sende(
        string $methode,
        string $pfad,
        array|string|null $daten = null,
        string $inhaltstyp = 'application/json'
    ): array {
        $text = (string) file_get_contents('http://' . self::ADRESSE . "/src/api/$pfad", false, stream_context_create(['http' => [
            'method' => $methode,
            'header' => "Content-Type: $inhaltstyp",
            'content' => is_array($daten) ? json_encode($daten) : (string) $daten,
            'ignore_errors' => true,
        ]]));

        $kopf = [];
        foreach (array_slice($http_response_header, 1) as $zeile) {
            [$name, $wert] = explode(':', $zeile, 2);
            $kopf[strtolower($name)] = trim($wert);
        }

        return [(int) explode(' ', $http_response_header[0])[1], json_decode($text, true), $kopf, $text];
    }
}
