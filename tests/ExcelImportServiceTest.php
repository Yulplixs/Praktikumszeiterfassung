<?php

declare(strict_types=1);

namespace Tests;

use App\Repository\ClassRuleRepository;
use App\Repository\SupervisionEntryRepository;
use App\Service\ExcelExportService;
use App\Service\ExcelImportService;
use App\Service\InternshipHoursCalculator;
use DomainException;

final class ExcelImportServiceTest extends DatabaseTestCase
{
    private ExcelExportService $export;
    private ExcelImportService $import;
    private string $datei;
    private array $alle;
    private array $vorher;

    protected function setUp(): void
    {
        parent::setUp();

        $rechner = new InternshipHoursCalculator(new ClassRuleRepository($this->pdo));
        $eintraege = new SupervisionEntryRepository($this->pdo);
        $this->export = new ExcelExportService($rechner);
        $this->import = new ExcelImportService($rechner, $eintraege);
        $this->datei = tempnam(sys_get_temp_dir(), 'import');
        $this->alle = $eintraege->findBySchoolYear(self::SCHULJAHR);
        $this->vorher = $this->stand();
    }

    protected function tearDown(): void
    {
        unlink($this->datei);
    }

    public function testGesamtexportImportierenAendertNichts(): void
    {
        $ergebnis = $this->importiere($this->alle);

        self::assertSame([], $ergebnis['errors']);
        self::assertSame(count($this->alle), $ergebnis['imported']);
        self::assertSame($this->vorher, $this->stand());
    }

    public function testDateiOhneEintraegeWirdAbgelehnt(): void
    {
        $this->erwarteAbbruch('Die Datei enthält keine Einträge.', []);
    }

    public function testTausendSchuelerWerdenAbgelehnt(): void
    {
        $ergebnis = $this->importiere([['student_count' => 1000] + $this->alle[0]]);

        self::assertCount(1, $ergebnis['errors']);
        self::assertSame($this->vorher, $this->stand());
    }

    public function testVorschauNenntAenderungenUndSpeichertNichts(): void
    {
        $ersetzt = $this->eintraegeEinerLehrkraftImErstenHalbjahr();

        $ergebnis = $this->importiere([$ersetzt[0]], nurPruefen: true);

        self::assertSame($this->aenderungen($ersetzt), $ergebnis['changes']);
        self::assertSame($this->vorher, $this->stand());
    }

    public function testVorschauZeigtGespeichertesKuerzel(): void
    {
        $ersetzt = $this->eintraegeEinerLehrkraftImErstenHalbjahr();
        $klein = ['teacher_code' => mb_strtolower($ersetzt[0]['teacher_code'])] + $ersetzt[0];

        $ergebnis = $this->importiere([$klein], nurPruefen: true);

        self::assertSame($this->aenderungen($ersetzt), $ergebnis['changes']);
    }

    public function testVeralteteVorschauBrichtDenImportAb(): void
    {
        $ersetzt = $this->eintraegeEinerLehrkraftImErstenHalbjahr();
        $veraltet = $this->aenderungen($ersetzt);
        $veraltet[0]['deleted']++;

        $this->erwarteAbbruch('seit der Vorschau geändert', [$ersetzt[0]], $veraltet);
    }

    public function testProtokollNenntSchuljahrLehrkraftUndHalbjahr(): void
    {
        $ersetzt = $this->eintraegeEinerLehrkraftImErstenHalbjahr();

        $this->importiere([$ersetzt[0]], erwartet: $this->aenderungen($ersetzt));

        self::assertSame(
            ['replace_by_import|school_year|1', 'replace_by_import_hj1|teacher|' . $ersetzt[0]['teacher_id']],
            $this->protokoll()
        );
    }

    public function testImportErsetztNurLehrkraftUndHalbjahrAusDerDatei(): void
    {
        $ersetzt = $this->eintraegeEinerLehrkraftImErstenHalbjahr();
        $lehrkraft = (int) $ersetzt[0]['teacher_id'];
        $rest = static fn (array $zeilen): array => array_values(
            array_filter($zeilen, static fn (array $z): bool => (int) $z[2] !== $lehrkraft || (int) $z[0] !== 1)
        );

        $ergebnis = $this->importiere([$ersetzt[0]]);

        self::assertSame(1, $ergebnis['imported']);
        self::assertSame(count($ersetzt), $ergebnis['deleted']);
        self::assertCount(count($this->vorher) - count($ersetzt) + 1, $this->stand());
        self::assertSame($rest($this->vorher), $rest($this->stand()));
    }

    public function testAlleFehlerhaftenZeilenWerdenGemeldetUndNichtsGespeichert(): void
    {
        $ergebnis = $this->importiere([
            ['class_code' => 'GIBTSNICHT'] + $this->alle[0],
            $this->alle[1],
            ['teacher_code' => 'ZZZZ'] + $this->alle[2],
        ]);

        self::assertCount(2, $ergebnis['errors']);
        self::assertStringContainsString('GIBTSNICHT', $ergebnis['errors'][0]);
        self::assertStringContainsString('ZZZZ', $ergebnis['errors'][1]);
        self::assertSame($this->vorher, $this->stand());
    }

    public function testFaktorUndWochenAusDerDateiHabenVorrang(): void
    {
        $zeile = ['class_code' => 'P1', 'half_year' => 1, 'student_count' => 10, 'factor_snapshot' => 2, 'weeks_snapshot' => 4];

        $this->importiere([$zeile + $this->alle[0]]);

        // 2 × 10 × 4 / 40; die Stunden in der Datei werden ignoriert
        self::assertSame('2.000', $this->wert(
            'SELECT hours_half_year FROM supervision_entries WHERE factor_snapshot = 2 AND weeks_snapshot = 4'
        ));
    }

    private function importiere(array $zeilen, bool $nurPruefen = false, ?array $erwartet = null): array
    {
        $this->export->export(self::SCHULJAHR, $zeilen, $this->datei);

        return $this->import->import($this->datei, self::SCHULJAHR, self::BENUTZER, $nurPruefen, $erwartet);
    }

    /** Der Import muss mit dieser Meldung abbrechen und darf nichts ändern. */
    private function erwarteAbbruch(string $meldung, array $zeilen, ?array $erwartet = null): void
    {
        try {
            $this->importiere($zeilen, erwartet: $erwartet);
            self::fail('Der Import wurde nicht abgebrochen.');
        } catch (DomainException $e) {
            self::assertStringContainsString($meldung, $e->getMessage());
        }
        self::assertSame($this->vorher, $this->stand());
    }

    /** Lehrkraft mit mehreren Einträgen in Halbjahr 1 und mindestens einem in Halbjahr 2. */
    private function eintraegeEinerLehrkraftImErstenHalbjahr(): array
    {
        $lehrkraft = (int) $this->pdo->query(
            'SELECT teacher_id FROM supervision_entries GROUP BY teacher_id
             HAVING SUM(half_year = 1) > 1 AND SUM(half_year = 2) > 0 ORDER BY COUNT(*) DESC LIMIT 1'
        )->fetchColumn();

        return array_values(array_filter(
            $this->alle,
            static fn (array $e): bool => (int) $e['teacher_id'] === $lehrkraft && (int) $e['half_year'] === 1
        ));
    }

    /** Erwartete Vorschau, wenn die Datei nur einen dieser Einträge enthält. */
    private function aenderungen(array $ersetzt): array
    {
        return [[
            'teacher_code' => $ersetzt[0]['teacher_code'],
            'half_year' => 1,
            'deleted' => count($ersetzt),
            'imported' => 1,
        ]];
    }
}
