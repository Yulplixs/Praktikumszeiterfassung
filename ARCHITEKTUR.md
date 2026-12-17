# Architektur – Praktikumszeiterfassung

Kurzüberblick über Aufbau und Datenfluss. Fachliche Entscheidungen und offene Punkte stehen in [PROJEKT.md](PROJEKT.md).

## Überblick

Klassische Drei-Schichten-Anwendung ohne Framework und ohne Build-Schritt:

```mermaid
flowchart LR
    B[Browser<br>HTML + CSS + JS] -- fetch / JSON --> A[PHP-API<br>src/api]
    A --> S[Services<br>src/service]
    A --> R[Repositories<br>src/repository]
    S --> R
    R -- PDO --> D[(MariaDB<br>praktikumsbetreuung)]
    S -. XLSX .-> X[PhpSpreadsheet<br>vendor/]
```

| Schicht | Ort | Aufgabe |
|---|---|---|
| Frontend | `src/html`, `src/css`, `src/js`, `src/img` | Statische Seiten. Je Seite ein Skript (`zeitbuchungen.js`, `klassen.js`, `lehrkraefte.js`, `lehrkraft.js`) plus `gemeinsam.js`. Laden per `fetch`, filtern und rendern. Fachlogik nur in `lehrkraft.js`: Vorberechnung der Stunden, verbindlich rechnet der Server |
| API | `src/api/*.php` | Ein Skript je Ressource. Prüft Eingaben, ruft Services und Repositories auf, antwortet mit JSON |
| Services | `src/service` | Fachlogik: Berechnung nach Spezifikation 4.2, Excel-Import und -Export |
| Repositories | `src/repository` | Einziger Ort mit SQL. Prepared Statements über PDO |
| Datenbank | `src/database` | MariaDB-Dump (Schema, Stammdaten, Bestandseinträge) und Nachtrags-Skripte: Klassenwerte aus Spezifikation 4.1, fehlende Einträge aus der Excel-Vorlage |
| Tests | `tests` | PHPUnit-Testklassen für Model, Services und API |

## Komponenten

**Frontend** (`src/html`, `src/js`)
- `index.html`: Bereichswahl Lehrkraft oder Verwaltung. Die Trennung ist nur Oberfläche, kein Zugriffsschutz.
- `zeitbuchungen.html`, `Teacher.html`, `classes.html`: Verwaltung. Schreiben über die API in die Datenbank.
- `lehrkraft.html`: Lehrkraft-Maske. Liest nur Stammdaten und Klassenwerte, speichert Einträge im Browser (`localStorage`) und erzeugt die Excel-Datei mit `xlsx.js`.

**API** (`src/api`)
- `bootstrap.php`: Autoloader (`App\X\Y` → `src/x/Y.php`), PDO-Verbindung (`db()`), `antworte()` für JSON, zentrale Fehlerbehandlung (Validierungsfehler → 422, sonst 500 ohne Details).
- `stammdaten.php`: Schuljahre, Klassen, Lehrkräfte für Auswahllisten.
- `klassen.php`: Klassen mit Werten und Stunden lesen, Faktor und Wochen setzen.
- `lehrkraefte.php`: Lehrkräfte mit Stunden lesen, anlegen, ändern, löschen (nur ohne Einträge).
- `eintraege.php`: Einträge lesen (`GET`), anlegen (`POST`), bearbeiten (`PUT`), löschen (`DELETE`).
- `export.php`: XLSX-Download, gesamt oder für eine Lehrkraft.
- `import.php`: XLSX-Upload, ersetzt im Schuljahr je Lehrkraft und Halbjahr aus der Datei die Einträge. Mit `nur_pruefen=1` nur Vorschau, mit `vorschau` Abbruch, wenn sich die Zahlen seit der Vorschau geändert haben.

**Services** (`src/service`)
- `InternshipHoursCalculator`: einzige verbindliche Stelle der Berechnung. `lehrkraft.js` rechnet für die Anzeige mit derselben Formel und muss bei Änderungen mitgezogen werden. `calculateEntry()` (aktuelle Klassenwerte), `withSnapshot()` (vorgegebener Faktor und Wochen), `summarizeByTeacher()` (Summen HJ1, HJ2, Schuljahr und Kontrollwert). Rundung auf 3 Stellen.
- `ExcelExportService`: drei Blätter (Praktikumsbetreuung I, II, Zusammenfassung je Lehrkraft).
- `ExcelImportService`: liest dasselbe Format, prüft alle Zeilen, speichert nur fehlerfreie Dateien.

**Repositories** (`src/repository`)
- `SupervisionEntryRepository`: Einträge inkl. Transaktionen und `audit_log`.
- `ClassRuleRepository`: Klassenwerte (Faktor, Wochen je Halbjahr) je Klasse und Schuljahr lesen und setzen.
- `ClassRepository`: Klassen, auch mit Werten und Stunden je Schuljahr.
- `TeacherRepository`: Lehrkräfte lesen, anlegen, ändern, löschen.
- `SchoolYearRepository`: Schuljahre.
- `AuditLogRepository`: Zeile in `audit_log` schreiben (genutzt von Klassen- und Lehrkraft-Änderungen).
- `ImportBatchRepository`: Protokoll jedes Importversuchs.

**Model** (`src/model`)
- `ClassRule`: unveränderliches Wertobjekt mit Validierung.

## Datenmodell

```mermaid
erDiagram
    school_years ||--o{ class_rules : ""
    classes ||--o{ class_rules : ""
    school_years ||--o{ supervision_entries : ""
    classes ||--o{ supervision_entries : ""
    teachers ||--o{ supervision_entries : ""
    users ||--o{ supervision_entries : "created_by / updated_by"
    users ||--o{ audit_log : ""
    users ||--o{ import_batches : ""
    school_years ||--o{ import_batches : ""
```

- `supervision_entries` ist die Kerntabelle: ein Eintrag je Halbjahr, Klasse, Lehrkraft und Schülerzahl.
- **Snapshot-Prinzip:** Faktor und Wochen werden beim Speichern in den Eintrag kopiert (`factor_snapshot`, `weeks_snapshot`), zusammen mit den berechneten Stunden. Spätere Änderungen in `class_rules` verändern bestehende Einträge nicht.
- `audit_log` protokolliert Bearbeiten und Löschen von Einträgen, Import, Änderungen an Klassenwerten (`update_rule`) und Lehrkräften (`create`, `update`, `delete`). Gespeichert werden nur Aktion und ID, keine alten Werte. Ein Import schreibt eine Zeile für das Schuljahr und je ersetzter Lehrkraft und Halbjahr eine weitere.
- `users`, `user_class_assignments`: vorbereitet für die Anmeldung (Konzept in [KONZEPT-ANMELDUNG.md](KONZEPT-ANMELDUNG.md)). Bis dahin ist User 1 (`system-import`) fest der Bearbeiter.

## Abläufe

**Eintrag anlegen**
1. Das Formular schickt Klasse, Lehrkraft, Schülerzahl und Halbjahr per `POST` an `eintraege.php`.
2. Der Calculator holt Faktor und Wochen aus `class_rules` und berechnet `Faktor × Schüler × Wochen / 40`, gerundet auf 3 Stellen. Hat die Klasse im Halbjahr keine Wochen, lehnt er mit 422 ab (das Formular blendet solche Klassen schon aus).
3. Das Repository speichert den Eintrag samt Snapshot.
4. Das Frontend lädt die Liste neu. Die Summen je Lehrkraft kommen fertig berechnet vom Server.

**Bearbeiten:** Wie Anlegen, aber mit `PUT`. Es wird mit den aktuellen Klassenwerten neu gerechnet. Update und `audit_log` laufen in einer Transaktion.

**Erfassen in der Lehrkraft-Maske**
1. Die Maske lädt Stammdaten und Klassenwerte. Ist der Server nicht erreichbar, gelten die Klassenwerte aus Spezifikation 4.1, die in `lehrkraft.js` stehen.
2. Unbekannte Kürzel, unbekannte Klassen und Klassen ohne Wochen im Halbjahr werden abgelehnt. Ohne Server sind Kürzel und unbekannte Klassen nicht prüfbar.
3. Vor dem Download werden alle Einträge erneut geprüft. Ist einer ungültig, stoppt der Download mit einer Meldung, weil der Import sonst die ganze Datei ablehnt.
4. Die Verwaltung importiert die Datei.

**Import**
1. `import.php` prüft den Upload: höchstens 5 MB, nur `.xlsx`, echte Upload-Datei.
2. Der Service prüft Blätter und Überschriften. Danach liest er alle Zeilen und sammelt jeden Zeilenfehler.
3. Unveränderte Zeilen übernehmen die exakt gespeicherten Stunden des bisherigen Eintrags. Geänderte Zeilen werden mit Faktor und Wochen aus der Datei berechnet, neue Zeilen ohne Faktor und Wochen mit den Klassenwerten.
4. Hat die Datei Fehler oder keine Einträge, wird nichts geändert. Ist sie fehlerfrei, zeigt die Oberfläche je Lehrkraft und Halbjahr die Zahl der bisherigen und neuen Einträge (Aufruf mit `nur_pruefen=1`).
5. Nach der Bestätigung prüft der Server, ob die gezeigten Zahlen noch stimmen. Dann werden in **einer Transaktion** die Einträge dieser Lehrkräfte im jeweiligen Halbjahr gelöscht und neu eingefügt. Alles andere bleibt unverändert.
6. Jeder Versuch, auch ein abgelehnter, landet in `import_batches`. Eine fehlerfreie Prüfung wird nicht protokolliert.

## Querschnittsthemen

- **Sicherheit:**
  - Alle SQL-Zugriffe nutzen Prepared Statements.
  - Das Frontend escaped alle DB-Texte vor dem Rendern (`esc()`).
  - Fehlermeldungen geben keine Serverpfade oder Stacktraces preis.
  - Formeln in importierten Eingabezellen werden abgelehnt.
  - Authentifizierung und Rechteprüfung fehlen noch, Konzept in [KONZEPT-ANMELDUNG.md](KONZEPT-ANMELDUNG.md).
  - Der Webroot ist das Repo-Root. `.htaccess` gibt nur Seiten, Styles, Skripte, Bilder und API-Endpunkte frei (Allowlist, `mod_rewrite`). SQL-Dumps, `vendor/`, `.git/`, PHP-Klassen und `config.php` antworten mit 404.
- **Konsistenz:** Mehrschrittige Schreibvorgänge laufen in Transaktionen (Bearbeiten, Löschen, Import, Klassenwerte, Lehrkräfte, jeweils mit `audit_log`).
- **Konfiguration:** Optional `src/config.php` (nicht im Git) mit DSN, Benutzer und Passwort. Ohne die Datei gelten die XAMPP-Standardwerte.
- **Abhängigkeiten:** PHP ≥ 8.2 mit `pdo_mysql`, `gd`, `zip` (in `composer.json` festgelegt, `config.platform.php` = 8.2.0). Composer installiert PhpSpreadsheet `^3.10` (`vendor/` ist nicht im Git), für die Entwicklung zusätzlich PHPUnit `^11.5`. Im Frontend keine Bibliotheken.
- **Tests:** `DatabaseTestCase` legt je Testlauf eine Datenbank aus `src/database` an und setzt die Daten vor jedem Test zurück. `ApiTestCase` startet dazu einen PHP-Server auf einer Kopie von `src/`. Das JavaScript der Oberfläche ist nicht abgedeckt. Aufruf und Testklassen stehen in [PROJEKT.md](PROJEKT.md), Abschnitt 4.
- **Sprache:** Oberfläche, API-Fehlermeldungen und Doku sind deutsch. Code-Bezeichner sind gemischt: Fachlogik englisch, API und Frontend deutsch.
