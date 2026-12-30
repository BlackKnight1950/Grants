'use strict';
/**
 * Small, strict CSV reader and writer.
 *
 * parse(): accepts a comma, tab, semicolon or pipe delimited file with a header row. Handles a byte-order mark,
 * quoted cells with commas, doubled quotes and line breaks inside quotes, and CRLF or LF line ends.
 * Limits are enforced so one upload cannot tie the server up.
 *
 * cell(): writes one cell for a CSV that people will open in Excel. A cell that starts with = + - or @ would be run
 * as a formula, so it gets a leading apostrophe ("formula injection"). Numbers typed as numbers are left alone.
 */
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 20000;
const MAX_COLS = 80;

function detectDelimiter(headLine) {
  const c = { ',': 0, '\t': 0, ';': 0, '|': 0 }; let q = false;
  for (const ch of headLine) { if (ch === '"') q = !q; else if (!q && c[ch] !== undefined) c[ch]++; }
  return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || ',';
}

function parse(text) {
  let s = String(text == null ? '' : text);
  if (Buffer.byteLength(s) > MAX_BYTES) throw Object.assign(new Error('That file is larger than 5 MB. Export a shorter period or split it.'), { status: 413 });
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  const firstLine = s.split(/\r?\n/, 1)[0] || '';
  const d = detectDelimiter(firstLine);
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"' && cur === '') q = true;
    else if (ch === d) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x.trim() !== '')) rows.push(row); row = []; if (rows.length > MAX_ROWS + 1) throw Object.assign(new Error('That file has more than ' + MAX_ROWS.toLocaleString('en-US') + ' rows. Export a shorter period.'), { status: 413 }); }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); if (row.some((x) => x.trim() !== '')) rows.push(row); }
  if (q) throw Object.assign(new Error('The file has an opening quote that never closes. Re-export it as CSV.'), { status: 400 });
  if (rows.length < 2) throw Object.assign(new Error('The file needs a header row and at least one data row.'), { status: 400 });
  const headers = rows[0].map((h) => h.trim());
  if (headers.length > MAX_COLS) throw Object.assign(new Error('That file has more than ' + MAX_COLS + ' columns.'), { status: 400 });
  if (new Set(headers.map((h) => h.toLowerCase())).size !== headers.length || headers.some((h) => !h)) {
    // blank or repeated headers cannot be told apart: name them so the person can still map the columns
    const seen = {}; for (let i = 0; i < headers.length; i++) { let h = headers[i] || 'Column ' + (i + 1); const k = h.toLowerCase(); if (seen[k]) { seen[k]++; h = h + ' (' + seen[k] + ')'; } else seen[k] = 1; headers[i] = h; }
  }
  const out = rows.slice(1).map((r) => r.map((x) => x.trim()));
  return { headers, rows: out, delimiter: d };
}

const FORMULA = /^[=+\-@\t\r]/;
function cell(v) {
  if (v == null) return '';
  let s = typeof v === 'number' ? String(v) : String(v);
  if (typeof v !== 'number' && FORMULA.test(s)) s = "'" + s;
  s = s.replace(/\r?\n/g, ' ');
  return /[",;\t]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const line = (arr) => arr.map(cell).join(',');
function stringify(headers, rows) { return '\uFEFF' + [line(headers)].concat(rows.map(line)).join('\r\n') + '\r\n'; }

module.exports = { parse, stringify, cell, MAX_BYTES, MAX_ROWS };
