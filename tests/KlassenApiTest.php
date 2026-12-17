<?php

declare(strict_types=1);

namespace Tests;

use PHPUnit\Framework\Attributes\DataProvider;

final class KlassenApiTest extends ApiTestCase
{
    private const WERTE = ['supervision_factor' => 0.5, 'weeks_total' => 6, 'weeks_half_year_1' => 2, 'weeks_half_year_2' => 4];

    private int $klasse;

    protected function setUp(): void
    {
        parent::setUp();
        $this->klasse = (int) $this->wert("SELECT id FROM classes WHERE code = 'BFF'");
    }

    public function testListeLiefertStundenJeKlasse(): void
    {
        [$status, $klassen] = $this->sende('GET', 'klassen.php?school_year_id=1');

        self::assertSame(200, $status);
        self::assertCount((int) $this->wert('SELECT COUNT(*) FROM classes'), $klassen);
        self::assertEqualsWithDelta(40.044, array_sum(array_column($klassen, 'hours_half_year_1')), 0.0001);
        self::assertEqualsWithDelta(39.741, array_sum(array_column($klassen, 'hours_half_year_2')), 0.0001);
    }

    public function testNeueWerteAendernBestehendeEintraegeNicht(): void
    {
        $vorher = $this->stand();

        [$status] = $this->sende('PUT', "klassen.php?class_id=$this->klasse&school_year_id=1", self::WERTE);

        self::assertSame(200, $status);
        self::assertSame('0.5000|6.0000|2.0000|4.0000', $this->werte());
        self::assertSame($vorher, $this->stand());
        self::assertSame(["update_rule|class|$this->klasse"], $this->protokoll());
    }

    public function testFehlendeKlassenwerteWerdenAngelegt(): void
    {
        $this->pdo->exec("DELETE FROM class_rules WHERE class_id = $this->klasse");

        [$status] = $this->sende('PUT', "klassen.php?class_id=$this->klasse&school_year_id=1", self::WERTE);

        self::assertSame(200, $status);
        self::assertSame('0.5000|6.0000|2.0000|4.0000', $this->werte());
    }

    #[DataProvider('ungueltigeWerte')]
    public function testUngueltigeWerteWerdenAbgelehnt(array $aenderung): void
    {
        $vorher = $this->werte();

        [$status] = $this->sende('PUT', "klassen.php?class_id=$this->klasse&school_year_id=1", $aenderung + self::WERTE);

        self::assertSame(422, $status);
        self::assertSame($vorher, $this->werte());
    }

    public static function ungueltigeWerte(): array
    {
        return [
            'Faktor negativ' => [['supervision_factor' => -1]],
            'Wochen über 9999' => [['weeks_total' => 10000]],
            'Wochen als Text' => [['weeks_half_year_1' => 'zwei']],
            'Wochen fehlen' => [['weeks_half_year_2' => null]],
        ];
    }

    public function testUnbekannteKlasseOderSchuljahrLiefert404(): void
    {
        self::assertSame(404, $this->sende('PUT', 'klassen.php?class_id=999999&school_year_id=1', self::WERTE)[0]);
        self::assertSame(404, $this->sende('PUT', "klassen.php?class_id=$this->klasse&school_year_id=999", self::WERTE)[0]);
    }

    private function werte(): string
    {
        return (string) $this->wert(
            "SELECT CONCAT_WS('|', supervision_factor, weeks_total, weeks_half_year_1, weeks_half_year_2)
             FROM class_rules WHERE class_id = ? AND school_year_id = 1",
            [$this->klasse]
        );
    }
}
