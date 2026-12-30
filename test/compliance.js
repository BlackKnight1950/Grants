'use strict';
/**
 * Tests for the federal / State / County compliance rules.
 *   node test/compliance.js      (also run by npm test)
 */
const assert = require('assert');
const C = require('../app/compliance-rules');
let ok = 0; const t = (m) => { ok++; console.log('  ✓ ' + m); };
const today = '2026-12-24';
const sor = { id: 'g-sor', name: 'SOR Hospital Warm Handoff (IDHS)', fundSource: 'State pass-through', federalFlow: 'Federal money passed through the State', amount: 1200000, personnelBudget: 600000, agreementEffective: '2025-10-01', endDate: '2027-09-29', startDate: '2025-10-01' };
const rem = { id: 'g-fy27', name: 'FY27 County Opioid Remediation Funds', fundSource: 'County Opioid Fund', federalFlow: 'No federal money', agreementEffective: '2026-12-01', endDate: '2027-11-30', startDate: '2026-12-01' };

console.log('Which rules apply');
let d = C.detect(sor); assert.ok(d.federal && d.state && !d.direct && d.passThrough && !d.county); assert.strictEqual(d.program, 'sor'); t('SOR is federal money passed through the State: federal and GATA rules, not County');
d = C.detect(rem); assert.ok(d.county && !d.federal && !d.state); assert.strictEqual(d.program, 'remediation'); t('County Opioid Remediation money is County only');
d = C.detect({ fundSource: 'State pass-through' }); assert.ok(d.federal && d.state && d.confirm.length); t('State pass-through with no answer is treated as federal too, and the app asks');
d = C.detect({ fundSource: 'Federal' }); assert.ok(d.direct && d.federal && !d.state); t('A direct federal award is flagged direct');
d = C.detect({}); assert.ok(!d.known && d.confirm.length); t('No fund source means the app asks for it instead of guessing');
assert.strictEqual(C.deMinimisLimit({ agreementEffective: '2024-09-30' }), 10); assert.strictEqual(C.deMinimisLimit({ agreementEffective: '2024-10-01' }), 15); assert.strictEqual(C.equipmentThreshold({ agreementEffective: '2023-01-01' }), 5000); assert.strictEqual(C.equipmentThreshold({ agreementEffective: '2025-01-01' }), 10000);
t('De minimis is 15% and equipment $10,000 for awards from Oct 1, 2024; 10% and $5,000 before');

console.log('Obligations for an award');
const ev = (g, o) => C.evaluate(Object.assign({ today, g, org: {}, subs: [], reports: [], timeeffort: [], obligations: [] }, o || {}));
let r = ev(sor); const ids = r.items.map((x) => x.id);
['org-sam', 'org-gata', 'org-icq', 'org-icr', 'a-terms', 'a-fedfacts', 'a-reports', 'a-effort', 'a-closeout', 'a-gpra'].forEach((i) => assert.ok(ids.some((x) => x === i), i));
t('SOR gets the CCH standing items, award facts, reports, time and effort, closeout and SOR client-data checks');
r = ev(rem); assert.ok(!r.items.some((x) => /^org-/.test(x.id)) && !r.items.some((x) => x.id === 'a-fedfacts') && r.items.some((x) => x.id === 'a-uses')); t('County-only money gets no federal or State items, but must tie spending to approved opioid uses');
assert.ok(r.items.some((x) => x.id === 'a-budget')); t('Every award gets a quarterly spending-versus-budget check');

console.log('Status logic');
let o = ev(sor, { org: { samExpires: '2026-12-01', uei: 'ABC' } }).items; assert.strictEqual(o.find((x) => x.id === 'org-sam').status, 'overdue'); assert.strictEqual(o.find((x) => x.id === 'org-uei').status, 'ok');
o = ev(sor, { org: { samExpires: '2027-01-20' } }).items; assert.strictEqual(o.find((x) => x.id === 'org-sam').status, 'due'); o = ev(sor, { org: { samExpires: '2027-09-01' } }).items; assert.strictEqual(o.find((x) => x.id === 'org-sam').status, 'later'); t('SAM.gov registration: late when expired, due within 60 days, otherwise later');
o = ev(sor, { org: { icqDate: '2025-11-01' } }).items; assert.strictEqual(o.find((x) => x.id === 'org-icq').status, 'overdue'); t('An ICQ older than a year is late');
o = ev(sor, { reports: [{ id: 'r1', grantId: 'g-sor', name: 'Biannual progress', due: '2026-12-15', status: 'Not started' }, { id: 'r2', grantId: 'g-sor', name: 'Done one', due: '2026-10-15', status: 'Submitted' }] }).items;
assert.strictEqual(o.find((x) => x.id === 'a-rep-r1').status, 'overdue'); assert.ok(!o.some((x) => x.id === 'a-rep-r2')); assert.strictEqual(o.find((x) => x.id === 'a-reports').status, 'ok'); t('An unsent report past its date is late; a sent one drops off; having reports on the calendar clears the "add reports" item');
o = ev(sor, { obligations: [{ key: 'a-gpra', period: '2026-12', doneAt: '2026-12-20', by: 'Pat' }] }).items; assert.strictEqual(o.find((x) => x.id === 'a-gpra' && x.period === '2026-12').status, 'ok'); assert.notStrictEqual(o.find((x) => x.id === 'a-gpra' && x.period === '2026-11').status, 'ok'); t('A recorded completion closes that month only');
o = ev(sor, { obligations: [{ key: 'a-gpra', period: '2026-11', na: true, note: 'no clients yet' }] }).items; assert.strictEqual(o.find((x) => x.id === 'a-gpra' && x.period === '2026-11').status, 'na'); t('"Does not apply" is recorded with a reason');
o = ev(Object.assign({}, sor, { indirectRate: 18 })).items; assert.strictEqual(o.find((x) => x.id === 'a-indirect').status, 'overdue'); o = ev(Object.assign({}, sor, { indirectRate: 18, indirectApproved: true })).items; assert.strictEqual(o.find((x) => x.id === 'a-indirect').status, 'ok'); o = ev(Object.assign({}, sor, { indirectRate: 12, agreementEffective: '2023-10-01' })).items; assert.strictEqual(o.find((x) => x.id === 'a-indirect').status, 'overdue');
t('Indirect above the de minimis limit is late unless approved; older agreements are held to 10%');
o = ev(Object.assign({}, sor, { endDate: '2026-12-31' })).items; assert.strictEqual(o.find((x) => x.id === 'a-closeout').due, '2027-04-30'); assert.ok(['due', 'later'].includes(o.find((x) => x.id === 'a-closeout').status)); o = ev(sor).items; assert.strictEqual(o.find((x) => x.id === 'a-closeout').status, 'later'); t('Closeout is 120 days after the end date and stays quiet until the end is near');
o = ev(sor, { timeeffort: [{ grantId: 'g-sor', staff: 'A', due: '2026-10-31', status: 'Open' }] }).items; assert.strictEqual(o.find((x) => x.id === 'a-effort').status, 'overdue'); t('A past-due time-and-effort certification is late');

console.log('Subrecipients');
const sub = { id: 's1', grantId: 'g-sor', name: 'Recovery House', amount: 80000, start: '2026-10-01', agreementStatus: 'Executed', risk: 'Medium', riskDate: '2026-09-15', lastMonitored: '2026-08-01' };
o = ev(sor, { subs: [sub] }).items; assert.strictEqual(o.find((x) => x.id === 's-sam:s1').status, 'overdue'); assert.strictEqual(o.find((x) => x.id === 's-risk:s1').status, 'ok'); assert.strictEqual(o.find((x) => x.id === 's-mon:s1').due, '2026-10-01'); assert.strictEqual(o.find((x) => x.id === 's-mon:s1').status, 'overdue'); assert.strictEqual(o.find((x) => x.id === 's-audit:s1').status, 'open');
t('A subaward that has started without an exclusion check is late; risk is read from the register; Medium risk is monitored every 2 months');
assert.ok(!o.some((x) => x.id === 's-ffata:s1')); o = ev(Object.assign({}, sor, { fundSource: 'Federal', federalFlow: 'Federal money, paid to CCH directly' }), { subs: [sub] }).items; assert.ok(o.some((x) => x.id === 's-ffata:s1')); t('FFATA subaward reporting applies only when CCH holds the federal award directly and the subaward is $30,000 or more');
o = ev(sor, { subs: [Object.assign({}, sub, { samCheck: '2026-09-20', auditStatus: 'Not required (under $1M federal)' })] }).items; assert.strictEqual(o.find((x) => x.id === 's-sam:s1').status, 'ok'); assert.strictEqual(o.find((x) => x.id === 's-audit:s1').status, 'ok'); t('Recorded checks turn to done');
o = ev(rem, { subs: [sub] }).items; assert.ok(!o.some((x) => /^s-/.test(x.id))); t('County-only awards leave subrecipient oversight to the County policy tabs');

console.log('Reports and cost helper');
let sg = C.suggestedReports(sor).map((x) => x.name); assert.ok(sg.some((n) => /biannual/i.test(n)) && sg.some((n) => /SF-425/.test(n)) && sg.some((n) => /Final/.test(n))); t('SOR suggests the biannual progress report, annual SF-425 and the final report');
sg = C.suggestedReports(rem).map((x) => x.name); assert.ok(!sg.some((n) => /SF-425/.test(n))); t('County opioid money is not told to file federal reports');
assert.ok(C.COSTS.find((c) => /Alcohol/.test(c.k)).v === 'no' && C.COSTS.find((c) => /Equipment at or above/.test(c.k)).v === 'ask' && C.COSTS.every((c) => c.c && c.t)); t('Cost helper: alcohol is not allowable, large equipment needs approval, every row cites its source');
assert.ok(C.OFFICES.some((x) => /Legal/.test(x.office)) && C.OFFICES.every((x) => x.for)); t('Who-to-ask directory lists each office and what it handles');
console.log('\nAll ' + ok + ' compliance checks passed.');
