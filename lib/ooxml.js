'use strict';
/**
 * Small, dependency-light helpers that fill County form templates (Excel, Word, PDF) with an award's data.
 *
 * The templates are never rebuilt. We open the .xlsx / .docx as a zip, change only the cells or text we were asked to
 * change, and write it back, so every format, formula, dropdown and note in the County's file survives. PDFs are filled
 * through their own form fields.
 */
const JSZip = require('jszip');
const { PDFDocument } = require('pdf-lib');

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmlUnesc = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------- Excel
const colNum = (letters) => letters.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
function splitRef(ref) { const m = /^([A-Z]+)(\d+)$/.exec(ref); if (!m) throw new Error('Bad cell reference ' + ref); return { col: m[1], n: colNum(m[1]), row: +m[2] }; }

/** Set one cell in a worksheet's XML. Strings become inline strings; numbers stay numbers; formula cells are left alone. */
function setCell(xml, ref, value, force, clear) {
  if ((value === null || value === undefined || value === '') && !clear) return xml;
  if (clear && (value === null || value === undefined)) value = '';
  const { n, row } = splitRef(ref);
  const isNum = typeof value === 'number' && Number.isFinite(value);
  const body = (style) => value === '' ? '<c r="' + ref + '"' + style + '/>' : isNum
    ? '<c r="' + ref + '"' + style + '><v>' + value + '</v></c>'
    : '<c r="' + ref + '"' + style + ' t="inlineStr"><is><t xml:space="preserve">' + xmlEsc(value) + '</t></is></c>';
  const rowRe = new RegExp('<row r="' + row + '"([^>]*?)(/>|>([\\s\\S]*?)</row>)');
  const rm = rowRe.exec(xml);
  if (!rm) {
    // The row does not exist yet: create it in order.
    const newRow = '<row r="' + row + '">' + body('') + '</row>';
    const rows = [...xml.matchAll(/<row r="(\d+)"/g)];
    const after = rows.find((x) => +x[1] > row);
    if (after) return xml.slice(0, after.index) + newRow + xml.slice(after.index);
    if (/<sheetData\s*\/>/.test(xml)) return xml.replace(/<sheetData\s*\/>/, '<sheetData>' + newRow + '</sheetData>');
    return xml.replace('</sheetData>', newRow + '</sheetData>');
  }
  const rowAttrs = rm[1].replace(/\/$/, ''); const inner = rm[3] || '';
  const cellRe = new RegExp('<c r="' + ref + '"([^>]*?)(/>|>([\\s\\S]*?)</c>)');
  const cm = cellRe.exec(inner);
  let newInner;
  if (cm) {
    if (/<f[ >/]/.test(cm[3] || '') && !force) return xml;               // never overwrite a formula
    const sm = /\bs="(\d+)"/.exec(cm[1]); const style = sm ? ' s="' + sm[1] + '"' : '';
    newInner = inner.slice(0, cm.index) + body(style) + inner.slice(cm.index + cm[0].length);
  } else {
    const cells = [...inner.matchAll(/<c r="([A-Z]+)\d+"/g)];
    const nxt = cells.find((c) => colNum(c[1]) > n);
    newInner = nxt ? inner.slice(0, nxt.index) + body('') + inner.slice(nxt.index) : inner + body('');
  }
  return xml.slice(0, rm.index) + '<row r="' + row + '"' + rowAttrs + '>' + newInner + '</row>' + xml.slice(rm.index + rm[0].length);
}

async function sheetPaths(zip) {
  const wb = await zip.file('xl/workbook.xml').async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const target = {}; for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) { const id = /\bId="([^"]+)"/.exec(m[0]); const t = /\bTarget="([^"]+)"/.exec(m[0]); if (id && t) target[id[1]] = t[1].replace(/^\/?(xl\/)?/, 'xl/'); }
  const out = {}; for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) { const nm = /\bname="([^"]*)"/.exec(m[0]); const rid = /\br:id="([^"]+)"/.exec(m[0]); if (nm && rid && target[rid[1]]) out[xmlUnesc(nm[1])] = target[rid[1]]; }
  return { wb, paths: out };
}

/** edits: [{ sheet, ref, value }]. Returns a Buffer. Excel recalculates the formulas when the file is opened. */
async function fillXlsx(buf, edits) {
  const zip = await JSZip.loadAsync(buf);
  const { wb, paths } = await sheetPaths(zip);
  const bySheet = {}; edits.forEach((e) => { (bySheet[e.sheet] = bySheet[e.sheet] || []).push(e); });
  const missing = [];
  for (const [name, list] of Object.entries(bySheet)) {
    const p = paths[name]; if (!p) { missing.push(name); continue; }
    let xml = await zip.file(p).async('string');
    list.forEach((e) => { xml = setCell(xml, e.ref, e.value, e.force, e.clear); });
    zip.file(p, xml);
  }
  let wbx = wb;
  if (/<calcPr\b/.test(wbx)) wbx = wbx.replace(/<calcPr\b([^>]*?)(\/?)>/, (m, a, c) => '<calcPr' + a.replace(/\sfullCalcOnLoad="[^"]*"/, '') + ' fullCalcOnLoad="1"' + c + '>');
  else if (/<\/definedNames>/.test(wbx)) wbx = wbx.replace('</definedNames>', '</definedNames><calcPr fullCalcOnLoad="1"/>');
  else wbx = wbx.replace('</sheets>', '</sheets><calcPr fullCalcOnLoad="1"/>');
  zip.file('xl/workbook.xml', wbx);
  // A stale calculation chain can make Excel complain after cells change, and Excel rebuilds it on its own.
  if (zip.file('xl/calcChain.xml')) { zip.remove('xl/calcChain.xml'); const ct = await zip.file('[Content_Types].xml').async('string'); zip.file('[Content_Types].xml', ct.replace(/<Override[^>]*calcChain[^>]*\/>/, '')); const rl = await zip.file('xl/_rels/workbook.xml.rels').async('string'); zip.file('xl/_rels/workbook.xml.rels', rl.replace(/<Relationship[^>]*calcChain[^>]*\/>/, '')); }
  const out = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  if (missing.length) out.missingSheets = missing;
  return out;
}

// ---------------------------------------------------------------- Word
const PARA = '<w:p\\b[^>]*?(?:/>|>[\\s\\S]*?</w:p>)';
const paraRe = () => new RegExp(PARA, 'g');
const noHi = (r) => r.replace(/<w:highlight\b[^>]*\/>/g, '').replace(/<w:shd\b[^>]*w:fill="FFFF00"[^>]*\/>/g, '');
const runText = (x) => (x.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map((t) => xmlUnesc(t.replace(/<[^>]+>/g, ''))).join('');

/** Replace the text of one paragraph while keeping its first run's look. */
function setParagraphText(p, text) {
  const tXml = '<w:t xml:space="preserve">' + xmlEsc(text) + '</w:t>';
  if (/^<w:p\b[^>]*\/>$/.test(p)) p = p.replace(/\/>$/, '></w:p>');
  let done = false;
  const out = p.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, (r) => {
    if (!/<w:t[\s>]/.test(r)) return r;                                // tabs, breaks and drawings stay
    if (done) return r.replace(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g, '');
    done = true; let first = true; r = noHi(r);
    return r.replace(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g, () => { if (first) { first = false; return tXml; } return ''; });
  });
  if (done) return out;
  if (/<\/w:pPr>/.test(p)) return p.replace('</w:pPr>', '</w:pPr><w:r>' + tXml + '</w:r>');
  return p.replace(/(<w:p\b[^>]*>)/, '$1<w:r>' + tXml + '</w:r>');
}

/** Swap bracketed prompts like [PROGRAM NAME] for real text, run by run first and across runs when a prompt was split. */
function replaceTokens(xml, map) {
  const keys = Object.keys(map).filter((k) => map[k] !== undefined && map[k] !== null && map[k] !== '');
  if (!keys.length) return xml;
  return xml.replace(paraRe(), (p) => {
    const plain = runText(p); if (!keys.some((k) => plain.includes(k))) return p;
    let out = p.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, (r) => {
      let hit = false; let o = r;
      keys.forEach((k) => { const ek = xmlEsc(k); if (o.includes(ek)) { o = o.split(ek).join(xmlEsc(map[k])); hit = true; } });
      return hit ? noHi(o) : r;
    });
    const after = runText(out);
    if (keys.some((k) => after.includes(k))) {                       // a prompt was split across runs: rebuild the paragraph text
      let t = after; keys.forEach((k) => { t = t.split(k).join(map[k]); }); out = setParagraphText(out, t);
    }
    return out;
  });
}

/** Cell edits by position among the document's top-level tables: [{ t, r, c, text }] (all zero-based). */
function setTableCells(xml, edits) {
  const tbls = [...xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)];
  const byT = {}; edits.forEach((e) => { (byT[e.t] = byT[e.t] || []).push(e); });
  let out = xml; let shift = 0;
  Object.keys(byT).forEach((tk) => {
    const tm = tbls[+tk]; if (!tm) return;
    let tbl = tm[0];
    const rows = [...tbl.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)];
    const rowEdits = {}; byT[tk].forEach((e) => { (rowEdits[e.r] = rowEdits[e.r] || []).push(e); });
    let tshift = 0;
    Object.keys(rowEdits).forEach((rk) => {
      const rm = rows[+rk]; if (!rm) return;
      let row = rm[0];
      const cells = [...row.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)];
      let rshift = 0;
      rowEdits[rk].sort((a, b) => a.c - b.c).forEach((e) => {
        const cm = cells[e.c]; if (!cm) return;
        let cell = cm[0];
        const paras = [...cell.matchAll(paraRe())];
        if (!paras.length) return;
        const first = paras[0];
        let nc;
        if (e.replace) { const plain = runText(cell); nc = cell; if (plain.includes(e.replace[0])) nc = cell.replace(paraRe(), (p) => (runText(p).includes(e.replace[0]) ? setParagraphText(p, runText(p).split(e.replace[0]).join(e.replace[1])) : p)); }
        else {
          const lines = String(e.text).split('\n');
          let fp = setParagraphText(first[0], lines[0]);
          // extra lines become extra paragraphs that copy the first one
          const extra = lines.slice(1).map((l) => setParagraphText(first[0], l)).join('');
          nc = cell.slice(0, first.index) + fp + extra + cell.slice(first.index + first[0].length);
        }
        row = row.slice(0, cm.index + rshift) + nc + row.slice(cm.index + rshift + cm[0].length);
        rshift += nc.length - cm[0].length;
      });
      tbl = tbl.slice(0, rm.index + tshift) + row + tbl.slice(rm.index + tshift + rm[0].length);
      tshift += row.length - rm[0].length;
    });
    out = out.slice(0, tm.index + shift) + tbl + out.slice(tm.index + shift + tm[0].length);
    shift += tbl.length - tm[0].length;
  });
  return out;
}

/** ops: { cells: [{t,r,c,text|replace}], tokens: { '[X]': 'value' }, replace: [[from, to]] } */
async function fillDocx(buf, ops) {
  const zip = await JSZip.loadAsync(buf);
  let xml = await zip.file('word/document.xml').async('string');
  if (ops.cells && ops.cells.length) xml = setTableCells(xml, ops.cells);
  if (ops.tokens) xml = replaceTokens(xml, ops.tokens);
  (ops.replace || []).forEach(([a, b]) => { xml = xml.split(xmlEsc(a)).join(xmlEsc(b)); });
  zip.file('word/document.xml', xml);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ---------------------------------------------------------------- PDF
/**
 * fields: [{ name, value }]. name matches a form field exactly, or by its first characters when no exact match exists.
 * Text goes in as text, true/false ticks or clears a box. Fields left alone stay fillable.
 */
async function fillPdf(buf, fields) {
  const doc = await PDFDocument.load(buf);
  const form = doc.getForm();
  const all = form.getFields();
  const find = (name) => all.find((f) => f.getName() === name) || all.find((f) => f.getName().startsWith(name));
  const missing = [];
  fields.forEach((f) => {
    const fld = find(f.name); if (!fld) { missing.push(f.name); return; }
    const type = fld.constructor.name;
    try {
      if (type === 'PDFTextField') { if (f.value !== '' && f.value !== null && f.value !== undefined) { fld.setText(String(f.value)); try { fld.setFontSize(fld.isMultiline() ? 9 : 10); } catch (e) { /* default size */ } } }
      else if (type === 'PDFCheckBox') { if (f.value) fld.check(); else fld.uncheck(); }
    } catch (e) { missing.push(f.name + ' (' + e.message + ')'); }
  });
  try { form.updateFieldAppearances(); } catch (e) { /* the viewer redraws them */ }
  const out = Buffer.from(await doc.save());
  if (missing.length) out.missingFields = missing;
  return out;
}

module.exports = { fillXlsx, fillDocx, fillPdf, setCell, setParagraphText, replaceTokens, setTableCells, runText, xmlEsc };
