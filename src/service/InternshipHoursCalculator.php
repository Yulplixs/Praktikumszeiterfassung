<?php

declare(strict_types=1);

namespace App\Service;

use App\Repository\ClassRuleRepository;
use DomainException;
use InvalidArgumentException;

final class InternshipHoursCalculator
{
    private const HOURS_PER_YEAR = 40;
    private const ROUNDING_PRECISION = 3;
    private const MAX_STUDENT_COUNT = 999;

    public function __construct(
        private ClassRuleRepository $classRuleRepository
    ) {
    }

    public function calculateEntry(
        string $classCode,
        int $schoolYearId,
        int $halfYear,
        int $studentCount
    ): array {
        if ($schoolYearId < 1) {
            throw new InvalidArgumentException('Die Schuljahres-ID muss positiv sein.');
        }

        if ($studentCount < 1 || $studentCount > self::MAX_STUDENT_COUNT) {
            throw new InvalidArgumentException(
                'Die Schülerzahl muss eine ganze Zahl von 1 bis ' . self::MAX_STUDENT_COUNT . ' sein.'
            );
        }

        if ($halfYear !== 1 && $halfYear !== 2) {
            throw new InvalidArgumentException('Das Halbjahr muss 1 oder 2 sein.');
        }

        $rule = $this->classRuleRepository->findByClassCodeAndSchoolYear(
            $classCode,
            $schoolYearId
        );

        if ($rule === null) {
            throw new DomainException(
                'Unbekannte Klasse oder keine Klassenwerte im Schuljahr: ' . $classCode
            );
        }

        if ($rule->weeksFor($halfYear) <= 0) {
            throw new DomainException(
                'Die Klasse ' . $classCode . ' hat im Halbjahr ' . $halfYear . ' keine Praktikumswochen.'
            );
        }

        return $this->withSnapshot(
            [
                'class_id' => $rule->classId(),
                'class_code' => $rule->classCode(),
                'school_year_id' => $rule->schoolYearId(),
                'half_year' => $halfYear,
                'student_count' => $studentCount,
            ],
            $rule->supervisionFactor(),
            $rule->weeksFor($halfYear)
        );
    }

    /**
     * Rechnet einen Eintrag mit vorgegebenem Faktor und Wochen statt der aktuellen Klassenwerte
     * (Import: bestehende Snapshots aus der Datei behalten).
     */
    public function withSnapshot(array $entry, float $factor, float $weeks): array
    {
        if ($factor < 0 || $weeks < 0) {
            throw new InvalidArgumentException('Faktor und Wochen dürfen nicht negativ sein.');
        }

        $hoursPerWeek = $factor * (int) $entry['student_count'];

        return [
            'factor_snapshot' => $factor,
            'weeks_snapshot' => $weeks,
            'hours_per_week' => $hoursPerWeek,
            'hours_half_year' => round(
                $hoursPerWeek * $weeks / self::HOURS_PER_YEAR,
                self::ROUNDING_PRECISION,
                PHP_ROUND_HALF_UP
            ),
        ] + $entry;
    }

    public function summarizeByTeacher(array $entries): array
    {
        $teachers = [];

        foreach ($entries as $entry) {
            $this->validateSummaryEntry($entry);

            $teacherId = (int) $entry['teacher_id'];
            $halfYear = (int) $entry['half_year'];
            $hours = (float) $entry['hours_half_year'];

            if (!isset($teachers[$teacherId])) {
                $teachers[$teacherId] = [
                    'teacher_id' => $teacherId,
                    'teacher_code' => (string) $entry['teacher_code'],
                    'hours_half_year_1' => 0.0,
                    'hours_half_year_2' => 0.0,
                ];
            }

            $field = $halfYear === 1
                ? 'hours_half_year_1'
                : 'hours_half_year_2';

            $teachers[$teacherId][$field] += $hours;
        }

        $teacherSummaries = [];
        $totals = [
            'hours_half_year_1' => 0.0,
            'hours_half_year_2' => 0.0,
            'hours_school_year' => 0.0,
        ];

        foreach ($teachers as $teacher) {
            $hoursHalfYear1 = $this->roundHours(
                $teacher['hours_half_year_1']
            );
            $hoursHalfYear2 = $this->roundHours(
                $teacher['hours_half_year_2']
            );
            $hoursSchoolYear = $this->roundHours(
                $hoursHalfYear1 + $hoursHalfYear2
            );

            $teacherSummaries[] = [
                'teacher_id' => $teacher['teacher_id'],
                'teacher_code' => $teacher['teacher_code'],
                'hours_half_year_1' => $hoursHalfYear1,
                'hours_half_year_2' => $hoursHalfYear2,
                'hours_school_year' => $hoursSchoolYear,
            ];

            $totals['hours_half_year_1'] += $hoursHalfYear1;
            $totals['hours_half_year_2'] += $hoursHalfYear2;
            $totals['hours_school_year'] += $hoursSchoolYear;
        }

        usort(
            $teacherSummaries,
            static fn (array $left, array $right): int =>
                strcmp($left['teacher_code'], $right['teacher_code'])
        );

        foreach ($totals as $field => $hours) {
            $totals[$field] = $this->roundHours($hours);
        }

        return [
            'teachers' => $teacherSummaries,
            'totals' => $totals,
        ];
    }

    private function validateSummaryEntry(array $entry): void
    {
        foreach (
            ['teacher_id', 'teacher_code', 'half_year', 'hours_half_year']
            as $field
        ) {
            if (!array_key_exists($field, $entry)) {
                throw new InvalidArgumentException(
                    'Im Eintrag für die Zusammenfassung fehlt das Feld ' . $field . '.'
                );
            }
        }

        if (
            (int) $entry['teacher_id'] < 1
            || (string) $entry['teacher_code'] === ''
        ) {
            throw new InvalidArgumentException(
                'Der Eintrag für die Zusammenfassung hat eine ungültige Lehrkraft.'
            );
        }

        if (!in_array((int) $entry['half_year'], [1, 2], true)) {
            throw new InvalidArgumentException(
                'Das Halbjahr im Eintrag für die Zusammenfassung muss 1 oder 2 sein.'
            );
        }

        if (
            !is_numeric($entry['hours_half_year'])
            || (float) $entry['hours_half_year'] < 0
        ) {
            throw new InvalidArgumentException(
                'Die Stunden im Eintrag für die Zusammenfassung müssen eine Zahl ab 0 sein.'
            );
        }
    }

    private function roundHours(float $hours): float
    {
        return round(
            $hours,
            self::ROUNDING_PRECISION,
            PHP_ROUND_HALF_UP
        );
    }
}