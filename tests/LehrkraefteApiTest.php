<?php

declare(strict_types=1);

namespace Tests;

use PHPUnit\Framework\Attributes\DataProvider;

final class LehrkraefteApiTest extends ApiTestCase
{
    public function testListeLiefertAlleLehrkraefteMitStunden(): void
    {
        [$status, $lehrkraefte] = $this->sende('GET', 'lehrkraefte.php?school_year_id=1');

        self::assertSame(200, $status);
        self::assertCount((int) $this->wert('SELECT COUNT(*) FROM teachers'), $lehrkraefte);
        self::assertEqualsWithDelta(40.044, array_sum(array_column($lehrkraefte, 'hours_half_year_1')), 0.0001);
    }

    public function testAnlegenSchreibtKuerzelGrossUndProtokolliert(): void
    {
        [$status, $lehrkraft] = $this->sende('POST', 'lehrkraefte.php', ['code' => ' xyzw ', 'surname' => 'Muster']);

        self::assertSame(201, $status);
        self::assertSame('XYZW', $this->wert('SELECT code FROM teachers WHERE id = ?', [$lehrkraft['id']]));
        self::assertSame(["create|teacher|{$lehrkraft['id']}"], $this->protokoll());
    }

    #[DataProvider('ungueltigeKuerzel')]
    public function testUngueltigesKuerzelWirdAbgelehnt(string $kuerzel): void
    {
        $id = $this->wert("SELECT id FROM teachers WHERE code = 'BAL'");
        $anzahl = $this->wert('SELECT COUNT(*) FROM teachers');

        self::assertSame(422, $this->sende('POST', 'lehrkraefte.php', ['code' => $kuerzel])[0]);
        self::assertSame(422, $this->sende('PUT', "lehrkraefte.php?id=$id", ['code' => $kuerzel])[0]);
        self::assertSame($anzahl, $this->wert('SELECT COUNT(*) FROM teachers'));
        self::assertSame('BAL', $this->wert('SELECT code FROM teachers WHERE id = ?', [$id]));
    }

    public static function ungueltigeKuerzel(): array
    {
        return [
            'leer' => ['  '],
            '5 Zeichen' => ['XYZWV'],
            '5 Zeichen nach der Großschreibung (ABCSS)' => ['abcß'],
            'schon vergeben' => ['ECK'],
            'schon vergeben, Umlaut zählt nicht (GÖB)' => ['GOB'],
        ];
    }

    public function testAendernMitUnveraendertemKuerzelIstErlaubt(): void
    {
        $id = $this->wert("SELECT id FROM teachers WHERE code = 'BAL'");

        [$status] = $this->sende('PUT', "lehrkraefte.php?id=$id", ['code' => 'BAL', 'surname' => 'Neuername']);

        self::assertSame(200, $status);
        self::assertSame('Neuername', $this->wert('SELECT surname FROM teachers WHERE id = ?', [$id]));
        self::assertSame(["update|teacher|$id"], $this->protokoll());
    }

    public function testLehrkraftMitEintraegenWirdNichtGeloescht(): void
    {
        $id = $this->wert('SELECT MIN(teacher_id) FROM supervision_entries');

        self::assertSame(409, $this->sende('DELETE', "lehrkraefte.php?id=$id")[0]);
        self::assertSame($id, $this->wert('SELECT id FROM teachers WHERE id = ?', [$id]));
    }

    public function testLehrkraftOhneEintraegeWirdGeloescht(): void
    {
        $id = $this->sende('POST', 'lehrkraefte.php', ['code' => 'XYZW'])[1]['id'];

        self::assertSame(200, $this->sende('DELETE', "lehrkraefte.php?id=$id")[0]);
        self::assertFalse($this->wert('SELECT id FROM teachers WHERE id = ?', [$id]));
    }

    public function testUnbekannteLehrkraftLiefert404(): void
    {
        self::assertSame(404, $this->sende('PUT', 'lehrkraefte.php?id=999999', ['code' => 'XYZW'])[0]);
        self::assertSame(404, $this->sende('DELETE', 'lehrkraefte.php?id=999999')[0]);
    }
}
