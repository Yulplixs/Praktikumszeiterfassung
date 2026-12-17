<?php

declare(strict_types=1);

namespace Tests;

use PHPUnit\Framework\Attributes\DataProvider;

final class EintraegeApiTest extends ApiTestCase
{
    private const EINGABE = ['school_year_id' => 1, 'half_year' => 1, 'class_code' => 'P1', 'student_count' => 10];

    private int $lehrkraft;

    protected function setUp(): void
    {
        parent::setUp();
        $this->lehrkraft = (int) $this->wert('SELECT MIN(id) FROM teachers');
    }

    public function testListeLiefertEintraegeUndSummen(): void
    {
        [$status, $daten] = $this->sende('GET', 'eintraege.php?school_year_id=1');

        self::assertSame(200, $status);
        self::assertCount(189, $daten['eintraege']);
        self::assertSame(79.785, $daten['zusammenfassung']['totals']['hours_school_year']);
    }

    public function testAnlegenBerechnetUndSpeichert(): void
    {
        [$status, $eintrag] = $this->sende('POST', 'eintraege.php', self::EINGABE + ['teacher_id' => $this->lehrkraft]);

        self::assertSame(201, $status);
        self::assertSame(1.956, $eintrag['hours_half_year']);
        self::assertSame('1.956', $this->wert(
            'SELECT hours_half_year FROM supervision_entries WHERE id = ? AND teacher_id = ?',
            [$eintrag['id'], $this->lehrkraft]
        ));
    }

    public function testBearbeitenRechnetNeuUndProtokolliert(): void
    {
        $id = $this->legeAn();

        [$status] = $this->sende('PUT', "eintraege.php?id=$id", ['student_count' => 12, 'teacher_id' => $this->lehrkraft] + self::EINGABE);

        self::assertSame(200, $status);
        self::assertSame('2.347', $this->wert('SELECT hours_half_year FROM supervision_entries WHERE id = ?', [$id]));
        self::assertSame(["update|supervision_entry|$id"], $this->protokoll());
    }

    public function testAbgelehnteAenderungLaesstDenEintragUnveraendert(): void
    {
        $id = $this->legeAn();

        [$status] = $this->sende('PUT', "eintraege.php?id=$id", ['student_count' => 0, 'teacher_id' => $this->lehrkraft] + self::EINGABE);

        self::assertSame(422, $status);
        self::assertSame('1.956', $this->wert('SELECT hours_half_year FROM supervision_entries WHERE id = ?', [$id]));
        self::assertSame([], $this->protokoll());
    }

    public function testLoeschenEntferntNurDiesenEintragUndProtokolliert(): void
    {
        $id = $this->legeAn();

        [$status] = $this->sende('DELETE', "eintraege.php?id=$id");

        self::assertSame(200, $status);
        self::assertFalse($this->wert('SELECT id FROM supervision_entries WHERE id = ?', [$id]));
        self::assertCount(189, $this->stand());
        self::assertSame(["delete|supervision_entry|$id"], $this->protokoll());
    }

    #[DataProvider('ungueltigeEingaben')]
    public function testUngueltigeEingabenWerdenAbgelehnt(array $aenderung): void
    {
        $vorher = $this->stand();

        [$status, $antwort] = $this->sende('POST', 'eintraege.php', $aenderung + self::EINGABE + ['teacher_id' => $this->lehrkraft]);

        self::assertSame(422, $status);
        self::assertNotEmpty($antwort['fehler']);
        self::assertSame($vorher, $this->stand());
    }

    public static function ungueltigeEingaben(): array
    {
        return [
            'Halbjahr 3' => [['half_year' => 3]],
            '0 Schüler' => [['student_count' => 0]],
            '1000 Schüler' => [['student_count' => 1000]],
            'Schülerzahl mit Komma' => [['student_count' => 12.7]],
            'Schülerzahl mit Text' => [['student_count' => '12abc']],
            'unbekannte Klasse' => [['class_code' => 'GIBTSNICHT']],
            'Klasse ohne Wochen im Halbjahr' => [['class_code' => 'FP2']],
            'unbekannte Lehrkraft' => [['teacher_id' => 999999]],
            'unbekanntes Schuljahr' => [['school_year_id' => 999]],
        ];
    }

    public function testUnbekannterEintragLiefert404(): void
    {
        self::assertSame(404, $this->sende('PUT', 'eintraege.php?id=999999', self::EINGABE)[0]);
        self::assertSame(404, $this->sende('DELETE', 'eintraege.php?id=999999')[0]);
    }

    public function testUngueltigesJsonLiefert400(): void
    {
        self::assertSame(400, $this->sende('POST', 'eintraege.php', '{kaputt')[0]);
    }

    public function testUnbekannteMethodeLiefert405(): void
    {
        self::assertSame(405, $this->sende('PATCH', 'eintraege.php', self::EINGABE)[0]);
    }

    private function legeAn(): int
    {
        return $this->sende('POST', 'eintraege.php', self::EINGABE + ['teacher_id' => $this->lehrkraft])[1]['id'];
    }
}
