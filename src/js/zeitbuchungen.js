// Seite "Betreuungszeiten": lädt Stammdaten und Einträge aus der API, filtert, blättert,
// legt Einträge an, bearbeitet und löscht sie und startet den Excel-Export.

// Hilfsfunktionen ($, api, esc, stunden, normalisiere) kommen aus gemeinsam.js.
const PRO_SEITE = 25;
// 11 Lehrkräfte sind etwa so hoch wie 25 Tabellenzeilen; so enden beide Spalten auf gleicher Höhe.
const LEHRKRAEFTE_PRO_SEITE = 11;

let eintraege = [];
let zusammenfassung = { teachers: [], totals: {} };
let seite = 1;
let seiteLehrkraefte = 1;
let bearbeiteId = null;
let klassen = [];
let klassenwerte = [];

function optionen(select, liste, wert, text) {
  select.insertAdjacentHTML(
    'beforeend',
    liste.map((e) => `<option value="${esc(e[wert])}">${esc(text(e))}</option>`).join('')
  );
}


// Macht aus einem <select> ein Dropdown mit Suche (ARIA-Combobox). Das <select> bleibt versteckt
// als Wertspeicher, damit Formular, Filter und change-Ereignisse unverändert funktionieren.
// Bedienung: hineinklicken und tippen, Pfeiltasten, Enter wählt, Esc bricht ab.
let comboboxNr = 0;
function macheCombobox(select) {
  const listenId = `combobox-liste-${++comboboxNr}`;
  const huelle = document.createElement('span');
  huelle.className = 'combobox';
  huelle.innerHTML = `
    <input class="eingabe" type="text" role="combobox" autocomplete="off" spellcheck="false"
      aria-autocomplete="list" aria-expanded="false" aria-controls="${listenId}" placeholder="Name oder Kürzel eingeben …" />
    <ul class="combobox-liste" id="${listenId}" role="listbox" hidden></ul>`;
  select.before(huelle);
  select.hidden = true;
  const feld = huelle.querySelector('input');
  const liste = huelle.querySelector('ul');
  let treffer = [];
  let aktiv = -1;

  const zeigeAuswahl = () => { feld.value = select.selectedOptions[0]?.textContent ?? ''; };

  function markiere() {
    [...liste.children].forEach((li, i) => li.classList.toggle('aktiv', i === aktiv));
    if (aktiv >= 0) {
      feld.setAttribute('aria-activedescendant', `${listenId}-${aktiv}`);
      liste.children[aktiv].scrollIntoView({ block: 'nearest' });
    } else {
      feld.removeAttribute('aria-activedescendant');
    }
  }

  function oeffne(begriff) {
    const suche = normalisiere(begriff);
    treffer = [...select.options].filter((o) => normalisiere(o.textContent).includes(suche));
    // Ohne Suchbegriff die aktuelle Auswahl markieren, mit Suchbegriff den ersten Treffer.
    aktiv = suche ? (treffer.length ? 0 : -1) : treffer.findIndex((o) => o.selected);
    liste.innerHTML = treffer.length
      ? treffer.map((o, i) =>
        `<li role="option" id="${listenId}-${i}" data-i="${i}" aria-selected="${o.selected}">${esc(o.textContent)}</li>`).join('')
      : '<li class="combobox-leer">Keine Treffer</li>';
    liste.hidden = false;
    feld.setAttribute('aria-expanded', 'true');
    markiere();
  }

  function schliesse() {
    liste.hidden = true;
    feld.setAttribute('aria-expanded', 'false');
    feld.removeAttribute('aria-activedescendant');
    zeigeAuswahl();
  }

  function waehle(index) {
    const option = treffer[index];
    if (!option) return;
    const vorher = select.value;
    select.value = option.value;
    schliesse();
    if (select.value !== vorher) {
      select.dispatchEvent(new Event('change'));
    }
  }

  feld.addEventListener('focus', () => { feld.select(); oeffne(''); });
  feld.addEventListener('click', () => { if (liste.hidden) oeffne(''); });
  feld.addEventListener('input', () => oeffne(feld.value.trim()));
  feld.addEventListener('blur', schliesse);
  feld.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (liste.hidden) return oeffne('');
      if (!treffer.length) return;
      aktiv = (aktiv + (e.key === 'ArrowDown' ? 1 : -1) + treffer.length) % treffer.length;
      markiere();
    } else if (e.key === 'Enter' && !liste.hidden) {
      e.preventDefault(); // offene Liste: Enter wählt aus, statt das Formular abzuschicken
      waehle(aktiv);
    } else if (e.key === 'Escape' && !liste.hidden) {
      e.preventDefault();
      schliesse();
      feld.select(); // Fokus bleibt: erneutes Tippen ersetzt den Text statt anzuhängen
    }
  });
  // mousedown statt click, damit das Feld den Fokus nicht vorher verliert.
  liste.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const eintrag = e.target.closest('li[data-i]');
    if (eintrag) waehle(Number(eintrag.dataset.i));
  });
  select.addEventListener('change', zeigeAuswahl);
  zeigeAuswahl();
}

async function ladeStammdaten() {
  const daten = await api('stammdaten.php');
  optionen($('filter-schuljahr'), daten.schuljahre, 'id', (s) => `Schuljahr ${s.name}`);
  optionen($('filter-lehrkraft'), daten.lehrkraefte, 'id', (l) => `${l.code} – ${l.name}`);
  klassen = daten.klassen;
  klassenwerte = daten.klassenwerte;
  fuelleKlassen();
  optionen($('feld-lehrkraft'), daten.lehrkraefte, 'id', (l) => `${l.code} – ${l.name}`);
  macheCombobox($('filter-lehrkraft'));
  macheCombobox($('feld-lehrkraft'));
}

// Nur Klassen mit Praktikumswochen im gewählten Schuljahr und Halbjahr; die API lehnt andere ab.
function fuelleKlassen() {
  const select = $('feld-klasse');
  const vorher = select.value;
  const halbjahr = $('formular').half_year.value;
  const mitWochen = new Set(klassenwerte
    .filter((w) => String(w.school_year_id) === $('filter-schuljahr').value && Number(w[`weeks_half_year_${halbjahr}`]) > 0)
    .map((w) => w.code));
  select.innerHTML = '';
  optionen(select, klassen.filter((k) => mitWochen.has(k.code)), 'code', (k) => `${k.code} – ${k.name}`);
  if ([...select.options].some((o) => o.value === vorher)) {
    select.value = vorher;
  }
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
          <button class="icon-button" type="button" data-bearbeiten="${esc(e.id)}" aria-label="Eintrag ${esc(e.class_code)} ${esc(e.teacher_code)} bearbeiten"><svg class="icon"><use href="#i-pencil"/></svg></button>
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

function setzeModus(eintrag) {
  const formular = $('formular');
  bearbeiteId = eintrag ? eintrag.id : null;
  $('formular-titel').textContent = eintrag ? 'Eintrag bearbeiten' : 'Neuer Eintrag';
  $('formular-knopf').textContent = eintrag ? 'Änderungen speichern' : 'Eintrag speichern';
  $('formular-abbrechen').hidden = !eintrag;
  if (eintrag) {
    formular.half_year.value = eintrag.half_year;
    fuelleKlassen(); // vor der Klasse, weil die Klassenliste vom Halbjahr abhängt
    formular.class_code.value = eintrag.class_code;
    formular.teacher_id.value = eintrag.teacher_id;
    formular.teacher_id.dispatchEvent(new Event('change')); // Text der Lehrkraft-Combobox nachziehen
    formular.student_count.value = eintrag.student_count;
    $('formular-status').textContent = `Bearbeite ${eintrag.class_code} · ${eintrag.teacher_code}`;
    formular.scrollIntoView({ behavior: 'smooth', block: 'center' });
    formular.class_code.focus({ preventScroll: true });
  } else {
    formular.student_count.value = '';
  }
}

async function speichere(ereignis) {
  ereignis.preventDefault();
  const status = $('formular-status');
  const werte = Object.fromEntries(new FormData(ereignis.target));
  const bearbeiten = bearbeiteId !== null;
  status.textContent = 'Speichere …';
  try {
    const eintrag = await api(bearbeiten ? `eintraege.php?id=${bearbeiteId}` : 'eintraege.php', {
      method: bearbeiten ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...werte, school_year_id: $('filter-schuljahr').value }),
    });
    setzeModus(null);
    status.textContent = `${bearbeiten ? 'Geändert' : 'Gespeichert'}: ${stunden(eintrag.hours_half_year)}`;
    await ladeEintraege();
  } catch (fehler) {
    status.textContent = `Fehler: ${fehler.message}`;
  }
}

async function loesche(id) {
  const eintrag = eintraege.find((e) => String(e.id) === id);
  const text = `Eintrag ${eintrag.class_code} · ${eintrag.teacher_code} · HJ ${eintrag.half_year} (${stunden(eintrag.hours_half_year)}) endgültig löschen?`;
  if (!confirm(text)) {
    return;
  }
  try {
    await api(`eintraege.php?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (String(bearbeiteId) === id) {
      setzeModus(null);
    }
    $('formular-status').textContent = `Gelöscht: ${eintrag.class_code} · ${eintrag.teacher_code}`;
    await ladeEintraege();
  } catch (fehler) {
    alert(`Löschen fehlgeschlagen: ${fehler.message}`);
  }
}

function zeigeFehler(fehler) {
  $('tabelle-zeilen').innerHTML = `<tr><td colspan="7">Daten konnten nicht geladen werden: ${esc(fehler.message)}</td></tr>`;
}

$('formular').half_year.addEventListener('change', fuelleKlassen);
$('filter-schuljahr').addEventListener('change', () => {
  seite = 1;
  seiteLehrkraefte = 1;
  fuelleKlassen();
  ladeEintraege().catch(zeigeFehler);
});
$('filter-halbjahr').addEventListener('change', neuFiltern);
$('filter-lehrkraft').addEventListener('change', neuFiltern);
$('seite-zurueck').addEventListener('click', () => { seite--; zeige(); });
$('seite-weiter').addEventListener('click', () => { seite++; zeige(); });
$('lk-seite-zurueck').addEventListener('click', () => { seiteLehrkraefte--; zeige(); });
$('lk-seite-weiter').addEventListener('click', () => { seiteLehrkraefte++; zeige(); });
$('formular').addEventListener('submit', speichere);
$('formular-abbrechen').addEventListener('click', () => {
  setzeModus(null);
  $('formular-status').textContent = 'Noch nicht gespeichert';
});
// Export folgt dem Lehrkraft-Filter: "Alle Lehrkräfte" = Gesamtexport, sonst nur die gewählte Lehrkraft.
function exportBeschriftung() {
  const auswahl = $('filter-lehrkraft').selectedOptions[0];
  $('export-text').textContent = auswahl && auswahl.value
    ? `Export ${auswahl.textContent.split(' – ')[0]}`
    : 'Gesamtexport';
}
$('filter-lehrkraft').addEventListener('change', exportBeschriftung);
$('export').addEventListener('click', () => {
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
  const schuljahr = $('filter-schuljahr').selectedOptions[0].textContent;
  if (!confirm(`„${datei.name}“ importieren?\n\nAlle ${eintraege.length} Einträge im ${schuljahr} werden gelöscht und durch den Inhalt der Datei ersetzt. Das lässt sich nicht rückgängig machen.`)) {
    return;
  }
  const daten = new FormData();
  daten.append('datei', datei);
  daten.append('school_year_id', $('filter-schuljahr').value);
  zeigeImport('Importiere …', []);
  try {
    const antwort = await fetch(`${API}import.php`, { method: 'POST', body: daten });
    const ergebnis = await antwort.json().catch(() => ({}));
    if (!antwort.ok) {
      zeigeImport(ergebnis.fehler || `Serverfehler (${antwort.status})`, ergebnis.details || []);
      return;
    }
    zeigeImport(`Import erfolgreich: ${ergebnis.imported} Einträge übernommen, ${ergebnis.deleted} bisherige ersetzt.`, []);
    seite = 1;
    seiteLehrkraefte = 1;
    await ladeEintraege();
  } catch (fehler) {
    zeigeImport(`Import fehlgeschlagen: ${fehler.message}`, []);
  }
});
$('tabelle-zeilen').addEventListener('click', (ereignis) => {
  const knopf = ereignis.target.closest('button');
  if (!knopf) return;
  if (knopf.dataset.bearbeiten) {
    setzeModus(eintraege.find((e) => String(e.id) === knopf.dataset.bearbeiten));
  } else if (knopf.dataset.loeschen) {
    loesche(knopf.dataset.loeschen);
  }
});

ladeStammdaten().then(ladeEintraege).catch(zeigeFehler);
