'use strict';
/**
 * Sample data for the "4 · County Policy" phase.
 *
 * ONE invented award, "SAMPLE · Community Recovery Partnership", with just enough records in every County Policy
 * tab (packages, advances, recoupment, monitoring, indirect, insurance, closeout) to show how the app behaves.
 * Nothing here is real. Every record id starts with "demo-" and every name starts with "SAMPLE", so the whole set
 * can be removed in one click (Admin > Users & Roles > Sample data) without touching a real record.
 *
 * Dates are worked out from "today", so the clocks (review due, approval due, advance window) look live whenever
 * the sample is loaded.
 */
const P = require('../app/policy-rules');

const PREFIX = 'demo-';
const NAME = 'SAMPLE · Community Recovery Partnership';

const iso = (d) => d.toISOString().slice(0, 10);
const parse = (s) => new Date(s + 'T00:00:00Z');
const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const addMonths = (s, n) => { const d = parse(s); d.setUTCMonth(d.getUTCMonth() + n); return iso(d); };
const ym = (s) => s.slice(0, 7);
const firstOfMonth = (s) => s.slice(0, 8) + '01';

function build(today) {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(today || '') ? today : iso(new Date());
  const fy = P.fiscalYear(t);                       // County fiscal year: Dec 1 to Nov 30, named for the year it ends
  const fyEnd = fy + '-11-30';
  const fyStart = (fy - 1) + '-12-01';
  const prevStart = (fy - 2) + '-12-01';
  const m0 = ym(t); const m1 = ym(addMonths(firstOfMonth(t), -1)); const m2 = ym(addMonths(firstOfMonth(t), -2));
  const g = PREFIX + 'grant'; const sub = PREFIX + 'sub1'; const adv26 = PREFIX + 'adv-prior'; const adv27 = PREFIX + 'adv-current';
  const ops = [];
  const set = (coll, id, data) => ops.push({ op: 'set', path: coll + '/' + PREFIX + id, data });
  const all = { summary: true, itemized: true, payroll: true, indirect: true, mapping: true, proof: true, invoices: true };

  // ---- the award and its profile (Award Profile tab, Policy Dashboard) ----
  set('grants', 'grant', {
    name: NAME, funder: 'Sample County Opioid Fund (invented)', tier: '3', sponsor: 'Sample Sponsor', manager: 'Sample Program Lead',
    amount: 600000, spentToDate: 62300, startDate: fyStart, endDate: fyEnd, totalStart: prevStart, totalEnd: fyEnd, noaDate: addDays(fyStart, -15),
    hiring: false, existing: true, subs: true, subs150: false, mode: 'parallel', nextReport: addDays(t, 26), nextReportType: 'Monthly expense package',
    boardNote: 'SAMPLE data. Safe to remove (Admin > Users & Roles > Sample data).', continuity: 'Renewal of last year\'s agreement', notes: 'Invented award that shows how every County Policy tab behaves. Not a real grant.',
    rebudgetPct: 10, indirectRate: 10, personnelBudget: 280000, createdAt: t + 'T00:00:00Z', dependsOn: [],
    fundSource: 'County Opioid Fund', programLead: 'SAMPLE Program Lead', federalFlow: 'No federal money', agreementType: 'Renewal / extension', agreementEffective: prevStart, policyApplies: '',
    cchRole: 'Passing County money down to subrecipients', payMethod: 'Equity/capacity advance', finalRisk: 'Medium', finalRiskDate: addDays(t, -14)
  });
  set('subs', 'sub1', { name: 'SAMPLE Neighborhood Health Collective', grantId: g, uei: 'SAMPLEUEI001', amount: 180000, start: fyStart, end: fyEnd, risk: 'Medium', riskDate: addDays(t, -20), monitorFreq: 3, lastMonitored: addDays(t, -2), agreementStatus: 'Executed', notes: 'SAMPLE subrecipient.' });
  [['Personnel', 280000, 38000, true], ['Fringe', 84000, 11400, true], ['Contractual / subrecipients', 180000, 0, false], ['Supplies', 12000, 2100, true], ['Travel', 6000, 800, true], ['Indirect', 38000, 10000, false]]
    .forEach((b, i) => set('budgetlines', 'bl' + (i + 1), { category: b[0], grantId: g, approved: b[1], plan: b[1], expended: b[2], encumbered: 0, inBase: b[3] }));
  set('tasks', 't1', { title: 'SAMPLE: Execute the subaward with the Neighborhood Health Collective', grantId: g, track: 'Subrecipients', owner: '', due: addDays(t, -10), gate: false, done: true, doneAt: addDays(t, -9) });
  set('tasks', 't2', { title: 'SAMPLE: Submit the monthly expense package', grantId: g, track: 'Reporting', owner: '', due: addDays(firstOfMonth(addMonths(firstOfMonth(t), 1)), 30), gate: false, done: false });
  set('tasks', 't3', { title: 'SAMPLE: Hold the quarterly monitoring meeting', grantId: g, track: 'Monitoring', owner: '', due: addDays(t, 60), gate: false, done: false });

  // ---- Expense Packages: one approved, one waiting for the Fiscal Lead, one not yet submitted ----
  set('epackages', 'pk-m2', { title: m2 + ' · ' + NAME, grantId: g, period: m2, status: 'Approved', zeroActivity: false, preparedBy: 'Sample Grantee', submittedAt: addDays(t, -50), cfoName: 'Sample CFO', cfoCertified: true,
    programReviewer: 'Sample Program Lead', programReviewedAt: addDays(t, -40), fiscalApprover: 'Sample Fiscal Lead', fiscalApprovedAt: addDays(t, -33), amount: 41200, indirectClaimed: 3100, chk: all, note: 'SAMPLE: a package that went through review and approval on time.' });
  set('epackages', 'pk-m1', { title: m1 + ' · ' + NAME, grantId: g, period: m1, status: 'Reviewed', zeroActivity: false, preparedBy: 'Sample Grantee', submittedAt: addDays(t, -14), cfoName: 'Sample CFO', cfoCertified: true,
    programReviewer: 'Sample Program Lead', programReviewedAt: addDays(t, -6), amount: 38750, indirectClaimed: 2900, chk: all, note: 'SAMPLE: reviewed by the Program Lead; the Fiscal Lead decision is the next step.' });
  set('epackages', 'pk-m0', { title: m0 + ' · ' + NAME, grantId: g, period: m0, status: 'Not submitted', zeroActivity: false, preparedBy: '', cfoCertified: false, chk: {} });

  // ---- Advances: last year's advance with money still unreconciled (becomes the recoupment), and a new request moving through review ----
  set('advelig', 'el27', { title: 'FY' + fy + ' · Equity/capacity advance · ' + NAME, grantId: g, fy, method: 'Equity/capacity advance', eligibleBase: 480000, nonprofitOver500k: true, formSubmittedAt: addDays(t, -16), status: 'Approved', decidedAt: addDays(t, -9), decidedBy: 'Sample DBMS Reviewer', note: 'SAMPLE.' });
  set('advances', 'adv-prior', { title: 'FY' + (fy - 1) + ' · Equity/capacity advance · ' + NAME, grantId: g, fy: fy - 1, method: 'Equity/capacity advance', requestedAt: addDays(prevStart, 8), amount: 90000, purpose: 'Start-up costs (SAMPLE)', plannedIssue: addDays(prevStart, 14),
    programLeadReviewAt: addDays(prevStart, 10), programLeadBy: 'Sample Program Lead', fiscalLeadReviewAt: addDays(prevStart, 11), fiscalLeadBy: 'Sample Fiscal Lead', dbmsDecision: 'Approved', dbmsDecidedAt: addDays(prevStart, 13), dbmsBy: 'Sample DBMS Reviewer', comptrollerNotifiedAt: addDays(prevStart, 13),
    issuedAt: addDays(prevStart, 14), liquidated: 61000, returned: 0, reconciledAt: addDays(t, -3), note: 'SAMPLE: reconciled with $29,000 left over, which started the recoupment.' });
  set('advances', 'adv-current', { title: 'FY' + fy + ' · Equity/capacity advance · ' + NAME, grantId: g, fy, method: 'Equity/capacity advance', requestedAt: addDays(t, -4), amount: 85000, purpose: 'First-quarter costs (SAMPLE)', plannedIssue: addDays(t, 7),
    programLeadReviewAt: addDays(t, -2), programLeadBy: 'Sample Program Lead', fiscalLeadReviewAt: addDays(t, -1), fiscalLeadBy: 'Sample Fiscal Lead', note: 'SAMPLE: reviewed by both leads; waiting for the DBMS decision.' });
  set('recoup', 'rc1', { title: 'Unreconciled advance · ' + NAME, grantId: g, advanceId: PREFIX + 'adv-prior', type: 'Unreconciled advance', fy: fy - 1, determinedAt: addDays(t, -3), amount: 29000, status: 'Open', note: 'SAMPLE: the repayment request has not been issued yet.' });

  // ---- Monitoring ----
  set('meetings', 'mt1', { title: 'Monitoring meeting · ' + addDays(t, -2) + ' · ' + NAME, grantId: g, subId: sub, date: addDays(t, -2), type: 'Monitoring meeting', attendees: 'Sample Program Lead, Sample Subrecipient Director', notes: 'SAMPLE: reviewed staffing, referrals and the first invoice. No findings.', followUps: 'Send the signed insurance certificate', followUpDue: addDays(t, 12), status: 'Held' });
  set('meetings', 'mt2', { title: 'Check-in call · ' + addDays(t, -50) + ' · ' + NAME, grantId: g, subId: '', date: addDays(t, -50), type: 'Check-in call', attendees: 'Sample Program Lead, Sample Grantee', notes: 'SAMPLE: agreed the reporting calendar.', followUps: '', followUpDue: '', status: 'Held' });

  // ---- Indirect (MTDC): one month inside the cap, one over it ----
  set('indirectcalc', 'ic1', { title: m1 + ' · ' + NAME, grantId: g, period: m1, personnel: 22000, fringe: 6600, supplies: 1500, travel: 450, training: 0, contracts: 0, consultants: 0, otherDirect: 400, equipment: 0, capital: 0, rent: 0, participant: 0, patient: 0, tuition: 0, subawards: {}, claimed: 3000, creditApplied: 0, note: 'SAMPLE: claimed more than the rate allows, so the app flags it.' });
  set('indirectcalc', 'ic0', { title: m2 + ' · ' + NAME, grantId: g, period: m2, personnel: 20500, fringe: 6150, supplies: 1200, travel: 350, training: 0, contracts: 0, consultants: 0, otherDirect: 300, equipment: 0, capital: 0, rent: 0, participant: 0, patient: 0, tuition: 0, subawards: {}, claimed: 2800, creditApplied: 0, note: 'SAMPLE: within the cap.' });

  // ---- Insurance: one of each common state ----
  set('insurance', 'in1', { party: 'SAMPLE Neighborhood Health Collective', grantId: g, coverage: 'Commercial general liability', carrier: 'Sample Mutual', policyNo: 'SAMPLE-0001', executedAt: addDays(fyStart, 0), certReceivedAt: addDays(fyStart, 3), effective: fyStart, expires: fyEnd, status: 'Active', note: 'SAMPLE.' });
  set('insurance', 'in2', { party: 'SAMPLE Grantee Organization', grantId: g, coverage: 'Commercial general liability', executedAt: addDays(t, -6), status: 'Certificate needed', note: 'SAMPLE: certificate not received yet.' });
  set('insurance', 'in3', { party: 'SAMPLE Peer Recovery Network', grantId: g, coverage: 'Commercial general liability', executedAt: addDays(t, -20), status: 'Waiver requested', waiverRequestedAt: addDays(t, -4), note: 'SAMPLE: waiver decision pending.' });

  // ---- Closeout: opened early so the checklist and its dates can be seen ----
  set('closeoutrec', 'co1', { title: 'Closeout · ' + NAME, grantId: g, trigger: 'Period of performance end', periodEnd: fyEnd, steps: {}, granteeName: 'SAMPLE Grantee Organization' });
  return ops;
}

const isSampleId = (id) => String(id || '').indexOf(PREFIX) === 0;
const split = (path) => { const i = String(path).indexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; };

/** Adds (or refreshes) the sample records. Returns how many were written. */
async function load(store, today) {
  const groups = {};
  for (const o of build(today)) { const [coll, id] = split(o.path); (groups[coll] = groups[coll] || []).push({ id, data: o.data }); }
  let n = 0;
  for (const [coll, items] of Object.entries(groups)) { await store.importMany(coll, items, true); n += items.length; }
  return n;
}

/** Every record whose id starts with "demo-", in any collection (including anything added to the sample by hand). */
function present(store) {
  const out = [];
  for (const coll of ['grants', 'subs', 'budgetlines', 'tasks', 'epackages', 'advelig', 'advances', 'recoup', 'meetings', 'indirectcalc', 'insurance', 'closeoutrec', 'activity', 'monitoring', 'requests', 'positions', 'reports', 'amendments', 'invoices', 'drawdowns', 'timeeffort', 'measures']) {
    for (const d of store.list(coll, 100000)) if (isSampleId(d.id)) out.push([coll, d.id]);
  }
  // Anything someone added to the sample award by hand points back to it.
  for (const coll of ['tasks', 'epackages', 'advelig', 'advances', 'recoup', 'meetings', 'indirectcalc', 'insurance', 'closeoutrec', 'budgetlines', 'subs', 'monitoring', 'requests', 'positions', 'reports', 'amendments', 'invoices', 'drawdowns', 'timeeffort', 'measures', 'activity']) {
    for (const d of store.list(coll, 100000)) if (d.data && d.data.grantId === PREFIX + 'grant' && !isSampleId(d.id)) out.push([coll, d.id]);
  }
  return out;
}

async function remove(store) {
  const rows = present(store); let n = 0;
  for (const [coll, id] of rows) { await store.remove(coll, id); n++; }
  return n;
}

module.exports = { PREFIX, NAME, build, load, remove, present, isSampleId };
