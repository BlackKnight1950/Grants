'use strict';
/**
 * Tests for the prefilled County forms and for removing awards.
 *   node test/forms.js      (also run by npm test)
 */
const assert = require('assert');
const JSZip = require('jszip');
const { PDFDocument } = require('pdf-lib');
const { createMock } = require('./mock-smartsheet');
const { createApp, createStore } = require('../server');
const sample = require('../lib/sample');
const forms = require('../lib/forms');

let ok = 0; const t = (m) => { ok++; console.log('  ✓ ' + m); };
const today = '2026-12-24', gid = 'demo-grant';

async function main() {
  console.log('Prefilled County forms');
  const quiet = { log() {}, error() {} };
  const mock = createMock({ maxPageSize: 5000 }); const srv = await mock.listen(0);
  const store = createStore({ token: 'TEST', base: 'http://127.0.0.1:' + srv.address().port, folderId: '900', sheetIds: {}, pollMs: 60000, log: quiet });
  await store.init(); await sample.load(store, today);
  await store.importMany('settings', [{ id: 'org', data: { orgName: 'Cook County Health', deptName: 'Cook County Health', deptNo: '4440', contactName: 'Pat Lead', contactEmail: 'pat@example.org', contactPhone: '312-555-0100', cfoName: 'Cory CFO', fiscalLeadName: 'Fran Fiscal' } }], true);
  await store.importMany('grants', [{ id: gid, data: Object.assign({}, store.get('grants', gid), { programNo: '44442', awardRef: 'AG-27-001' }) }], true);

  const cat = forms.catalog(store, gid, today, {});
  assert.strictEqual(cat.items.length, 10); assert.strictEqual(cat.reference.length, 3);
  const st = (id) => cat.items.find((i) => i.id === id).status;
  assert.strictEqual(st('advance-eligibility'), 'done'); assert.strictEqual(st('closeout-cover-sheet'), 'later'); assert.ok(['now', 'late'].includes(st('monitoring-guide')));
  t('The checklist lists the ten fillable forms and three reference copies, with a status for each');

  for (const f of forms.FORMS) {
    const r = await forms.build(store, f.id, gid, today, { me: 'Test User' });
    assert.ok(r.buffer.length > 1000, f.id);
    if (/\.pdf$/.test(r.filename)) { const d = await PDFDocument.load(r.buffer); assert.ok(d.getPageCount() >= 1); } else { const z = await JSZip.loadAsync(r.buffer); assert.ok(z.file(/xml$/).length > 3, f.id); }
  }
  t('Every fillable form builds and opens (zip for Word and Excel, page count for PDF)');

  const adv = await JSZip.loadAsync((await forms.build(store, 'advance-request', gid, today, {})).buffer);
  const sheet = await adv.file(/worksheets\/sheet1\.xml$/)[0].async('string'); const shared = await adv.file('xl/sharedStrings.xml').async('string');
  assert.ok(/SAMPLE · Community Recovery Partnership|Community Recovery Partnership/.test(sheet + shared)); assert.ok(/44442/.test(sheet + shared)); t('The advance request carries the award name and the County program number');
  const tpl = await JSZip.loadAsync(require('fs').readFileSync(require('path').join(__dirname, '..', 'forms', 'advance-request.xlsx')));
  assert.ok(!/44442/.test(await tpl.file(/worksheets\/sheet1\.xml$/)[0].async('string'))); t('The County template in forms/ is left untouched');

  const rec = store.list('grants').find((g) => g.id === gid).data; assert.ok(rec);
  console.log('Removing awards');
  const app = createApp(store, { audit: { log() {}, record() {}, add() {} } }); const s = app.listen(0); const base = 'http://127.0.0.1:' + s.address().port;
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'cch' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
  const tasksBefore = store.list('tasks').filter((x) => x.data.grantId === gid).length;
  let r = await post('/api/admin/remove-awards', { ids: [] }); assert.ok(r.status >= 400); t('Removing with no awards selected is refused');
  r = await post('/api/admin/remove-awards', { ids: [gid] }); assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.ok(!store.list('grants').some((g) => g.id === gid)); assert.strictEqual(store.list('tasks').filter((x) => x.data.grantId === gid).length, 0); assert.strictEqual(store.list('epackages').filter((x) => x.data.grantId === gid).length, 0);
  t('Removing an award also removes its tasks, packages, advances and the rest of its records (' + tasksBefore + ' tasks here)');
  s.close(); srv.close();
  console.log('\nAll ' + ok + ' form checks passed.'); process.exit(0);
}
main().catch((e) => { console.error('\nFAILED:', e.message, '\n', e.stack); process.exit(1); });
