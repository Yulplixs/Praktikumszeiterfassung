<?php

declare(strict_types=1);

namespace Tests;

use App\Repository\ClassRuleRepository;
use App\Service\ExcelExportService;
use App\Service\InternshipHoursCalculator;
use InvalidArgumentException;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;

final class ExcelExportServiceTest extends DatabaseTestCase
{
    private const EINTRAG = [
        'school_year_id' => 1, 'half_year' => 1, 'class_code' => 'P1', 'teacher_id' => 1, 'teacher_code' => 'ABC',
        'student_count' => 10, 'factor_snapshot' => '1.0000', 'weeks_snapshot' => '7.8225',
        'hours_per_week' => '10.0000', 'hours_half_year' => '1.956',
    ];

    private ExcelExportService $export;
    private string $datei;

    protected function setUp(): void
    {
        parent::setUp();
        $this->export = new ExcelExportService(new InternshipHoursCalculator(new ClassRuleRepository($this->pdo)));
        $this->datei = tempnam(sys_get_temp_dir(), 'export');
    }

    protected function tearDown(): void
    {
        unlink($this->datei);
    }

    public function testEintraegeStehenImBlattIhresHalbjahres(): void
    {
        $mappe = $this->exportiere([self::EINTRAG, ['half_year' => 2, 'class_code' => 'FP2'] + self::EINTRAG]);

        self::assertSame(
            ['Praktikumsbetreuung I', 'Praktikumsbetreuung II', 'Zusammenfassung je Lehrkraft'],
            $mappe->getSheetNames()
        );
        $kopf = ['Klasse', 'Betreuungsfaktor', 'Praktikumswochen', 'Lehrkraft-Kürzel', 'Schülerzahl', 'Stunden je Woche', 'Stunden je Halbjahr'];
        self::assertEquals([$kopf, ['P1', 1, 7.8225, 'ABC', 10, 10, 1.956]], $mappe->getSheet(0)->toArray(formatData: false));
        self::assertEquals([$kopf, ['FP2', 1, 7.8225, 'ABC', 10, 10, 1.956]], $mappe->getSheet(1)->toArray(formatData: false));
    }

    public function testZusammenfassungHatSummenJeLehrkraftUndGesamt(): void
    {
        $mappe = $this->exportiere([
            self::EINTRAG,
            ['half_year' => 2, 'hours_half_year' => '1.000'] + self::EINTRAG,
            ['teacher_id' => 2, 'teacher_code' => 'XYZ', 'hours_half_year' => '0.500'] + self::EINTRAG,
        ]);

        self::assertEquals([
            ['Lehrkraft-Kürzel', 'Stunden HJ1', 'Stunden HJ2', 'Gesamt'],
            ['ABC', 1.956, 1, 2.956],
            ['XYZ', 0.5, 0, 0.5],
            ['Gesamtsumme', 2.456, 1, 3.456],
        ], $mappe->getSheet(2)->toArray(formatData: false));
    }

    public function testTextMitGleichheitszeichenWirdNichtZurFormel(): void
    {
        $zelle = $this->exportiere([['class_code' => '=1+1'] + self::EINTRAG])->getSheet(0)->getCell('A2');

        self::assertFalse($zelle->isFormula());
        self::assertSame('=1+1', $zelle->getValue());
    }

    public function testEintragAusAnderemSchuljahrWirdAbgelehnt(): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage('gewählten Schuljahr');

        $this->exportiere([['school_year_id' => 2] + self::EINTRAG]);
    }

    public function testFehlendesFeldWirdAbgelehnt(): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage('weeks_snapshot');

        $this->exportiere([array_diff_key(self::EINTRAG, ['weeks_snapshot' => 0])]);
    }

    private function exportiere(array $eintraege): Spreadsheet
    {
        $this->export->export(self::SCHULJAHR, $eintraege, $this->datei);

        return IOFactory::createReader('Xlsx')->load($this->datei);
    }
}
