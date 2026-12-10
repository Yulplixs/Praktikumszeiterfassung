// Erzeugt eine Excel-Datei (.xlsx) direkt im Browser, ohne Bibliothek und ohne Server.
// Eine .xlsx-Datei ist ein ZIP-Archiv aus XML-Dateien; hier ohne Kompression gepackt.
// Unterstützt Text, Zahlen, fette Schrift, das Zahlenformat 0,000, Spaltenbreiten und
// eine fixierte Kopfzeile. Mehr braucht der Export der Lehrkraft-Maske nicht.

// Stil-Nummern (Reihenfolge wie in cellXfs der styles.xml)
const XLSX_STIL = { normal: 0, fett: 1, stunden: 2, fettStunden: 3 };

const xlsxXml = (text) =>
  String(text)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[&<>"]/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[z]);

// Spaltenbuchstabe aus Index: 0 -> A, 25 -> Z, 26 -> AA
function xlsxSpalte(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

// Zelle: Text, Zahl, leer (null) oder Objekt { wert, stil }
function xlsxZelle(zelle, adresse) {
  const { wert, stil = XLSX_STIL.normal } =
    zelle !== null && typeof zelle === 'object' ? zelle : { wert: zelle };
  if (wert === null || wert === undefined || wert === '') {
    return '';
  }
  const s = stil ? ` s="${stil}"` : '';
  if (typeof wert === 'number' && Number.isFinite(wert)) {
    return `<c r="${adresse}"${s}><v>${wert}</v></c>`;
  }
  return `<c r="${adresse}"${s} t="inlineStr"><is><t xml:space="preserve">${xlsxXml(wert)}</t></is></c>`;
}

function xlsxBlatt(blatt) {
  const spalten = (blatt.breiten || [])
    .map((breite, i) => `<col min="${i + 1}" max="${i + 1}" width="${breite}" customWidth="1"/>`)
    .join('');
  const zeilen = blatt.zeilen
    .map((zeile, z) => `<row r="${z + 1}">${zeile.map((zelle, s) => xlsxZelle(zelle, xlsxSpalte(s) + (z + 1))).join('')}</row>`)
    .join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<sheetViews><sheetView workbookViewId="0">'
    + '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
    + '</sheetView></sheetViews>'
    + (spalten ? `<cols>${spalten}</cols>` : '')
    + `<sheetData>${zeilen}</sheetData>`
    + '</worksheet>';
}

const XLSX_STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts>'
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="4">'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
  + '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>'
  + '</cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + '</styleSheet>';

// CRC-32 für die Prüfsummen im ZIP-Archiv
const XLSX_CRC_TABELLE = (() => {
  const tabelle = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tabelle[n] = c >>> 0;
  }
  return tabelle;
})();

function xlsxCrc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = XLSX_CRC_TABELLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// Packt Dateien [{ name, inhalt }] als ZIP ohne Kompression (Methode 0 "stored").
function xlsxZip(dateien) {
  const kodierer = new TextEncoder();
  const teile = [];
  const verzeichnis = [];
  let versatz = 0;

  for (const datei of dateien) {
    const name = kodierer.encode(datei.name);
    const daten = kodierer.encode(datei.inhalt);
    const crc = xlsxCrc32(daten);

    const kopf = new DataView(new ArrayBuffer(30));
    kopf.setUint32(0, 0x04034b50, true); // Signatur lokaler Dateikopf
    kopf.setUint16(4, 20, true);         // benötigte Version 2.0
    kopf.setUint16(6, 0x0800, true);     // Dateinamen in UTF-8
    kopf.setUint16(8, 0, true);          // ohne Kompression
    kopf.setUint16(10, 0, true);         // Uhrzeit 00:00
    kopf.setUint16(12, 0x21, true);      // Datum 01.01.1980
    kopf.setUint32(14, crc, true);
    kopf.setUint32(18, daten.length, true);
    kopf.setUint32(22, daten.length, true);
    kopf.setUint16(26, name.length, true);
    kopf.setUint16(28, 0, true);
    teile.push(kopf, name, daten);

    const eintrag = new DataView(new ArrayBuffer(46));
    eintrag.setUint32(0, 0x02014b50, true); // Signatur zentrales Verzeichnis
    eintrag.setUint16(4, 20, true);
    eintrag.setUint16(6, 20, true);
    eintrag.setUint16(8, 0x0800, true);
    eintrag.setUint16(10, 0, true);
    eintrag.setUint16(12, 0, true);
    eintrag.setUint16(14, 0x21, true);
    eintrag.setUint32(16, crc, true);
    eintrag.setUint32(20, daten.length, true);
    eintrag.setUint32(24, daten.length, true);
    eintrag.setUint16(28, name.length, true);
    eintrag.setUint16(30, 0, true);
    eintrag.setUint16(32, 0, true);
    eintrag.setUint16(34, 0, true);
    eintrag.setUint16(36, 0, true);
    eintrag.setUint32(38, 0, true);
    eintrag.setUint32(42, versatz, true);
    verzeichnis.push(eintrag, name);

    versatz += 30 + name.length + daten.length;
  }

  const verzeichnisGroesse = verzeichnis.reduce((summe, teil) => summe + teil.byteLength, 0);
  const ende = new DataView(new ArrayBuffer(22));
  ende.setUint32(0, 0x06054b50, true); // Signatur Ende des Verzeichnisses
  ende.setUint16(4, 0, true);
  ende.setUint16(6, 0, true);
  ende.setUint16(8, dateien.length, true);
  ende.setUint16(10, dateien.length, true);
  ende.setUint32(12, verzeichnisGroesse, true);
  ende.setUint32(16, versatz, true);
  ende.setUint16(20, 0, true);

  return new Blob([...teile, ...verzeichnis, ende], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

// blaetter: [{ name, breiten: [Zahl je Spalte], zeilen: [[Zelle, ...], ...] }]
function erzeugeXlsx(blaetter) {
  const ns = 'http://schemas.openxmlformats.org';
  const dateien = [
    {
      name: '[Content_Types].xml',
      inhalt: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + `<Types xmlns="${ns}/package/2006/content-types">`
        + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        + '<Default Extension="xml" ContentType="application/xml"/>'
        + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        + blaetter.map((_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
        + '</Types>',
    },
    {
      name: '_rels/.rels',
      inhalt: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + `<Relationships xmlns="${ns}/package/2006/relationships">`
        + `<Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`
        + '</Relationships>',
    },
    {
      name: 'xl/workbook.xml',
      inhalt: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + `<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>`
        + blaetter.map((blatt, i) => `<sheet name="${xlsxXml(blatt.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
        + '</sheets></workbook>',
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      inhalt: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + `<Relationships xmlns="${ns}/package/2006/relationships">`
        + blaetter.map((_, i) =>
          `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
        + `<Relationship Id="rId${blaetter.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
        + '</Relationships>',
    },
    { name: 'xl/styles.xml', inhalt: XLSX_STYLES },
    ...blaetter.map((blatt, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, inhalt: xlsxBlatt(blatt) })),
  ];
  return xlsxZip(dateien);
}

// Startet den Download eines Blobs unter dem angegebenen Dateinamen.
function ladeHerunter(blob, dateiname) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = dateiname;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
