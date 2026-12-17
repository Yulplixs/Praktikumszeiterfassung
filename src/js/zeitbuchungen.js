// Seite "Betreuungszeiten": lädt Stammdaten und Einträge aus der API, filtert, blättert,
// löscht Einträge, importiert Excel-Dateien und startet den Excel-Export.

// Hilfsfunktionen ($, api, esc, stunden, normalisiere, optionen, macheCombobox) kommen aus gemeinsam.js.
const PRO_SEITE = 25;
// 11 Lehrkräfte sind etwa so hoch wie 25 Tabellenzeilen; so enden beide Spalten auf gleicher Höhe.
const LEHRKRAEFTE_PRO_SEITE = 11;

let eintraege = [];
let zusammenfassung = { teachers: [], totals: {} };
let seite = 1;
let seiteLehrkraefte = 1;

async function ladeStammdaten() {
  const daten = await api('stammdaten.php');
  optionen($('filter-schuljahr'), daten.schuljahre, 'id', (s) => `Schuljahr ${s.name}`);
  optionen($('filter-lehrkraft'), daten.lehrkraefte, 'id', (l) => `${l.code} – ${l.name}`);
  macheCombobox($('filter-lehrkraft'));
}

async function ladeEintraege() {
  const daten = await api(`eintraege.php?school_year_id=${encodeURIComponent($('filter-schuljahr').value)}`);
  eintraege = daten.eintraege;
  zusammenfassung = daten.zusammenfassung;
  zeige();
}

function zeige() {
  const halbjahr = $('filter-halbjahr').value;
  const lehrkraft = $('filter-lehrkraft').value;
  const auswahl = eintraege.filter(
    (e) => (!halbjahr || String(e.half_year) === halbjahr) && (!lehrkraft || String(e.teacher_id) === lehrkraft)
  );
  const summe = auswahl.reduce((s, e) => s + Number(e.hours_half_year), 0);

  $('kz-stunden').textContent = stunden(summe);
  $('kz-eintraege').textContent = auswahl.length;
  $('kz-klassen').textContent = `in ${new Set(auswahl.map((e) => e.class_id)).size} Klassen`;
  $('kz-lehrkraefte').textContent = new Set(auswahl.map((e) => e.teacher_id)).size;

  let start, sichtbar;
  ({ seite, start, sichtbar } = blaettere(auswahl, seite, PRO_SEITE, 'seite-'));

  $('tabelle-anzahl').textContent = auswahl.length;
  $('tabelle-summe').textContent = stunden(summe);
  $('tabelle-zeilen').innerHTML = sichtbar.length
    ? sichtbar.map((e) => `
      <tr>
        <td>HJ ${esc(e.half_year)}</td>
        <td class="fett">${esc(e.class_code)}</td>
        <td><span class="kuerzel" title="${esc(e.teacher_name)}">${esc(e.teacher_code)}</span></td>
        <td class="rechts">${esc(e.student_count)}</td>
        <td class="rechts">${Number(e.hours_per_week).toLocaleString('de-DE')}</td>
        <td class="rechts fett">${stunden(e.hours_half_year)}</td>
        <td class="aktion-spalte">
          <button class="icon-button" type="button" data-loeschen="${esc(e.id)}" aria-label="Eintrag ${esc(e.class_code)} ${esc(e.teacher_code)} löschen"><svg class="icon"><use href="#i-trash"/></svg></button>
        </td>
      </tr>`).join('')
    : '<tr><td colspan="7" class="text-gedaempft">Keine Einträge für diese Auswahl.</td></tr>';

  $('seite-bereich').textContent = auswahl.length
    ? `${start + 1}–${start + sichtbar.length} von ${auswahl.length} Einträgen`
    : '';

  const lehrkraefte = zusammenfassung.teachers.filter((t) => !lehrkraft || String(t.teacher_id) === lehrkraft);
  // Balken über alle Seiten vergleichbar: Maximum aus der ganzen Auswahl.
  const max = Math.max(...lehrkraefte.map((t) => t.hours_school_year), 0) || 1;
  let lehrkraefteSichtbar;
  ({ seite: seiteLehrkraefte, sichtbar: lehrkraefteSichtbar } =
    blaettere(lehrkraefte, seiteLehrkraefte, LEHRKRAEFTE_PRO_SEITE, 'lk-seite-'));
  $('lehrkraefte-liste').innerHTML = lehrkraefteSichtbar.map((t) => `
    <div class="lehrkraft">
      <div class="lehrkraft-kopf">
        <span class="kuerzel kuerzel-gross">${esc(t.teacher_code)}</span>
        <div class="lehrkraft-name">
          <span class="text-klein">${stunden(t.hours_half_year_1)} · ${stunden(t.hours_half_year_2)}</span>
        </div>
        <span class="lehrkraft-stunden">${stunden(t.hours_school_year)}</span>
      </div>
      <div class="balken"><div class="balken-wert" style="width: ${(t.hours_school_year / max) * 100}%"></div></div>
    </div>`).join('');
  $('gesamtsumme').textContent = stunden(zusammenfassung.totals.hours_school_year ?? 0);
}

// Begrenzt die Seite (z. B. wenn nach dem Löschen die letzte Seite leer wäre), setzt die Blätterleiste
// mit den IDs <praefix>info, <praefix>zurueck, <praefix>weiter und liefert die sichtbaren Elemente.
function blaettere(liste, seite, proSeite, praefix) {
  const seiten = Math.max(1, Math.ceil(liste.length / proSeite));
  seite = Math.min(seite, seiten);
  const start = (seite - 1) * proSeite;
  $(`${praefix}info`).textContent = `Seite ${seite} von ${seiten}`;
  $(`${praefix}zurueck`).disabled = seite <= 1;
  $(`${praefix}weiter`).disabled = seite >= seiten;
  return { seite, start, sichtbar: liste.slice(start, start + proSeite) };
}

function neuFiltern() {
  seite = 1;
  seiteLehrkraefte = 1;
  zeige();
}

async function loesche(id) {
  const eintrag = eintraege.find((e) => String(e.id) === id);
  const text = `Eintrag ${eintrag.class_code} · ${eintrag.teacher_code} · HJ ${eintrag.half_year} (${stunden(eintrag.hours_half_year)}) endgültig löschen?`;
  if (!confirm(text)) {
    return;
  }
  try {
    await api(`eintraege.php?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    await ladeEintraege();
  } catch (fehler) {
    alert(`Löschen fehlgeschlagen: ${kurzeMeldung(fehler)}`);
  }
}

// Auf dieser Seite keine Hinweise zur Servereinrichtung anzeigen, nur kurze Meldungen.
const KEINE_VERBINDUNG = 'Keine Verbindung zum Server.';
const kurzeMeldung = (fehler) => (fehler.verbindung ? KEINE_VERBINDUNG : fehler.message);

function zeigeFehler(fehler) {
  if (!fehler.verbindung) {
    zeigeSeitenFehler(fehler.message);
  }
  $('tabelle-zeilen').innerHTML = `<tr><td colspan="7">Daten konnten nicht geladen werden.</td></tr>`;
}

$('filter-schuljahr').addEventListener('change', () => {
  seite = 1;
  seiteLehrkraefte = 1;
  ladeEintraege().catch(zeigeFehler);
});
$('filter-halbjahr').addEventListener('change', neuFiltern);
$('filter-lehrkraft').addEventListener('change', neuFiltern);
$('seite-zurueck').addEventListener('click', () => { seite--; zeige(); });
$('seite-weiter').addEventListener('click', () => { seite++; zeige(); });
$('lk-seite-zurueck').addEventListener('click', () => { seiteLehrkraefte--; zeige(); });
$('lk-seite-weiter').addEventListener('click', () => { seiteLehrkraefte++; zeige(); });
// Export folgt dem Lehrkraft-Filter: "Alle Lehrkräfte" = Gesamtexport, sonst nur die gewählte Lehrkraft.
function exportBeschriftung() {
  const auswahl = $('filter-lehrkraft').selectedOptions[0];
  $('export-text').textContent = auswahl && auswahl.value
    ? `Export ${auswahl.textContent.split(' – ')[0]}`
    : 'Gesamtexport';
}
$('filter-lehrkraft').addEventListener('change', exportBeschriftung);
$('export').addEventListener('click', () => {
  if (!$('filter-schuljahr').value) {
    zeigeSeitenFehler(`Export nicht möglich: ${KEINE_VERBINDUNG}`);
    return;
  }
  const parameter = new URLSearchParams({ school_year_id: $('filter-schuljahr').value });
  if ($('filter-lehrkraft').value) {
    parameter.set('teacher_id', $('filter-lehrkraft').value);
  }
  window.location.href = `${API}export.php?${parameter}`;
});
exportBeschriftung();

// Import: ersetzt nach Bestätigung alle Einträge des Schuljahres durch die Datei.
function zeigeImport(titel, details) {
  $('import-ergebnis').hidden = false;
  $('import-titel').textContent = titel;
  $('import-fehler').innerHTML = details.map((d) => `<li>${esc(d)}</li>`).join('');
  $('import-fehler').hidden = !details.length;
}
$('import').addEventListener('click', () => $('import-datei').click());
$('import-datei').addEventListener('change', async () => {
  const datei = $('import-datei').files[0];
  $('import-datei').value = ''; // dieselbe Datei soll nach einer Korrektur erneut wählbar sein
  if (!datei) return;
  try {
    const auswahl = $('filter-schuljahr').selectedOptions[0];
    if (!auswahl) {
      // Ohne geladene Stammdaten gibt es kein Schuljahr, in das importiert werden könnte.
      zeigeImport(`Import nicht möglich: ${KEINE_VERBINDUNG}`, []);
      return;
    }
    if (!confirm(`„${datei.name}“ importieren?\n\nAlle ${eintraege.length} Einträge im ${auswahl.textContent} werden gelöscht und durch den Inhalt der Datei ersetzt. Das lässt sich nicht rückgängig machen.`)) {
      return;
    }
    const daten = new FormData();
    daten.append('datei', datei);
    daten.append('school_year_id', auswahl.value);
    zeigeImport('Importiere …', []);
    const ergebnis = await api('import.php', { method: 'POST', body: daten });
    zeigeImport(`Import erfolgreich: ${ergebnis.imported} Einträge übernommen, ${ergebnis.deleted} bisherige ersetzt.`, []);
    seite = 1;
    seiteLehrkraefte = 1;
    await ladeEintraege();
  } catch (fehler) {
    zeigeImport(`Import fehlgeschlagen: ${kurzeMeldung(fehler)}`, fehler.details || []);
  }
});
$('tabelle-zeilen').addEventListener('click', (ereignis) => {
  const knopf = ereignis.target.closest('button');
  if (!knopf) return;
  if (knopf.dataset.loeschen) {
    loesche(knopf.dataset.loeschen);
  }
});

ladeStammdaten().then(ladeEintraege).catch(zeigeFehler);
