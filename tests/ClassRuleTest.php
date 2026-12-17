<?php

declare(strict_types=1);

namespace Tests;

use App\Model\ClassRule;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class ClassRuleTest extends TestCase
{
    public function testLiefertDieWochenDesHalbjahres(): void
    {
        $regel = new ClassRule(1, 'HEP1', 1, 0.5, 4.5, 8.5);

        self::assertSame(4.5, $regel->weeksFor(1));
        self::assertSame(8.5, $regel->weeksFor(2));
    }

    public function testUnbekanntesHalbjahrWirdAbgelehnt(): void
    {
        $regel = new ClassRule(1, 'HEP1', 1, 0.5, 4.5, 8.5);
        $this->expectException(InvalidArgumentException::class);

        $regel->weeksFor(3);
    }

    #[DataProvider('ungueltigeWerte')]
    public function testUngueltigeWerteWerdenAbgelehnt(array $werte): void
    {
        $this->expectException(InvalidArgumentException::class);

        new ClassRule(...$werte);
    }

    public static function ungueltigeWerte(): array
    {
        return [
            'Klassen-ID 0' => [[0, 'P1', 1, 1.0, 7.0, 7.0]],
            'Schuljahres-ID 0' => [[1, 'P1', 0, 1.0, 7.0, 7.0]],
            'Kürzel leer' => [[1, '', 1, 1.0, 7.0, 7.0]],
            'Faktor negativ' => [[1, 'P1', 1, -1.0, 7.0, 7.0]],
            'Wochen HJ 1 negativ' => [[1, 'P1', 1, 1.0, -7.0, 7.0]],
            'Wochen HJ 2 negativ' => [[1, 'P1', 1, 1.0, 7.0, -7.0]],
        ];
    }
}
