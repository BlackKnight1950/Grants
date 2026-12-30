'use strict';
/**
 * Tests for the finance and time import and the "do the numbers agree" check.
 *   node test/finance.js      (also run by npm test)
 */
const assert = require('assert');
process.env.AUDIT_LOG = '0';
const { createMock } = require('./mock-smartsheet');
const { createApp, createStore } = require('../server');
const csv = require('../lib/csv');
const fin = require('../lib/finimport');

let ok = 0; const t = (m) => { ok++; console.log('  ✓ ' + m); };
const today = '2026-12-24';
const ADMIN = { r: 'editor', u: 'Ada Admin', id: 'ada@example.org', pr: 'Grants Admin', mode: 'accounts' };
const lead = (name) => ({ r: 'editor', u: name, id: name.toLowerCase().replace(/\s+/g, '.') + '@example.org', pr: 'Program Lead', mode: 'accounts' });
const VIEWER = { r: 'viewer', u: 'Vi', id: 'vi@example.org', pr: 'Viewer', mode: 'accounts' };

(async () => {
  console.log('CSV reading');
  const p1 = csv.parse('\uFEFFAward,Account,Amount\r\n"A, Inc","Pers ""x""",100\r\nB,"line\nbreak",2');
  assert.deepStrictEqual(p1.headers, ['Award', 'Account', 'Amount']); assert.deepStrictEqual(p1.rows[0], ['A, Inc', 'Pers "x"', '100']); assert.strictEqual(p1.rows[1][1], 'line\nbreak'); t('Reads a byte-order mark, quoted commas, doubled quotes and line breaks inside quotes');
  assert.strictEqual(csv.parse('a;b;c\n1;2;3').delimiter, ';'); assert.strictEqual(csv.parse('a\tb\n1\t2').delimiter, '\t'); t('Finds semicolon and tab files');
  assert.throws(() => csv.parse('a,b\n"open,1'), /never closes/); assert.throws(() => csv.parse('a,b'), /header row and at least one/); t('Rejects an unclosed quote and a file with no data');
  assert.deepStrictEqual(csv.parse('A,A,\n1,2,3').headers, ['A', 'A (2)', 'Column 3']); t('Repeated or blank headers are made distinguishable');
  assert.strictEqual(csv.cell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"'); assert.strictEqual(csv.cell('+1'), "'+1"); assert.strictEqual(csv.cell(-5), '-5'); t('A cell that starts with = + - @ is defused so Excel will not run it; real numbers are left alone');
  assert.strictEqual(fin.money('$1,234.50'), 1234.5); assert.strictEqual(fin.money('(1,000.00)'), -1000); assert.strictEqual(fin.money('250-'), -250); assert.ok(Number.isNaN(fin.money('12abc'))); assert.strictEqual(fin.money(''), null); t('Money: $, commas, (negative), trailing minus, junk, blank');
  assert.strictEqual(fin.date('11/30/2026'), '2026-11-30'); assert.strictEqual(fin.date('3/4/27'), '2027-03-04'); assert.strictEqual(fin.date('Nov 5, 2026'), '2026-11-05'); assert.strictEqual(fin.date('05-Nov-2026'), '2026-11-05'); assert.strictEqual(fin.date('46000'), '2025-12-09'); assert.strictEqual(fin.date('2026-02-30'), null); assert.strictEqual(fin.date(''), ''); assert.strictEqual(fin.date('soon'), null); t('Dates: US, short year, month names, Excel serial, an impossible day, blank, junk');
  assert.strictEqual(fin.period('2026-11'), 'Nov 2026'); assert.strictEqual(fin.period('11/2026'), 'Nov 2026'); assert.strictEqual(fin.period('November 2026'), 'Nov 2026'); assert.strictEqual(fin.period('11/15/2026'), 'Nov 2026'); t('Pay periods become "Nov 2026"');
  assert.strictEqual(fin.maskStaff('Jane Q. Example', 'E-100234'), 'J. Q. E. (ID …0234)'); t('Staff can be reduced to initials and the last four of the ID');

  console.log('Plans against a store');
  const quiet = { log() {}, error() {} };
  const mock = createMock({ maxPageSize: 5000 }); const srv = await mock.listen(0);
  const store = createStore({ token: 'TEST', base: 'http://127.0.0.1:' + srv.address().port, folderId: '900', sheetIds: {}, pollMs: 60000, log: quiet });
  await store.init();
  const G = (id, o) => ({ id, data: Object.assign({ name: 'SAMPLE ' + id, amount: 100000, spentToDate: 0, startDate: '2026-01-01', endDate: '2026-12-31', totalStart: '2026-01-01', totalEnd: '2026-12-31' }, o) });
  await store.importMany('grants', [G('g1', { name: 'SAMPLE Test Award', awardRef: 'AG-27-001', programLead: 'Pat Lead' }), G('g2', { name: 'SAMPLE Other Award', awardRef: 'AG-27-002', programLead: 'Sam Other' }), G('g3', { name: 'SAMPLE Test Award Two', awardRef: 'AG-27-003', programLead: '' })], true);
  await store.importMany('budgetlines', [{ id: 'b1', data: { category: 'Personnel', grantId: 'g1', approved: 80000, current: 80000, expended: 0, encumbered: 0, inBase: true } }, { id: 'b2', data: { category: 'Supplies and materials', grantId: 'g1', approved: 5000, current: 5000, expended: 0, encumbered: 0, inBase: true } }], true);

  const base = (o) => Object.assign({ kind: 'ledger', text: '', mapping: null, grantId: '', mode: 'replace', createLines: true, maskStaff: true, fullPeriodHours: 0, pctIsFraction: false, asOf: '', fileName: 'x.csv' }, o);
  const LEDGER = 'Award,Account Description,Net Amount,Posting Date,Memo,Salary\r\nAG-27-001,Personnel,"$12,500.00",11/30/2026,Nov payroll,99999\r\nAG-27-001,Personnel,2500,12/01/2026,Dec,88888\r\nAG-27-001,Supplies,830.25,2026-11-18,Paper,\r\nAG-27-001,Travel,100,2026-11-19,Mileage,\r\nZZZ-NOPE,Personnel,5,2026-11-19,,\r\nAG-27-001,Supplies,abc,2026-11-19,,\r\n';
  let p = fin.plan(store, base({ text: LEDGER }), today, ADMIN);
  assert.ok(p.ok && !p.needsMapping); assert.strictEqual(p.mapping.grant, 'Award'); assert.strictEqual(p.mapping.category, 'Account Description'); assert.strictEqual(p.mapping.amount, 'Net Amount'); assert.strictEqual(p.mapping.date, 'Posting Date'); t('Columns are matched by name without any setup');
  assert.deepStrictEqual(p.ignored, ['Salary']); assert.ok(!Object.values(p.mapping).includes('Salary')); t('A Salary column is reported as not read, and never mapped');
  assert.strictEqual(p.summary.errors, 2); assert.ok(p.rows.some((r) => r.status === 'error' && /No award matches "ZZZ-NOPE"/.test(r.msg))); assert.ok(p.rows.some((r) => r.status === 'error' && /"abc" is not a number/.test(r.msg))); t('An unknown award and a bad amount are named, row by row');
  const per = p.rows.find((r) => r.what === 'Personnel'); assert.strictEqual(per.status, 'update'); assert.strictEqual(per.now, 15000); assert.match(per.msg, /2 rows added up/); const sup = p.rows.find((r) => r.what === 'Supplies and materials'); assert.strictEqual(sup.now, 830.25); t('Rows for one category are added up and matched to the budget line ("Supplies" finds "Supplies and materials")');
  const trav = p.rows.find((r) => r.what === 'Travel'); assert.strictEqual(trav.status, 'new'); assert.match(trav.msg, /\$0 approved/); t('A category with no budget line is added with $0 approved so the overspend shows');
  assert.strictEqual(p.summary.byGrant[0].spentNow, 15930.25); assert.strictEqual(p.summary.asOf, '2026-12-01'); t('Spent to date becomes the file total, as of the latest posting date');
  assert.ok(p.writes.find((w) => w.coll === 'grants' && w.data.financeAsOf === '2026-12-01')); assert.strictEqual(store.get('budgetlines', 'b1').expended, 0); t('Planning writes nothing');

  let r = await fin.apply(store, null, base({ text: LEDGER }), today, ADMIN); assert.strictEqual(r.status, 422); assert.ok(r.hasErrors); t('A file with problem rows is not imported unless the person chooses to skip them');
  r = await fin.apply(store, null, base({ text: LEDGER, skipErrors: true }), today, ADMIN); assert.ok(r.ok); assert.strictEqual(r.added, 1); assert.strictEqual(r.updated, 3);
  assert.strictEqual(store.get('budgetlines', 'b1').expended, 15000); assert.strictEqual(store.get('grants', 'g1').spentToDate, 15930.25); assert.strictEqual(store.get('grants', 'g1').financeAsOf, '2026-12-01');
  assert.ok(store.list('budgetlines').some((d) => d.data.category === 'Travel' && d.data.approved === 0 && d.data.expended === 100)); assert.strictEqual(store.list('financeimports').length, 1); t('Import writes the budget lines, a new line, spent to date and a history record');
  r = await fin.apply(store, null, base({ text: LEDGER, skipErrors: true }), today, ADMIN); assert.strictEqual(r.status, 409); assert.ok(r.duplicate); t('The same file cannot be imported twice by accident');
  r = await fin.apply(store, null, base({ text: LEDGER, skipErrors: true, allowDuplicate: true }), today, ADMIN); assert.strictEqual(r.status, 422); assert.match(r.error, /Nothing to change/); assert.strictEqual(store.get('budgetlines', 'b1').expended, 15000); t('Importing again on purpose changes nothing when the numbers already match (replace mode is repeatable)');
  p = fin.plan(store, base({ text: 'Award,Account,Amount\nAG-27-001,Personnel,1000\n', mode: 'add' }), today, ADMIN); assert.strictEqual(p.rows.find((x) => x.what === 'Personnel').now, 16000); assert.strictEqual(p.summary.byGrant[0].spentNow, 15930.25 + 1000); t('"Add" mode adds the file to what is already there');
  p = fin.plan(store, base({ text: 'Award,Account,Amount\nAG-27-001,Personnel,10\n' }), today, ADMIN); assert.ok(p.warnings.some((w) => /less than what the app already shows/.test(w))); t('A "replace" file far smaller than what is recorded gets a warning (probably one period)');
  p = fin.plan(store, base({ text: 'Account,Amount\nPersonnel,10\n', grantId: 'g1' }), today, ADMIN); assert.ok(!p.needsMapping); assert.strictEqual(p.rows[0].grant, 'SAMPLE Test Award'); t('"All rows are for one award" works without an award column');
  p = fin.plan(store, base({ text: 'Thing,Cost\nx,1\n' }), today, ADMIN); assert.ok(p.needsMapping); assert.ok(p.missing.length >= 2); t('A file the app cannot read is handed back for the person to map, not guessed at');
  p = fin.plan(store, base({ text: 'Thing,Cost\nPersonnel,5\n', grantId: 'g1', mapping: { category: 'Thing', amount: 'Cost' } }), today, ADMIN); assert.ok(!p.needsMapping); assert.strictEqual(p.rows[0].now, 5 + 0); t('Choosing the columns by hand works');
  p = fin.plan(store, base({ text: 'Account,Amount\nPersonnel,5\n', grantId: 'g1', mapping: { amount: 'Salary' } }), today, ADMIN); assert.ok(!Object.values(p.mapping).includes('Salary')); t('A pay column cannot be forced in by choosing it');
  p = fin.plan(store, base({ text: 'Award,Account,Amount\nSAMPLE Test Award,Personnel,5\n' }), today, ADMIN); assert.strictEqual(p.summary.errors, 0); assert.strictEqual(p.rows[0].grant, 'SAMPLE Test Award'); t('An exact award name wins even when a longer name contains it');
  p = fin.plan(store, base({ text: 'Award,Account,Amount\nTest Award,Personnel,5\n' }), today, ADMIN); assert.strictEqual(p.summary.errors, 1); assert.match(p.rows[0].msg, /more than one award/); t('A partial name that fits two awards is refused rather than guessed');

  console.log('Invoices, effort and drawdowns');
  const INV = 'Vendor,Invoice #,Amount,Invoice Date,Status,Award\nAcme Training,INV-1,"4,200.00",11/05/2026,Paid,AG-27-001\nAcme Training,INV-1,4200,11/05/2026,Paid,AG-27-001\nBeta LLC,B-7,900,13/45/2026,,AG-27-001\nGamma Co,G-1,50,2026-11-10,pending,AG-27-001\n';
  p = fin.plan(store, base({ kind: 'invoices', text: INV }), today, ADMIN);
  assert.strictEqual(p.summary.new, 2); assert.strictEqual(p.summary.skipped, 1); assert.strictEqual(p.summary.errors, 1); assert.match(p.rows.find((x) => x.status === 'error').msg, /invoice date/); t('Invoices: a repeated line in the file is skipped, a bad date is named');
  assert.strictEqual(p.writes.find((w) => w.data.party === 'Acme Training').data.status, 'Paid'); assert.strictEqual(p.writes.find((w) => w.data.party === 'Gamma Co').data.status, 'Received'); t('Invoice status words become the app\'s statuses');
  r = await fin.apply(store, null, base({ kind: 'invoices', text: INV, skipErrors: true }), today, ADMIN); assert.strictEqual(r.added, 2);
  p = fin.plan(store, base({ kind: 'invoices', text: INV.replace('Paid,AG', 'Paid ,AG') + 'Acme Training,INV-1,4200.00,2026-11-05,Paid,AG-27-001\n' }), today, ADMIN); assert.strictEqual(p.summary.new, 0); t('Invoices already in the app are not added again');

  const PAY = 'Employee Name,Employee ID,Position,Pay Period,Percent Effort,Award,Hourly Rate\nJane Q. Example,E-100234,Peer Specialist,2026-11,40%,AG-27-001,31.50\nJane Q. Example,E-100234,Peer Specialist,2026-11,10%,AG-27-001,31.50\nSam R. Sample,E-100877,Coordinator,2026-11,150,AG-27-001,40\nLee Hours,E-1,Analyst,2026-11,,AG-27-001,\n';
  p = fin.plan(store, base({ kind: 'payroll', text: PAY }), today, ADMIN);
  assert.deepStrictEqual(p.ignored, ['Hourly Rate']); const jane = p.rows.find((x) => /J\. Q\. E\./.test(x.what || '')); assert.ok(jane && jane.now === 50 && jane.status === 'new'); assert.ok(!JSON.stringify(p).includes('Jane Q. Example')); t('Effort: two rows for one person and period are added up, names are reduced to initials and an ID tail, the pay-rate column is skipped');
  assert.ok(p.rows.some((x) => x.status === 'error' && /outside 0 to 100/.test(x.msg))); assert.ok(p.rows.some((x) => x.status === 'error' && /No percent or hours/.test(x.msg))); t('Effort over 100% and a row with no effort are errors');
  p = fin.plan(store, base({ kind: 'payroll', maskStaff: false, text: PAY.split('\n').slice(0, 2).join('\n') }), today, ADMIN); assert.ok(p.writes.some((w) => w.data.staff === 'Jane Q. Example')); t('Names can be kept in full if the person unticks the box');
  const HRS = 'Employee,Pay Period,Hours on Grant,Total Hours,Award\nPat X,Nov 2026,40,160,AG-27-001\nQuinn Y,Nov 2026,20,,AG-27-001\n';
  p = fin.plan(store, base({ kind: 'payroll', text: HRS }), today, ADMIN); assert.strictEqual(p.writes.find((w) => /P\. X\./.test(w.data.staff)).data.pct, 25); assert.ok(p.rows.some((x) => x.status === 'error' && /need a total/.test(x.msg))); t('Hours become a percent of the total; hours with no total are refused');
  p = fin.plan(store, base({ kind: 'payroll', text: HRS, fullPeriodHours: 80 }), today, ADMIN); assert.strictEqual(p.writes.find((w) => /Q\. Y\./.test(w.data.staff)).data.pct, 25); t('"Hours in a full period" fills in a missing total');
  p = fin.plan(store, base({ kind: 'payroll', text: 'Employee,Pay Period,FTE,Award\nAB,2026-11,0.5,AG-27-001\n' }), today, ADMIN); assert.strictEqual(p.writes[0].data.pct, 50); t('An FTE column of 0.5 is read as 50%');
  await store.importMany('timeeffort', [{ id: 'te1', data: { staff: 'J. Q. E. (ID …0234)', grantId: 'g1', role: '', pct: 20, period: 'Nov 2026', due: '2026-12-10', status: 'Sent', certifiedAt: '' } }, { id: 'te2', data: { staff: 'S. R. S. (ID …0877)', grantId: 'g1', role: '', pct: 30, period: 'Nov 2026', due: '2026-12-10', status: 'Certified', certifiedAt: '2026-12-01' } }], true);
  p = fin.plan(store, base({ kind: 'payroll', text: 'Employee Name,Employee ID,Pay Period,Percent Effort,Award\nJane Q. Example,E-100234,2026-11,50,AG-27-001\nSam R. Sample,E-100877,2026-11,60,AG-27-001\n' }), today, ADMIN);
  assert.strictEqual(p.rows.find((x) => /J\. Q\./.test(x.what)).status, 'update'); assert.strictEqual(p.rows.find((x) => /S\. R\./.test(x.what)).status, 'skip'); assert.match(p.rows.find((x) => /S\. R\./.test(x.what)).msg, /certified/); t('An uncertified effort entry is updated; a certified one is never changed');

  const DD = 'Date,Amount,Method,Award\n11/15/2026,"25,000.00",Reimbursement,AG-27-001\n11/15/2026,25000,Reimbursement,AG-27-001\nnot a date,5,,AG-27-001\n';
  p = fin.plan(store, base({ kind: 'drawdowns', text: DD }), today, ADMIN); assert.strictEqual(p.summary.new, 1); assert.strictEqual(p.summary.skipped, 1); assert.strictEqual(p.summary.errors, 1); assert.strictEqual(p.writes[0].data.status, 'Paid'); t('Drawdowns: repeated line skipped, bad date named, status defaults to Paid');

  console.log('Who may import');
  p = fin.plan(store, base({ text: LEDGER }), today, VIEWER); assert.strictEqual(p.ok, false); assert.strictEqual(p.status, 403); t('A viewer cannot import');
  p = fin.plan(store, base({ text: 'Award,Account,Amount\nAG-27-001,Personnel,5\nAG-27-002,Personnel,5\nAG-27-003,Personnel,5\n' }), today, lead('Pat Lead'));
  assert.strictEqual(p.rows.filter((x) => x.status === 'error').length, 1); assert.match(p.rows.find((x) => x.status === 'error').msg, /not the program lead on "SAMPLE Other Award"/); assert.strictEqual(p.summary.byGrant.length, 2); t('A Program Lead can import for their own awards and for awards with no lead named, not for someone else\'s');
  p = fin.plan(store, base({ text: 'Award,Account,Amount\nAG-27-002,Personnel,5\n' }), today, { r: 'editor', u: 'CCH user', id: 'cch-user', pr: 'open', mode: 'open' }); assert.strictEqual(p.summary.errors, 0); t('With sign-in off, everyone can import (as everything else does)');

  console.log('Do the numbers agree?');
  await store.importMany('grants', [G('g4', { name: 'SAMPLE Over', amount: 10000, spentToDate: 12000, startDate: '2026-01-01', endDate: '2027-12-31', totalStart: '2026-01-01', totalEnd: '2027-12-31', financeAsOf: '2026-09-01' })], true);
  await store.importMany('drawdowns', [{ id: 'd9', data: { date: '2026-12-01', grantId: 'g4', amount: 20000, method: 'x', status: 'Paid', note: '' } }], true);
  const rec = fin.reconcile(store, today); const over = rec.find((a) => a.grantId === 'g4');
  assert.ok(over.flags.some((f) => f.sev === 3 && /more than the award/.test(f.text))); assert.ok(over.flags.some((f) => /Cash drawn/.test(f.text))); assert.ok(over.flags.some((f) => /more than 35 days old/.test(f.text))); t('Overspending, cash drawn ahead of spending and stale numbers are all flagged');
  const g1 = rec.find((a) => a.grantId === 'g1'); assert.ok(g1.flags.some((f) => /"Travel"/.test(f.text))); t('A category over its approved amount names the category and the rebudget limit');
  const tpl = ['ledger', 'invoices', 'payroll', 'drawdowns'];
  await store.importMany('grants', [G('g5', { name: 'SAMPLE Award Name' })], true);
  for (const k of tpl) { const text = fin.template(k); const q = fin.plan(store, base({ kind: k, text, maskStaff: false }), today, ADMIN); assert.ok(q.ok && !q.needsMapping, k + ' template maps'); assert.strictEqual(q.summary.errors, 0, k + ' template has no errors: ' + JSON.stringify(q.rows.filter((x) => x.status === 'error'))); assert.ok(q.writes.length, k); }
  t('Each blank template can be read straight back in without any setup (round trip)');

  console.log('Over HTTP');
  const events = []; const fakeAudit = { add: (e) => events.push(e), flush: async () => {}, changes: () => [], get pending() { return 0; }, enabled: true };
  let who = lead('Pat Lead');
  const app = createApp(store, { identify: () => (who ? { role: who.r, name: who.u, uid: who.id, pr: who.pr, mode: who.mode } : null), audit: fakeAudit }); const server = app.listen(0); const B = 'http://127.0.0.1:' + server.address().port;
  const J = { 'Content-Type': 'application/json', 'X-Requested-With': 'cch' };
  const post = (path, body) => fetch(B + '/api' + path, { method: 'POST', headers: J, body: JSON.stringify(body) });
  let res = await post('/finance/preview', { kind: 'ledger', text: 'Account,Amount\nPersonnel,5\n', grantId: 'g1' }); assert.strictEqual(res.status, 200); let j = await res.json(); assert.ok(j.rows.length === 1 && !j.writes); t('Preview over HTTP returns the plan without the internal write list');
  res = await fetch(B + '/api/finance/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); assert.strictEqual(res.status, 400); t('A request without the app header is refused');
  res = await post('/finance/preview', { kind: 'ledger', text: 'only a header' }); assert.strictEqual(res.status, 400); assert.match((await res.json()).error, /header row/); t('A broken file comes back as a plain sentence, not a crash');
  res = await post('/finance/import', { kind: 'ledger', text: 'Account,Amount\nPersonnel,500\n', grantId: 'g1', fileName: 'oracle.csv' }); j = await res.json(); assert.strictEqual(res.status, 200); assert.strictEqual(j.updated >= 2, true);
  assert.ok(events.some((e) => e.action === 'Data Imported' && /oracle\.csv/.test(e.newValue) && e.user === 'pat.lead@example.org')); t('Import over HTTP is recorded in the audit log with the file name and the person');
  assert.strictEqual((await (await fetch(B + '/api/finance/kinds')).json()).kinds.length, 4); assert.strictEqual((await fetch(B + '/api/finance/template/ledger')).headers.get('content-type').startsWith('text/csv'), true); assert.strictEqual((await fetch(B + '/api/finance/template/nope')).status, 404); t('Kinds and blank templates are served');
  res = await fetch(B + '/api/c/financeimports', { method: 'POST', headers: J, body: JSON.stringify({ data: { fileName: 'fake' } }) }); assert.strictEqual(res.status, 403); t('The import history cannot be forged through the generic record API');
  who = lead('Sam Other'); const rr = await (await fetch(B + '/api/finance/reconcile')).json(); assert.ok(rr.awards.every((a) => !a.lead || a.lead === 'Sam Other')); t('A Program Lead sees the agreement check for their own awards only');
  server.close(); srv.close(); store.close();
  console.log('\nAll ' + ok + ' finance checks passed.');
})().catch((e) => { console.error('\nFAILED:', e); process.exit(1); });
