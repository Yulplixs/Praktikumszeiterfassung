<?php

declare(strict_types=1);

namespace Tests;

use PDO;
use PHPUnit\Framework\TestCase;

/**
 * Basis für Tests mit Datenbank. Jede Testklasse bekommt eine eigene Datenbank aus den SQL-Dateien in src/database,
 * jeder Test startet mit den unveränderten Daten. Die echte Datenbank praktikumsbetreuung bleibt unberührt.
 * Wer setUpBeforeClass, setUp oder tearDownAfterClass überschreibt, muss die Methode der Elternklasse aufrufen.
 */
abstract class DatabaseTestCase extends TestCase
{
    protected const TEST_DB = 'praktikum_phpunit';
    private const SQL_DATEIEN = ['praktikumsbetreuung', 'class_rules_4_1', 'nachtrag_excel_2026_11'];

    private static PDO $verbindung;
    private static array $tabellen;

    protected PDO $pdo;

    public static function setUpBeforeClass(): void
    {
        $pdo = new PDO('mysql:host=127.0.0.1;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $pdo->exec('DROP DATABASE IF EXISTS ' . self::TEST_DB);
        $pdo->exec('CREATE DATABASE ' . self::TEST_DB . ' CHARACTER SET utf8mb4');
        $pdo->exec('USE ' . self::TEST_DB);

        foreach (self::SQL_DATEIEN as $datei) {
            $ergebnis = $pdo->query(file_get_contents(__DIR__ . "/../src/database/$datei.sql"));
            while ($ergebnis->nextRowset()) {
                // alle Anweisungen der Datei durchlaufen, damit Fehler auffallen
            }
            $ergebnis->closeCursor();
        }

        // Kopie der Ausgangsdaten. Zurücksetzen ist viel schneller, als die Datenbank je Test neu anzulegen.
        self::$tabellen = $pdo->query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")->fetchAll(PDO::FETCH_COLUMN);
        foreach (self::$tabellen as $tabelle) {
            $pdo->exec("CREATE TEMPORARY TABLE kopie_$tabelle AS SELECT * FROM $tabelle");
        }
        self::$verbindung = $pdo;
    }

    protected function setUp(): void
    {
        $this->pdo = self::$verbindung;
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        $this->pdo->beginTransaction();
        foreach (self::$tabellen as $tabelle) {
            $this->pdo->exec("DELETE FROM $tabelle");
            $this->pdo->exec("INSERT INTO $tabelle SELECT * FROM kopie_$tabelle");
        }
        $this->pdo->commit();
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
    }

    public static function tearDownAfterClass(): void
    {
        self::$verbindung->exec('DROP DATABASE IF EXISTS ' . self::TEST_DB);
    }
}
