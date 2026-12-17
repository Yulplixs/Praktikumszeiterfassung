<?php

declare(strict_types=1);

namespace Tests;

use PDO;
use PHPUnit\Framework\TestCase;

/**
 * Basis für Tests mit Datenbank. Je Testlauf wird eine eigene Datenbank aus den SQL-Dateien in src/database angelegt
 * und am Ende gelöscht. Jeder Test startet mit den unveränderten Daten. Die echte Datenbank praktikumsbetreuung
 * bleibt unberührt. Wer setUp überschreibt, muss parent::setUp() aufrufen.
 */
abstract class DatabaseTestCase extends TestCase
{
    protected const TEST_DB = 'praktikum_phpunit';
    protected const SCHULJAHR = 1;
    protected const BENUTZER = 1;
    private const SQL_DATEIEN = ['praktikumsbetreuung', 'class_rules_4_1', 'nachtrag_excel_2026_11'];

    private static ?PDO $verbindung = null;
    private static array $tabellen;

    protected PDO $pdo;

    protected function setUp(): void
    {
        $this->pdo = self::$verbindung ??= self::legeDatenbankAn();
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        $this->pdo->beginTransaction();
        foreach (self::$tabellen as $tabelle) {
            $this->pdo->exec("DELETE FROM $tabelle");
            $this->pdo->exec("INSERT INTO $tabelle SELECT * FROM kopie_$tabelle");
        }
        $this->pdo->commit();
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
    }

    private static function legeDatenbankAn(): PDO
    {
        $pdo = new PDO('mysql:host=127.0.0.1;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $pdo->exec('DROP DATABASE IF EXISTS ' . self::TEST_DB);
        $pdo->exec('CREATE DATABASE ' . self::TEST_DB . ' CHARACTER SET utf8mb4');
        register_shutdown_function(static fn () => $pdo->exec('DROP DATABASE IF EXISTS ' . self::TEST_DB));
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

        return $pdo;
    }

    /** Erster Wert der Abfrage, false ohne Treffer. */
    protected function wert(string $sql, array $parameter = []): mixed
    {
        $statement = $this->pdo->prepare($sql);
        $statement->execute($parameter);

        return $statement->fetchColumn();
    }

    /** @return list<string> Zeilen, die der Test in audit_log geschrieben hat, als "action|entity_type|entity_id" */
    protected function protokoll(): array
    {
        return $this->pdo->query(
            "SELECT CONCAT_WS('|', action, entity_type, entity_id) FROM audit_log
             WHERE id > (SELECT COALESCE(MAX(id), 0) FROM kopie_audit_log) ORDER BY id"
        )->fetchAll(PDO::FETCH_COLUMN);
    }

    /** @return list<list<mixed>> Alle Einträge ohne IDs und Zeitstempel, denn der Import fügt die Einträge neu ein */
    protected function stand(): array
    {
        return $this->pdo->query(
            'SELECT half_year, class_id, teacher_id, student_count, factor_snapshot, weeks_snapshot, hours_per_week, hours_half_year
             FROM supervision_entries ORDER BY 1, 2, 3, 4, 5, 6, 7, 8'
        )->fetchAll(PDO::FETCH_NUM);
    }
}
