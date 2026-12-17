<?php

declare(strict_types=1);

// Test des Excel-Imports. Aufruf vom Repo-Root: C:\xampp\php\php.exe tests/import_test.php
// Legt die Datenbank praktikum_autotest aus den SQL-Dateien an und löscht sie am Ende. Die echte Datenbank bleibt unberührt.

require __DIR__ . '/../src/api/bootstrap.php';
require __DIR__ . '/../vendor/autoload.php';
restore_exception_handler(); // Fehler sollen den Test abbrechen statt als JSON zu enden

use App\Repository\ClassRuleRepository;
use App\Repository\SupervisionEntryRepository;
use App\Service\ExcelExportService;
use App\Service\ExcelImportService;
use App\Service\InternshipHoursCalculator;

const TEST_DB = 'praktikum_autotest';

function pruefe(string $name, bool $ok): void
{
    echo $ok ? 'OK     ' : 'FEHLER ', $name, PHP_EOL;
    $GLOBALS['fehler'] = ($GLOBALS['fehler'] ?? 0) + ($ok ? 0 : 1);
}

$pdo = new PDO('mysql:host=127.0.0.1;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$pdo->exec('DROP DATABASE IF EXISTS ' . TEST_DB);
$pdo->exec('CREATE DATABASE ' . TEST_DB . ' CHARACTER SET utf8mb4');
$datei = tempnam(sys_get_temp_dir(), 'import');

try {
    $pdo->exec('USE ' . TEST_DB);
    foreach (['praktikumsbetreuung', 'class_rules_4_1', 'nachtrag_excel_2026_11'] as $sql) {
        $ergebnis = $pdo->query(file_get_contents(__DIR__ . "/../src/database/$sql.sql"));
        while ($ergebnis->nextRowset()) {
            // alle Anweisungen der Datei durchlaufen, damit Fehler auffallen
        }
        $ergebnis->closeCursor();
    }

    $rechner = new InternshipHoursCalculator(new ClassRuleRepository($pdo));
    $eintraege = new SupervisionEntryRepository($pdo);
    $export = new ExcelExportService($rechner);
    $import = new ExcelImportService($rechner, $eintraege);

    // Inhalt ohne IDs und Zeitstempel, denn der Import fügt die Einträge neu ein
    $stand = static fn (): array => $pdo->query(
        'SELECT half_year, class_id, teacher_id, student_count, factor_snapshot, weeks_snapshot, hours_per_week, hours_half_year
         FROM supervision_entries ORDER BY 1, 2, 3, 4, 5, 6, 7, 8'
    )->fetchAll(PDO::FETCH_NUM);
    $importiere = static function (array $zeilen) use ($export, $import, $datei): array|string {
        $export->export(1, $zeilen, $datei);
        try {
            return $import->import($datei, 1, 1);
        } catch (DomainException $e) {
            return $e->getMessage();
        }
    };

    $vorher = $stand();
    $alle = $eintraege->findBySchoolYear(1);

    $ergebnis = $importiere($alle);
    pruefe('Gesamtexport importieren ändert nichts', is_array($ergebnis) && $ergebnis['errors'] === [] && $stand() === $vorher);

    pruefe(
        'Datei ohne Einträge wird abgelehnt',
        $importiere([]) === 'Die Datei enthält keine Einträge.' && $stand() === $vorher
    );

    $zuViele = [['student_count' => 1000] + $alle[0]];
    $ergebnis = $importiere($zuViele);
    pruefe('1000 Schüler werden abgelehnt', is_array($ergebnis) && count($ergebnis['errors']) === 1 && $stand() === $vorher);

    // Nur ein Eintrag einer Lehrkraft mit mehreren Einträgen, wie aus der Lehrkraft-Maske
    $anzahlen = array_count_values(array_column($alle, 'teacher_id'));
    arsort($anzahlen);
    $lehrkraft = array_key_first($anzahlen);
    $eigene = array_values(array_filter($alle, static fn (array $e): bool => (int) $e['teacher_id'] === $lehrkraft));
    $andere = static fn (array $zeilen): array => array_values(
        array_filter($zeilen, static fn (array $z): bool => (int) $z[2] !== $lehrkraft)
    );
    $ergebnis = $importiere([$eigene[0]]);
    pruefe(
        'Datei einer Lehrkraft ersetzt nur deren Einträge',
        $ergebnis['imported'] === 1
            && $ergebnis['deleted'] === $anzahlen[$lehrkraft]
            && count($stand()) === count($vorher) - $anzahlen[$lehrkraft] + 1
            && $andere($stand()) === $andere($vorher)
    );
} finally {
    $pdo->exec('DROP DATABASE IF EXISTS ' . TEST_DB);
    unlink($datei);
}

exit(($fehler ?? 0) === 0 ? 0 : 1);
