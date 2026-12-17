# Praktikumszeiterfassung – Projektstand

Arbeitsdokument. Wird nach jedem Schritt aktualisiert. Den technischen Aufbau beschreibt [ARCHITEKTUR.md](ARCHITEKTUR.md).

## 1. Ziel

Erfassung der Praktikumsbetreuung je Klasse, Lehrkraft, Schülerzahl und Halbjahr. Die Betreuungsstunden werden nach
Spezifikation Kapitel 4.2 berechnet und je Lehrkraft summiert (ersetzt die bisherige Excel-Tabelle).

## 2. Berechnung (Spezifikation 4.2)

1. Faktor und Praktikumswochen (HJ1 bzw. HJ2) der Klasse aus `class_rules` nachschlagen.
2. Stunden je Woche = Faktor × Schüleranzahl
3. Stunden je Halbjahr = RUNDEN(Stunden je Woche × Wochen / 40; 3)
4. Summe je Lehrkraft für HJ1, HJ2 und Schuljahr, dazu die Gesamtsumme als Kontrollwert.

Rundung: einheitlich 3 Nachkommastellen (`InternshipHoursCalculator::ROUNDING_PRECISION`).

## 3. Aufbau

| Pfad | Inhalt |
|---|---|
| `index.html` | Weiterleitung auf `src/html/index.html` |
| `src/html/` | Seiten: `index.html` (Bereichswahl), Verwaltung: `zeitbuchungen.html` (Betreuungszeiten), `classes.html`, `Teacher.html`; Lehrkraft: `lehrkraft.html` (Betreuung erfassen) |
| `src/css/`, `src/img/` | Styles und Logo |
| `src/js/` | `gemeinsam.js` (Hilfsfunktionen aller Seiten inkl. Combobox), `zeitbuchungen.js`, `klassen.js`, `lehrkraefte.js`, `lehrkraft.js` (je Seite, laden per `fetch` aus der API), `xlsx.js` (Excel-Datei im Browser erzeugen) |
| `src/api/` | JSON-API in reinem PHP: `bootstrap.php` (Autoloader, PDO, Fehler), `stammdaten.php`, `eintraege.php`, `klassen.php`, `lehrkraefte.php`, `export.php`, `import.php` |
| `src/model/`, `src/repository/`, `src/service/` | Fachlogik: `ClassRule`, Repositories (PDO, einziger Ort mit SQL), `InternshipHoursCalculator`, Excel-Import/-Export |
| `tests/`, `phpunit.xml` | PHPUnit-Testklassen, siehe Tests in Abschnitt 4 |
| `src/database/praktikumsbetreuung.sql` | MariaDB-Dump (Schema + Stammdaten + Bestandseinträge) |
| `src/database/class_rules_4_1.sql` | Klassenwerte aus Spezifikation 4.1 nachtragen |
| `src/database/nachtrag_excel_2026_11.sql` | 6 fehlende Lehrkraft-Kürzel und ihre 17 Einträge aus der Excel-Vorlage nachtragen, Wochen-Snapshots korrigieren |

### API

| Aufruf | Zweck |
|---|---|
| `GET api/stammdaten.php` | Schuljahre, Klassen, Lehrkräfte, Wochen je Klasse und Schuljahr (`klassenwerte`) |
| `GET api/klassen.php?school_year_id=1` | Klassen mit Faktor, Wochen (gesamt, HJ1, HJ2), Anzahl Einträge und Stunden je Halbjahr |
| `PUT api/klassen.php?class_id=3&school_year_id=1` (JSON: `supervision_factor`, `weeks_total`, `weeks_half_year_1`, `weeks_half_year_2`, je 0 bis 9999) | Klassenwerte setzen (legt fehlende `class_rules`-Zeile an), Zeile in `audit_log` |
| `GET api/lehrkraefte.php?school_year_id=1` | Lehrkräfte mit Anzahl Einträge und Stunden je Halbjahr |
| `POST api/lehrkraefte.php` / `PUT ...?id=5` (JSON: `code` Pflicht, `title`, `firstname`, `surname`) | Lehrkraft anlegen bzw. ändern. Kürzel wird groß geschrieben, hat höchstens 4 Zeichen und muss eindeutig sein |
| `DELETE api/lehrkraefte.php?id=5` | Lehrkraft löschen, nur ohne Einträge (sonst 409) |
| `GET api/eintraege.php?school_year_id=1` | Einträge eines Schuljahres und Summen je Lehrkraft |
| `POST api/eintraege.php` (JSON: `school_year_id`, `half_year`, `class_code`, `teacher_id`, `student_count` = ganze Zahl von 1 bis 999) | Eintrag berechnen und speichern |
| `PUT api/eintraege.php?id=5` (JSON wie POST, ohne `school_year_id`) | Eintrag mit aktuellen Klassenwerten neu berechnen und überschreiben, Zeile in `audit_log` |
| `DELETE api/eintraege.php?id=5` | Eintrag endgültig löschen, Zeile in `audit_log` |
| `GET api/export.php?school_year_id=1[&teacher_id=5]` | XLSX-Download (Blätter: Praktikumsbetreuung I, II, Zusammenfassung je Lehrkraft). Ohne `teacher_id` Gesamtexport, mit `teacher_id` nur diese Lehrkraft (Dateiname mit Kürzel, Umlaute als AE/OE/UE) |
| `POST api/import.php` (multipart: `datei` = .xlsx im Exportformat, max. 5 MB; `school_year_id`; optional `nur_pruefen=1`, `vorschau` = `changes` der Prüfung als JSON) | Ersetzt im Schuljahr je Lehrkraft und Halbjahr aus der Datei die Einträge, alles andere bleibt unverändert. Mit `nur_pruefen=1` wird nichts gespeichert, die Antwort nennt in `changes[]` bisherige und neue Einträge. Mit `vorschau` wird abgebrochen (422), wenn diese Zahlen nicht mehr stimmen. 422 mit `details[]` (alle fehlerhaften Zeilen), wenn die Datei Fehler oder keine Einträge hat; dann wird nichts geändert. Jeder Versuch außer einer fehlerfreien Prüfung steht in `import_batches` (`imported` / `rejected` / `failed`) |

Fehler kommen als `{"fehler": "..."}` zurück: 404 bei unbekanntem Eintrag oder Schuljahr, 409 beim Löschen einer
Lehrkraft mit Einträgen, 422 bei ungültiger Eingabe (auch: Klasse ohne Praktikumswochen im gewählten Halbjahr),
400 bei ungültigem JSON oder fehlender Datei, 405 bei nicht erlaubter Methode, 500 bei Serverfehler.

## 4. Lokale Einrichtung

1. XAMPP (PHP ≥ 8.2, MariaDB) installieren und Apache und MySQL starten.
2. Datenbank `praktikumsbetreuung` anlegen, dann `src/database/praktikumsbetreuung.sql` und anschließend
   `src/database/class_rules_4_1.sql` und `src/database/nachtrag_excel_2026_11.sql` importieren.
3. Im Repo-Root `composer install` ausführen. Das installiert PhpSpreadsheet und PHPUnit nach `vendor/` und braucht die
   PHP-Extensions `gd` und `zip`. Lokal: `C:\xampp\php\php.exe C:\xampp\php\composer.phar install`.
   In der XAMPP-`php.ini` sind dafür `extension=gd` und `extension=zip` aktiviert (zip ist ab PHP 8.2 nicht mehr eingebaut).
4. Projekt im Webroot bereitstellen, z. B. `C:\xampp\htdocs\praktikum` als Verknüpfung auf das Repo.
5. Abweichende DB-Zugangsdaten in `src/config.php` eintragen (steht nicht im Git):
   ```php
   <?php return ['dsn' => 'mysql:host=127.0.0.1;dbname=praktikumsbetreuung;charset=utf8mb4', 'user' => 'root', 'password' => ''];
   ```

Schnellstart ohne Apache (vom Repo-Root aus):
```
C:\xampp\php\php.exe -c C:\xampp\php\php.ini -S 127.0.0.1:8080 -t .
```
Danach `http://127.0.0.1:8080/` öffnen. Der PHP-Server liest keine `.htaccess`: Dort sind SQL-Dumps, `vendor/` und
`.git/` abrufbar. Nur lokal nutzen.

### Tests

PHPUnit-Testklassen liegen in `tests/`. `composer install` installiert PHPUnit mit, auf einem Server reicht
`composer install --no-dev`. MySQL muss laufen. Aufruf vom Repo-Root:
```
C:\xampp\php\php.exe vendor/bin/phpunit --testdox
```
Die Tests legen die Datenbank `praktikum_phpunit` an und löschen sie am Ende. Die echte Datenbank bleibt unberührt.
Port 8099 muss frei sein.

| Testklasse | Prüft |
|---|---|
| `ClassRuleTest` | Klassenwerte: Wochen je Halbjahr, ungültige Werte |
| `InternshipHoursCalculatorTest` | Berechnung nach 4.2, Rundung, Summen, Kontrollwert der Bestandsdaten |
| `ExcelExportServiceTest`, `ExcelImportServiceTest` | Aufbau der Datei, Ersetzen je Lehrkraft und Halbjahr, Vorschau, Fehlerzeilen |
| `EintraegeApiTest`, `KlassenApiTest`, `LehrkraefteApiTest`, `StammdatenApiTest` | Endpunkte inkl. Fehlerfälle und `audit_log` |
| `ExcelApiTest` | Download, Upload, Vorschau, `import_batches` |

Neue Testklassen heißen `<Klasse>Test.php` und werden automatisch gefunden. Sie erben von `Tests\ApiTestCase` (Endpunkte),
`Tests\DatabaseTestCase` (nur Datenbank) oder `PHPUnit\Framework\TestCase` (ohne beides). Die Oberfläche (JavaScript) ist
damit nicht abgedeckt.

### Testprotokoll

Getestet am 2026-11-19 mit XAMPP 8.1.6 (MariaDB 10.4.24): Stammdaten, Einträge lesen, Summen je Lehrkraft
(Kontrollwert 74,595 h bei 172 Bestandseinträgen), Eintrag anlegen (P1, HJ1, 10 Schüler → 1,956 h) und die
Fehlerfälle (Halbjahr, Klasse, Lehrkraft, JSON).

Getestet am 2026-11-26 mit PHP 8.2.36 (lokal in `C:\xampp\php`, MariaDB 10.4.24): Lint aller Dateien, `composer check-platform-reqs`,
alle API-Aufrufe inkl. Fehlerfälle, Export (gesamt und je Lehrkraft) und Import der eigenen Exportdatei. Keine Warnungen
oder Deprecations bei `error_reporting = -1`.

Getestet am 2026-12-03 über Apache (XAMPP, `mod_rewrite`): Lint aller Dateien, alle API-Aufrufe inkl. Fehlerfälle,
Export (gesamt und je Lehrkraft), Import einer defekten Datei (422) und der eigenen Exportdatei (190 Einträge, Summen
unverändert). `.htaccess`: Seiten, Styles, Skripte, Logo und API antworten mit 200. SQL-Dumps, `vendor/`, `.git/`,
`bootstrap.php`, `config.php`, Klassen, Doku und Verzeichnisse antworten mit 404, auch bei Groß-/Kleinschreibung und
`../` bzw. `%2e%2e`.

Getestet am 2026-12-17 mit PHP 8.2.12 in Edge und Firefox (Playwright), je über den PHP-Server und Apache: Einträge, Klassen und
Lehrkräfte ändern, Export, Import mit Vorschau, Lehrkraft-Maske und `.htaccess`. Die Browser-Tests liegen nicht im Repo.
PHPUnit: 95 Tests ohne Fehler, auch in zufälliger Reihenfolge. 15 zur Probe eingebaute Fehler wurden alle erkannt.

## 5. Entscheidungen

| Datum | Entscheidung |
|---|---|
| 2026-11-19 | Arbeit auf Basis des Branches `dev`, lokaler Branch `feature/db-anbindung` |
| 2026-11-19 | Backend: reines PHP + PDO (wie der vorhandene Code), kein Laravel |
| 2026-11-19 | Code aus `.idea/src/` (PhpStorm-Ordner) nach `src/` verschoben, `.idea/` ignoriert |
| 2026-11-19 | Das DB-Modell gilt (Halbjahr statt Datum). Datum und Zeitraumfilter sind aus dem Frontend entfernt |
| 2026-11-19 | Klassenwerte aus 4.1 gelten für die Gruppe und alle Einzelklassen `<Gruppe>.<x>` |
| 2026-11-19 | Anmeldung übernimmt der Admin, sie wird im Projekt nicht umgesetzt. Bis dahin ist User 1 der Bearbeiter |
| 2026-11-19 | Beim Bearbeiten wird mit den aktuellen Klassenwerten neu berechnet (neuer Snapshot, `updated_by`/`updated_at`) |
| 2026-11-19 | Löschen ist endgültig, mit Bestätigungsdialog. Änderungen und Löschungen werden in `audit_log` protokolliert |
| 2026-11-19 | Export als XLSX über den vorhandenen `ExcelExportService`. PhpSpreadsheet `^3.10` per Composer, `vendor/` ist nicht im Git |
| 2026-11-19 | Tabelle mit 25 Einträgen pro Seite. Ein Filterwechsel springt auf Seite 1 |
| 2026-11-19 | Seiten Klassen und Lehrkräfte werden später behandelt. Nur die Navigation und der Logo-Pfad sind repariert (umgesetzt am 2026-11-26) |
| 2026-11-19 | Der Export folgt dem Lehrkraft-Filter: „Alle Lehrkräfte“ = Gesamtexport, sonst eine Datei nur für diese Lehrkraft |
| 2026-11-19 | Lehrkraft-Dropdowns (Filter und Formular) mit integrierter Suche (Combobox): hineinklicken und tippen, Pfeiltasten, Enter, Esc. Sucht in Kürzel und Name, ohne Unterschied bei Groß-/Kleinschreibung und Umlauten. Das `<select>` bleibt versteckt als Wertspeicher |
| 2026-11-19 | Import nur im eigenen Exportformat. Er ersetzt nach Bestätigung alle Einträge des Schuljahres (eine Transaktion, `audit_log`-Eintrag `replace_by_import`). Geändert am 2026-12-16: nur noch je Lehrkraft und Halbjahr |
| 2026-11-19 | Import behält alte Werte: Faktor (B) und Wochen (C) aus der Datei bleiben Snapshot. Unveränderte Zeilen übernehmen die exakt gespeicherten Stunden des bisherigen Eintrags (Altdaten wurden teils mit ungerundeten Wochen gerechnet). Geänderte Zeilen werden mit B/C neu berechnet, neue Zeilen mit leerem B/C nach den aktuellen Klassenwerten. Stunden (F, G) aus der Datei werden nie übernommen. Bearbeiten in der Oberfläche rechnet weiterhin mit aktuellen Klassenwerten |
| 2026-11-19 | Import prüft erst die ganze Datei und meldet alle fehlerhaften Zeilen. Gespeichert wird nur eine fehlerfreie Datei. Jeder Versuch wird in `import_batches` protokolliert |
| 2026-11-26 | Klassen ohne Praktikumswochen im Halbjahr sind im Formular ausgeblendet. API und Import lehnen solche Einträge mit 422 ab (`InternshipHoursCalculator::calculateEntry`). Die 9 Klassen ohne Werte aus 4.1 bleiben bei 0: Die Excel-Vorlage bucht nur auf die Sammelklassen `FPT`, `SOT`, `11GS` |
| 2026-11-26 | Sechs Kürzel aus der Excel-Vorlage fehlten in der Lehrkräfteliste des Admins (`FRH`, `SRK`, `GÖB`, `KAP`, `ASL`, `HEK`). Sie sind nur mit Kürzel angelegt, ihre 17 Einträge nachgetragen. HJ1 ergibt damit 40,044 h wie in der Excel |
| 2026-11-26 | `weeks_snapshot` 7,82 / 2,6 / 10,39 auf 7,8225 / 2,5974 / 10,389 korrigiert. Die Stunden waren schon mit den exakten Werten berechnet und ändern sich nicht |
| 2026-11-26 | Seite Klassen: Liste je Schuljahr mit Faktor, Wochen, Einträgen und Stunden; Faktor und Wochen bearbeitbar. Seite Lehrkräfte: anlegen, bearbeiten, löschen nur ohne Einträge. Klassenleitung, Schüleranzahl je Klasse und E-Mail entfallen (nicht in der DB) |
| 2026-11-26 | `audit_log` speichert weiter nur Aktion und ID. Alte Werte werden nicht benötigt |
| 2026-11-26 | Duplikate aus dem Merge von `main` gelöscht: `src/models/` (ungenutztes Laravel-Model), `database/` (gleicher Dump wie `src/database/`), `src/index.html` (altes Mockup), `public/` (gleiches Logo wie `src/img/`) |
| 2026-11-26 | SQL nur noch in Repositories. Neu: `ClassRepository`, `TeacherRepository`, `SchoolYearRepository`, `AuditLogRepository` |
| 2026-11-26 | PHP-Dateien enden ohne `?>` (PSR-12), damit keine Leerzeichen nach dem Tag JSON oder XLSX beschädigen |
| 2026-11-26 | Mindestversion PHP 8.2 (Anforderung): `composer.json` verlangt `php >=8.2`, `config.platform.php` = 8.2.0 hält `composer.lock` auf 8.2-kompatiblen Paketen. Lokal ist XAMPP auf PHP 8.2.36 umgestellt, das alte PHP 8.1.6 liegt in `C:\xampp\php81` |
| 2026-12-03 | Webroot bleibt das Repo-Root, gesperrt per `.htaccess` (Allowlist mit `mod_rewrite`): Öffentlich sind nur `index.html`, `src/html`, `src/css`, `src/js`, `src/img` und `src/api/*.php` außer `bootstrap.php`. Alles andere antwortet mit 404, auch neue Dateien. Verzeichnislisten sind aus |
| 2026-12-03 | Lokale Test-Einträge 396 und 397 (11GS/HJ1, 0 h) gelöscht, mit `audit_log`-Zeile. Der Import der eigenen Exportdatei läuft wieder durch |
| 2026-12-03 | Lokaler Test-Eintrag 602 (BFF, GEI, 24 Schüler, 0,48 h) gelöscht. HJ1 ergibt wieder 40,044 h, das Schuljahr 79,785 h bei 189 Einträgen |
| 2026-12-03 | „Stunden je Lehrkraft“ mit eigener Blätterleiste, 11 Lehrkräfte pro Seite (so hoch wie 25 Tabellenzeilen). Beide Spalten sind gleich hoch. Ein Filterwechsel springt auch hier auf Seite 1. Die Balken bleiben über alle Seiten vergleichbar |
| 2026-12-03 | Alle Fehlermeldungen sind deutsch, auch die der Fachlogik (Model, Repositories, Services). Die Übersetzung im Import (`translate()`) entfällt |
| 2026-12-03 | Export: Faktor, Wochen und Stunden je Woche im Standardformat. Mit `0.####` zeigte Excel ganze Zahlen als „0,“ bzw. „2,“. Werte und Import ändern sich nicht |
| 2026-12-03 | Zielbranch ist `dev` (PRs #7 bis #9). `feature/db-anbindung` ist vollständig in `dev` und gelöscht. Neue Arbeit zweigt von `dev` ab |
| 2026-12-10 | Zwei Masken ohne Anmeldung: Startseite `src/html/index.html` mit Bereichswahl. Verwaltung (Import, Einträge anlegen/bearbeiten/löschen, Lehrkräfte, Klassen) unter `zeitbuchungen.html` (vorher `index.html`), Lehrkraft unter `lehrkraft.html`. Das Logo führt zur Bereichswahl. Die Trennung ist nur Oberfläche, der Schutz kommt mit der Anmeldung |
| 2026-12-10 | Lehrkraft-Maske speichert nicht in der DB: Einträge werden im Browser (`localStorage`) gesammelt, mit Faktor und Wochen aus `GET api/klassen.php` vorberechnet (wie `InternshipHoursCalculator`) und als XLSX im Exportformat heruntergeladen (`src/js/xlsx.js`, ohne Bibliothek). Die Verwaltung importiert die Datei; dabei rechnet der Server verbindlich nach |
| 2026-12-10 | Lehrkraft-Kürzel im Formular auf 4 Zeichen begrenzt (`maxlength`). Alle 110 vorhandenen Kürzel haben höchstens 4 Zeichen. Die API-Grenze folgte am 2026-12-17 |
| 2026-12-16 | Import ersetzt nur die Einträge je Lehrkraft und Halbjahr aus der Datei (ändert die Entscheidung vom 2026-11-19). Wer alle Zeilen einer Lehrkraft in einem Halbjahr aus dem Gesamtexport entfernt, löscht sie damit nicht mehr; das geht nur in der Oberfläche. Eine Datei ohne Einträge wird abgelehnt |
| 2026-12-16 | Vor dem Import zeigt die Verwaltung je Lehrkraft und Halbjahr „x bisher, y neu“. Grund: Die Lehrkraft-Maske zeigt die Einträge der DB nicht. Wer dort nur einen Eintrag nachträgt, ersetzt beim Import alle bisherigen dieses Halbjahres |
| 2026-12-16 | Schülerzahl: ganze Zahl von 1 bis 999 in Masken, API und Import (größter Bestandswert: 14) |
| 2026-12-16 | Lehrkraft-Maske lehnt unbekannte Klassen und Klassen ohne Praktikumswochen ab, wie der Import. Nur ohne Server werden unbekannte Klassen ungeprüft übernommen. Vor dem Download werden alle gespeicherten Einträge erneut geprüft |
| 2026-12-17 | Verwaltung: Das Formular zum Anlegen und Bearbeiten bleibt, ist aber eingeklappt. Es öffnet sich über „Neuer Eintrag“ oder den Stift in der Tabelle. Grund: Ohne Formular ließe sich ein Tippfehler nur durch Löschen und einen Import korrigieren, der alle Einträge der Lehrkraft im Halbjahr ersetzt |
| 2026-12-17 | Kürzel haben auch in der API höchstens 4 Zeichen, gezählt nach der Großschreibung (aus ß wird SS) |
| 2026-12-17 | Seite Klassen fragt nach, wenn „Wochen gesamt“ um mehr als 0,02 von HJ 1 + HJ 2 abweicht. Keine Ablehnung, weil BEGS1, BEST1 und HEP2 laut Spezifikation 4.1 abweichen. Die Stunden hängen nicht von „Wochen gesamt“ ab. Die API prüft die Summe nicht |
| 2026-12-17 | Review PR #10: Die Lehrkraft-Maske prüft Klassen weiter und stoppt den Download bei ungültigen Einträgen, immer mit sichtbarer Meldung. Grund: Der Import lehnt sonst die ganze Datei ab |
| 2026-12-17 | Review PR #10: Der Import bricht ab, wenn sich die Zahl der Einträge je Lehrkraft und Halbjahr seit der Vorschau geändert hat. Eine reine Änderung ohne neue Anzahl erkennt er nicht |
| 2026-12-17 | Review PR #10: `audit_log` nennt beim Import zusätzlich jede ersetzte Lehrkraft (`replace_by_import_hj1` bzw. `_hj2`, `entity_id` = Lehrkraft), ohne Schemaänderung. Das Schuljahr steht in der Zeile `replace_by_import` davor |
| 2026-12-17 | Tests sind PHPUnit-Testklassen (Vorgabe der Schule) und ersetzen die beiden Testskripte. PHPUnit 11, weil es PHP 8.2 unterstützt; nur als `require-dev` |
| 2026-12-17 | PR #10 (`fix/import-datenverlust`) ist in `dev`. Er enthält auch `feature/masken-admin-lehrkraft`. Die Testklassen kommen mit PR #11 (`feature/phpunit`) |

## 6. Offene Punkte

- **Namen der nachgetragenen Lehrkräfte** `FRH`, `SRK`, `GÖB`, `KAP`, `ASL`, `HEK` fehlen (Seite Lehrkräfte). Prüfen, ob
  `FRH` dieselbe Person wie `BRI` (Brinkmann-Freiherr) ist; dann Einträge umhängen und `FRH` löschen.
- **Excel-Vorlage HJ2:** Die Summenzelle zeigt 36,0102 h, die Zeilen ergeben 39,7326 h. Die Differenz ist genau der
  11GS-Block (3,7224 h): Die Summenformel schließt die 11GS-Zeilen nicht ein. Die DB hat 39,741 h (Rundung auf
  3 statt 4 Stellen je Zeile). Außerdem stehen in HJ2 unter `BEGS2` dieselben Lehrkräfte wie in HJ1 unter `BEST2`.
  Beides mit dem Admin klären.
- Die beiden Punkte oben sind seit 2026-12-03 zurückgestellt: Die Daten sind womöglich Mockdaten.
- **Anmeldung:** Konzept mit Aufwandsschätzung in [KONZEPT-ANMELDUNG.md](KONZEPT-ANMELDUNG.md). Wird später umgesetzt.
  Bis dahin sind `created_by`, `updated_by`, `audit_log.user_id` und `import_batches.imported_by` fest User 1
  (`system-import`).
- **Einträge mit 0 h in einer anderen Installation:** Dort wurde BEST2/BAL beim Bearbeiten mit Faktor 0 und Wochen 0
  gespeichert (0 h). Mit dem aktuellen Code und vollständiger DB ist das nicht nachstellbar: Der Server lehnt Klassen
  ohne Wochen mit 422 ab. Vermutete Ursache: alter Code (vor 2026-11-26) und fehlendes `class_rules_4_1.sql`. Dort den
  aktuellen Stand von `dev` einspielen, `class_rules_4_1.sql` und `nachtrag_excel_2026_11.sql` importieren und die
  0-h-Einträge neu speichern.
- **Re-Import bei 0 Wochen:** Hat eine Klasse inzwischen 0 Wochen im Halbjahr, scheitert der Import einer früher exportierten
  Datei, obwohl Faktor und Wochen in der Datei stehen (`InternshipHoursCalculator::calculateEntry`). Das folgt aus der
  Entscheidung vom 2026-11-26. Klären, ob der Import in diesem Fall die Werte der Datei gelten lässt.
- **Tests der Oberfläche:** Das JavaScript hat keine Tests im Repo. Wichtig wäre die Vorberechnung in `lehrkraft.js`, weil sie die
  Formel aus `InternshipHoursCalculator` und die Klassenwerte aus `class_rules_4_1.sql` wiederholt.
- **Import-Grenzen:** max. 5 MB (`MAX_GROESSE` in `api/import.php`), dazu die PHP-Limits `upload_max_filesize` und
  `post_max_size` (XAMPP: 40M).
