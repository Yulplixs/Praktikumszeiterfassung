<?php

declare(strict_types=1);

namespace Tests;

use App\Repository\ClassRuleRepository;
use App\Repository\SupervisionEntryRepository;
use App\Service\InternshipHoursCalculator;
use DomainException;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;

/** Berechnung nach Spezifikation 4.2: Faktor × Schüler × Wochen / 40, gerundet auf 3 Stellen. */
final class InternshipHoursCalculatorTest extends DatabaseTestCase
{
    private InternshipHoursCalculator $rechner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->rechner = new InternshipHoursCalculator(new ClassRuleRepository($this->pdo));
    }

    #[DataProvider('beispiele')]
    public function testBerechnetStundenMitDenKlassenwerten(
        string $klasse,
        int $halbjahr,
        int $schueler,
        float $jeWoche,
        float $jeHalbjahr
    ): void {
        $eintrag = $this->rechner->calculateEntry($klasse, self::SCHULJAHR, $halbjahr, $schueler);

        self::assertEqualsWithDelta($jeWoche, $eintrag['hours_per_week'], 0.00001);
        self::assertSame($jeHalbjahr, $eintrag['hours_half_year']);
    }

    public static function beispiele(): array
    {
        return [
            'P1, HJ 1: 1 × 10 × 7,8225 / 40' => ['P1', 1, 10, 10.0, 1.956],
            'P1, HJ 1: 1 × 12 × 7,8225 / 40' => ['P1', 1, 12, 12.0, 2.347],
            'BFF, HJ 2: 0,4 × 24 × 2 / 40' => ['BFF', 2, 24, 9.6, 0.48],
            '11GS, HJ 2: 1,034 × 9 × 4 / 40' => ['11GS', 2, 9, 9.306, 0.931],
            'FP2, HJ 2: 0,5 × 7 × 10,389 / 40' => ['FP2', 2, 7, 3.5, 0.909],
            'HEP1, HJ 1: 0,5 × 8 × 4,5 / 40' => ['HEP1', 1, 8, 4.0, 0.45],
            'HEP1, HJ 2: 0,5 × 8 × 8,5 / 40' => ['HEP1', 2, 8, 4.0, 0.85],
        ];
    }

    public function testEintragEnthaeltFaktorUndWochenAlsSnapshot(): void
    {
        $eintrag = $this->rechner->calculateEntry('p1', self::SCHULJAHR, 1, 10);

        self::assertSame('P1', $eintrag['class_code']);
        self::assertSame(1.0, $eintrag['factor_snapshot']);
        self::assertSame(7.8225, $eintrag['weeks_snapshot']);
        self::assertSame(10, $eintrag['student_count']);
    }

    #[DataProvider('ungueltigeEingaben')]
    public function testUngueltigeEingabenWerdenAbgelehnt(int $schuljahr, int $halbjahr, int $schueler): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->rechner->calculateEntry('P1', $schuljahr, $halbjahr, $schueler);
    }

    public static function ungueltigeEingaben(): array
    {
        return [
            'Schuljahr 0' => [0, 1, 10],
            'Halbjahr 0' => [1, 0, 10],
            'Halbjahr 3' => [1, 3, 10],
            '0 Schüler' => [1, 1, 0],
            '1000 Schüler' => [1, 1, 1000],
        ];
    }

    public function testGrenzwerteDerSchuelerzahlSindErlaubt(): void
    {
        self::assertSame(1, $this->rechner->calculateEntry('P1', self::SCHULJAHR, 1, 1)['student_count']);
        self::assertSame(999, $this->rechner->calculateEntry('P1', self::SCHULJAHR, 1, 999)['student_count']);
    }

    public function testUnbekannteKlasseWirdAbgelehnt(): void
    {
        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('GIBTSNICHT');

        $this->rechner->calculateEntry('GIBTSNICHT', self::SCHULJAHR, 1, 10);
    }

    public function testKlasseOhneWochenImHalbjahrWirdAbgelehnt(): void
    {
        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('keine Praktikumswochen');

        $this->rechner->calculateEntry('FP2', self::SCHULJAHR, 1, 10); // FP2 hat nur in HJ 2 Wochen
    }

    public function testSnapshotErsetztKlassenwerteUndRundetKaufmaennisch(): void
    {
        // 1 × 1 × 0,02 / 40 = 0,0005
        $eintrag = $this->rechner->withSnapshot(['student_count' => 1, 'factor_snapshot' => 9.0], 1.0, 0.02);

        self::assertSame(1.0, $eintrag['factor_snapshot']);
        self::assertSame(0.001, $eintrag['hours_half_year']);
    }

    public function testNegativerSnapshotWirdAbgelehnt(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->rechner->withSnapshot(['student_count' => 1], -1.0, 2.0);
    }

    public function testSummenJeLehrkraftSortiertNachKuerzel(): void
    {
        $zeile = static fn (int $id, string $code, int $hj, string $stunden): array =>
            ['teacher_id' => $id, 'teacher_code' => $code, 'half_year' => $hj, 'hours_half_year' => $stunden];

        $summen = $this->rechner->summarizeByTeacher([
            $zeile(2, 'ZIM', 1, '1.500'),
            $zeile(1, 'ABC', 1, '0.100'),
            $zeile(1, 'ABC', 1, '0.200'),
            $zeile(1, 'ABC', 2, '1.000'),
        ]);

        self::assertSame([
            'teachers' => [
                ['teacher_id' => 1, 'teacher_code' => 'ABC', 'hours_half_year_1' => 0.3, 'hours_half_year_2' => 1.0, 'hours_school_year' => 1.3],
                ['teacher_id' => 2, 'teacher_code' => 'ZIM', 'hours_half_year_1' => 1.5, 'hours_half_year_2' => 0.0, 'hours_school_year' => 1.5],
            ],
            'totals' => ['hours_half_year_1' => 1.8, 'hours_half_year_2' => 1.0, 'hours_school_year' => 2.8],
        ], $summen);
    }

    public function testKontrollwertDerBestandsdaten(): void
    {
        $eintraege = (new SupervisionEntryRepository($this->pdo))->findBySchoolYear(self::SCHULJAHR);

        // Kontrollwerte aus PROJEKT.md, inklusive Nachtrag
        self::assertCount(189, $eintraege);
        self::assertSame(
            ['hours_half_year_1' => 40.044, 'hours_half_year_2' => 39.741, 'hours_school_year' => 79.785],
            $this->rechner->summarizeByTeacher($eintraege)['totals']
        );
    }

    #[DataProvider('ungueltigeSummenzeilen')]
    public function testUngueltigeSummenzeilenWerdenAbgelehnt(array $aenderung): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->rechner->summarizeByTeacher([
            $aenderung + ['teacher_id' => 1, 'teacher_code' => 'ABC', 'half_year' => 1, 'hours_half_year' => 1],
        ]);
    }

    public static function ungueltigeSummenzeilen(): array
    {
        return [
            'Lehrkraft 0' => [['teacher_id' => 0]],
            'Kürzel leer' => [['teacher_code' => '']],
            'Halbjahr 3' => [['half_year' => 3]],
            'Stunden negativ' => [['hours_half_year' => -1]],
            'Stunden keine Zahl' => [['hours_half_year' => 'viel']],
        ];
    }
}
