'use strict';
/**
 * A small in-memory imitation of the parts of the Smartsheet REST API this app uses.
 * It follows Smartsheet's documented behaviour: 500-row write limit, 4,000-character cells,
 * strict value types, "" clears a cell, a version number per sheet, token-paged folder listing,
 * "page past the end returns the last page", 429/4003 rate limiting, and 4004 on concurrent writes.
 * Used by the tests so they run offline. It is NOT a substitute for `npm run doctor` against the real service.
 */
const express = require('express');

function createMock(opts) {
  const o = opts || {};
  const state = { token: o.token || 'TEST', sheets: new Map(), folderId: String(o.folderId || '900'), nextId: 7000000000000000, calls: [], overlaps: 0, fail429: 0, fail4004: 0, maxPageSize: o.maxPageSize || 5000, omitTotals: !!o.omitTotals, busy: new Set() };
  const id = () => state.nextId++;
  const app = express();
  app.use(express.json({ limit: '20mb' }));
  const err = (res, status, errorCode, message) => res.status(status).json({ errorCode, message, refId: 'mock' });

  app.use((req, res, next) => {
    state.calls.push(req.method + ' ' + req.path);
    if ((req.get('authorization') || '') !== 'Bearer ' + state.token) return err(res, 401, 1002, 'Your Access Token is invalid.');
    if (state.fail429 > 0) { state.fail429--; return err(res, 429, 4003, 'Rate limit exceeded.'); }
    next();
  });

  const sheetOr404 = (req, res) => { const s = state.sheets.get(String(req.params.sid)); if (!s) { err(res, 404, 1006, 'Not Found'); return null; } return s; };
  const modified = () => new Date().toISOString();
  const viewRow = (s, r) => ({ id: r.id, rowNumber: s.rows.indexOf(r) + 1, createdAt: r.createdAt, modifiedAt: r.modifiedAt,
    cells: s.columns.map((c) => { const v = r.cells.get(c.id); const cell = { columnId: c.id }; if (v !== undefined && v !== '' && v !== null) { cell.value = v; cell.displayValue = String(v); } return cell; }) });
  const viewCol = (c) => ({ id: c.id, index: c.index, title: c.title, type: c.type, primary: !!c.primary });

  function applyCells(s, row, cells, isNew) {
    for (const c of (cells || [])) {
      const col = s.columns.find((x) => x.id === c.columnId); if (!col) throw { status: 400, code: 1036, msg: 'Unable to find column ' + c.columnId };
      let v = c.value;
      if (v === undefined) continue;
      if (v === '' || v === null) { row.cells.delete(col.id); continue; }
      const strict = c.strict !== false;
      if (col.type === 'DATE') { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) { if (strict) throw { status: 400, code: 1042, msg: 'The cell value was invalid for column ' + col.title }; } }
      else if (col.type === 'CHECKBOX') { if (typeof v !== 'boolean') { if (strict) throw { status: 400, code: 1042, msg: 'The cell value was invalid for column ' + col.title }; v = v === 'true'; } }
      else if (col.type === 'TEXT_NUMBER') {
        if (typeof v === 'string') { if (v.length > 4000) v = v.slice(0, 4000); if (v.startsWith('=')) v = '#UNPARSEABLE'; }
        else if (typeof v !== 'number') throw { status: 400, code: 1042, msg: 'The cell value was invalid for column ' + col.title };
      }
      if (col.type === 'CHECKBOX' && v === false) { row.cells.delete(col.id); continue; } // an unchecked box has no value
      row.cells.set(col.id, v);
    }
  }
  function guardWrite(req, res, fn) {
    const key = String(req.params.sid);
    if (state.busy.has(key)) { state.overlaps++; return err(res, 500, 4004, 'Concurrent update collision.'); }
    state.busy.add(key);
    setTimeout(() => {
      try { fn(); } catch (e) { if (e && e.status) err(res, e.status, e.code, e.msg); else { console.error(e); err(res, 500, 9999, 'mock failure'); } }
      finally { state.busy.delete(key); }
    }, 3);
  }

  app.get('/users/me', (req, res) => res.json({ email: 'service@example.org', name: 'Service Account' }));

  app.get('/folders/:fid/children', (req, res) => {
    if (String(req.params.fid) !== state.folderId) return err(res, 404, 1006, 'Not Found');
    const all = [...state.sheets.values()].map((s) => ({ id: s.id, name: s.name, permalink: s.permalink, resourceType: 'sheet', accessLevel: 'OWNER' }));
    const max = parseInt(req.query.maxItems, 10) || 100; const start = parseInt(req.query.lastKey || '0', 10);
    const slice = all.slice(start, start + max); const out = { data: slice };
    if (start + max < all.length) out.lastKey = String(start + max);
    res.json(out);
  });

  app.post('/folders/:fid/sheets', (req, res) => {
    if (String(req.params.fid) !== state.folderId) return err(res, 404, 1006, 'Not Found');
    const b = req.body || {}; if (!b.name || !Array.isArray(b.columns) || !b.columns.length) return err(res, 400, 1012, 'Missing required field.');
    if (b.columns.filter((c) => c.primary).length !== 1) return err(res, 400, 1018, 'Exactly one primary column is required.');
    const sid = id();
    const s = { id: sid, name: b.name, permalink: 'https://app.smartsheet.com/sheets/mock' + sid, version: 1, rows: [], columns: b.columns.map((c, i) => ({ id: id(), index: i, title: c.title, type: c.type, primary: !!c.primary })) };
    state.sheets.set(String(sid), s);
    res.json({ message: 'SUCCESS', resultCode: 0, result: { id: sid, name: s.name, permalink: s.permalink, columns: s.columns.map(viewCol) } });
  });

  app.delete('/sheets/:sid', (req, res) => { const s = sheetOr404(req, res); if (!s) return; state.sheets.delete(String(s.id)); res.json({ message: 'SUCCESS', resultCode: 0 }); });

  app.get('/sheets/:sid/version', (req, res) => { const s = sheetOr404(req, res); if (s) res.json({ version: s.version }); });

  app.get('/sheets/:sid', (req, res) => {
    const s = sheetOr404(req, res); if (!s) return;
    const size = Math.min(parseInt(req.query.pageSize, 10) || 100, state.maxPageSize);
    const totalPages = Math.max(1, Math.ceil(s.rows.length / size));
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), totalPages); // past the end -> last page
    const rows = s.rows.slice((page - 1) * size, page * size).map((r) => viewRow(s, r));
    const out = { id: s.id, name: s.name, version: s.version, permalink: s.permalink, columns: s.columns.map(viewCol), rows };
    if (!state.omitTotals) Object.assign(out, { totalRowCount: s.rows.length, totalPages, pageNumber: page, pageSize: size });
    res.json(out);
  });

  app.post('/sheets/:sid/rows', (req, res) => {
    const s = sheetOr404(req, res); if (!s) return;
    const list = Array.isArray(req.body) ? req.body : [req.body];
    if (list.length > 500) return err(res, 400, 1155, 'Too many rows in one request (limit 500).');
    guardWrite(req, res, () => {
      const made = [];
      for (const r of list) { const row = { id: id(), cells: new Map(), createdAt: modified(), modifiedAt: modified() }; applyCells(s, row, r.cells, true); s.rows.push(row); made.push(row); }
      s.version++;
      res.json({ message: 'SUCCESS', resultCode: 0, version: s.version, result: made.map((r) => viewRow(s, r)) });
    });
  });

  app.put('/sheets/:sid/rows', (req, res) => {
    const s = sheetOr404(req, res); if (!s) return;
    const list = Array.isArray(req.body) ? req.body : [req.body];
    if (list.length > 500) return err(res, 400, 1155, 'Too many rows in one request (limit 500).');
    if (state.fail4004 > 0) { state.fail4004--; return err(res, 500, 4004, 'Concurrent update collision.'); }
    guardWrite(req, res, () => {
      const touched = [];
      for (const r of list) { const row = s.rows.find((x) => x.id === r.id); if (!row) throw { status: 404, code: 1006, msg: 'Not Found' }; applyCells(s, row, r.cells, false); row.modifiedAt = modified(); touched.push(row); }
      s.version++;
      res.json({ message: 'SUCCESS', resultCode: 0, version: s.version, result: touched.map((r) => viewRow(s, r)) });
    });
  });

  app.delete('/sheets/:sid/rows', (req, res) => {
    const s = sheetOr404(req, res); if (!s) return;
    const ids = String(req.query.ids || '').split(',').filter(Boolean).map(Number);
    guardWrite(req, res, () => {
      const missing = ids.filter((i) => !s.rows.some((r) => r.id === i));
      if (missing.length && String(req.query.ignoreRowsNotFound) !== 'true') throw { status: 404, code: 1006, msg: 'Not Found' };
      s.rows = s.rows.filter((r) => !ids.includes(r.id)); s.version++;
      res.json({ message: 'SUCCESS', resultCode: 0, result: ids.filter((i) => !missing.includes(i)) });
    });
  });

  app.post('/sheets/:sid/columns', (req, res) => {
    const s = sheetOr404(req, res); if (!s) return;
    const list = Array.isArray(req.body) ? req.body : [req.body]; const made = [];
    // Real Smartsheet rules: one shared index for all columns in a request, titles at most 50 characters.
    if (list.some((c) => c.index !== list[0].index)) return err(res, 400, 1135, 'Input column index ' + (list.find((c) => c.index !== list[0].index).index) + ' is different from the first input column index ' + list[0].index + '.');
    if (list.some((c) => String(c.title || '').length > 50)) return err(res, 400, 1042, 'Column title is too long (50 characters maximum).');
    for (const c of list) { if (s.columns.some((x) => x.title.toLowerCase() === String(c.title).toLowerCase())) return err(res, 400, 1058, 'Column title must be unique.'); const col = { id: id(), index: s.columns.length, title: c.title, type: c.type }; s.columns.push(col); made.push(col); }
    s.version++; res.json({ message: 'SUCCESS', resultCode: 0, result: made.map(viewCol) });
  });

  // ---- helpers for tests: act like a person editing in Smartsheet ----
  const sheetByName = (name) => [...state.sheets.values()].find((s) => s.name === name);
  const colId = (s, title) => s.columns.find((c) => c.title === title).id;
  return {
    app, state,
    listen: (port) => new Promise((r) => { const srv = app.listen(port || 0, () => r(srv)); }),
    sheet: sheetByName,
    cell: (name, rowIdx, title) => { const s = sheetByName(name); return s.rows[rowIdx].cells.get(colId(s, title)); },
    rowCount: (name) => sheetByName(name).rows.length,
    editCell: (name, rowIdx, title, value) => { const s = sheetByName(name); const r = s.rows[rowIdx]; if (value === '' || value == null) r.cells.delete(colId(s, title)); else r.cells.set(colId(s, title), value); r.modifiedAt = modified(); s.version++; },
    addRowByHand: (name, byTitle) => { const s = sheetByName(name); const row = { id: id(), cells: new Map(), createdAt: modified(), modifiedAt: modified() }; for (const [t, v] of Object.entries(byTitle)) row.cells.set(colId(s, t), v); s.rows.push(row); s.version++; return row.id; },
    deleteRowByHand: (name, rowIdx) => { const s = sheetByName(name); s.rows.splice(rowIdx, 1); s.version++; },
    dropColumn: (name, title) => { const s = sheetByName(name); const c = s.columns.find((x) => x.title === title); s.columns = s.columns.filter((x) => x !== c); s.rows.forEach((r) => r.cells.delete(c.id)); s.version++; }
  };
}

module.exports = { createMock };
