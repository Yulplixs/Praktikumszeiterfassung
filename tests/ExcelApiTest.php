<?php

declare(strict_types=1);

namespace Tests;

use PDO;

/** Export und Import über HTTP: Download, Upload, Vorschau und Protokoll in import_batches. */
final class ExcelApiTest extends ApiTestCase
{
    private const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    public function testGesamtexportLaesstSichUnveraendertImportieren(): void
    {
        $vorher = $this->stand();
        [$status, , $kopf, $datei] = $this->sende('GET', 'export.php?school_year_id=1');

        self::assertSame(200, $status);
        self::assertSame(self::XLSX, $kopf['content-type']);
        self::assertSame('attachment; filename="Praktikumsbetreuung_2026-2027.xlsx"', $kopf['content-disposition']);

        [$status, $ergebnis] = $this->importiere($datei);

        self::assertSame(200, $status);
        self::assertSame(['imported' => 189, 'deleted' => 189, 'rows' => 189], $ergebnis);
        self::assertSame($vorher, $this->stand());
        self::assertSame(['imported|189|0'], $this->importProtokoll());
    }

    public function testExportEinerLehrkraftErsetztUmlauteImDateinamen(): void
    {
        $id = $this->wert("SELECT id FROM teachers WHERE code = 'GÖB'");

        [, , $kopf] = $this->sende('GET', "export.php?school_year_id=1&teacher_id=$id");

        self::assertStringContainsString('filename="Praktikumsbetreuung_2026-2027_GOEB.xlsx"', $kopf['content-disposition']);
    }

    public function testExportMitUnbekanntemSchuljahrOderLehrkraftLiefert404(): void
    {
        self::assertSame(404, $this->sende('GET', 'export.php?school_year_id=999')[0]);
        self::assertSame(404, $this->sende('GET', 'export.php?school_year_id=1&teacher_id=999999')[0]);
    }

    public function testVorschauSpeichertNichtsUndWirdNichtProtokolliert(): void
    {
        $vorher = $this->stand();

        [$status, $ergebnis] = $this->importiere($this->exportEinerLehrkraft(), ['nur_pruefen' => '1']);

        self::assertSame(200, $status);
        self::assertNotEmpty($ergebnis['changes']);
        self::assertSame($vorher, $this->stand());
        self::assertSame([], $this->importProtokoll());
    }

    public function testImportMitPassenderVorschauLaeuftDurch(): void
    {
        $datei = $this->exportEinerLehrkraft();
        $vorschau = $this->importiere($datei, ['nur_pruefen' => '1'])[1]['changes'];

        self::assertSame(200, $this->importiere($datei, ['vorschau' => json_encode($vorschau)])[0]);
    }

    public function testImportBrichtAbWennSichSeitDerVorschauEtwasGeaendertHat(): void
    {
        $datei = $this->exportEinerLehrkraft();
        $vorschau = $this->importiere($datei, ['nur_pruefen' => '1'])[1]['changes'];
        $this->pdo->exec("DELETE FROM supervision_entries WHERE teacher_id = {$this->lehrkraft()} LIMIT 1");
        $vorher = $this->stand();

        [$status, $antwort] = $this->importiere($datei, ['vorschau' => json_encode($vorschau)]);

        self::assertSame(422, $status);
        self::assertStringContainsString('seit der Vorschau geändert', $antwort['fehler']);
        self::assertSame($vorher, $this->stand());
        self::assertSame(['failed|0|1'], $this->importProtokoll());
    }

    public function testUnlesbareVorschauUeberspringtDiePruefungNicht(): void
    {
        self::assertSame(422, $this->importiere($this->exportEinerLehrkraft(), ['vorschau' => '{kaputt'])[0]);
    }

    public function testFehlerhafteZeilenWerdenAufgelistetUndProtokolliert(): void
    {
        $datei = $this->exportEinerLehrkraft();
        $this->pdo->exec("UPDATE teachers SET code = 'WEG' WHERE id = {$this->lehrkraft()}");
        $vorher = $this->stand();

        [$status, $antwort] = $this->importiere($datei);

        self::assertSame(422, $status);
        self::assertStringContainsString('Unbekanntes Lehrkraft-Kürzel', $antwort['details'][0]);
        self::assertSame($vorher, $this->stand());
        self::assertStringStartsWith('rejected|', $this->importProtokoll()[0]);
    }

    public function testDefekteDateiWirdAbgelehntUndProtokolliert(): void
    {
        self::assertSame(422, $this->importiere('kein xlsx')[0]);
        self::assertSame(['failed|0|1'], $this->importProtokoll());
    }

    public function testUngueltigeUploadsWerdenAbgelehnt(): void
    {
        self::assertSame(400, $this->sende('POST', 'import.php', '', 'application/x-www-form-urlencoded')[0]);
        self::assertSame(422, $this->importiere('a;b', name: 'liste.csv')[0]);
        self::assertSame(404, $this->importiere($this->exportEinerLehrkraft(), ['school_year_id' => '999'])[0]);
        self::assertSame(405, $this->sende('GET', 'import.php')[0]);
    }

    private function lehrkraft(): int
    {
        return (int) $this->wert('SELECT MIN(teacher_id) FROM supervision_entries');
    }

    private function exportEinerLehrkraft(): string
    {
        return $this->sende('GET', "export.php?school_year_id=1&teacher_id={$this->lehrkraft()}")[3];
    }

    /** Schickt die Datei als multipart/form-data wie der Browser. */
    private function importiere(string $datei, array $felder = [], string $name = 'import.xlsx'): array
    {
        $grenze = 'phpunit' . bin2hex(random_bytes(8));
        $koerper = "--$grenze\r\nContent-Disposition: form-data; name=\"datei\"; filename=\"$name\"\r\n"
            . 'Content-Type: ' . self::XLSX . "\r\n\r\n$datei\r\n";
        foreach ($felder + ['school_year_id' => '1'] as $feld => $wert) {
            $koerper .= "--$grenze\r\nContent-Disposition: form-data; name=\"$feld\"\r\n\r\n$wert\r\n";
        }

        return $this->sende('POST', 'import.php', "$koerper--$grenze--\r\n", "multipart/form-data; boundary=$grenze");
    }

    /** @return list<string> Importversuche dieses Tests als "status|row_count|error_count" */
    private function importProtokoll(): array
    {
        return $this->pdo->query(
            "SELECT CONCAT_WS('|', status, row_count, error_count) FROM import_batches
             WHERE id > (SELECT COALESCE(MAX(id), 0) FROM kopie_import_batches) ORDER BY id"
        )->fetchAll(PDO::FETCH_COLUMN);
    }
}
