'use strict';
/**
 * Tests for the County Financial Management & Monitoring Policy rules and the server guards that enforce them.
 *   node test/policy.js      (also run by npm test)
 */
const assert = require('assert');
const P = require('../app/policy-rules');
const auth = require('../lib/auth');
const { createMock } = require('./mock-smartsheet');
const { createApp, createStore } = require('../server');

let ok = 0; const t = (m) => { ok++; console.log('  ✓ ' + m); };
const settings = {};

function rules() {
  console.log('Policy rules');
  assert.strictEqual(P.fiscalYear('2026-12-01'), 2027); assert.strictEqual(P.fiscalYear('2027-11-30'), 2027); assert.strictEqual(P.fiscalYear('2026-11-30'), 2026);
  assert.deepStrictEqual(P.quarterStarts(2027), ['2026-12-01', '2027-03-01', '2027-06-01', '2027-09-01']);
  const w = P.advanceWindows(2027); assert.deepStrictEqual([w[0].start, w[0].end, w[3].start, w[3].end], ['2026-12-01', '2026-12-14', '2027-09-01', '2027-09-14']); t('Fiscal year runs Dec 1 to Nov 30; advance windows are the first 14 days of each quarter');
  assert.strictEqual(P.windowStatus('2027-03-14').inWindow, true); assert.strictEqual(P.windowStatus('2027-03-15').inWindow, false); assert.strictEqual(P.windowStatus('2027-03-15').next.start, '2027-06-01'); t('A date on day 14 is inside the window; day 15 is not');
  const d = P.fyDates(2027); assert.deepStrictEqual([d.processedBy, d.comptrollerBy, d.repayLatest, d.equityReconStart], ['2027-12-14', '2027-12-30', '2028-01-30', '2027-09-01']); t('Dec 14 / Dec 30 / Jan 30 year-end dates and the equity reconciliation start are computed');

  const cov = (o) => P.coverage(o, settings).status;
  assert.strictEqual(cov({ fundSource: 'County General Fund', agreementEffective: '2026-12-01', agreementType: 'New agreement' }), 'covered');
  assert.strictEqual(cov({ fundSource: 'County Opioid Fund', agreementEffective: '2026-06-01', agreementType: 'New agreement' }), 'not');
  assert.strictEqual(cov({ fundSource: 'County Opioid Fund', agreementEffective: '2026-06-01', agreementType: 'Renewal / extension' }), 'covered');
  assert.strictEqual(cov({ fundSource: 'Federal', agreementEffective: '2027-01-01' }), 'not'); assert.strictEqual(cov({ fundSource: 'State pass-through' }), 'not');
  assert.strictEqual(cov({ fundSource: 'Mixed (County plus federal or state)', agreementEffective: '2027-01-01' }), 'confirm'); assert.strictEqual(cov({}), 'confirm'); assert.strictEqual(cov({ fundSource: 'County General Fund' }), 'confirm');
  assert.strictEqual(cov({ fundSource: 'Federal', policyApplies: 'Yes' }), 'covered'); assert.strictEqual(cov({ fundSource: 'County General Fund', agreementEffective: '2027-01-01', policyApplies: 'No' }), 'not'); t('Coverage: County-only on or after Dec 1 2026, renewals covered, federal and state out, mixed and blank need DBMS, DBMS override wins');

  assert.strictEqual(P.pkgDueDate('2026-12'), '2027-01-31'); assert.strictEqual(P.pkgDueDate('2027-01'), '2027-02-28'); assert.strictEqual(P.pkgDueDate('2027-12'), '2028-01-31'); t('Package due date is the last day of the following month');
  const g = { id: 'g', fundSource: 'County General Fund', agreementEffective: '2026-12-01', agreementType: 'New agreement', endDate: '2027-11-30' };
  assert.deepStrictEqual(P.packagePeriods(g, '2027-02-10', settings), ['2026-12', '2027-01', '2027-02']); t('Packages are expected for each month from coverage start to today');

  const base = { id: 'p', grantId: 'g', period: '2026-12', status: 'Submitted', preparedBy: 'Pat', submittedAt: '2027-01-10', cfoCertified: true, chk: { summary: 1, itemized: 1, payroll: 1, indirect: 1, mapping: 1, proof: 1, invoices: 1 } };
  const c0 = { today: '2027-01-20', settings };
  assert.strictEqual(P.packageState(base, c0).late, false); assert.strictEqual(P.packageState(base, { today: '2027-01-26', settings }).late, true); assert.strictEqual(P.packageState(base, { today: '2027-01-25', settings }).late, false); t('Program Lead review is late the day after 15 days from submission');
  const rev = Object.assign({}, base, { status: 'Reviewed', programReviewer: 'Riley', programReviewedAt: '2027-01-12' });
  assert.strictEqual(P.packageState(rev, { today: '2027-01-26', settings }).late, true); assert.strictEqual(P.packageState(rev, { today: '2027-01-26', settings: { policy: { clockReading: 'sequential' } } }).late, false); t('Strict and sequential readings of the two 15-day clocks differ as designed');
  const ret = { id: 'r', grantId: 'g', period: '2026-12', status: 'Returned', returnedBy: 'Fiscal Lead', returnedAt: '2027-01-20' };
  assert.strictEqual(P.packageState(ret, { today: '2027-01-27', settings }).late, false); assert.strictEqual(P.packageState(ret, { today: '2027-01-28', settings }).late, true);
  assert.strictEqual(P.packageState(Object.assign({}, ret, { returnedBy: 'Program Lead' }), { today: '2027-02-04', settings }).late, false); t('Resubmission: 7 days after a Fiscal Lead return, 15 days after a Program Lead return');
  const late = { id: 'n', grantId: 'g', period: '2026-12', status: 'Not submitted' };
  assert.strictEqual(P.packageState(late, { today: '2027-01-31', settings }).late, false); assert.strictEqual(P.packageState(late, { today: '2027-02-01', settings }).late, true); assert.strictEqual(P.packageState(late, { today: '2026-12-20', settings }).stage, 'Month still open'); t('An unsubmitted package is late after the last day of the next month');

  assert.ok(P.sodConflicts({ preparedBy: 'Pat', programReviewer: 'pat' }).length === 1); assert.ok(P.sodConflicts({ preparedBy: 'Pat', programReviewer: 'Riley', fiscalApprover: 'Sam' }).length === 0); t('Preparer, reviewer and approver must be different people (case-insensitive)');
  const dec = Object.assign({}, rev, { fiscalApprover: 'Sam' }); assert.strictEqual(P.canApprovePackage(dec, [dec], settings).ok, true);
  const jan = Object.assign({}, dec, { id: 'j', period: '2027-01' }); const r = P.canApprovePackage(jan, [dec, jan], settings); assert.strictEqual(r.ok, false); assert.ok(/not approved yet/.test(r.reasons.join(' ')));
  assert.strictEqual(P.canApprovePackage(Object.assign({}, dec, { cfoCertified: false }), [dec], settings).ok, false); assert.strictEqual(P.canApprovePackage(Object.assign({}, dec, { chk: {} }), [dec], settings).ok, false); t('Approval needs the earlier month approved, the CFO certification and the full package contents');

  const el = { grantId: 'g', fy: 2027, method: 'Equity/capacity advance', eligibleBase: 400000, status: 'Approved' }; const cx = (advs, a) => ({ today: '2026-12-10', settings, elig: [el], advs: advs || [], grantDelinquency: { delinquent: false, reasons: [] } });
  const eq = { id: 'a1', grantId: 'g', fy: 2027, method: 'Equity/capacity advance', amount: 100000, requestedAt: '2026-12-02' };
  assert.strictEqual(P.advanceCheck(eq, cx()).blocks.length, 0); assert.ok(P.advanceCheck(Object.assign({}, eq, { amount: 100001 }), cx()).blocks.some((b) => /limit is 25%/.test(b)));
  assert.ok(P.advanceCheck(Object.assign({}, eq, { id: 'a2' }), cx([eq])).blocks.some((b) => /already requested/.test(b))); t('Equity advance: 25% of first-year eligible costs, one per fiscal year');
  const pb = { id: 'b1', grantId: 'g', fy: 2027, method: 'Program-based advance', amount: 90000, plannedIssue: '2026-12-10' }; const elp = Object.assign({}, el, { method: 'Program-based advance', eligibleBase: 400000 }); const cp = (advs, s) => ({ today: '2026-12-10', settings: s || settings, elig: [elp], advs: advs || [], grantDelinquency: { delinquent: false, reasons: [] } });
  assert.strictEqual(P.advanceCheck(pb, cp()).blocks.length, 0); assert.ok(P.advanceCheck(Object.assign({}, pb, { plannedIssue: '2026-12-20' }), cp()).blocks.some((b) => /outside the quarterly window/.test(b))); t('Program-based advance only inside the first 14 days of a fiscal quarter');
  const open1 = { id: 'b0', grantId: 'g', fy: 2027, method: 'Program-based advance', amount: 60000, issuedAt: '2026-12-02', dbmsDecision: 'Approved' };
  assert.ok(P.advanceCheck(Object.assign({}, pb, { amount: 50000 }), cp([open1])).blocks.some((b) => /unreconciled/.test(b))); assert.strictEqual(P.advanceCheck(Object.assign({}, pb, { amount: 50000 }), cp([open1], { policy: { capReading: 'perAdvance' } })).blocks.length, 0); t('The 25% limit counts the unreconciled balance by default and per advance when DBMS says so');
  assert.ok(P.advanceCheck(eq, Object.assign(cx(), { elig: [] })).blocks.some((b) => /eligibility is not approved/i.test(b))); assert.ok(P.advanceCheck(eq, Object.assign(cx(), { grantDelinquency: { delinquent: true, reasons: ['late'] } })).blocks.some((b) => /delinquent/.test(b))); t('No advance without approved eligibility, and none while delinquent');
  assert.ok(P.advanceCheck(Object.assign({}, eq, { programLeadBy: 'Pat', fiscalLeadBy: 'pat' }), cx()).blocks.some((b) => /different people/.test(b))); t('Program Lead and Fiscal Lead reviews must be by different people');

  const ctxD = { today: '2028-01-05', settings, advs: [Object.assign({}, open1, { liquidated: 10000 })], pkgs: [], recoup: [], insurance: [] };
  assert.strictEqual(P.delinquency('g', ctxD).delinquent, true); assert.strictEqual(P.delinquency('g', Object.assign({}, ctxD, { today: '2027-06-01' })).delinquent, false); t('An advance not reconciled by 14 days after year end makes the grantee delinquent');
  assert.strictEqual(P.recoupState({ determinedAt: '2027-12-30', amount: 1000, type: 'Unreconciled advance', fy: 2027, initiatedAt: '2028-01-15' }, { today: '2028-01-20', settings }).repayDue, '2028-01-30'); assert.strictEqual(P.recoupState({ determinedAt: '2027-12-30', amount: 1000, type: 'Disallowed cost or overpayment', initiatedAt: '2028-01-15' }, { today: '2028-01-20', settings }).repayDue, '2028-02-14'); t('Repayment is 30 days after the request, and no later than Jan 30 for unreconciled advances');

  assert.strictEqual(P.subFreq({ risk: 'High' }), 1); assert.strictEqual(P.subFreq({ risk: 'Medium' }), 2); assert.strictEqual(P.subFreq({ risk: 'Low' }), 3); assert.strictEqual(P.subFreq({}), 3); assert.strictEqual(P.subFreq({ risk: 'Low', monitorFreq: 1 }), 1); assert.strictEqual(P.subFreq({ risk: 'Low', monitorFreq: 6 }), 3); assert.strictEqual(P.subFreq({ risk: 'High', monitorFreq: 6 }), 1); t('Monitoring: high monthly, medium every other month, low quarterly; a grantee interval can only be stricter');
  const mon = P.awardMonitoring({ id: 'g', finalRisk: 'High', agreementEffective: '2026-12-01' }, [{ grantId: 'g', date: '2027-01-05' }], '2027-02-10'); assert.strictEqual(mon.next, '2027-02-05'); assert.strictEqual(mon.overdue, true); t('An award-level meeting is overdue once the risk-based interval passes');
  assert.strictEqual(P.canDeleteRecord('2027-01-05', '2029-12-31'), false); assert.strictEqual(P.canDeleteRecord('2027-01-05', '2030-01-05'), true); t('Monitoring notes are kept at least 3 years');

  // MTDC: first $50,000 of each subaward, cumulative
  const calc = [{ id: 'c1', period: '2027-01', personnel: 20000, fringe: 5000, supplies: 1000, travel: 500, training: 500, contracts: 3000, rent: 4000, equipment: 9000, subawards: { s1: 40000 }, claimed: 10000 }, { id: 'c2', period: '2027-02', personnel: 20000, subawards: { s1: 30000 }, claimed: 3000 }];
  const sr = P.mtdcSeries(calc, 15, settings);
  assert.strictEqual(sr[0].base, 20000 + 5000 + 1000 + 500 + 500 + 3000 + 40000); assert.strictEqual(sr[0].excluded, 13000); assert.strictEqual(sr[0].subExcluded, 0);
  assert.strictEqual(sr[1].subIncluded, 10000); assert.strictEqual(sr[1].subExcluded, 20000); assert.strictEqual(sr[1].base, 30000);
  assert.strictEqual(sr[1].max, 4500); assert.strictEqual(sr[1].over, 0); assert.ok(sr[0].over > 0 === (10000 > sr[0].max)); t('MTDC: leaves out equipment and rent; counts the first $50,000 of each subaward across months');
  const oc = P.mtdcSeries([{ id: 'x', period: '2027-01', personnel: 10000, claimed: 2000 }], 15, settings)[0]; assert.strictEqual(oc.max, 1500); assert.strictEqual(oc.over, 500); assert.ok(oc.flags.some((f) => /over 15%/.test(f))); assert.ok(P.mtdcSeries([{ id: 'y', period: '2027-01', personnel: 10000, claimed: 1000 }], 20, settings)[0].flags.some((f) => /above the 15%/.test(f))); t('Over-claims and rates above 15% are flagged');
  const cc = P.mtdcSeries([{ id: 'u', period: '2027-01', personnel: 10000, claimed: 500 }, { id: 'v', period: '2027-02', personnel: 10000, claimed: 2500 }], 15, settings)[1]; assert.ok(cc.flags.some((f) => /catch-up/.test(f))); t('Catching up on unclaimed indirect percentage points is flagged');

  const co = P.closeoutDates('2027-11-30', settings); assert.deepStrictEqual([co.notice, co.reports, co.complete], ['2027-10-16', '2027-12-30', '2028-01-29']); assert.strictEqual(co.liquidate, '2027-12-14'); assert.strictEqual(co.liquidateRule, '14 days after the fiscal year ends');
  // ---- County templates v1.0 (11/20/26) ----
  { const { COLLECTIONS: CO } = require('../lib/schema'); const bad = []; Object.entries(CO).forEach(([k, v]) => { const seen = new Set(); v.fields.forEach((f) => { if (f.title.length > 50) bad.push(k + ': ' + f.title); const lc = f.title.toLowerCase().trim(); if (seen.has(lc)) bad.push(k + ' duplicate: ' + f.title); seen.add(lc); }); });
    assert.deepStrictEqual(bad, []); t('Every Smartsheet column title is 50 characters or fewer and unique within its sheet'); }
  { const ks = P.CLOSEOUT_STEPS.map((x) => x[0]); assert.ok(['payreq', 'proofpay', 'ebs', 'reconcile', 'recoup', 'je', 'metrics', 'agreement', 'riskdocs', 'monitordocs', 'noticepdf', 'extforms', 'finalnotice'].every((x) => ks.includes(x))); assert.strictEqual(new Set(ks).size, ks.length);
    const cd = P.closeoutDates('2027-11-30', settings); assert.strictEqual(cd.retainProofUntil, '2032-11-30'); assert.strictEqual(cd.retainUntil, '2030-11-30'); t('Closeout: the County checklist steps are present, proof of payment is kept 5 years and other records 3'); }
  assert.deepStrictEqual([P.riskFromScore(35), P.riskFromScore(24), P.riskFromScore(23), P.riskFromScore(12), P.riskFromScore(11), P.riskFromScore(0), P.riskFromScore(''), P.riskFromScore(-3)], ['Low', 'Low', 'Medium', 'Medium', 'High', 'High', '', '']); t('Self-assessment score maps to Low 24-35, Medium 12-23, High 0-11');
  assert.strictEqual(P.REVIEW_ITEMS.length, 17); assert.strictEqual(P.reviewDone({ rev: { acc1: 'yes', acc2: 'na', acc3: 'no' } }), 2); assert.strictEqual(P.reviewOpen({ rev: { acc1: 'yes', acc3: 'no' } }).length, 1); t('Expense review checklist has the County\'s 17 items; No answers are listed as open');
  { const lg = { id: 'g', totalEnd: '2027-11-30' }; const c9 = Object.assign(cx(), { grants: [lg] });
    assert.ok(P.advanceCheck(Object.assign({}, eq, { requestedAt: '2027-03-01', plannedIssue: '2027-03-05' }), c9).blocks.some((b) => /formal DBMS approval/.test(b)));
    assert.ok(!P.advanceCheck(Object.assign({}, eq, { requestedAt: '2027-03-01', lateApproval: 'J. Smith, DBMS, 2/20' }), c9).blocks.some((b) => /formal DBMS approval/.test(b)));
    assert.ok(!P.advanceCheck(eq, c9).blocks.some((b) => /formal DBMS approval/.test(b))); t('Advance requested in the last 9 months of the agreement needs formal DBMS approval'); }
  { const fl = (r) => P.insuranceState(r, { today: '2027-02-01' }).flags.join(' | ');
    assert.ok(/Bureau of Finance/.test(fl({ party: 'A', status: 'Waiver requested', expires: '2028-01-01' })));
    assert.ok(/Risk Management/.test(fl({ party: 'A', status: 'Waiver requested' })) && /Department Legal/.test(fl({ party: 'A', status: 'Waiver requested' })));
    assert.ok(/OCFO approval/.test(fl({ party: 'A', status: 'Fiscal agent provides coverage', fiscalAgent: 'X' })) && /not documented/.test(fl({ party: 'A', status: 'Fiscal agent provides coverage', fiscalAgent: 'X' })));
    assert.ok(/waiver was denied/.test(fl({ party: 'A', waiverDecision: 'Denied' }))); t('Insurance waiver: BOF decides, consultations and fiscal agent steps are tracked'); }
  const co2 = P.closeoutDates('2027-05-31', settings); assert.strictEqual(co2.liquidate, '2027-07-30'); assert.strictEqual(co2.liquidateRule, '60 days after the period ends'); t('Closeout: liquidate within 60 days or 14 days after fiscal year end, whichever comes first');
  assert.strictEqual(P.coverSheetName('Youth Wellness', 'Acme'), 'Youth Wellness_Acme_Closeout Cover Sheet'); t('Cover sheet file name follows PROGRAM NAME_GRANTEE NAME_Closeout Cover Sheet');
  const rec = { steps: {} }; P.CLOSEOUT_STEPS.forEach(([k]) => { rec.steps[k] = { done: true, by: 'X' + k }; }); assert.strictEqual(P.canApproveCloseout(rec).ok, true); rec.steps.fin = { done: false }; assert.strictEqual(P.canApproveCloseout(rec).ok, false); rec.steps.fin = { done: true, by: 'Boss' }; rec.steps.approve = { done: true, by: 'boss' }; assert.strictEqual(P.canApproveCloseout(rec).ok, false); t('Closeout approval needs every review done and an approver who did not prepare them');

  assert.strictEqual(P.insuranceState({ party: 'A', executedAt: '2027-01-10', certReceivedAt: '2027-01-15', expires: '2028-01-01' }, { today: '2027-02-01' }).severity, 2); assert.strictEqual(P.insuranceState({ party: 'A', executedAt: '2027-01-10', certReceivedAt: '2027-01-05', expires: '2028-01-01' }, { today: '2027-02-01' }).severity, 0); assert.strictEqual(P.insuranceState({ party: 'A', certReceivedAt: '2027-01-05', expires: '2027-01-31' }, { today: '2027-02-01' }).lapsed, true); t('Insurance: evidence must precede execution; an expired policy is a lapse that must be reported');
  assert.strictEqual(P.gataOf('Personnel'), 'Personnel (Salary and Wages)'); assert.strictEqual(P.GATA.length, 16); assert.ok(!P.GATA.includes('Direct Costs')); assert.strictEqual(P.gataOf('Other direct'), 'Miscellaneous Costs'); assert.strictEqual(P.gataOf('Direct Costs'), 'Miscellaneous Costs'); assert.strictEqual(P.GATA[15], 'Indirect Costs'); assert.ok(P.isIndirectCat('Indirect Costs')); t('16 budget categories, as on the County budget form and expense report, and the old nine map onto them');
  assert.strictEqual(P.can('Program Lead', 'package.approve'), false); assert.strictEqual(P.can('Fiscal Lead', 'package.approve'), true); assert.strictEqual(P.can('Grants Admin', 'package.approve'), true); assert.strictEqual(P.can('open', 'package.approve'), true); t('Role permissions');
}

const J = { 'Content-Type': 'application/json', 'X-Requested-With': 'cch' };
async function server() {
  const mock = createMock({ maxPageSize: 500 }); const srv = await mock.listen(0);
  const store = createStore({ token: 'TEST', base: 'http://127.0.0.1:' + srv.address().port, folderId: '900', sheetIds: {}, pollMs: 60000, log: { log() {}, error() {} } });
  await store.init();
  const app = createApp(store, { identify: (req) => { const n = req.get('x-name'); const pr = req.get('x-pr'); if (n) return { role: pr === 'Viewer' ? 'viewer' : 'editor', name: n, uid: n, pr, mode: 'header' }; return { role: 'editor', name: 'CCH user', uid: 'cch-user', pr: 'open', mode: 'open' }; } });
  const s = app.listen(0); const base = 'http://127.0.0.1:' + s.address().port;
  const call = (method, path, body, who) => fetch(base + '/api' + path, { method, headers: Object.assign({}, J, who ? { 'x-name': who[0], 'x-pr': who[1] } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const post = async (c, data, who) => { const r = await call('POST', '/c/' + c, { data }, who); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  const patch = async (c, id, p, who) => { const r = await call('PATCH', '/c/' + c + '/' + id, { patch: p }, who); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  const del = async (c, id, who) => { const r = await call('DELETE', '/c/' + c + '/' + id, undefined, who); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  return { post, patch, del, close: () => { store.close(); s.close(); srv.close(); } };
}

async function guards() {
  console.log('Server guards');
  process.env.APP_TODAY = '2026-12-10';
  const x = await server(); const { post, patch, del } = x;
  const gid = (await post('grants', { name: 'Youth Wellness', amount: 500000, startDate: '2026-12-01', endDate: '2027-11-30', fundSource: 'County General Fund', agreementType: 'New agreement', agreementEffective: '2026-12-01' })).body.id;
  const chk = { summary: 1, itemized: 1, payroll: 1, indirect: 1, mapping: 1, proof: 1, invoices: 1 };
  const mk = async (period) => (await post('epackages', { title: period, grantId: gid, period, status: 'Not submitted', preparedBy: 'Pat', cfoCertified: true, chk })).body.id;
  const dec = await mk('2026-12'); const jan = await mk('2027-01');
  assert.strictEqual((await patch('epackages', dec, { status: 'Submitted', submittedAt: '2027-01-05' })).status, 200);
  let r = await patch('epackages', dec, { status: 'Reviewed', programReviewer: 'Pat', programReviewedAt: '2027-01-08' }); assert.strictEqual(r.status, 422); assert.ok(/different people/.test(r.body.error)); t('Server refuses a review by the person who prepared the package');
  assert.strictEqual((await patch('epackages', dec, { status: 'Reviewed', programReviewer: 'Riley', programReviewedAt: '2027-01-08' })).status, 200);
  r = await patch('epackages', dec, { status: 'Approved', fiscalApprover: 'Riley', fiscalApprovedAt: '2027-01-09' }); assert.strictEqual(r.status, 422); t('Server refuses an approval by the reviewer');
  await patch('epackages', jan, { status: 'Submitted', submittedAt: '2027-02-05' }); await patch('epackages', jan, { status: 'Reviewed', programReviewer: 'Riley', programReviewedAt: '2027-02-08' });
  r = await patch('epackages', jan, { status: 'Approved', fiscalApprover: 'Sam', fiscalApprovedAt: '2027-02-09' }); assert.strictEqual(r.status, 422); assert.ok(/not approved yet/.test(r.body.error)); t('Server refuses to approve month 2 before month 1');
  r = await patch('epackages', dec, { status: 'Approved', fiscalApprover: 'Sam' }); assert.strictEqual(r.status, 422); assert.ok(/date/.test(r.body.error)); t('Approval needs the decision date');
  assert.strictEqual((await patch('epackages', dec, { status: 'Approved', fiscalApprover: 'Sam', fiscalApprovedAt: '2027-01-09' })).status, 200);
  assert.strictEqual((await patch('epackages', jan, { status: 'Approved', fiscalApprover: 'Sam', fiscalApprovedAt: '2027-02-09' })).status, 200); t('Months approve in order once separation of duties holds');
  r = await patch('epackages', dec, { amount: 5 }); assert.strictEqual(r.status, 409); assert.strictEqual((await patch('epackages', dec, { note: 'ok' })).status, 200); assert.strictEqual((await del('epackages', dec)).status, 409); t('An approved package is locked (only the note can change) and cannot be deleted');
  const cert = await post('epackages', { title: 'x', grantId: gid, period: '2027-02', status: 'Not submitted', preparedBy: 'Pat', cfoCertified: false, chk }); await patch('epackages', cert.body.id, { status: 'Submitted', submittedAt: '2027-03-05' }); await patch('epackages', cert.body.id, { status: 'Reviewed', programReviewer: 'Riley', programReviewedAt: '2027-03-06' });
  r = await patch('epackages', cert.body.id, { status: 'Approved', fiscalApprover: 'Sam', fiscalApprovedAt: '2027-03-07' }); assert.strictEqual(r.status, 422); assert.ok(/CFO/.test(r.body.error)); t('Approval needs the CFO certification');

  // advances
  const adv = async (o) => (await post('advances', Object.assign({ title: 'a', grantId: gid, fy: 2027, method: 'Equity/capacity advance', amount: 100000, requestedAt: '2026-12-02' }, o || {}))).body.id;
  let a1 = await adv();
  r = await patch('advances', a1, { dbmsDecision: 'Approved', dbmsDecidedAt: '2026-12-09', dbmsBy: 'DBMS A', programLeadReviewAt: '2026-12-03', programLeadBy: 'Riley', fiscalLeadReviewAt: '2026-12-04', fiscalLeadBy: 'Sam' }); assert.strictEqual(r.status, 422); assert.ok(/eligibility is not approved/i.test(r.body.error)); t('Server refuses to approve an advance without approved eligibility');
  const eid = (await post('advelig', { title: 'e', grantId: gid, fy: 2027, method: 'Equity/capacity advance', eligibleBase: 400000, status: 'Pending' })).body.id; await patch('advelig', eid, { status: 'Approved', decidedAt: '2026-12-08', decidedBy: 'DBMS A' });
  let big = await adv({ amount: 150000 }); r = await patch('advances', big, { dbmsDecision: 'Approved', dbmsDecidedAt: '2026-12-09', dbmsBy: 'DBMS A', programLeadReviewAt: '2026-12-03', programLeadBy: 'Riley', fiscalLeadReviewAt: '2026-12-04', fiscalLeadBy: 'Sam' }); assert.strictEqual(r.status, 422); assert.ok(/limit is 25%/.test(r.body.error)); await del('advances', big); t('Server refuses an advance above 25% of eligible costs');
  r = await patch('advances', a1, { dbmsDecision: 'Approved', dbmsDecidedAt: '2026-12-09', dbmsBy: 'DBMS A' }); assert.strictEqual(r.status, 422); assert.ok(/Program Lead review/.test(r.body.error)); t('Both reviews are required before DBMS can approve');
  r = await patch('advances', a1, { dbmsDecision: 'Approved', dbmsDecidedAt: '2026-12-09', dbmsBy: 'DBMS A', programLeadReviewAt: '2026-12-03', programLeadBy: 'Sam', fiscalLeadReviewAt: '2026-12-04', fiscalLeadBy: 'sam' }); assert.strictEqual(r.status, 422); t('The two reviews cannot be by the same person');
  r = await patch('advances', a1, { issuedAt: '2026-12-10' }); assert.strictEqual(r.status, 422); assert.ok(/only be issued after DBMS approves/.test(r.body.error)); t('An advance cannot be issued before DBMS approves it');
  r = await patch('advances', a1, { dbmsDecision: 'Approved', dbmsDecidedAt: '2026-12-09', dbmsBy: 'DBMS A', programLeadReviewAt: '2026-12-03', programLeadBy: 'Riley', fiscalLeadReviewAt: '2026-12-04', fiscalLeadBy: 'Sam' }); assert.strictEqual(r.status, 200);
  assert.strictEqual((await patch('advances', a1, { issuedAt: '2026-12-10' })).status, 200); r = await patch('advances', a1, { amount: 1 }); assert.strictEqual(r.status, 409); assert.strictEqual((await del('advances', a1)).status, 409); t('Once issued, the amount is locked and the advance cannot be deleted');
  const a2 = await adv({ amount: 1000 }); r = await patch('advances', a2, { dbmsDecision: 'Approved', dbmsDecidedAt: '2026-12-09', dbmsBy: 'DBMS A', programLeadReviewAt: '2026-12-03', programLeadBy: 'Riley', fiscalLeadReviewAt: '2026-12-04', fiscalLeadBy: 'Sam' }); assert.strictEqual(r.status, 422); assert.ok(/already requested/.test(r.body.error)); t('Only one equity/capacity advance per fiscal year');
  const pe = (await post('advelig', { title: 'pe', grantId: gid, fy: 2027, method: 'Program-based advance', eligibleBase: 400000, status: 'Approved', decidedAt: '2026-12-08', decidedBy: 'DBMS A' })).body.id;
  const pb = await adv({ method: 'Program-based advance', amount: 10000, plannedIssue: '2026-12-20' }); r = await patch('advances', pb, { dbmsDecision: 'Approved', dbmsDecidedAt: '2026-12-09', dbmsBy: 'DBMS A', programLeadReviewAt: '2026-12-03', programLeadBy: 'Riley', fiscalLeadReviewAt: '2026-12-04', fiscalLeadBy: 'Sam' }); assert.strictEqual(r.status, 422); assert.ok(/quarterly window/.test(r.body.error)); t('A program-based advance planned outside the quarterly window is refused');

  // delinquency: a package months late blocks a new advance
  process.env.APP_TODAY = '2027-06-01';
  const late = await post('epackages', { title: 'late', grantId: gid, period: '2027-03', status: 'Not submitted', preparedBy: '' });
  const pb2 = await adv({ method: 'Program-based advance', amount: 10000, plannedIssue: '2027-06-05', fy: 2027 }); r = await patch('advances', pb2, { dbmsDecision: 'Approved', dbmsDecidedAt: '2027-06-02', dbmsBy: 'DBMS A', programLeadReviewAt: '2027-06-02', programLeadBy: 'Riley', fiscalLeadReviewAt: '2027-06-02', fiscalLeadBy: 'Sam' }); assert.strictEqual(r.status, 422); assert.ok(/delinquent/.test(r.body.error)); t('A grantee with a late package is delinquent and cannot get a new advance');
  process.env.APP_TODAY = '2026-12-10';

  // retention, recoupment, closeout, risk
  const m = await post('meetings', { title: 'm', grantId: gid, date: '2026-12-05', type: 'Monitoring meeting' }); r = await del('meetings', m.body.id); assert.strictEqual(r.status, 409); assert.ok(/3 years/.test(r.body.error)); const old = await post('meetings', { title: 'o', grantId: gid, date: '2020-01-05', type: 'Monitoring meeting' }); assert.strictEqual((await del('meetings', old.body.id)).status, 204); t('Monitoring notes cannot be deleted inside the 3-year retention period');
  const rc = (await post('recoup', { title: 'r', grantId: gid, amount: 100, status: 'Open', initiatedAt: '2027-01-05' })).body.id; assert.strictEqual((await del('recoup', rc)).status, 409); t('A started recoupment cannot be deleted');
  const steps = {}; P.CLOSEOUT_STEPS.forEach(([k]) => { if (k !== 'approve' && k !== 'upload') steps[k] = { done: true, by: 'Pat' }; });
  const co = (await post('closeoutrec', { title: 'c', grantId: gid, periodEnd: '2027-11-30', steps: { fin: { done: true, by: 'Pat' } } })).body.id;
  r = await patch('closeoutrec', co, { steps: Object.assign({}, steps, { approve: { done: true, by: 'Lee' } }) }); assert.strictEqual(r.status, 200); t('Approving closeout with every review done is accepted');
  const co2 = (await post('closeoutrec', { title: 'c2', grantId: gid, periodEnd: '2027-11-30', steps: { fin: { done: true, by: 'Pat' } } })).body.id;
  r = await patch('closeoutrec', co2, { steps: { fin: { done: true, by: 'Pat' }, approve: { done: true, by: 'Lee' } } }); assert.strictEqual(r.status, 422); assert.ok(/not be approved yet/.test(r.body.error) || /cannot be approved/.test(r.body.error)); t('Server refuses closeout approval while reviews are unfinished');
  r = await patch('closeoutrec', co, { steps: { fin: { done: false } } }); assert.strictEqual(r.status, 409); assert.strictEqual((await del('closeoutrec', co)).status, 409); t('An approved closeout is locked');

  // roles when sign-in is on
  const sam = ['Sam', 'Fiscal Lead'], pl = ['Riley', 'Program Lead'], viewer = ['Vic', 'Viewer'], comp = ['Cora', 'Comptroller'];
  const rp = await post('epackages', { title: 'role', grantId: gid, period: '2027-04', status: 'Not submitted', preparedBy: 'Pat', cfoCertified: true, chk }, sam); assert.strictEqual(rp.status, 201);
  await patch('epackages', rp.body.id, { status: 'Submitted', submittedAt: '2027-05-05' }, sam);
  r = await patch('epackages', rp.body.id, { status: 'Reviewed', programReviewer: 'Sam', programReviewedAt: '2027-05-06' }, sam); assert.strictEqual(r.status, 403); t('With sign-in on, a Fiscal Lead cannot record a Program Lead review');
  r = await patch('epackages', rp.body.id, { status: 'Reviewed', programReviewer: 'Someone Else', programReviewedAt: '2027-05-06' }, pl); assert.strictEqual(r.status, 403); assert.ok(/signed-in user/.test(r.body.error)); t('With sign-in on, the reviewer name must be the signed-in user');
  assert.strictEqual((await patch('epackages', rp.body.id, { status: 'Reviewed', programReviewer: 'Riley', programReviewedAt: '2027-05-06' }, pl)).status, 200);
  r = await patch('grants', gid, { finalRisk: 'High' }, viewer); assert.strictEqual(r.status, 403); assert.strictEqual((await patch('grants', gid, { finalRisk: 'High' }, sam)).status, 200); assert.strictEqual((await patch('grants', gid, { finalRisk: 'Medium' }, pl)).status, 200); t('The program lead or fiscal lead records the Comptroller\'s final risk level; a viewer cannot');
  const dl = await post('advelig', { title: 'dl', grantId: gid, fy: 2027, method: 'Equity/capacity advance', eligibleBase: 400000, status: 'Pending' }, pl); assert.strictEqual(dl.status, 201);
  assert.strictEqual((await patch('advelig', dl.body.id, { status: 'Approved', decidedAt: '2026-12-08', decidedBy: 'Dana Reyes, DBMS' }, pl)).status, 200); r = await patch('advelig', dl.body.id, { status: 'Denied', decidedAt: '2026-12-09', decidedBy: 'x' }, viewer); assert.strictEqual(r.status, 403); t('The program lead records the DBMS eligibility answer under the DBMS person\'s name');
  r = await post('epackages', { title: 'v', grantId: gid, period: '2027-05' }, viewer); assert.strictEqual(r.status, 403); t('A viewer cannot write');
  x.close();
}

function auths() {
  console.log('Sign-in');
  const h = auth.hashPassword('correct horse'); assert.ok(auth.verifyPassword({ salt: h.salt, hash: h.hash }, 'correct horse')); assert.ok(!auth.verifyPassword({ salt: h.salt, hash: h.hash }, 'wrong')); assert.notStrictEqual(auth.hashPassword('correct horse').hash, h.hash); t('Password hashes verify, reject a wrong password, and are salted');
  assert.strictEqual(auth.mode(), 'open'); assert.deepStrictEqual(auth.ROLE_NAMES, P.ROLES); t('Default mode is open and the role list matches the rules');
}

async function accounts() {
  console.log('Accounts mode (administrator sets the first password, people choose their own)');
  const { createAudit } = require('../lib/audit');
  Object.assign(process.env, { AUTH_MODE: 'accounts', SESSION_SECRET: 'test-secret-test-secret-1234', AUTH_COOKIE_SECURE: '0', BOOTSTRAP_ADMIN_EMAIL: 'admin@example.org', BOOTSTRAP_ADMIN_PASSWORD: 'Temp-Pass-123', BOOTSTRAP_ADMIN_NAME: 'Ada Admin' });
  const quiet = { log() {}, error() {} };
  const mock = createMock({ maxPageSize: 500 }); const srv = await mock.listen(0);
  const store = createStore({ token: 'TEST', base: 'http://127.0.0.1:' + srv.address().port, folderId: '900', sheetIds: {}, pollMs: 60000, log: quiet });
  await store.init();
  const audit = createAudit(store, { manual: true, log: quiet });
  assert.strictEqual(await auth.bootstrap(store, audit, quiet), 'admin@example.org'); assert.strictEqual(await auth.bootstrap(store, audit, quiet), null); t('The first administrator is created once from the host settings');
  const app = createApp(store, { identify: auth.identify, audit }); const s = app.listen(0); const base = 'http://127.0.0.1:' + s.address().port;
  const form = (o) => new URLSearchParams(o).toString();
  const go = (path, o) => fetch(base + path, Object.assign({ redirect: 'manual' }, o));
  const login = (email, password) => go('/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ email, password }) });
  const cookieOf = (r) => (r.headers.get('set-cookie') || '').split(';')[0];
  const api = async (method, path, body, ck) => { const r = await fetch(base + '/api' + path, { method, headers: Object.assign({}, J, ck ? { cookie: ck } : {}), body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  const chpw = (ck, cur, nw, again) => go('/password', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: ck }, body: form({ current: cur, next: nw, again: again === undefined ? nw : again }) });

  assert.strictEqual((await api('GET', '/c/grants')).status, 401); let r = await go('/'); assert.strictEqual(r.status, 302); assert.strictEqual(r.headers.get('location'), '/login'); assert.strictEqual((await go('/login')).status, 200); t('Without signing in, the app and its data are closed and the sign-in page opens');
  r = await login('admin@example.org', 'wrong-password-1'); assert.strictEqual(r.status, 401); assert.ok(!r.headers.get('set-cookie')); r = await login('nobody@example.org', 'Temp-Pass-123'); assert.strictEqual(r.status, 401); t('A wrong password, or an unknown email, is refused with the same message');
  r = await login('Admin@Example.org', 'Temp-Pass-123'); assert.strictEqual(r.status, 302); assert.strictEqual(r.headers.get('location'), '/password'); let ck = cookieOf(r); assert.ok(ck.startsWith('cch_sid=')); t('Signing in with the initial password sends the person to choose their own');
  let me = await api('GET', '/me', undefined, ck); assert.strictEqual(me.body.mustChange, true); assert.strictEqual(me.body.pr, 'Grants Admin'); assert.strictEqual(me.body.name, 'Ada Admin');
  r = await api('GET', '/c/grants', undefined, ck); assert.strictEqual(r.status, 403); assert.strictEqual(r.body.code, 'password'); r = await go('/', { headers: { cookie: ck } }); assert.strictEqual(r.headers.get('location'), '/password'); t('Until the password is changed, the app and its data stay closed');
  for (const [nw, again, re] of [['short1', 'short1', /10 characters/], ['Longenough-99', 'Different-99', /do not match/], ['Temp-Pass-123', 'Temp-Pass-123', /different/], ['abcdefghijkl', 'abcdefghijkl', /number or symbol/]]) { r = await chpw(ck, 'Temp-Pass-123', nw, again); assert.strictEqual(r.status, 400); assert.ok(re.test(await r.text()), String(re)); }
  r = await chpw(ck, 'not-the-password', 'Brand-New-Pass-42'); assert.strictEqual(r.status, 401); t('A new password must be 10+ characters with a number or symbol, typed twice, and different from the old one');
  r = await chpw(ck, 'Temp-Pass-123', 'Admin-Own-Pass-42'); assert.strictEqual(r.status, 302); assert.strictEqual(r.headers.get('location'), '/'); const old = ck; ck = cookieOf(r);
  assert.strictEqual((await api('GET', '/c/grants', undefined, ck)).status, 200); assert.strictEqual((await api('GET', '/me', undefined, ck)).body.mustChange, false); assert.strictEqual((await api('GET', '/me', undefined, old)).status, 401); assert.strictEqual((await login('admin@example.org', 'Temp-Pass-123')).status, 401); t('After choosing a password the app opens; the old session and the temporary password stop working');

  const adminOnly = { email: 'pat@example.org', name: 'Pat Preparer', role: 'Program Lead', password: 'Initial-Pass-77' };
  r = await api('POST', '/admin/users', adminOnly, ck); assert.strictEqual(r.status, 201);
  assert.strictEqual((await api('POST', '/admin/users', adminOnly, ck)).status, 409); assert.strictEqual((await api('POST', '/admin/users', { ...adminOnly, email: 'x@example.org', password: 'short' }, ck)).status, 400); assert.strictEqual((await api('POST', '/admin/users', { ...adminOnly, email: 'x@example.org', role: 'King' }, ck)).status, 400); assert.strictEqual((await api('POST', '/admin/users', { ...adminOnly, email: 'not-an-email' }, ck)).status, 400); t('The administrator adds a person with a role and an initial password; duplicates, weak passwords, bad roles and bad emails are refused');
  const list = await api('GET', '/admin/users', undefined, ck); assert.strictEqual(list.body.users.length, 2); assert.ok(!JSON.stringify(list.body).includes('scrypt$')); assert.ok(list.body.users.every((u) => !('hash' in u))); assert.strictEqual(list.body.users.find((u) => u.email === 'pat@example.org').forceReset, true);
  assert.strictEqual((await api('GET', '/c/appusers', undefined, ck)).status, 404); assert.strictEqual((await api('GET', '/c/auditlog', undefined, ck)).status, 404); assert.ok(!JSON.stringify((await api('GET', '/export', undefined, ck)).body).includes('scrypt$')); t('Password hashes and the audit log are never sent to the browser or exported');
  r = await login('pat@example.org', 'Initial-Pass-77'); assert.strictEqual(r.headers.get('location'), '/password'); let pck = cookieOf(r); r = await chpw(pck, 'Initial-Pass-77', 'Pat-Own-Pass-55'); assert.strictEqual(r.status, 302); pck = cookieOf(r);
  me = await api('GET', '/me', undefined, pck); assert.strictEqual(me.body.pr, 'Program Lead'); assert.strictEqual(me.body.mustChange, false);
  assert.strictEqual((await api('GET', '/admin/users', undefined, pck)).status, 403); assert.strictEqual((await api('POST', '/admin/users', { ...adminOnly, email: 'q@example.org' }, pck)).status, 403); t('A person with another role cannot manage accounts');
  assert.strictEqual((await api('GET', '/export', undefined, pck)).status, 403); assert.strictEqual((await api('POST', '/import', { ops: [] }, pck)).status, 403); r = await go('/import', { headers: { cookie: pck } }); assert.strictEqual(r.status, 403); assert.strictEqual((await api('GET', '/admin/sample', undefined, pck)).status, 403);
  assert.strictEqual((await api('GET', '/export', undefined, ck)).status, 200); assert.strictEqual((await api('POST', '/import', { ops: [] }, ck)).status, 200); r = await go('/import', { headers: { cookie: ck } }); assert.strictEqual(r.status, 200); t('Backup, Import and the sample data are for a Grants Admin only; any other role is refused by the server, not just hidden');
  { const prev = process.env.AUTH_MODE; process.env.AUTH_MODE = 'header'; const rq = (e) => ({ get: (h) => (String(h).toLowerCase() === 'x-forwarded-email' ? e : undefined) });
    const lp = auth.identify(rq('Pat@Example.org'), store); assert.ok(lp && lp.pr === 'Program Lead' && lp.name === 'Pat Preparer' && lp.mode === 'header');
    assert.strictEqual(auth.identify(rq('stranger@example.org'), store), null); process.env.AUTH_MODE = prev;
    t('Header mode reads roles from the one people list, the App Users sheet (no second list to keep in sync)'); }

  r = await api('POST', '/c/grants', { data: { name: 'Audit Grant', amount: 1000, funder: 'Test funder' } }, ck); assert.strictEqual(r.status, 201); const gid = r.body.id;
  assert.strictEqual((await api('PATCH', '/c/grants/' + gid, { patch: { amount: 2500, funder: 'Test funder' } }, ck)).status, 200); assert.strictEqual((await api('DELETE', '/c/grants/' + gid, undefined, ck)).status, 204);

  r = await api('POST', '/admin/users/reset', { email: 'pat@example.org', password: 'Reset-Temp-88' }, ck); assert.strictEqual(r.status, 200);
  assert.strictEqual((await api('GET', '/me', undefined, pck)).status, 401); assert.strictEqual((await login('pat@example.org', 'Pat-Own-Pass-55')).status, 401); r = await login('pat@example.org', 'Reset-Temp-88'); assert.strictEqual(r.headers.get('location'), '/password'); t('An administrator reset signs the person out and forces a new password at the next sign-in');
  assert.strictEqual((await api('POST', '/admin/users/reset', { email: 'admin@example.org', password: 'Whatever-123' }, ck)).status, 400);
  assert.strictEqual((await api('POST', '/admin/users/update', { email: 'admin@example.org', active: false }, ck)).status, 400); assert.strictEqual((await api('POST', '/admin/users/update', { email: 'admin@example.org', role: 'Viewer' }, ck)).status, 400); t('An administrator cannot reset, deactivate or demote themselves');
  assert.strictEqual((await api('POST', '/admin/users', { email: 'bo@example.org', name: 'Bo Second', role: 'Grants Admin', password: 'Second-Admin-11' }, ck)).status, 201); assert.strictEqual((await api('POST', '/admin/users/update', { email: 'bo@example.org', role: 'Fiscal Lead' }, ck)).status, 200);
  r = await api('POST', '/admin/users/update', { email: 'pat@example.org', active: false }, ck); assert.strictEqual(r.status, 200); assert.strictEqual((await login('pat@example.org', 'Reset-Temp-88')).status, 401); t('Deactivating a person stops their sign-in');
  r = await go('/logout', { headers: { cookie: ck } }); assert.strictEqual(r.status, 302); assert.ok(/Max-Age=0/.test(r.headers.get('set-cookie')));

  const key = 'throttle@example.org'; let last = 0; for (let i = 0; i < 9; i++) last = (await login(key, 'bad-password-' + i)).status; assert.strictEqual(last, 429); t('Eight wrong attempts lock that email for 15 minutes from that address');

  await audit.flush();
  const sheet = [...mock.state.sheets.values()].find((x) => x.name === 'CCH Grants - App Audit Log'); const col = {}; sheet.columns.forEach((c) => { col[c.id] = c.title; });
  const rows = sheet.rows.map((rw) => { const o = {}; for (const [k, v] of rw.cells) o[col[k]] = v; return o; });
  const acts = new Set(rows.map((x) => x.Action)); for (const a of ['Login', 'Login Failed', 'Logout', 'Password Changed', 'Password Reset by Admin', 'User Created', 'User Updated', 'Record Added', 'Record Edited', 'Record Deleted']) assert.ok(acts.has(a), 'audit has ' + a);
  const edit = rows.find((x) => x.Action === 'Record Edited'); assert.strictEqual(edit.Field, 'Award amount'); assert.strictEqual(String(edit['Old Value']), '1000'); assert.strictEqual(String(edit['New Value']), '2500'); assert.strictEqual(edit['User Email'], 'admin@example.org'); assert.strictEqual(rows.filter((x) => x.Action === 'Record Edited').length, 1);
  const dump = JSON.stringify(rows); for (const secret of ['Temp-Pass-123', 'Initial-Pass-77', 'Pat-Own-Pass-55', 'Reset-Temp-88', 'Admin-Own-Pass-42', 'scrypt$']) assert.ok(!dump.includes(secret), 'audit log holds no ' + secret.slice(0, 6)); t('The audit log records sign-ins, password changes, account changes and every record change with old and new values, and never a password or hash');
  s.close(); store.close(); srv.close();
  for (const k of ['AUTH_MODE', 'SESSION_SECRET', 'AUTH_COOKIE_SECURE', 'BOOTSTRAP_ADMIN_EMAIL', 'BOOTSTRAP_ADMIN_PASSWORD', 'BOOTSTRAP_ADMIN_NAME']) delete process.env[k];
}

async function sampleData() {
  console.log('County Policy sample data');
  process.env.APP_TODAY = '2026-12-05';
  const sample = require('../lib/sample');
  const mock = createMock({ maxPageSize: 500 }); const srv = await mock.listen(0);
  const store = createStore({ token: 'TEST', base: 'http://127.0.0.1:' + srv.address().port, folderId: '900', sheetIds: {}, pollMs: 60000, log: { log() {}, error() {} } });
  await store.init();
  const app = createApp(store, { identify: (req) => { const n = req.get('x-name'); const pr = req.get('x-pr'); if (n) return { role: pr === 'Viewer' ? 'viewer' : 'editor', name: n, uid: n, pr, mode: 'accounts' }; return { role: 'editor', name: 'CCH user', uid: 'cch-user', pr: 'open', mode: 'open' }; } });
  const s = app.listen(0); const base = 'http://127.0.0.1:' + s.address().port;
  const call = async (method, path, body, who) => { const r = await fetch(base + '/api' + path, { method, headers: Object.assign({}, J, who ? { 'x-name': who[0], 'x-pr': who[1] } : {}), body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };

  const real = (await call('POST', '/c/grants', { data: { name: 'A real grant', amount: 1000 } })).body.id; assert.ok(real);
  assert.strictEqual((await call('GET', '/admin/sample')).body.loaded, false);
  assert.strictEqual((await call('POST', '/admin/sample', { action: 'load' }, ['Pat', 'Program Lead'])).status, 403); assert.strictEqual((await call('POST', '/admin/sample', { action: 'load' }, ['Vic', 'Viewer'])).status, 403); t('Only a Grants Admin can load or remove the sample (open mode allows everyone, as the whole app does)');
  let r = await call('POST', '/admin/sample', { action: 'load' }, ['Ada', 'Grants Admin']); assert.strictEqual(r.status, 200); const n = r.body.count; assert.ok(n >= 25);
  const cnt = (c) => store.list(c, 1000).filter((d) => sample.isSampleId(d.id)).length;
  for (const c of ['grants', 'subs', 'budgetlines', 'epackages', 'advelig', 'advances', 'recoup', 'meetings', 'indirectcalc', 'insurance', 'closeoutrec']) assert.ok(cnt(c) >= 1, c + ' has sample records');
  assert.strictEqual((await call('GET', '/admin/sample')).body.loaded, true); t('Loading the sample fills every County Policy collection');
  await call('POST', '/admin/sample', { action: 'load' }, ['Ada', 'Grants Admin']); assert.strictEqual(store.list('epackages', 1000).filter((d) => sample.isSampleId(d.id)).length, 3); assert.strictEqual(store.list('grants', 1000).length, 2); t('Loading twice does not duplicate anything');

  const g = store.get('grants', sample.PREFIX + 'grant'); const settings = { policy: {} };
  assert.strictEqual(P.coverage(g, settings).status, 'covered'); t('The sample award is covered by the policy (County fund, renewal)');
  const pk = store.list('epackages', 100).map((d) => d.data).filter((p) => p.grantId === sample.PREFIX + 'grant').sort((a, b) => a.period.localeCompare(b.period));
  assert.deepStrictEqual(pk.map((p) => p.status), ['Approved', 'Reviewed', 'Not submitted']); assert.deepStrictEqual(pk.map((p) => p.period), ['2026-10', '2026-11', '2026-12']); t('Three packages in three different stages, for the current month and the two before it');
  const adv = store.get('advances', sample.PREFIX + 'adv-current'); assert.ok(adv.programLeadBy && adv.fiscalLeadBy && adv.programLeadBy !== adv.fiscalLeadBy && !adv.dbmsDecision); const rc = store.get('recoup', sample.PREFIX + 'rc1'); assert.strictEqual(rc.amount, 90000 - 61000); assert.strictEqual(rc.advanceId, sample.PREFIX + 'adv-prior'); t('The advance waits for DBMS; the recoupment equals the unreconciled balance of last year\'s advance');
  assert.deepStrictEqual(store.list('insurance', 100).map((d) => d.data.status).filter(Boolean).sort(), ['Active', 'Certificate needed', 'Waiver requested']); t('Insurance shows an active, a missing and a waiver-pending record');
  assert.ok(sample.build('2026-12-05').every((o) => o.path.split('/')[1].startsWith('demo-'))); t('Every sample id is tagged "demo-"');

  // Something added to the sample award by hand is removed with it; real records are not.
  await call('POST', '/c/tasks', { data: { title: 'Added by hand to the sample', grantId: sample.PREFIX + 'grant' } }); const realTask = (await call('POST', '/c/tasks', { data: { title: 'A real task', grantId: real } })).body.id;
  r = await call('POST', '/admin/sample', { action: 'remove' }, ['Ada', 'Grants Admin']); assert.strictEqual(r.status, 200); assert.ok(r.body.removed >= n);
  assert.strictEqual(store.list('grants', 100).length, 1); assert.strictEqual(store.list('grants', 100)[0].id, real); assert.ok(store.get('tasks', realTask)); assert.strictEqual(store.list('tasks', 1000).filter((d) => d.data.grantId === sample.PREFIX + 'grant').length, 0); assert.strictEqual((await call('GET', '/admin/sample')).body.loaded, false); t('Remove deletes the sample (and anything added to it) and leaves real records alone');
  s.close(); store.close(); srv.close();
}

(async () => {
  rules(); auths(); await guards(); await accounts(); await sampleData();
  console.log('\nAll ' + ok + ' policy checks passed.');
  process.exit(0);
})().catch((e) => { console.error('\nFAILED:', e.message); console.error(e.stack.split('\n').slice(0, 5).join('\n')); process.exit(1); });
