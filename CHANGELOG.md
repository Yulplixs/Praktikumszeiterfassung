# Changelog

## 2026-12-17

**Geändert**
- Betreuungszeiten: Das Formular zum Anlegen und Bearbeiten ist eingeklappt. Es öffnet sich über „Neuer Eintrag“ oder den Stift.
- Seite Klassen fragt nach, wenn „Wochen gesamt“ nicht zu HJ 1 + HJ 2 passt.
- Betreuungszeiten: Der Berechnungshinweis im Formular entfällt.
- Rückfrage vor dem Import sagt, dass Lehrkräfte und Halbjahre, die nicht in der Datei stehen, nicht gelöscht werden.
- Änderungsprotokoll nennt beim Import die ersetzten Lehrkräfte und Halbjahre.

**Behoben**
- API lehnt Lehrkraft-Kürzel mit mehr als 4 Zeichen ab. Bisher galt die Grenze nur im Browser.
- Import bricht ab, wenn sich die Zahl der Einträge seit der Vorschau geändert hat.
- Vorschau zeigt das gespeicherte Kürzel statt der Schreibweise aus der Datei.
- Lehrkraft-Maske: Die Meldung beim gestoppten Download ist auch auf schmalen Bildschirmen sichtbar.

**Neu**
- PHPUnit 11 mit Testklassen für Berechnung, Excel-Import und -Export und alle API-Endpunkte (Aufruf: `php vendor/bin/phpunit`).
  Sie ersetzen `tests/import_test.php` vom 2026-12-16.

**Doku**
- README, PROJEKT, ARCHITEKTUR und KONZEPT-ANMELDUNG an Lehrkraft-Maske, Import je Halbjahr und Tests angepasst.

## 2026-12-16

**Behoben**
- Import ersetzt nur noch die Einträge je Lehrkraft und Halbjahr aus der Datei. Bisher löschte eine Datei aus der Lehrkraft-Maske alle
  anderen Einträge des Schuljahres.
- Import lehnt eine Datei ohne Einträge ab. Bisher löschte sie das ganze Schuljahr.
- Lehrkraft-Maske lehnt unbekannte Klassen und Klassen ohne Praktikumswochen ab. Bisher scheiterte erst der Import.
- Lehrkraft-Maske prüft vor dem Download alle gespeicherten Einträge und nennt die ungültigen.
- Schülerzahl nur noch als ganze Zahl von 1 bis 999. Die API kürzt `12.7` und `"12abc"` nicht mehr auf 12.
- Lehrkraft-Maske schlägt das neueste Schuljahr vor, nicht das älteste.

**Neu**
- Vorschau vor dem Import: bisherige und neue Einträge je Lehrkraft und Halbjahr (`nur_pruefen=1` in `api/import.php`).
- `tests/import_test.php`: Test des Imports gegen eine eigene Wegwerf-Datenbank.

## 2026-12-03

**Sicherheit**
- `.htaccess` im Repo-Root: Nur Seiten, Styles, Skripte, Bilder und API-Endpunkte sind per HTTP erreichbar. SQL-Dumps,
  `vendor/`, `.git/`, PHP-Klassen, `config.php` und Doku antworten mit 404. Verzeichnislisten sind aus.

**Daten**
- Lokale Test-Einträge 396 und 397 (0 h) gelöscht. Der Import der eigenen Exportdatei läuft wieder durch.
- Lokaler Test-Eintrag 602 (BFF, GEI, 0,48 h) gelöscht. HJ1 ergibt wieder 40,044 h.

**Geändert**
- Betreuungszeiten: „Stunden je Lehrkraft“ blättert in Seiten zu 11 Lehrkräften und ist so hoch wie die Eintragsliste.
- Export: Faktor, Wochen und Stunden je Woche im Standardformat. Ganze Zahlen erscheinen in Excel nicht mehr als „0,“
  oder „2,“. Die Werte selbst und der Import ändern sich nicht.
- Alle Fehlermeldungen sind deutsch, auch die aus Model, Repositories und Services.

## 2026-11-26

**Neu**
- Seite Klassen: Faktor und Praktikumswochen je Klasse und Schuljahr anzeigen und bearbeiten, Stunden je Halbjahr
  (`src/api/klassen.php`, `src/js/klassen.js`).
- Seite Lehrkräfte: anlegen, bearbeiten, löschen (nur ohne Einträge), Stunden je Halbjahr
  (`src/api/lehrkraefte.php`, `src/js/lehrkraefte.js`).
- `src/database/nachtrag_excel_2026_11.sql`: 6 fehlende Lehrkraft-Kürzel und ihre 17 Einträge aus der Excel-Vorlage,
  Korrektur der Wochen-Snapshots 7,82 / 2,6 / 10,39.
- `KONZEPT-ANMELDUNG.md`: Konzept und Aufwandsschätzung für die Anmeldung.

**Geändert**
- Klassen ohne Praktikumswochen im Halbjahr sind im Formular nicht wählbar. API und Import lehnen sie mit 422 ab.
- SQL nur noch in Repositories: neu `ClassRepository`, `TeacherRepository`, `SchoolYearRepository`, `AuditLogRepository`.
- Gemeinsame Frontend-Hilfsfunktionen in `src/js/gemeinsam.js`.
- Mindestversion PHP 8.2 (`composer.json`, `config.platform.php`).
- README mit Einrichtung und Fehlersuche.

**Entfernt**
- Duplikate aus dem Merge von `main`: `src/models/` (ungenutztes Laravel-Model), `database/` (gleicher Dump wie
  `src/database/`), `src/index.html` (altes Mockup), `public/` (gleiches Logo wie `src/img/`).

## 2026-11-19

- Frontend und Services an die Datenbank angebunden (JSON-API in reinem PHP): Einträge erfassen, bearbeiten, löschen,
  Summen je Lehrkraft, Excel-Export und -Import.
