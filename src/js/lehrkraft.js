// Seite "Betreuung erfassen" (Maske für Lehrkräfte): Einträge mit automatischer Berechnung sammeln
// und als Excel-Datei im Exportformat der Anwendung herunterladen, damit die Verwaltung sie importieren kann.
// Die Einträge werden NICHT in der Datenbank gespeichert, sondern nur im Browser (localStorage).
// Die Stunden hier sind eine Vorschau: Beim Import rechnet der Server verbindlich nach.

// Alle Felder werden frei eingetippt (keine Auswahllisten). Schuljahr, Klasse und Kürzel werden gegen die
// Stammdaten geprüft, damit die Datei beim Import nicht abgelehnt wird.
// Ohne Serververbindung (z. B. Seite als Datei geöffnet) funktioniert die Seite weiter: Dann gelten die
// Klassenwerte aus Spezifikation 4.1 (wie src/database/class_rules_4_1.sql), Kürzel werden nicht geprüft.
// Hilfsfunktionen ($, api, esc, stunden, zahl) kommen aus gemeinsam.js,
// erzeugeXlsx, XLSX_STIL und ladeHerunter aus xlsx.js.
const SPEICHER_SCHLUESSEL = 'praktikumsbetreuung-lehrkraft-eintraege';

// Klassenwerte aus Spezifikation 4.1: Code, Faktor, Wochen HJ 1, Wochen HJ 2. Ein Gruppenwert gilt auch für
// die Einzelklassen "<Gruppe>.<x>" (P1 -> P1.a). Nur für den Betrieb ohne Server.
const KLASSENWERTE_4_1 = {
  schuljahr: '2026/2027',
  klassen: [
    ['11GS', 1.034, 0, 4], ['BEGS1', 0.25, 0, 2], ['BEGS2', 0.25, 2, 2], ['BESS1', 0.25, 0, 2],
    ['BEST1', 0.25, 0, 2], ['BEST2', 0.25, 2, 2], ['BFF', 0.4, 2, 2], ['FP1', 0.5, 5.195, 0],
    ['FP2', 0.5, 0, 10.389], ['FPT', 0.5, 2.5974, 2.5974], ['H1', 0.4, 0, 4], ['H2', 0, 0, 0],
    ['HEP1', 0.5, 4.5, 8.5], ['HEP2', 0.5, 5, 9], ['HEP3', 0.5, 9, 4], ['HHB', 0.4, 4, 0],
    ['KAI2', 0.25, 4, 0], ['P1', 1, 7.8225, 7.8225], ['P2', 1, 7.8225, 7.8225], ['P3', 1, 7.8225, 7.8225],
    ['PA1', 0.5, 6, 6], ['PA2', 0.5, 6, 6], ['PR', 0.4, 0, 4], ['SO1', 0.5, 7.9, 0],
    ['SO2', 0.5, 6.95, 6.95], ['SOT', 0.5, 3.48, 3.48],
  ].map(([code, faktor, hj1, hj2]) => ({
    code, name: code, supervision_factor: faktor, weeks_half_year_1: hj1, weeks_half_year_2: hj2,
  })),
};

let ohneServer = false;
let schuljahre = [];
let schuljahr = null; // eingetipptes Schuljahr { id, name }, null wenn unbekannt
let klassen = []; // Klassen des Schuljahres mit Faktor und Wochen (api/klassen.php bzw. KLASSENWERTE_4_1)
let lehrkraefte = null; // null = Kürzel können nicht geprüft werden
let eintraege = lade();
let bearbeiteId = null;
let laedt = true; // Stammdaten bzw. Klassenwerte werden gerade geladen

// ---------- Meldungen ----------

// Zeigt eine gut sichtbare Meldung unter dem Formular: art = 'erfolg', 'fehler' oder 'info'.
function melde(text, art = 'info') {
  const meldung = $('formular-meldung');
  meldung.textContent = text;
  meldung.className = `meldung meldung-${art}`;
  meldung.hidden = false;
  $('formular-status').textContent = { erfolg: 'Erledigt', fehler: 'Fehler', info: 'Hinweis' }[art];
}

// Bereit: keine Meldung anzeigen, nur der Status oben rechts im Formular.
function blendeMeldungAus() {
  $('formular-meldung').hidden = true;
  $('formular-status').textContent = 'Bereit';
}

// Unerwartete Fehler (auch außerhalb von try/catch) landen ebenfalls in der Meldung statt nur in der Konsole.
window.addEventListener('error', (e) => melde(`Unerwarteter Fehler: ${e.message}. Bitte mit Strg + F5 neu laden.`, 'fehler'));
window.addEventListener('unhandledrejection', (e) =>
  melde(`Unerwarteter Fehler: ${e.reason?.message ?? e.reason}. Bitte mit Strg + F5 neu laden.`, 'fehler'));

// Bricht nach ms Millisekunden ab, damit ein hängender Server die Seite nicht blockiert.
const mitZeitlimit = (versprechen, ms = 5000) =>
  Promise.race([versprechen, new Promise((_, nein) => setTimeout(() => nein(new Error('Zeitüberschreitung')), ms))]);

// ---------- Zwischenspeicher im Browser ----------

function lade() {
  try {
    const gespeichert = JSON.parse(localStorage.getItem(SPEICHER_SCHLUESSEL)) || [];
    // Kürzel immer in Großbuchstaben, auch bei Einträgen aus älteren Versionen
    return gespeichert.map((e) => ({ ...e, teacher_code: String(e.teacher_code ?? '').toUpperCase() }));
  } catch {
    return [];
  }
}

function speichere() {
  try {
    localStorage.setItem(SPEICHER_SCHLUESSEL, JSON.stringify(eintraege));
  } catch {
    // z. B. privater Modus: die Liste bleibt bis zum Neuladen der Seite erhalten
  }
}

// ---------- Berechnung (wie InternshipHoursCalculator, Spezifikation 4.2) ----------

// Kaufmännisch auf 3 Stellen runden wie PHP round(..., 3, PHP_ROUND_HALF_UP).
// toFixed(6) gleicht Gleitkommafehler aus (1,0005 wird intern als 1,000499999… gespeichert).
const runde3 = (wert) => Math.round(Number((wert * 1000).toFixed(6))) / 1000;

function berechne(klassenCode, halbjahr, anzahl) {
  if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > 999) {
    throw new Error('Die Schüleranzahl muss eine ganze Zahl von 1 bis 999 sein.');
  }
  const gesucht = klassenCode.toUpperCase();
  const genau = klassen.find((k) => k.code.toUpperCase() === gesucht);
  // Ohne Server sind nur Gruppen bekannt: "P1.A" rechnet mit den Werten von P1.
  const gruppe = !genau && ohneServer ? klassen.find((k) => gesucht.startsWith(`${k.code.toUpperCase()}.`)) : null;
  const klasse = genau || gruppe;
  const faktor = klasse && klasse.supervision_factor !== null ? Number(klasse.supervision_factor) : null;
  const wochen = klasse ? Number(klasse[`weeks_half_year_${halbjahr}`]) || 0 : null;
  // Gleiche Prüfung wie InternshipHoursCalculator::calculateEntry, sonst lehnt der Import die ganze Datei ab.
  if (faktor === null && !ohneServer) {
    throw new Error(`Unbekannte Klasse oder keine Klassenwerte im Schuljahr: ${klassenCode}`);
  }
  if (faktor !== null && wochen <= 0) {
    throw new Error(`Die Klasse ${klasse.code} hat im Halbjahr ${halbjahr} keine Praktikumswochen.`);
  }
  // Ohne Server ist eine unbekannte Klasse nicht prüfbar: Der Eintrag wird übernommen,
  // Faktor und Wochen bleiben leer und die Stunden sind 0. Der Import rechnet dann mit den Klassenwerten.
  if (faktor === null) {
    return {
      class_code: klassenCode,
      factor_snapshot: null,
      weeks_snapshot: null,
      hours_per_week: null,
      hours_half_year: 0,
    };
  }
  return {
    // Schreibweise aus den Stammdaten; bei Einzelklassen Gruppe + eingetippte Endung ("p1.a" -> "P1.a")
    class_code: genau ? klasse.code : klasse.code + klassenCode.slice(klasse.code.length),
    factor_snapshot: faktor,
    weeks_snapshot: wochen,
    hours_per_week: Number((faktor * anzahl).toFixed(4)),
    hours_half_year: runde3((faktor * anzahl * wochen) / 40),
  };
}

// ---------- Stammdaten ----------

async function ladeStammdaten() {
  try {
    const daten = await mitZeitlimit(api('stammdaten.php'));
    if (!Array.isArray(daten.schuljahre) || !Array.isArray(daten.lehrkraefte)) {
      throw new Error('Keine gültige Antwort vom Server');
    }
    schuljahre = daten.schuljahre;
    lehrkraefte = daten.lehrkraefte;
  } catch {
    schalteOhneServer();
  }
  // Vorschlag: neuestes Schuljahr (API liefert es zuerst), kann überschrieben werden
  if (!$('filter-schuljahr').value && schuljahre.length) {
    $('filter-schuljahr').value = schuljahre[0].name;
  }
  await ladeKlassen();
}

function schalteOhneServer() {
  ohneServer = true;
  schuljahre = [{ id: 1, name: KLASSENWERTE_4_1.schuljahr }];
  lehrkraefte = null;
}

// "2026/2027", "2026-2027" und "2026 / 2027" werden gleich behandelt.
const normalisiereSchuljahr = (text) => String(text ?? '').replace(/\s/g, '').replace('-', '/');

async function ladeKlassen() {
  laedt = true;
  const eingabe = normalisiereSchuljahr($('filter-schuljahr').value);
  schuljahr = schuljahre.find((j) => normalisiereSchuljahr(j.name) === eingabe) || null;
  klassen = [];
  if (schuljahr) {
    $('filter-schuljahr').value = schuljahr.name;
    if (!ohneServer) {
      try {
        const daten = await mitZeitlimit(api(`klassen.php?school_year_id=${encodeURIComponent(schuljahr.id)}`));
        if (!Array.isArray(daten)) {
          throw new Error('Keine gültige Antwort vom Server');
        }
        klassen = daten;
      } catch {
        schalteOhneServer();
      }
    }
    if (ohneServer) {
      klassen = schuljahr.name === KLASSENWERTE_4_1.schuljahr ? KLASSENWERTE_4_1.klassen : [];
    }
  }
  laedt = false;
  if (!schuljahr) {
    melde(eingabe
      ? `Das Schuljahr ${eingabe} ist nicht bekannt. Bitte z. B. ${schuljahre[0]?.name ?? '2026/2027'} eintragen.`
      : 'Bitte oben das Schuljahr eintragen, z. B. 2026/2027.', 'fehler');
  } else {
    blendeMeldungAus();
  }
  zeige();
}

// ---------- Anzeige ----------

// Einträge gehören über den Namen des Schuljahres zur Auswahl, damit sie auch ohne Server sichtbar sind.
const gehoertZumSchuljahr = (e) => (e.school_year_name
  ? normalisiereSchuljahr(e.school_year_name) === normalisiereSchuljahr($('filter-schuljahr').value)
  : schuljahr !== null && String(e.school_year_id) === String(schuljahr.id)); // Einträge älterer Versionen
const imSchuljahr = () => eintraege.filter(gehoertZumSchuljahr);

// Summen je Lehrkraft wie InternshipHoursCalculator::summarizeByTeacher, sortiert nach Kürzel
// (für das Excel-Blatt "Zusammenfassung je Lehrkraft").
function summenJeLehrkraft(liste) {
  const jeKuerzel = new Map();
  for (const e of liste) {
    const summe = jeKuerzel.get(e.teacher_code) || { teacher_code: e.teacher_code, hj1: 0, hj2: 0 };
    summe[`hj${e.half_year}`] += Number(e.hours_half_year);
    jeKuerzel.set(e.teacher_code, summe);
  }
  return [...jeKuerzel.values()]
    .map((t) => {
      const hj1 = runde3(t.hj1);
      const hj2 = runde3(t.hj2);
      return { teacher_code: t.teacher_code, hj1, hj2, jahr: runde3(hj1 + hj2) };
    })
    .sort((a, b) => (a.teacher_code < b.teacher_code ? -1 : a.teacher_code > b.teacher_code ? 1 : 0));
}

// Fehlende Werte (Klasse ohne hinterlegte Klassenwerte) als Strich anzeigen.
const oderStrich = (wert, format) => (wert === null || wert === undefined ? '–' : format(wert));

function zeige() {
  const auswahl = imSchuljahr().sort((a, b) => a.half_year - b.half_year);
  const summe = auswahl.reduce((s, e) => s + Number(e.hours_half_year), 0);

  $('tabelle-anzahl').textContent = auswahl.length;
  $('tabelle-summe').textContent = stunden(summe);
  $('export').disabled = auswahl.length === 0;
  $('liste-leeren').disabled = auswahl.length === 0;
  $('tabelle-zeilen').innerHTML = auswahl.length
    ? auswahl.map((e) => `
      <tr>
        <td>HJ ${esc(e.half_year)}</td>
        <td class="fett">${esc(e.class_code)}</td>
        <td><span class="kuerzel" title="${esc(e.teacher_name)}">${esc(e.teacher_code)}</span></td>
        <td class="rechts">${esc(e.student_count)}</td>
        <td class="rechts">${oderStrich(e.factor_snapshot, zahl)}</td>
        <td class="rechts">${oderStrich(e.weeks_snapshot, zahl)}</td>
        <td class="rechts">${oderStrich(e.hours_per_week, zahl)}</td>
        <td class="rechts fett">${e.factor_snapshot === null ? '–' : stunden(e.hours_half_year)}</td>
        <td class="aktion-spalte">
          <button class="icon-button" type="button" data-bearbeiten="${esc(e.id)}" aria-label="Eintrag ${esc(e.class_code)} ${esc(e.teacher_code)} bearbeiten"><svg class="icon"><use href="#i-pencil"/></svg></button>
          <button class="icon-button" type="button" data-loeschen="${esc(e.id)}" aria-label="Eintrag ${esc(e.class_code)} ${esc(e.teacher_code)} löschen"><svg class="icon"><use href="#i-trash"/></svg></button>
        </td>
      </tr>`).join('')
    : '<tr><td colspan="9" class="text-gedaempft">Noch keine Einträge. Über das Formular oben hinzufügen.</td></tr>';
}

// ---------- Formular ----------

function setzeModus(eintrag) {
  const formular = $('formular');
  bearbeiteId = eintrag ? eintrag.id : null;
  $('formular-titel').textContent = eintrag ? 'Eintrag bearbeiten' : 'Neuer Eintrag';
  $('formular-knopf').textContent = eintrag ? 'Änderungen übernehmen' : 'Eintrag hinzufügen';
  $('formular-abbrechen').hidden = !eintrag;
  if (eintrag) {
    formular.half_year.value = eintrag.half_year;
    formular.class_code.value = eintrag.class_code;
    formular.teacher_code.value = eintrag.teacher_code;
    formular.student_count.value = eintrag.student_count;
    melde(`Bearbeite ${eintrag.class_code} · ${eintrag.teacher_code}. Änderungen mit „Änderungen übernehmen“ speichern.`, 'info');
    formular.scrollIntoView({ behavior: 'smooth', block: 'center' });
    formular.class_code.focus({ preventScroll: true });
  } else {
    formular.student_count.value = '';
  }
}

function uebernehme(ereignis) {
  ereignis.preventDefault();
  try {
    if (laedt) {
      throw new Error('Die Klassenwerte werden noch geladen. Bitte einen Moment warten und erneut versuchen.');
    }
    const formular = $('formular');
    const kuerzel = formular.teacher_code.value.trim().toUpperCase();
    const halbjahr = Number(formular.half_year.value);
    if (!schuljahr) {
      throw new Error('Bitte oben ein bekanntes Schuljahr eintragen, z. B. 2026/2027.');
    }
    if (!kuerzel) {
      throw new Error('Bitte ein Lehrkraftkürzel eintragen.');
    }
    const lehrkraft = lehrkraefte
      ? lehrkraefte.find((l) => l.code.toUpperCase() === kuerzel)
      : { id: null, code: kuerzel, name: '' }; // ohne Server ungeprüft übernehmen
    if (!lehrkraft) {
      throw new Error(`Das Kürzel ${kuerzel} ist nicht bekannt. Bitte bei der Verwaltung melden.`);
    }
    if (halbjahr !== 1 && halbjahr !== 2) {
      throw new Error('Das Halbjahr muss 1 oder 2 sein.');
    }
    // Klassenbezeichnung ohne Leerzeichen am Anfang und Ende speichern
    const klasse = formular.class_code.value.trim();
    formular.class_code.value = klasse;
    if (!klasse) {
      throw new Error('Bitte eine Klasse eintragen.');
    }
    const eintrag = {
      id: bearbeiteId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      school_year_id: schuljahr.id,
      school_year_name: schuljahr.name,
      half_year: halbjahr,
      teacher_id: lehrkraft.id,
      teacher_code: kuerzel, // immer in Großbuchstaben gespeichert
      teacher_name: lehrkraft.name,
      student_count: Number(formular.student_count.value),
      ...berechne(klasse, halbjahr, Number(formular.student_count.value)),
    };
    const bearbeiten = bearbeiteId !== null;
    if (bearbeiten) {
      eintraege = eintraege.map((e) => (e.id === bearbeiteId ? eintrag : e));
    } else {
      eintraege.push(eintrag);
    }
    speichere();
    setzeModus(null);
    zeige();
    const ergebnis = eintrag.factor_snapshot === null
      ? `für ${eintrag.class_code} sind keine Klassenwerte hinterlegt, die Stunden werden nicht berechnet`
      : `= ${stunden(eintrag.hours_half_year)}`;
    melde(`${bearbeiten ? 'Geändert' : 'Hinzugefügt'}: ${eintrag.class_code} · ${eintrag.teacher_code} · HJ ${eintrag.half_year} ${ergebnis}. Der Eintrag steht unten unter „Meine Einträge“.`, 'erfolg');
  } catch (fehler) {
    melde(fehler.message, 'fehler');
  }
}

function loesche(id) {
  const eintrag = eintraege.find((e) => e.id === id);
  if (!eintrag || !confirm(`Eintrag ${eintrag.class_code} · ${eintrag.teacher_code} · HJ ${eintrag.half_year} (${stunden(eintrag.hours_half_year)}) löschen?`)) {
    return;
  }
  eintraege = eintraege.filter((e) => e.id !== id);
  speichere();
  if (bearbeiteId === id) {
    setzeModus(null);
  }
  melde(`Gelöscht: ${eintrag.class_code} · ${eintrag.teacher_code}`, 'info');
  zeige();
}

function leereListe() {
  const anzahl = imSchuljahr().length;
  if (!anzahl || !confirm(`Alle ${anzahl} Einträge dieses Schuljahres aus der Liste löschen? Bereits heruntergeladene Dateien bleiben erhalten.`)) {
    return;
  }
  eintraege = eintraege.filter((e) => !gehoertZumSchuljahr(e));
  speichere();
  setzeModus(null);
  melde('Liste geleert.', 'info');
  zeige();
}

// ---------- Excel-Export im Format von ExcelExportService (Import-kompatibel) ----------

const KOPF_EINTRAEGE = ['Klasse', 'Betreuungsfaktor', 'Praktikumswochen', 'Lehrkraft-Kürzel', 'Schülerzahl', 'Stunden je Woche', 'Stunden je Halbjahr'];
const fett = (wert) => ({ wert, stil: XLSX_STIL.fett });

function blattHalbjahr(name, liste, halbjahr) {
  const zeilen = liste
    .filter((e) => e.half_year === halbjahr)
    .map((e) => [
      e.class_code,
      e.factor_snapshot,
      e.weeks_snapshot,
      e.teacher_code,
      e.student_count,
      e.hours_per_week,
      { wert: e.hours_half_year, stil: XLSX_STIL.stunden },
    ]);
  return { name, breiten: [12, 18, 19, 18, 13, 18, 20], zeilen: [KOPF_EINTRAEGE.map(fett), ...zeilen] };
}

function blattZusammenfassung(liste) {
  const summen = summenJeLehrkraft(liste);
  const gesamt = (feld) => runde3(summen.reduce((s, t) => s + t[feld], 0));
  const zahlStunden = (wert, stil = XLSX_STIL.stunden) => ({ wert, stil });
  return {
    name: 'Zusammenfassung je Lehrkraft',
    breiten: [18, 14, 14, 12],
    zeilen: [
      ['Lehrkraft-Kürzel', 'Stunden HJ1', 'Stunden HJ2', 'Gesamt'].map(fett),
      ...summen.map((t) => [t.teacher_code, zahlStunden(t.hj1), zahlStunden(t.hj2), zahlStunden(t.jahr)]),
      [
        fett('Gesamtsumme'),
        zahlStunden(gesamt('hj1'), XLSX_STIL.fettStunden),
        zahlStunden(gesamt('hj2'), XLSX_STIL.fettStunden),
        zahlStunden(gesamt('jahr'), XLSX_STIL.fettStunden),
      ],
    ],
  };
}

// Dateiname wie der Server-Export: Umlaute als AE/OE/UE, nur Buchstaben, Ziffern und Bindestriche.
const dateiTeil = (text) =>
  String(text)
    .replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^A-Za-z0-9-]+/g, '-');

function exportiere() {
  const liste = imSchuljahr();
  if (!liste.length) {
    melde('Noch keine Einträge zum Herunterladen. Bitte zuerst einen Eintrag hinzufügen.', 'fehler');
    return;
  }
  if (laedt) {
    throw new Error('Die Klassenwerte werden noch geladen. Bitte einen Moment warten und erneut versuchen.');
  }
  if (!schuljahr) {
    throw new Error('Bitte oben ein bekanntes Schuljahr eintragen, z. B. 2026/2027.');
  }
  // Gespeicherte Einträge erneut prüfen: Sie können aus einer älteren Version oder ohne Server erfasst sein.
  const ungueltig = liste.flatMap((e) => {
    try {
      if (lehrkraefte && !lehrkraefte.some((l) => l.code.toUpperCase() === e.teacher_code)) {
        throw new Error(`Das Kürzel ${e.teacher_code} ist nicht bekannt.`);
      }
      berechne(e.class_code, e.half_year, Number(e.student_count));
      return [];
    } catch (fehler) {
      return [`${e.class_code} · ${e.teacher_code} · HJ ${e.half_year} (${fehler.message})`];
    }
  });
  if (ungueltig.length) {
    throw new Error(`Bitte diese Einträge unten korrigieren oder löschen: ${ungueltig.join('; ')}`);
  }
  const kuerzel = [...new Set(liste.map((e) => e.teacher_code))];
  const dateiname = `Praktikumsbetreuung_${dateiTeil(normalisiereSchuljahr($('filter-schuljahr').value) || 'Schuljahr')}_${
    kuerzel.length === 1 ? dateiTeil(kuerzel[0]) : 'Lehrkraefte'}.xlsx`;

  const datei = erzeugeXlsx([
    blattHalbjahr('Praktikumsbetreuung I', liste, 1),
    blattHalbjahr('Praktikumsbetreuung II', liste, 2),
    blattZusammenfassung(liste),
  ]);
  ladeHerunter(datei, dateiname);
  melde(`Excel-Datei erstellt: ${dateiname}. Sie liegt im Download-Ordner des Browsers.`, 'erfolg');
}

// ---------- Ereignisse ----------

$('filter-schuljahr').addEventListener('change', () => {
  setzeModus(null);
  ladeKlassen().catch(zeigeFehler);
});
// Leerzeichen am Ende der Klassenbezeichnung schon beim Verlassen des Feldes entfernen
$('formular').class_code.addEventListener('blur', (e) => {
  e.target.value = e.target.value.trim();
});
$('formular').addEventListener('submit', uebernehme);
// Kürzel schon beim Tippen in Großbuchstaben anzeigen, Cursorposition bleibt erhalten
$('formular').teacher_code.addEventListener('input', (ereignis) => {
  const feld = ereignis.target;
  const { selectionStart: start, selectionEnd: ende } = feld;
  feld.value = feld.value.toUpperCase();
  feld.setSelectionRange(start, ende);
});
$('formular-abbrechen').addEventListener('click', () => {
  setzeModus(null);
  melde('Bearbeitung abgebrochen.', 'info');
});
$('export').addEventListener('click', () => {
  try {
    exportiere();
  } catch (fehler) {
    melde(`Excel-Datei konnte nicht erstellt werden: ${fehler.message}`, 'fehler');
    $('formular-meldung').scrollIntoView({ block: 'nearest' }); // auf schmalen Bildschirmen liegt sie unterhalb des Knopfs
  }
});
$('liste-leeren').addEventListener('click', leereListe);
$('tabelle-zeilen').addEventListener('click', (ereignis) => {
  const knopf = ereignis.target.closest('button');
  if (!knopf) return;
  if (knopf.dataset.bearbeiten) {
    setzeModus(eintraege.find((e) => e.id === knopf.dataset.bearbeiten));
  } else if (knopf.dataset.loeschen) {
    loesche(knopf.dataset.loeschen);
  }
});

function zeigeFehler(fehler) {
  laedt = false;
  melde(fehler.message, 'fehler');
}

// Skript läuft: Warnung "nicht vollständig geladen" durch Lade-Hinweis ersetzen, gespeicherte Einträge sofort zeigen.
melde('Daten werden geladen …', 'info');
zeige();
ladeStammdaten().catch(zeigeFehler);
