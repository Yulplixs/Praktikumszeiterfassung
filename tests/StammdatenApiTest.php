<?php

declare(strict_types=1);

namespace Tests;

final class StammdatenApiTest extends ApiTestCase
{
    public function testLiefertAlleAuswahllisten(): void
    {
        [$status, $daten] = $this->sende('GET', 'stammdaten.php');

        self::assertSame(200, $status);
        self::assertSame('2026/2027', $daten['schuljahre'][0]['name']);
        self::assertCount((int) $this->wert('SELECT COUNT(*) FROM classes'), $daten['klassen']);
        self::assertCount((int) $this->wert('SELECT COUNT(*) FROM class_rules'), $daten['klassenwerte']);
        self::assertCount((int) $this->wert('SELECT COUNT(*) FROM teachers'), $daten['lehrkraefte']);
    }
}
