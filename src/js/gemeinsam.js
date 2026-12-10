// Hilfsfunktionen für alle Seiten. Wird vor dem seitenspezifischen Skript geladen.

const API = '../api/';
const $ = (id) => document.getElementById(id);

const stunden = (wert) =>
  Number(wert).toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' h';

// Faktor und Wochen: bis zu 4 Nachkommastellen wie in der DB, ohne überflüssige Nullen.
const zahl = (wert) => Number(wert).toLocaleString('de-DE', { maximumFractionDigits: 4 });

const esc = (text) =>
  String(text ?? '').replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[z]);

// Vergleich ohne Groß-/Kleinschreibung und ohne Akzente: "boh" findet "BÖH", "muller" findet "Müller".
const normalisiere = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Verständliche Meldungen, wenn die Seite nicht über XAMPP (Apache + PHP) läuft.
const OHNE_SERVER =
  'Der Server ist nicht erreichbar. Die Verwaltung funktioniert nur über XAMPP (Apache, PHP und MySQL), ' +
  'z. B. unter http://localhost/praktikum/ – nicht als Datei und nicht über Live Server.';
const KEIN_PHP =
  'Der Server liefert keine gültigen Daten. Wahrscheinlich läuft die Seite nicht über XAMPP ' +
  '(z. B. Live Server oder Vorschau) oder PHP meldet einen Fehler.';

async function api(pfad, optionen) {
  if (location.protocol === 'file:') {
    throw verbindungsFehler(OHNE_SERVER);
  }
  let antwort;
  try {
    antwort = await fetch(API + pfad, optionen);
  } catch {
    throw verbindungsFehler(OHNE_SERVER);
  }
  const daten = await antwort.json().catch(() => null);
  if (!antwort.ok) {
    const fehler = daten?.fehler ? new Error(daten.fehler) : verbindungsFehler(serverFehlerText(antwort.status));
    fehler.details = daten?.details ?? []; // z. B. fehlerhafte Zeilen beim Import
    throw fehler;
  }
  if (daten === null) {
    throw verbindungsFehler(KEIN_PHP);
  }
  return daten;
}

// Fehler der Verbindung bzw. Servereinrichtung (nicht der Daten); Seiten können dafür einen kurzen Text zeigen.
function verbindungsFehler(text) {
  const fehler = new Error(text);
  fehler.verbindung = true;
  return fehler;
}

// Text für HTTP-Fehler ohne JSON-Antwort (z. B. PHP-Absturz oder Live Server).
function serverFehlerText(status) {
  if (status === 404 || status === 405) {
    return `Serverfehler (${status}): ${KEIN_PHP}`;
  }
  if (status >= 500) {
    return `Serverfehler (${status}): PHP ist abgebrochen. Für Excel-Import und -Export muss im Projektordner ` +
      '„composer install“ ausgeführt sein (Ordner vendor/), außerdem müssen in der php.ini zip und gd aktiviert sein.';
  }
  return `Serverfehler (${status})`;
}

// Rote Meldung oben auf der Seite (Verwaltungsseiten). Gleicher Text wird nur einmal angezeigt.
function zeigeSeitenFehler(text) {
  let feld = $('seiten-fehler');
  if (!feld) {
    feld = document.createElement('p');
    feld.id = 'seiten-fehler';
    feld.className = 'meldung meldung-fehler';
    feld.setAttribute('role', 'alert');
    const kopf = document.querySelector('.seitenkopf');
    if (kopf) {
      kopf.after(feld);
    } else {
      document.querySelector('main')?.prepend(feld);
    }
  }
  feld.textContent = text;
  feld.hidden = false;
}

// Unerwartete Fehler sichtbar machen statt nur in der Konsole. Die Lehrkraft-Seite hat eine eigene Meldungszeile.
if (!$('formular-meldung')) {
  window.addEventListener('error', (e) =>
    zeigeSeitenFehler(`Unerwarteter Fehler: ${e.message}. Bitte mit Strg + F5 neu laden.`));
  window.addEventListener('unhandledrejection', (e) =>
    zeigeSeitenFehler(`Unerwarteter Fehler: ${e.reason?.message ?? e.reason}. Bitte mit Strg + F5 neu laden.`));
}

const sendeJson = (pfad, methode, daten) =>
  api(pfad, { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(daten) });

async function ladeSchuljahre(select) {
  const daten = await api('stammdaten.php');
  select.innerHTML = daten.schuljahre
    .map((s) => `<option value="${esc(s.id)}">Schuljahr ${esc(s.name)}</option>`).join('');
  return daten;
}

// Hängt Optionen an ein <select> an: wert = Feld für value, text(e) = angezeigter Text.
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
