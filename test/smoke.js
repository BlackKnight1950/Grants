'use strict';
/**
 * Offline test suite. Starts a mock Smartsheet API and the real server against it.
 *   npm test
 * (The mock follows Smartsheet's documented behaviour but is not the real service.
 *  Run `npm run doctor` with your token to check the real thing.)
 */
const assert = require('assert');
process.env.AUDIT_LOG = '0'; // these tests exercise the data API; the audit trail has its own checks in policy.js
const { createMock } = require('./mock-smartsheet');
const { createApp, createStore, loadConfig } = require('../server');
const { COLLECTIONS } = require('../lib/schema');

const quiet = { log() {}, error() {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0; const t = (m) => { ok++; console.log('  ✓ ' + m); };
const J = { 'Content-Type': 'application/json', 'X-Requested-With': 'cch' };

async function boot(opts) {
  const o = opts || {};
  const mock = createMock({ maxPageSize: 100 });
  const srv = await mock.listen(0);
  const mockBase = 'http://127.0.0.1:' + srv.address().port;
  for (let i = 0; i < (o.dummySheets || 0); i++) { const id = 100 + i; mock.state.sheets.set(String(id), { id, name: 'Unrelated sheet ' + i, permalink: 'x', version: 1, rows: [], columns: [{ id: 1, index: 0, title: 'A', type: 'TEXT_NUMBER', primary: true }] }); }
  const mk = () => createStore({ token: 'TEST', base: mockBase, folderId: '900', sheetIds: {}, pollMs: o.pollMs || 150, idleMs: o.idleMs || 60000, rateLimitWaitMs: 40, backoffMs: 5, perMinute: o.perMinute || 100000, log: quiet });
  const store = mk();
  await store.init();
  const app = createApp(store, { identify: (req) => { const r = req.get('x-test-role'); return r ? { role: r, name: r === 'editor' ? 'Ed' : 'Vi' } : null; } });
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const ed = { h: { 'X-Test-Role': 'editor' } }, vw = { h: { 'X-Test-Role': 'viewer' } };
  const H = (c) => ({ ...J, ...c.h });
  const api = (method, path, body, who) => fetch(base + '/api' + path, { method, headers: H(who || ed), body: body === undefined ? undefined : JSON.stringify(body) });
  const list = async (coll, who) => (await (await api('GET', '/c/' + coll, undefined, who)).json()).docs;
  return { mock, store, base, ed, vw, api, list, mk, mockBase, close: async () => { store.close(); server.close(); srv.close(); } };
}

(async () => {
  console.log('Setup and sign-in');
  let x = await boot({ dummySheets: 120 });
  const { mock, store, api, list } = x;
  assert.strictEqual(Object.keys(COLLECTIONS).length, [...mock.state.sheets.values()].filter((s) => s.name.startsWith('CCH Grants - ')).length); t('Creates one sheet per collection (found existing sheets across a paged folder listing)');
  const taskSheet = 'CCH Grants - Tasks';
  const titles = mock.sheet(taskSheet).columns.map((c) => c.title);
  assert.deepStrictEqual(titles, ['Task', 'Grant ID', 'Track', 'Owner', 'Due', 'Decision gate', 'Done', 'Done on', '_id', '_extra']); t('Sheet columns: primary first, then fields, then _id and _extra');
  assert.strictEqual(mock.sheet(taskSheet).columns.find((c) => c.title === 'Due').type, 'DATE'); assert.strictEqual(mock.sheet(taskSheet).columns.find((c) => c.title === 'Done').type, 'CHECKBOX'); t('Dates are DATE columns and flags are CHECKBOX columns');
  assert.strictEqual((await fetch(x.base + '/api/c/grants')).status, 401); t('API requires sign-in');
  assert.strictEqual((await fetch(x.base + '/', { redirect: 'manual' })).status, 401); t('App page answers 401 when the identity hook returns nobody (ready for future sign-in)');
  assert.strictEqual((await fetch(x.base + '/', { headers: x.ed.h })).status, 200); assert.strictEqual((await fetch(x.base + '/', { headers: x.vw.h })).status, 200); assert.strictEqual((await fetch(x.base + '/login')).status, 404); t('Identity hook admits editor and viewer; there is no login page');
  const open = createApp(x.store, loadConfig()).listen(0); const ob = 'http://127.0.0.1:' + open.address().port;
  const me = await (await fetch(ob + '/api/me')).json(); assert.deepStrictEqual([me.role, me.name], ['editor', 'CCH user']);
  assert.strictEqual((await fetch(ob + '/')).status, 200); const mk0 = await fetch(ob + '/api/c/tasks', { method: 'POST', headers: J, body: JSON.stringify({ data: { title: 'open-access probe' } }) }); assert.strictEqual(mk0.status, 201);
  await fetch(ob + '/api/c/tasks/' + (await mk0.json()).id, { method: 'DELETE', headers: J }); open.close(); t('Default setup: no password; everyone is an editor, and writes still need the app header');

  console.log('Reading and writing');
  let r = await api('POST', '/c/tasks', { data: { title: 'First task', grantId: 'g1', track: 'Setup', owner: 'Pat', due: '2026-11-20', gate: true, done: false, doneAt: '' } });
  assert.strictEqual(r.status, 201); const tid = (await r.json()).id;
  assert.strictEqual(mock.rowCount(taskSheet), 1); assert.strictEqual(mock.cell(taskSheet, 0, 'Task'), 'First task'); assert.strictEqual(mock.cell(taskSheet, 0, '_id'), tid);
  assert.strictEqual(mock.cell(taskSheet, 0, 'Due'), '2026-11-20'); assert.strictEqual(mock.cell(taskSheet, 0, 'Decision gate'), true); t('Create writes a row with the right cells');
  let docs = await list('tasks'); assert.deepStrictEqual(docs.find((d) => d.id === tid).data, { title: 'First task', grantId: 'g1', track: 'Setup', owner: 'Pat', due: '2026-11-20', gate: true, done: false, doneAt: '' }); t('Read returns the same document the app wrote');
  r = await api('PATCH', '/c/tasks/' + tid, { patch: { done: true, doneAt: '2026-11-02' } }); assert.strictEqual(r.status, 200);
  assert.strictEqual(mock.cell(taskSheet, 0, 'Done'), true); assert.strictEqual(mock.cell(taskSheet, 0, 'Done on'), '2026-11-02'); assert.strictEqual(mock.cell(taskSheet, 0, 'Owner'), 'Pat'); t('Patch changes only the fields sent');
  await api('PATCH', '/c/tasks/' + tid, { patch: { doneAt: '', done: false, owner: '' } });
  assert.strictEqual(mock.cell(taskSheet, 0, 'Done on'), undefined); assert.strictEqual(mock.cell(taskSheet, 0, 'Owner'), undefined); assert.strictEqual(mock.cell(taskSheet, 0, 'Done'), undefined);
  docs = await list('tasks'); assert.strictEqual(docs[0].data.doneAt, ''); assert.strictEqual(docs[0].data.done, false); t('Blank values clear cells (dates, text and checkboxes)');
  r = await api('POST', '/c/grants', { data: { name: 'G', amount: 1234567.89, tier: '2', spentToDate: 100, spend: { '2026-11': { p: 5, a: null } }, dependsOn: ['g-x'], futureField: { nested: [1, 2] } } });
  const gid = (await r.json()).id; docs = await list('grants'); const g = docs.find((d) => d.id === gid).data;
  assert.strictEqual(g.amount, 1234567.89); assert.strictEqual(g.tier, '2'); assert.deepStrictEqual(g.spend, { '2026-11': { p: 5, a: null } }); assert.deepStrictEqual(g.dependsOn, ['g-x']); assert.deepStrictEqual(g.futureField, { nested: [1, 2] }); t('Numbers, text-that-looks-numeric, nested JSON and unknown future fields all round-trip');
  await api('PATCH', '/c/grants/' + gid, { patch: { spentToDate: null } }); assert.strictEqual(mock.cell('CCH Grants - Grants', 0, 'Spent to date'), undefined); assert.strictEqual((await list('grants')).find((d) => d.id === gid).data.spentToDate, null); t('A number set back to null is cleared');
  await api('PUT', '/c/tasks/' + tid, { data: { title: 'Replaced' } });
  assert.strictEqual(mock.cell(taskSheet, 0, 'Task'), 'Replaced'); assert.strictEqual(mock.cell(taskSheet, 0, 'Track'), undefined); t('Set replaces the whole record (omitted fields are cleared)');
  r = await api('POST', '/c/tasks', { data: { title: '=HYPERLINK("http://evil")', notes: '=1+1' } }); const fid = (await r.json()).id;
  assert.strictEqual((await list('tasks')).find((d) => d.id === fid).data.title, '=HYPERLINK("http://evil")'); assert.ok(String(mock.cell(taskSheet, 1, 'Task')).startsWith('​=')); t('Text starting with "=" is stored as text, never as a Smartsheet formula');
  r = await api('POST', '/c/grants', { data: { name: 'Long', notes: 'x'.repeat(5000) } }); assert.strictEqual(r.status, 413); t('A value too long for a Smartsheet cell is refused with a clear error');
  const e1 = (await api('GET', '/c/tasks')).headers.get('etag');
  r = await fetch(x.base + '/api/c/tasks', { headers: { ...J, ...x.ed.h, 'If-None-Match': e1 } }); assert.strictEqual(r.status, 304); t('Unchanged collection returns 304');
  await api('PATCH', '/c/tasks/' + tid, { patch: { owner: 'Sam' } });
  r = await fetch(x.base + '/api/c/tasks', { headers: { ...J, ...x.ed.h, 'If-None-Match': e1 } }); assert.strictEqual(r.status, 200); t('A change invalidates the ETag');
  r = await api('DELETE', '/c/tasks/' + fid); assert.strictEqual(r.status, 204); assert.strictEqual(mock.rowCount(taskSheet), 1); t('Delete removes the row');

  console.log('Permissions and validation');
  r = await api('POST', '/c/tasks', { data: { title: 'no' } }, x.vw); assert.strictEqual(r.status, 403); t('Viewer cannot create');
  r = await api('DELETE', '/c/tasks/' + tid, undefined, x.vw); assert.strictEqual(r.status, 403); t('Viewer cannot delete');
  r = await api('GET', '/c/tasks', undefined, x.vw); assert.strictEqual(r.status, 200); t('Viewer can read');
  r = await api('GET', '/export', undefined, x.vw); assert.strictEqual(r.status, 403); t('Viewer cannot export');
  r = await api('GET', '/c/nope'); assert.strictEqual(r.status, 404); t('Unknown collection rejected');
  r = await fetch(x.base + '/api/c/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json', ...x.ed.h }, body: '{"data":{}}' }); assert.strictEqual(r.status, 400); t('Writes without the app header are rejected');
  r = await api('PUT', '/c/tasks/bad%20id!', { data: {} }); assert.strictEqual(r.status, 400); t('Bad ids rejected');
  r = await api('PATCH', '/c/tasks/missing123', { patch: { a: 1 } }); assert.strictEqual(r.status, 404); t('Patch of a missing record is a 404');

  console.log('Smartsheet behaviour');
  // many concurrent writes to one sheet
  const before = mock.state.overlaps;
  await Promise.all(Array.from({ length: 25 }, (_, i) => api('PATCH', '/c/tasks/' + tid, { patch: { track: 'T' + i } })));
  assert.strictEqual(mock.state.overlaps, before); t('25 simultaneous writes to one sheet are queued, so Smartsheet never sees overlapping updates');
  // rate limit & 4004
  mock.state.fail429 = 1; r = await api('PATCH', '/c/tasks/' + tid, { patch: { owner: 'After429' } }); assert.strictEqual(r.status, 200); t('A 429 rate-limit response pauses and retries');
  mock.state.fail4004 = 1; r = await api('PATCH', '/c/tasks/' + tid, { patch: { owner: 'After4004' } }); assert.strictEqual(r.status, 200); assert.strictEqual(mock.cell(taskSheet, 0, 'Owner'), 'After4004'); t('Error 4004 (concurrent update) is retried');
  // import in batches
  const ops = Array.from({ length: 1200 }, (_, i) => ({ op: 'set', path: 'activity/imp' + i, data: { text: 'event ' + i, ts: '2026-11-02T00:00:' + String(i % 60).padStart(2, '0'), user: 'u', grantId: '' } }));
  const postsBefore = mock.state.calls.filter((c) => c === 'POST /sheets/' + mock.sheet('CCH Grants - Activity Log').id + '/rows').length;
  r = await api('POST', '/import', { ops }); const imp = await r.json(); assert.deepStrictEqual(imp, { added: 1200, skipped: 0, rejected: 0 });
  const postsAfter = mock.state.calls.filter((c) => c === 'POST /sheets/' + mock.sheet('CCH Grants - Activity Log').id + '/rows').length;
  assert.strictEqual(postsAfter - postsBefore, 3); assert.strictEqual(mock.rowCount('CCH Grants - Activity Log'), 1200); t('Import of 1,200 records is sent in 3 batches (Smartsheet allows 500 rows per request)');
  r = await api('POST', '/import', { ops }); assert.deepStrictEqual(await r.json(), { added: 0, skipped: 1200, rejected: 0 }); t('Re-importing skips records that exist');
  r = await api('POST', '/import', { ops: [{ op: 'set', path: 'activity/imp0', data: { text: 'changed' } }], overwrite: true }); assert.strictEqual((await r.json()).added, 1); assert.strictEqual(mock.cell('CCH Grants - Activity Log', 0, 'What happened'), 'changed'); t('Import with overwrite updates existing records');
  r = await api('POST', '/import', { ops: [{ op: 'set', path: 'badcoll/x', data: {} }, { op: 'del', path: 'tasks/y' }] }); assert.strictEqual((await r.json()).rejected, 2); t('Import rejects invalid items');
  const exp = await (await api('GET', '/export')).json(); assert.ok(exp.ops.length >= 1200); assert.ok(exp.ops.some((o) => o.path === 'tasks/' + tid)); t('Export includes every record');

  console.log('Edits made directly in Smartsheet');
  mock.editCell(taskSheet, 0, 'Owner', 'Edited in Smartsheet'); x.store.touch();
  await sleep(700); assert.strictEqual((await list('tasks')).find((d) => d.id === tid).data.owner, 'Edited in Smartsheet'); t('A cell edited in Smartsheet appears in the app within one poll');
  assert.strictEqual((await list('activity')).length, 1200); t('A 1,200-row sheet reloads completely even when Smartsheet pages results at 100 rows');
  const hand = mock.addRowByHand(taskSheet, { Task: 'Added by hand', Track: 'Setup' }); x.store.touch(); await sleep(700);
  const adopted = (await list('tasks')).find((d) => d.data.title === 'Added by hand'); assert.ok(adopted); assert.ok(mock.cell(taskSheet, mock.sheet(taskSheet).rows.findIndex((rw) => rw.id === hand), '_id')); t('A row typed into Smartsheet by hand is adopted and given an id');
  mock.deleteRowByHand(taskSheet, 0); x.store.touch(); await sleep(700); assert.ok(!(await list('tasks')).find((d) => d.id === tid)); t('A row deleted in Smartsheet disappears from the app');
  r = await api('PATCH', '/c/tasks/' + adopted.id, { patch: { owner: 'Z' } }); assert.strictEqual(r.status, 200); t('Records adopted from Smartsheet can be edited in the app');

  console.log('Resilience');
  mock.dropColumn(taskSheet, 'Owner'); const s2 = x.mk(); await s2.init();
  assert.ok(mock.sheet(taskSheet).columns.some((c) => c.title === 'Owner')); s2.close(); t('A column someone deleted is added back at startup');
  { const gs = Object.values(x.store.st).find((st) => st.coll === 'grants'); const gname = gs.name; const gt = mock.sheet(gname); const drop = ['Also needs Cook County Board', 'Self-assessment score', 'Indirect cost option'].filter((tt) => gt.columns.some((c) => c.title === tt));
    drop.forEach((tt) => mock.dropColumn(gname, tt)); const s3 = x.mk(); await s3.init();
    assert.ok(drop.length >= 2 && drop.every((tt) => mock.sheet(gname).columns.some((c) => c.title === tt))); s3.close(); t('Several missing columns are added back in one request, with one shared index'); }
  // Explicit sheet IDs (the production setup): no folder id, no folder listing, no sheet creation.
  const ids = {}; for (const st of Object.values(x.store.st)) ids[st.coll] = { id: st.sheetId, permalink: 'https://example/' + st.sheetId };
  const callsBefore = mock.state.calls.length; const sheetCount = mock.state.sheets.size;
  const s3 = createStore({ token: 'TEST', base: x.mockBase, sheetIds: ids, pollMs: 100000, rateLimitWaitMs: 40, backoffMs: 5, perMinute: 100000, log: quiet }); await s3.init();
  const newCalls = mock.state.calls.slice(callsBefore);
  assert.ok(!newCalls.some((c) => c.includes('/folders/'))); assert.strictEqual(mock.state.sheets.size, sheetCount); assert.strictEqual(s3.list('tasks').length, (await list('tasks')).length); assert.strictEqual(s3.status()[0].permalink.startsWith('https://example/'), true);
  s3.close(); t('With explicit sheet IDs the app opens the sheets directly (no folder listing, nothing created)');
  const badStore = createStore({ token: 'TEST', base: x.mockBase, sheetIds: { ...ids, tasks: '999' }, pollMs: 100000, rateLimitWaitMs: 40, backoffMs: 5, log: quiet });
  await assert.rejects(() => badStore.init(), /Cannot open sheet "CCH Grants - Tasks" \(ID 999\)/); badStore.close(); t('A wrong or unshared sheet ID gives a clear error naming the sheet');
  const noFolder = createStore({ token: 'TEST', base: x.mockBase, sheetIds: {}, log: quiet });
  await assert.rejects(() => noFolder.init(), /No sheet ID for/); noFolder.close(); t('Missing IDs without a folder fail with a clear message');
  const calls0 = mock.state.calls.filter((c) => c.endsWith('/version')).length;
  await x.close();

  let y = await boot({ pollMs: 100, idleMs: 300 });
  await sleep(900); const idleCalls = y.mock.state.calls.filter((c) => c.endsWith('/version')).length;
  await sleep(600); const idleCalls2 = y.mock.state.calls.filter((c) => c.endsWith('/version')).length;
  assert.strictEqual(idleCalls2, idleCalls); t('Polling stops when nobody is using the app (saves Smartsheet API calls)');
  await y.api('GET', '/c/tasks'); await sleep(500); assert.ok(y.mock.state.calls.filter((c) => c.endsWith('/version')).length > idleCalls2); t('Polling resumes as soon as someone opens the app');
  await y.close();

  // New fields: the two-body Board calendar, the County Board flag, the two-part fringe and indirect fields all round-trip.
  let w = await boot();
  const cal = require('vm').runInNewContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'app', 'boardcal.js'), 'utf8').replace('window.', 'this.') + ';this.CCH_CAL_2027', {});
  assert.strictEqual(cal.filter((r) => r.body === 'County Board').length, 11); assert.strictEqual(cal.filter((r) => r.body === 'CCH Board').length, 12);
  const dow = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
  assert.ok(cal.filter((r) => r.body === 'County Board').every((r) => dow(r.date) === 4 && r.submitBy < r.date && r.budgetOccCutoff <= r.ocpoCutoff && r.committeeDate < r.date));
  assert.ok(cal.filter((r) => r.body === 'CCH Board').every((r) => dow(r.date) === 5 && dow(r.submitBy) === 4 && r.submitBy < r.date));
  const co = Object.fromEntries(cal.filter((r) => r.body === 'County Board').map((r) => [r.date, r.submitBy]));
  assert.strictEqual(co['2027-10-21'], '2027-09-27'); assert.strictEqual(co['2027-11-18'], '2027-10-25'); assert.strictEqual(co['2027-12-16'], '2027-11-22'); assert.ok(!co['2027-12-21']);
  t('The 2027 calendars hold 11 County Board and 12 CCH Board meetings on the right weekdays, with the corrected October to December cutoffs');
  for (const r of cal) assert.strictEqual((await w.api('POST', '/c/boardmeetings', { data: r })).status, 201);
  const bm = await w.list('boardmeetings'); assert.strictEqual(bm.length, 23); assert.ok(bm.some((m) => m.data.body === 'County Board' && m.data.date === '2027-12-16' && m.data.ocpoCutoff === '2027-12-08' && m.data.committeeDate === '2027-12-15'));
  const fedId = (await (await w.api('POST', '/c/grants', { data: { name: 'Federal test', amount: 1200000, countyBoard: true, indirectOption: '3 · De minimis, up to 15% of MTDC', indirectApproved: true, awardRef: 'NOFO 27-444-42-3914-01', fringePct: 25.68, fringeFlat: 23088.54 } })).json()).id;
  const fedG = (await w.list('grants')).find((g) => g.id === fedId).data; assert.strictEqual(fedG.countyBoard, true); assert.strictEqual(fedG.indirectApproved, true); assert.strictEqual(fedG.fringeFlat, 23088.54); assert.strictEqual(fedG.awardRef, 'NOFO 27-444-42-3914-01');
  await w.api('POST', '/c/positions', { data: { title: 'Peer navigator', grantId: fedId, fte: 1, salary: 60000, fringe: 25.68, fringeFlat: 23088.54 } });
  await w.api('POST', '/c/budgetlines', { data: { category: 'Personnel', grantId: fedId, approved: 1, narrative: 'Two peer navigators' } });
  assert.strictEqual((await w.list('positions'))[0].data.fringeFlat, 23088.54); assert.strictEqual((await w.list('budgetlines'))[0].data.narrative, 'Two peer navigators');
  await w.close(); t('County Board flag, indirect option and approval, award reference, flat fringe and line narrative save and read back');

  // Stress the throttle: poll far faster than any real setting; the client must hold itself under 240 requests/minute.
  let z = await boot({ pollMs: 20, perMinute: 240 });
  await sleep(1500); const used = z.store.c.usedLastMinute(); assert.ok(used <= 0.75 * 240, 'used ' + used); t('Under extreme polling, background checks back off and leave API headroom for edits (' + used + ' of 240 requests used in the last minute)');
  await z.close();

  console.log('\nAll ' + ok + ' checks passed.');
  process.exit(0);
})().catch((e) => { console.error('\nFAILED:', e && e.stack ? e.stack : e); process.exit(1); });
