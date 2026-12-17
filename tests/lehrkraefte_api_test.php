<?php

declare(strict_types=1);

// Test der Kürzel-Prüfung in api/lehrkraefte.php. Aufruf vom Repo-Root: C:\xampp\php\php.exe tests/lehrkraefte_api_test.php
// Startet einen eigenen PHP-Server auf einer Kopie von src/ mit der Datenbank praktikum_apitest und räumt beides am Ende weg.
// Die echte Datenbank bleibt unberührt.

const TEST_DB = 'praktikum_apitest';
const ADRESSE = '127.0.0.1:8099';

function pruefe(string $name, bool $ok): void
{
    echo $ok ? 'OK     ' : 'FEHLER ', $name, PHP_EOL;
    $GLOBALS['fehler'] = ($GLOBALS['fehler'] ?? 0) + ($ok ? 0 : 1);
}

/** @return array{int, mixed} HTTP-Status und JSON-Antwort */
function sende(string $methode, string $pfad, array $daten): array
{
    $antwort = file_get_contents('http://' . ADRESSE . "/api/$pfad", false, stream_context_create(['http' => [
        'method' => $methode,
        'header' => 'Content-Type: application/json',
        'content' => json_encode($daten),
        'ignore_errors' => true,
    ]]));
    return [(int) explode(' ', $http_response_header[0])[1], json_decode((string) $antwort, true)];
}

$pdo = new PDO('mysql:host=127.0.0.1;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$ordner = sys_get_temp_dir() . '/praktikum_apitest_' . getmypid();
$server = null;

try {
    $pdo->exec('DROP DATABASE IF EXISTS ' . TEST_DB);
    $pdo->exec('CREATE DATABASE ' . TEST_DB . ' CHARACTER SET utf8mb4');
    $pdo->exec('USE ' . TEST_DB);
    $ergebnis = $pdo->query(file_get_contents(__DIR__ . '/../src/database/praktikumsbetreuung.sql'));
    while ($ergebnis->nextRowset()) {
        // alle Anweisungen der Datei durchlaufen, damit Fehler auffallen
    }
    $ergebnis->closeCursor();

    foreach (['api', 'repository'] as $teil) {
        mkdir("$ordner/$teil", 0777, true);
        foreach (glob(__DIR__ . "/../src/$teil/*.php") as $datei) {
            copy($datei, "$ordner/$teil/" . basename($datei));
        }
    }
    file_put_contents(
        "$ordner/config.php",
        "<?php return ['dsn' => 'mysql:host=127.0.0.1;dbname=" . TEST_DB . ";charset=utf8mb4'];"
    );

    $server = proc_open([PHP_BINARY, '-S', ADRESSE, '-t', $ordner], [['pipe', 'r'], ['file', "$ordner/server.log", 'w'], ['file', "$ordner/server.log", 'a']], $pipes);
    for ($i = 0; $i < 50 && !($verbindung = @fsockopen('127.0.0.1', 8099)); $i++) {
        usleep(100_000);
    }
    fclose($verbindung);

    [$status, $lehrkraft] = sende('POST', 'lehrkraefte.php', ['code' => 'xyzw']);
    pruefe('Kürzel mit 4 Zeichen wird angelegt', $status === 201 && $lehrkraft['code'] === 'XYZW');

    [$status] = sende('POST', 'lehrkraefte.php', ['code' => 'XYZWV']);
    pruefe('Anlegen mit 5 Zeichen wird abgelehnt', $status === 422);

    [$status] = sende('PUT', "lehrkraefte.php?id={$lehrkraft['id']}", ['code' => 'XYZWQ']);
    pruefe('Ändern auf 5 Zeichen wird abgelehnt', $status === 422);

    [$status] = sende('POST', 'lehrkraefte.php', ['code' => 'abcß']);
    pruefe('Großschreibung zählt mit (abcß wird ABCSS)', $status === 422);
} finally {
    if ($server) {
        proc_terminate($server);
        proc_close($server);
    }
    $pdo->exec('DROP DATABASE IF EXISTS ' . TEST_DB);
    foreach (array_merge(glob("$ordner/*/*.php"), glob("$ordner/*.*")) as $datei) {
        unlink($datei);
    }
    array_map('rmdir', glob("$ordner/*"));
    rmdir($ordner);
}

exit(($fehler ?? 0) === 0 ? 0 : 1);
