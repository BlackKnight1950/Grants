'use strict';
/**
 * County forms, prefilled.
 *
 * The app knows each award's dates, amounts, advances, packages and closeout clocks. This module turns that into two things:
 *   catalog(): which County forms this award needs right now (and which are coming), and what is still missing from each.
 *   build():   the County's own template, filled in, ready to download, review, sign and send.
 *
 * The templates live in /forms and are the County's files, untouched. Cells and fields the County meant for signatures,
 * decisions or narrative answers are left blank on purpose. Nothing here is sent anywhere; the program lead sends it.
 */
const fs = require('fs');
const path = require('path');
const P = require('../app/policy-rules');
const X = require('./ooxml');

const DIR = path.join(__dirname, '..', 'forms');
const flat = (list) => list.map((d) => Object.assign({ id: d.id }, d.data));
const num = P.util.num;

// ---------------------------------------------------------------- small formatting helpers
const mdy = (s) => (/^\d{4}-\d{2}-\d{2}/.test(s || '') ? s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4) : '');
const moneyPlain = (n) => (Number.isFinite(+n) ? '$' + (+n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
const fyName = (fy) => (fy ? 'FY' + String(fy).slice(-2) : '');
const safe = (s) => String(s || '').replace(/[^A-Za-z0-9._ -]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60);
const periodRange = (p) => (p ? mdy(p + '-01') + '-' + mdy(P.util.monthEnd(p + '-01')) : '');
const addMonthsIso = P.util.addMonths;

// ---------------------------------------------------------------- the data one form needs
/** Everything the forms read, for one award. */
function gather(store, grantId, today, opts) {
  opts = opts || {};
  const grants = flat(store.list('grants'));
  const g = grants.find((x) => x.id === grantId);
  if (!g) return null;
  const docs = {}; store.list('settings').forEach((d) => { docs[d.id] = d.data; });
  const org = docs.org || {}; const settings = { policy: docs.policy || {} };
  const own = (coll) => flat(store.list(coll)).filter((r) => r.grantId === grantId);
  const c = {
    today, g, org, settings, cfg: P.cfg(settings), opts,
    subs: own('subs'), pkgs: own('epackages'), elig: own('advelig'), advs: own('advances'), recoup: own('recoup'), insurance: own('insurance'),
    meetings: own('meetings'), closeouts: own('closeoutrec'), calcs: own('indirectcalc'), budget: own('budgetlines'), invoices: own('invoices'),
    positions: own('positions'), reports: own('reports'), amendments: own('amendments')
  };
  c.allAdvs = flat(store.list('advances')); c.allGrants = grants; c.allElig = flat(store.list('advelig')); c.allRecoup = flat(store.list('recoup')); c.allPkgs = flat(store.list('epackages')); c.allInsurance = flat(store.list('insurance')); c.allMeetings = flat(store.list('meetings'));
  const sub = opts.sub ? c.subs.find((s) => s.id === opts.sub) : null;
  const passThrough = g.cchRole === 'Passing County money down to subrecipients';
  const orgName = org.orgName || 'Cook County Health';
  c.grantee = sub ? { name: sub.name || '', uei: sub.uei || '', supplierId: '' }
    : { name: g.granteeName || (passThrough ? '' : orgName), uei: g.granteeUei || org.uei || '', supplierId: g.supplierId || org.supplierId || '' };
  c.end = g.totalEnd || g.endDate || ''; c.start = g.totalStart || g.startDate || '';
  c.leadName = g.manager || ''; c.me = opts.me || '';
  return c;
}

const cityLine = (o) => o.address || '';
function ident(c) {
  const g = c.g; const o = c.org;
  return {
    program: g.name || '', programNo: g.programNo || '', agreementNo: g.awardRef || '', grantee: c.grantee.name, uei: c.grantee.uei, supplierId: c.grantee.supplierId,
    dept: o.deptName || 'Cook County Health', deptNo: o.deptNo || '', address: cityLine(o),
    contactName: o.contactName || g.manager || '', contactTitle: o.contactTitle || '', contactEmail: o.contactEmail || '', contactPhone: o.contactPhone || '',
    cfo: o.cfoName || '', cfoTitle: o.cfoTitle || '', fiscalLead: o.fiscalLeadName || '', lead: g.manager || '',
    termStart: mdy(c.start), termEnd: mdy(c.end), term: c.start && c.end ? mdy(c.start) + '-' + mdy(c.end) : '', risk: g.finalRisk || ''
  };
}

// ---------------------------------------------------------------- each form: what it fills, and what it still needs from you
// A "need" is { key, label, where }. `where` says which card in the Forms tab holds the answer ('org', 'award', or a record tab).
const need = (label, value, where) => ({ label, ok: !(value === undefined || value === null || value === ''), where: where || 'award' });
const missingOf = (arr) => arr.filter((n) => !n.ok).map((n) => ({ label: n.label, where: n.where }));

// ---- 02 Advance Payment Request (Excel)
function advanceRequest(c) {
  const i = ident(c); const cfg = c.cfg;
  const adv = (c.opts.rec && c.advs.find((a) => a.id === c.opts.rec)) || c.advs.filter((a) => !a.issuedAt && a.dbmsDecision !== 'Denied').sort((a, b) => (b.requestedAt || '').localeCompare(a.requestedAt || ''))[0] || null;
  const fy = adv ? adv.fy : P.fiscalYear(c.today);
  const el = c.elig.filter((e) => +e.fy === +fy).sort((a, b) => (b.decidedAt || '').localeCompare(a.decidedAt || ''))[0] || null;
  const prior = c.advs.filter((a) => a.id !== (adv && adv.id) && P.isIssued(a) && +a.fy === +fy);
  const lastPrior = prior.map((a) => a.issuedAt).filter(Boolean).sort().pop() || '';
  const priorTotal = prior.reduce((s, a) => s + num(a.amount), 0);
  const priorOpen = prior.reduce((s, a) => s + P.advOpen(a), 0);
  const d = P.fyDates(+fy, cfg);
  const method = adv ? adv.method : (el && el.method) || c.g.payMethod || '';
  const type = /Equity/.test(method) ? 'Equity/Capacity-Building' : (/Program/.test(method) ? 'Program-Driven' : '');
  const cap = el ? P.advCap(el, cfg) : '';
  const allocation = el ? num(el.fyBudget) || '' : '';
  const E = (ref, value, sheet) => ({ sheet: sheet || 'Form', ref, value });
  const edits = [
    E('B4', el && el.status === 'Approved' ? 'Yes' : ''), E('B5', type), E('B6', el && el.decidedAt ? mdy(el.decidedAt) : ''), E('B7', el && el.refNo || ''),
    E('B8', mdy(c.today)), E('B9', i.program), E('B10', i.programNo), E('B11', i.agreementNo), E('B12', i.grantee), E('B13', i.supplierId),
    E('B14', i.dept), E('B15', i.deptNo), E('B16', fyName(fy)), E('B17', adv && adv.plannedIssue ? mdy(adv.plannedIssue) : ''),
    E('B18', allocation), E('B19', cap), E('B20', adv ? num(adv.amount) || '' : ''),
    (lastPrior ? E('B22', mdy(lastPrior)) : { sheet: 'Form', ref: 'B22', value: '', clear: true }), E('B23', priorTotal), E('B24', priorOpen), E('B26', mdy(/Equity/.test(method) ? d.end : d.processedBy)),
    E('B5', i.cfo, 'Certifications'), E('B7', i.cfoTitle, 'Certifications'), E('B11', i.lead, 'Certifications'), E('B14', i.fiscalLead || (adv && adv.fiscalLeadBy) || '', 'Certifications')
  ];
  return {
    edits, title: 'Advance Payment Request', filename: 'Advance_Payment_Request_' + safe(i.program) + '_' + fyName(fy) + '.xlsx',
    checks: [need('An approved advance eligibility determination for ' + fyName(fy), el && el.status === 'Approved' ? 'y' : '', 'advances'), need('The advance amount', adv && adv.amount, 'advances'),
      need('County GL program number', i.programNo), need('Grant agreement number', i.agreementNo), need('Grantee supplier / ID number', i.supplierId), need('County department number', i.deptNo, 'org'),
      need('Chief financial officer name', i.cfo, 'org'), need('Fiscal lead name', i.fiscalLead, 'org'), need('Eligibility approval reference from DBMS', el && el.refNo, 'advances'), need('Total fiscal-year budget', allocation, 'advances')],
    leave: ['Both signatures and their dates', 'The DBMS Review tab (DBMS completes it)']
  };
}

// ---- 01 Advance Payment Eligibility Form (PDF)
function advanceEligibility(c) {
  const i = ident(c); const cfg = c.cfg;
  const fy = (c.opts.fy && +c.opts.fy) || P.fiscalYear(c.today);
  const el = c.elig.filter((e) => +e.fy === +fy)[0] || null;
  const method = (el && el.method) || c.g.payMethod || '';
  const f = [];
  const t = (name, value) => f.push({ name, value });
  t('ProgramBased EquityCapacityBuildingGrantee Organization Name', i.grantee);
  t('ProgramBased EquityCapacityBuildingGrantee Organization Representativ', i.cfo);
  t('Representative Title', i.cfoTitle);
  f.push({ name: 'ProgramBased', value: /Program/.test(method) });
  f.push({ name: 'EquityCapacityBuilding', value: /Equity/.test(method) });
  t('Program Name', i.program); t('Program GL Number', i.programNo); t('County Department Name', i.dept); t('County Department Number', i.deptNo);
  t('Grant Agreement Number', i.agreementNo); t('Agreement Term Start', i.termStart); t('Agreement Term End', i.termEnd); t('Applicable Fiscal Year', fyName(fy));
  t('Total Fiscal Year Budget', el && num(el.fyBudget) ? moneyPlain(num(el.fyBudget)).slice(1) : '');
  t('Requested Advance Limit', el && num(el.eligibleBase) ? moneyPlain(P.advCap(el, cfg)).slice(1) : '');
  t('Percent of Fiscal Year Budget Requested', el && num(el.fyBudget) && num(el.eligibleBase) ? (Math.round(P.advCap(el, cfg) / num(el.fyBudget) * 1000) / 10) + '%' : '');
  t('Program Lead Name', i.lead); t('Fiscal Lead Name', i.fiscalLead);
  return {
    pdf: f, title: 'Advance Payment Eligibility Form', filename: 'Advance_Eligibility_' + safe(i.program) + '_' + fyName(fy) + '.pdf',
    checks: [need('Advance type (program-based or equity/capacity)', method, 'award'), need('Total fiscal-year budget', el && num(el.fyBudget) || '', 'advances'), need('Eligible budgeted costs', el && num(el.eligibleBase) || '', 'advances'),
      need('County GL program number', i.programNo), need('Grant agreement number', i.agreementNo), need('County department number', i.deptNo, 'org'), need('Chief financial officer name and title', i.cfo && i.cfoTitle ? 'y' : '', 'org')],
    leave: ['The five narrative answers (why reimbursement is not enough, which costs, capacity and cash flow, spend rate, tracking)', 'The documents checklist, the certification tick and the signatures', 'The DBMS section']
  };
}

// ---- 04-05 Expense Report Package (Excel)
function expensePackage(c) {
  const i = ident(c); const cfg = c.cfg;
  const periods = P.packagePeriods(c.g, c.today, c.settings);
  const submitted = new Set(c.pkgs.filter((p) => p.submittedAt).map((p) => p.period));
  const period = c.opts.period || periods.find((p) => !submitted.has(p)) || periods[periods.length - 1] || P.util.ym(c.today);
  const pkg = c.pkgs.find((p) => p.period === period) || null;
  const rows = c.budget; const gataRows = {};
  rows.forEach((r) => { const cat = P.gataOf(r.category); gataRows[cat] = gataRows[cat] || { approved: 0, expended: 0 }; gataRows[cat].approved += num(r.approved); gataRows[cat].expended += num(r.expended); });
  const IV = 'Itemized Invoice Report'; const ES = 'Expense Summary Report';
  const method = c.g.payMethod || '';
  const edits = [
    { sheet: IV, ref: 'C7', value: i.grantee }, { sheet: IV, ref: 'C8', value: i.address }, { sheet: IV, ref: 'C9', value: i.program },
    { sheet: IV, ref: 'E9', value: i.term }, { sheet: IV, ref: 'C10', value: i.uei }, { sheet: IV, ref: 'E10', value: i.agreementNo },
    { sheet: IV, ref: 'C11', value: periodRange(period) }, { sheet: IV, ref: 'E11', value: mdy(c.today) },
    { sheet: ES, ref: 'B2', value: method === 'Reimbursement' ? 'Reimbursement' : '' },
    { sheet: ES, ref: 'C45', value: i.cfo }, { sheet: ES, ref: 'C50', value: i.programNo }, { sheet: ES, ref: 'F50', value: i.risk },
    { sheet: ES, ref: 'C52', value: i.dept }, { sheet: ES, ref: 'F52', value: i.deptNo }, { sheet: ES, ref: 'C53', value: i.lead }, { sheet: ES, ref: 'C54', value: i.fiscalLead }
  ];
  // Approved budget and the balance left by County category: the 16 categories are rows 13 to 28, in the County's order.
  P.GATA.forEach((cat, k) => {
    const r = gataRows[cat]; if (!r) return;
    edits.push({ sheet: ES, ref: 'C' + (13 + k), value: Math.round(r.approved * 100) / 100 });
    edits.push({ sheet: ES, ref: 'D' + (13 + k), value: Math.round((r.approved - r.expended) * 100) / 100 });
  });
  // Non-payroll invoices received in the period (the report holds 48 lines).
  const invs = c.invoices.filter((x) => x.invDate && P.util.ym(x.invDate) === period && x.status !== 'Rejected').sort((a, b) => a.invDate.localeCompare(b.invDate)).slice(0, 48);
  invs.forEach((x, k) => {
    const r = 14 + k;
    edits.push({ sheet: IV, ref: 'B' + r, value: x.party || '' }, { sheet: IV, ref: 'D' + r, value: mdy(x.invDate) }, { sheet: IV, ref: 'G' + r, value: num(x.amount) }, { sheet: IV, ref: 'H' + r, value: num(x.amount) });
  });
  // Advance drawdown details, if an advance is open.
  const open = c.advs.filter((a) => P.isIssued(a));
  const fy = P.fiscalYear(period + '-01');
  const fyAdv = open.filter((a) => +a.fy === fy);
  if (fyAdv.length) {
    const prov = fyAdv.reduce((s, a) => s + num(a.amount), 0); const liq = fyAdv.reduce((s, a) => s + num(a.liquidated), 0);
    edits.push({ sheet: ES, ref: 'F35', value: prov }, { sheet: ES, ref: 'F36', value: liq }, { sheet: ES, ref: 'B34', value: /Equity/.test(fyAdv[0].method || '') ? 'Equity/Capacity-Based Advance' : 'Program-Based Advance' });
  }
  return {
    edits, title: 'Expense Report Package', filename: 'Expense_Report_Package_' + safe(i.program) + '_' + period + '.xlsx', period, periods,
    checks: [need('Grantee name', i.grantee, 'award'), need('Grant agreement number', i.agreementNo), need('County GL program number', i.programNo), need('Approved budget by category', rows.length ? 'y' : '', 'budget'),
      need('Invoices for ' + period, invs.length ? 'y' : '', 'cash'), need('County department number', i.deptNo, 'org'), need('Chief financial officer name', i.cfo, 'org'), need('Fiscal lead name', i.fiscalLead, 'org')],
    leave: ['The Payroll Report (names, wages, hours). The app does not hold payroll detail', 'Payment dates and check or EFT numbers on each invoice line', 'The Indirect Cost Rate Calculations tab. Use the Indirect (MTDC) tab in the app for the numbers', 'The Expense Type drop-down, the CFO signature and every approval line']
  };
}

// ---- 14 Insurance Waiver Request (PDF)
function insuranceWaiver(c) {
  const i = ident(c);
  const rec = (c.opts.rec && c.insurance.find((x) => x.id === c.opts.rec)) || c.insurance.find((x) => x.waiverRequestedAt && !x.waiverDecision) || c.insurance.find((x) => !x.certReceivedAt) || c.insurance[0] || null;
  const f = [];
  const t = (name, value) => f.push({ name, value });
  t('ResponseGrantee Name', rec && rec.party || i.grantee); t('ResponseDepartment Name', i.dept); t('ResponseUEI if applicable', i.uei); t('ResponseDepartment Number', i.deptNo);
  t('ResponseDepartment Contact Name', i.contactName); t('ResponseDepartment Contact Title', i.contactTitle); t('ResponseDepartment Contact Email', i.contactEmail); t('ResponseDepartment Contact Phone', i.contactPhone);
  t('ResponseProgram Name', i.program); t('ResponseGrantaward no if assigned', i.agreementNo); t('ResponseProgram Number', i.programNo);
  t('ResponsePeriod of performance', i.termStart && i.termEnd ? i.termStart + ' to ' + i.termEnd : '');
  t('Coverage requested for waiver', rec && rec.coverage || '');
  t('Written justificationRow1', rec && rec.waiverReason || '');
  t('Grantee responseGrantee Contact Name', ''); t('Grantee responseDate', '');
  if (rec && rec.fiscalAgent) { t('Fiscal Agent Name', rec.fiscalAgent); }
  f.push({ name: 'OCFO approval documented', value: !!(rec && rec.fiscalAgentOcfoAt) }); f.push({ name: 'Fiscal agent arrangement documented', value: !!(rec && rec.fiscalAgentDocAt) });
  return {
    pdf: f, title: 'Insurance Waiver Request', filename: 'Insurance_Waiver_Request_' + safe(rec && rec.party || i.program) + '.pdf', rec: rec && rec.id,
    checks: [need('Which party and which coverage the waiver is for', rec && rec.coverage, 'insurance'), need('Written justification', rec && rec.waiverReason, 'insurance'), need('County department number', i.deptNo, 'org'), need('Department contact name, title, email and phone', i.contactName && i.contactEmail && i.contactPhone ? 'y' : '', 'org'), need('Program number', i.programNo)],
    leave: ['The insurance type, limits and terms the agreement requires', 'The grantee response and signature', 'The Risk Management and Department Legal consultation lines', 'The reviewer decision (the Board of Finance decides)']
  };
}

// ---- 10 Grantee Closeout Cover Sheet and Checklist (Word)
function closeoutCover(c) {
  const i = ident(c); const rec = c.closeouts[0] || null; const steps = (rec && rec.steps) || {};
  const done = (k) => !!(steps[k] && steps[k].done); const na = (k) => !!(steps[k] && steps[k].na);
  const cells = [];
  const set = (t, r, col, text) => { if (text !== '' && text !== undefined && text !== null) cells.push({ t, r, c: col, text }); };
  set(0, 1, 1, (rec && rec.granteeName) || i.grantee); set(0, 2, 1, i.uei); set(0, 3, 1, i.risk); set(0, 4, 1, i.programNo); set(0, 5, 1, i.program); set(0, 6, 1, i.dept);
  set(0, 8, 1, rec && rec.issuesNote || '');
  set(1, 2, 1, mdy(c.start)); set(1, 2, 3, mdy(c.end));
  set(1, 4, 3, rec && rec.outcomesNote || '');
  const reasonMap = { 'Scope is complete': 'Scope is Complete', 'Funds fully expended': 'Funds Fully Expended', 'Agreement ending': 'Agreement Ending', 'Breach of agreement': 'Breach of Agreement' };
  const tick = (t, r, col, from) => cells.push({ t, r, c: col, replace: [from, from.replace('☐', '☒')] });
  // checklist rows: [table, row, step key]  (cells 0 = Yes, 1 = N/A)
  const rowsMap = [[2, 2, 'payreq'], [2, 3, 'payreq'], [2, 4, 'proofpay'], [2, 5, 'nicra'], [2, 7, 'ebs'], [2, 9, 'reconcile'], [2, 10, 'recoup'], [2, 11, 'je'], [3, 1, 'metrics'], [3, 2, 'metrics'], [4, 2, 'agreement'], [4, 3, 'agreement'], [4, 5, 'riskdocs'], [4, 7, 'monitordocs'], [4, 9, 'retain'], [4, 10, 'retain'], [4, 12, 'noticepdf'], [4, 13, 'extforms']];
  rowsMap.forEach(([t, r, k]) => { if (done(k)) cells.push({ t, r, c: 0, text: '☒' }); else if (na(k)) cells.push({ t, r, c: 1, text: '☒' }); });
  set(5, 1, 1, c.me || ''); set(5, 3, 1, mdy(c.today));
  const reason = rec && rec.trigger || '';
  return {
    docx: { cells, tokens: { '[Department Contact Name]': i.contactName, '[Department Contact Email]': i.contactEmail } }, outcomes: rec && rec.outcomesMet, reason, title: 'Grantee Closeout Cover Sheet and Checklist',
    filename: P.coverSheetName(i.program, (rec && rec.granteeName) || i.grantee).replace(/[^A-Za-z0-9._ -]+/g, '').replace(/\s+/g, '_') + '.docx',
    checks: [need('Grantee name', (rec && rec.granteeName) || i.grantee, 'award'), need('Program number', i.programNo), need('Grantee risk level from the Comptroller', i.risk, 'award'), need('Program description and outcomes (Section 2)', rec && rec.outcomesNote, 'closeout'), need('Reason for closeout', reason, 'closeout')],
    leave: ['Section 2 program description and the outcomes from the grant agreement', 'The document locations in each checklist row', 'Section 6 signature']
  };
}

// ---- 11 Grantee Closeout Email (Word)
function closeoutEmail(c) {
  const i = ident(c);
  const rec = c.closeouts[0] || null;
  const d = c.end ? P.closeoutDates(c.end, c.settings) : null;
  const tokens = {
    '[Department Contact Name]': i.contactName, '[Title]': i.contactTitle, '[Department Name]': i.dept, '[Email Address]': i.contactEmail, '[Phone Number]': i.contactPhone,
    '[Department Contact Email]': i.contactEmail, '[Department Contact Phone]': i.contactPhone
  };
  const subject = 'Subject: ' + i.program + ': ' + ((rec && rec.granteeName) || i.grantee || 'Grantee Name') + ' - Grantee Closeout Notification';
  return {
    docx: { tokens, replace: [['Subject: Program Name: Grantee Name - Grantee Closeout Notification', subject]] }, title: 'Grantee Closeout Email', filename: 'Closeout_Email_' + safe(i.program) + '.docx',
    notice: d && d.notice,
    checks: [need('Department contact name, title, email and phone', i.contactName && i.contactEmail && i.contactPhone && i.contactTitle ? 'y' : '', 'org'), need('Grantee name', (rec && rec.granteeName) || i.grantee, 'award')],
    leave: ['The closeout deadlines in the body. Check them against the Closeout manual before sending']
  };
}

// ---- 07 Recoupment Notification Templates (Word)
function recoupNotices(c) {
  const i = ident(c); const r = (c.opts.rec && c.recoup.find((x) => x.id === c.opts.rec)) || c.recoup.find((x) => !x.initiatedAt) || c.recoup[0] || null;
  const adv = r && r.advanceId ? c.advs.find((a) => a.id === r.advanceId) : null;
  const amt = r ? moneyPlain(num(r.amount)) : '';
  const due = r && r.initiatedAt ? mdy(P.util.addDays(r.initiatedAt, c.cfg.repayDays)) : '';
  const basis = r ? (r.type || '') : '';
  const lead = [i.lead, i.contactTitle, i.contactEmail, i.contactPhone].filter(Boolean).join(', ');
  const payDates = r && r.paymentRef || '';
  const tokens = {
    '[DATE]': mdy(c.today), '[GRANTEE CONTACT NAME]': i.cfo || i.grantee, '[PROGRAM/GRANT ID: PROGRAM NAME]': [i.programNo, i.program].filter(Boolean).join(': '),
    '[GRANT AGREEMENT NUMBER]': i.agreementNo, '[GRANT AGREEMENT NUMBER': i.agreementNo, '[RECOUPMENT AMOUNT]': amt, '[TOTAL AMOUNT]': amt, '[REPAYMENT DUE DATE]': due,
    '[DEPARTMENT LEADERSHIP NAME]': '', '[DEPARTMENT]': i.dept, '[DEPARTMENT NAME]': i.dept, '[GRANTEE NAME]': i.grantee, '[GRANTEE LEGAL NAME]': i.grantee,
    '[SUPPLIER/GRANTEE ID]': i.supplierId, '[START DATE TO END DATE]': i.termStart && i.termEnd ? i.termStart + ' to ' + i.termEnd : '', '[AMOUNT]': '',
    '[DEPARTMENT CONTACT NAME AND EMAIL]': [i.contactName, i.contactEmail].filter(Boolean).join(', '), '[DEPARTMENT CONTACT NAME]': i.contactName,
    '[NAME, TITLE, EMAIL, AND PHONE]': [i.contactName, i.contactTitle, i.contactEmail, i.contactPhone].filter(Boolean).join(', '),
    '[CHECK / ELECTRONIC TRANSFER / OTHER COUNTY-APPROVED METHOD]': r && r.repayMethod || '',
    '[FACTUAL EXPLANATION OF HOW THE AMOUNT WAS DETERMINED]': r && r.explanation || ''
  };
  const cells = [];
  const set = (t, row, col, text) => { if (text !== '' && text !== undefined && text !== null) cells.push({ t, r: row, c: col, text }); };
  set(1, 0, 1, mdy(c.today)); set(1, 4, 1, [i.programNo, i.program].filter(Boolean).join(': ')); set(1, 5, 1, i.agreementNo);
  set(2, 0, 1, amt); set(2, 1, 1, basis); set(2, 2, 1, r && r.explanation || '');
  set(3, 0, 1, mdy(c.today)); set(3, 4, 1, ''); set(3, 5, 1, [i.programNo, i.program].filter(Boolean).join(': ')); set(3, 6, 1, i.grantee); set(3, 7, 1, i.supplierId);
  set(4, 0, 1, i.agreementNo); set(4, 1, 1, i.termStart && i.termEnd ? i.termStart + ' to ' + i.termEnd : ''); set(4, 2, 1, moneyPlain(num(c.g.amount)));
  set(4, 3, 1, adv ? 'Advance' : ''); set(4, 4, 1, payDates); set(4, 5, 1, amt); set(4, 6, 1, basis); set(4, 8, 1, due); set(4, 9, 1, r && r.repayMethod || ''); set(4, 10, 1, [i.contactName, i.contactTitle, i.contactEmail, i.contactPhone].filter(Boolean).join(', '));
  if (r && r.acctRef) set(6, 4, 1, r.acctRef);
  return {
    docx: { cells, tokens }, title: 'Recoupment Notification Templates', filename: 'Recoupment_Notices_' + safe(i.program) + '.docx', rec: r && r.id,
    checks: [need('A recoupment record with the amount and the basis', r && num(r.amount) ? 'y' : '', 'recoup'), need('How the amount was worked out', r && r.explanation, 'recoup'), need('Payment dates and identifiers', r && r.paymentRef, 'recoup'), need('Department contact name, title, email, phone', i.contactName && i.contactEmail ? 'y' : '', 'org'), need('Grant agreement number', i.agreementNo)],
    leave: ['The repayment due date (it starts when the notice is sent)', 'Who signs for Department leadership', 'The payee and remittance instructions', 'The fund, office, object and ledger numbers unless you recorded an accounting reference']
  };
}

// ---- 08 Performance Monitoring Meeting Guide (Word)
function monitoringGuide(c) {
  const i = ident(c); const sub = c.opts.sub ? c.subs.find((s) => s.id === c.opts.sub) : null;
  const risk = sub && sub.risk && sub.risk !== 'Not assessed' ? sub.risk : i.risk;
  const mon = P.awardMonitoring(c.g, c.meetings, c.today);
  const date = (sub ? P.nextMonitorDate(sub.lastMonitored, sub.risk, sub.start) : mon.next) || c.today;
  const cells = [];
  const set = (r, text) => { if (text) cells.push({ t: 0, r, c: 1, text }); };
  set(0, i.program); set(1, sub ? sub.name : i.grantee); set(2, i.agreementNo); set(3, mdy(date)); set(5, risk ? String(risk).toUpperCase() : ''); set(6, [i.lead, c.org.contactTitle].filter(Boolean).join(', '));
  return {
    docx: { cells }, title: 'Performance Monitoring Meeting Guide', filename: 'Monitoring_Meeting_Guide_' + safe(sub ? sub.name : i.program) + '.docx',
    checks: [need('Grantee name', sub ? sub.name : i.grantee, 'award'), need('Grant agreement number', i.agreementNo), need('Risk level from the Comptroller', risk, 'award')],
    leave: ['The discussion notes and the action items. Fill them in the meeting, then record the meeting in the Monitoring tab']
  };
}

// ---- 09 Grantee Self-Assessment (Excel)
function selfAssessment(c) {
  const i = ident(c); const S = 'Grantee Information';
  const edits = [
    { sheet: S, ref: 'D6', value: i.grantee }, { sheet: S, ref: 'D7', value: i.uei }, { sheet: S, ref: 'D9', value: i.contactName }, { sheet: S, ref: 'D10', value: i.contactEmail },
    { sheet: S, ref: 'D11', value: String(i.contactPhone || '').replace(/\D/g, '') ? Number(String(i.contactPhone).replace(/\D/g, '')) : '' }, { sheet: S, ref: 'D12', value: i.program },
    { sheet: S, ref: 'D13', value: num(c.g.amount) || '' }, { sheet: S, ref: 'D14', value: c.g.fundSource || '' }
  ];
  return {
    edits, title: 'Grantee Self-Assessment', filename: 'Grantee_Self_Assessment_' + safe(i.program) + '.xlsx',
    checks: [need('Organization name', i.grantee, 'award'), need('Contact name, email and phone', i.contactName && i.contactEmail && i.contactPhone ? 'y' : '', 'org'), need('Fund source', c.g.fundSource, 'award')],
    leave: ['Organization type, and every answer on the Experience, Policies and Procedures and Financial Audit tabs', 'The certification. The score sets the risk level, so the grantee answers it itself']
  };
}

// ---- 13 Budget Form and Narrative Workbook (Excel)
function budgetWorkbook(c) {
  const i = ident(c); const g = c.g; const G = 'G_Grant_Info';
  const years = c.start && c.end ? Math.max(1, Math.round(P.util.diffDays(c.start, c.end) / 365)) : '';
  const opt = g.indirectOption || '';
  const edits = [
    { sheet: G, ref: 'B2', value: i.dept }, { sheet: G, ref: 'B3', value: i.agreementNo }, { sheet: G, ref: 'B4', value: i.grantee }, { sheet: G, ref: 'B5', value: i.uei }, { sheet: G, ref: 'B6', value: years },
    { sheet: 'G_Certification', ref: 'B5', value: i.grantee }, { sheet: 'G_Certification', ref: 'B6', value: i.grantee },
    { sheet: 'G_Certification', ref: 'C5', value: i.cfoTitle }, { sheet: 'G_Certification', ref: 'D5', value: i.cfo }
  ];
  if (/de minimis|15/i.test(opt)) edits.push({ sheet: 'G_Indirect_Options', ref: 'A2', value: 'Y' }, { sheet: 'G_Indirect_Options', ref: 'A3', value: 'N' }, { sheet: 'G_Indirect_Options', ref: 'A4', value: 'N' });
  else if (/NICRA/i.test(opt)) edits.push({ sheet: 'G_Indirect_Options', ref: 'A2', value: 'N' }, { sheet: 'G_Indirect_Options', ref: 'A3', value: 'Y' }, { sheet: 'G_Indirect_Options', ref: 'A4', value: 'N' });
  else if (/none|no indirect/i.test(opt)) edits.push({ sheet: 'G_Indirect_Options', ref: 'A2', value: 'N' }, { sheet: 'G_Indirect_Options', ref: 'A3', value: 'N' }, { sheet: 'G_Indirect_Options', ref: 'A4', value: 'Y' });
  // Personnel, year 1: titles and time only. The app holds no names, and wages only if you typed them.
  const pos = c.positions.slice(0, 40);
  pos.forEach((p, k) => {
    const r = 5 + k; edits.push({ sheet: 'G_Personnel', ref: 'B' + r, value: p.title || '' });
    if (num(p.salary)) { edits.push({ sheet: 'G_Personnel', ref: 'C' + r, value: num(p.salary) }, { sheet: 'G_Personnel', ref: 'D' + r, value: 'Yr.' }); }
    if (num(p.fte)) edits.push({ sheet: 'G_Personnel', ref: 'E' + r, value: num(p.fte) });
  });
  return {
    edits, title: 'Budget Form and Narrative Workbook', filename: 'Budget_Form_and_Narrative_' + safe(i.program) + '.xlsx',
    checks: [need('Grant agreement or open call number', i.agreementNo), need('County department', i.dept, 'org'), need('Indirect cost option', g.indirectOption, 'award'), need('Positions for the personnel tab', pos.length ? 'y' : '', 'requests')],
    leave: ['Every budget category tab: line items, narrative and justification', 'The indirect rate details if you use a NICRA', 'The certification names, signatures and dates', 'The R_ tabs are for the County reviewer']
  };
}

// ---------------------------------------------------------------- the library
const FORMS = [
  { id: 'self-assessment', no: '09', file: 'self-assessment.xlsx', ext: 'xlsx', build: selfAssessment, to: 'Keep with the award file and give the score to DBMS', who: 'Grantee and program lead', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { id: 'budget-workbook', no: '13', file: 'budget-workbook.xlsx', ext: 'xlsx', build: budgetWorkbook, to: 'Send to DBMS with the application or the budget change', who: 'Program lead and grantee', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { id: 'advance-eligibility', no: '01', file: 'advance-eligibility.pdf', ext: 'pdf', build: advanceEligibility, to: 'Send to DBMS for an eligibility decision', who: 'Grantee CFO and program lead', mime: 'application/pdf' },
  { id: 'advance-request', no: '02', file: 'advance-request.xlsx', ext: 'xlsx', build: advanceRequest, to: 'Send to DBMS after eligibility is approved', who: 'Grantee CFO, program lead and fiscal lead', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { id: 'expense-package', no: '04-05', file: 'expense-package.xlsx', ext: 'xlsx', build: expensePackage, to: 'Send to the program lead for review; the fiscal lead approves', who: 'Grantee CFO', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { id: 'monitoring-guide', no: '08', file: 'monitoring-guide.docx', ext: 'docx', build: monitoringGuide, to: 'Keep with the award file (3 years)', who: 'Program lead', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  { id: 'insurance-waiver', no: '14', file: 'insurance-waiver.pdf', ext: 'pdf', build: insuranceWaiver, to: 'Send to the Board of Finance through DBMS', who: 'Program lead', mime: 'application/pdf' },
  { id: 'recoupment-notices', no: '07', file: 'recoupment-notices.docx', ext: 'docx', build: recoupNotices, to: 'Template 1 goes to the grantee; Template 2 goes to DBMS, copying the Comptroller', who: 'Department leadership signs', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  { id: 'closeout-email', no: '11', file: 'closeout-email.docx', ext: 'docx', build: closeoutEmail, to: 'Email to the grantee', who: 'Program lead', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  { id: 'closeout-cover-sheet', no: '10', file: 'closeout-cover-sheet.docx', ext: 'docx', build: closeoutCover, to: 'Upload to the Grants Management SharePoint', who: 'Program lead', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }
];
const REFERENCE = [
  { id: 'advance-review-checklist', no: '03', file: 'advance-review-checklist.pdf', ext: 'pdf', title: 'Advance Eligibility Review Checklist', note: 'What the County checks on your advance eligibility form. Read it before you send.', mime: 'application/pdf' },
  { id: 'expense-review-checklist', no: '06', file: 'expense-review-checklist.pdf', ext: 'pdf', title: 'Expense Report Review Checklist', note: 'The 17 things the County checks on each expense package. Read it before you send.', mime: 'application/pdf' },
  { id: 'closeout-manual', no: '12', file: 'closeout-manual.docx', ext: 'docx', title: 'Grantee Closeout Manual', note: 'The County\'s step-by-step closeout manual.', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }
];
const byId = (id) => FORMS.find((f) => f.id === id) || REFERENCE.find((f) => f.id === id) || null;

/** Build one form. Returns { buffer, filename, mime } or throws an Error with a message fit for the screen. */
async function build(store, id, grantId, today, opts) {
  const f = byId(id); if (!f) { const e = new Error('Unknown form.'); e.status = 404; throw e; }
  const tpl = fs.readFileSync(path.join(DIR, f.file));
  if (!f.build) return { buffer: tpl, filename: f.file, mime: f.mime };      // reference copies go out blank
  const c = gather(store, grantId, today, opts); if (!c) { const e = new Error('Choose an award first.'); e.status = 404; throw e; }
  const r = f.build(c);
  let buffer;
  if (f.ext === 'xlsx') buffer = await X.fillXlsx(tpl, r.edits.filter((e) => e.clear || (e.value !== '' && e.value !== undefined && e.value !== null)));
  else if (f.ext === 'docx') buffer = await X.fillDocx(tpl, r.docx);
  else buffer = await X.fillPdf(tpl, r.pdf);
  return { buffer, filename: r.filename, mime: f.mime };
}

// ---------------------------------------------------------------- which forms does this award need?
const sev = { now: 0, late: 0, soon: 1, optional: 2, later: 3, done: 4, na: 5 };
/** Status per form for one award. status: late | now | soon | later | optional | done | na. */
function catalog(store, grantId, today, opts) {
  const c = gather(store, grantId, today, opts || {}); if (!c) return null;
  const g = c.g; const cov = P.coverage(g, c.settings); const covered = cov.status !== 'not';   // 'confirm' still gets its forms, with a banner
  const out = []; const end = c.end;
  const push = (f, status, why, extra) => {
    const r = f.build(c); const miss = missingOf(r.checks);
    out.push(Object.assign({ id: f.id, no: f.no, title: r.title, ext: f.ext, to: f.to, who: f.who, status, why, missing: miss, leave: r.leave, filename: r.filename }, extra || {}));
  };
  const F = (id) => FORMS.find((x) => x.id === id);
  const notCovered = !covered ? (cov.status === 'confirm' ? 'The County policy may apply here. ' + cov.reason : 'The County policy does not apply to this award. ' + cov.reason) : '';

  // 09 self-assessment
  if (!covered) push(F('self-assessment'), 'na', notCovered);
  else if (g.riskScore !== undefined && g.riskScore !== '' && g.riskScore !== null) push(F('self-assessment'), 'done', 'Score recorded: ' + g.riskScore + '. DBMS and the Comptroller set the final risk level.');
  else push(F('self-assessment'), 'now', 'Complete it before the agreement is signed. Its score is what sets the monitoring schedule.');
  // 13 budget workbook
  if (!covered) push(F('budget-workbook'), 'na', notCovered);
  else if (!c.budget.length) push(F('budget-workbook'), 'now', 'No approved budget is in the app yet. This is the County\'s budget form, so start here and then enter the same numbers on the Budget tab.');
  else push(F('budget-workbook'), 'optional', 'Use it when you propose a budget change or a renewal.');
  // 01 + 02 advances
  const fy = P.fiscalYear(today);
  const eligNow = c.elig.filter((e) => +e.fy === fy)[0];
  const pendingAdv = c.advs.filter((a) => !a.issuedAt && a.dbmsDecision !== 'Denied');
  if (!covered) { push(F('advance-eligibility'), 'na', notCovered); push(F('advance-request'), 'na', notCovered); }
  else {
    if (eligNow && eligNow.status === 'Approved') push(F('advance-eligibility'), 'done', 'Approved for ' + fyName(fy) + (eligNow.decidedAt ? ' on ' + mdy(eligNow.decidedAt) : '') + '.');
    else if (eligNow && eligNow.formSubmittedAt) push(F('advance-eligibility'), 'soon', 'Sent ' + mdy(eligNow.formSubmittedAt) + '. Waiting on DBMS. Record their answer on the Advances tab.');
    else if (/advance/i.test(g.payMethod || '')) push(F('advance-eligibility'), 'now', 'You plan to be paid by advance, and DBMS must approve eligibility first.');
    else push(F('advance-eligibility'), 'optional', 'Only if you want an advance instead of waiting for reimbursement. Without it, you are paid by reimbursement.');
    if (pendingAdv.length && eligNow && eligNow.status === 'Approved') push(F('advance-request'), 'now', 'An advance of ' + moneyPlain(num(pendingAdv[0].amount)) + ' is waiting to be requested.', { rec: pendingAdv[0].id, recs: pendingAdv.map((a) => ({ id: a.id, label: (a.title || 'Advance') + ' · ' + moneyPlain(num(a.amount)) })) });
    else if (pendingAdv.length) push(F('advance-request'), 'later', 'Needs an approved eligibility first.');
    else push(F('advance-request'), 'later', 'Appears once you add an advance on the Advances tab and eligibility is approved.');
  }
  // 04-05 expense package
  if (!covered) push(F('expense-package'), 'na', notCovered);
  else {
    const periods = P.packagePeriods(g, today, c.settings);
    const sent = new Set(c.pkgs.filter((p) => p.submittedAt).map((p) => p.period));
    const open = periods.filter((p) => !sent.has(p));
    if (!periods.length) push(F('expense-package'), 'later', 'Starts when the first reporting month ends.', { periods: [] });
    else if (open.length) {
      const first = open[0]; const due = P.pkgDueDate(first); const late = today > due;
      push(F('expense-package'), late ? 'late' : (P.util.diffDays(today, due) <= 14 ? 'now' : 'soon'), (late ? 'Late: ' : '') + 'Package for ' + first + ' is due ' + mdy(due) + (open.length > 1 ? '. ' + (open.length - 1) + ' more month' + (open.length > 2 ? 's' : '') + ' are also open.' : '.'), { due, period: first, periods: open });
    } else push(F('expense-package'), 'done', 'Every month so far has been sent. The next one opens when the month ends.', { periods: periods.slice(-6) });
  }
  // 14 insurance waiver
  const waiverOpen = c.insurance.find((x) => x.waiverRequestedAt && !x.waiverDecision);
  const waiverNeeded = c.insurance.find((x) => !x.waiverRequestedAt && !x.certReceivedAt && x.status === 'Waiver needed');
  if (!covered) push(F('insurance-waiver'), 'na', notCovered);
  else if (waiverOpen) push(F('insurance-waiver'), 'soon', 'A waiver was requested ' + mdy(waiverOpen.waiverRequestedAt) + ' and has no decision yet. Record the Board of Finance answer on the Insurance tab.', { rec: waiverOpen.id });
  else if (waiverNeeded) push(F('insurance-waiver'), 'now', waiverNeeded.party + ' cannot meet the insurance requirement. Ask for a waiver.', { rec: waiverNeeded.id });
  else push(F('insurance-waiver'), 'optional', 'Only if a grantee or vendor cannot carry the insurance the agreement requires.');
  // 08 monitoring
  if (!covered) push(F('monitoring-guide'), 'na', notCovered);
  else {
    const mon = P.awardMonitoring(g, c.meetings, today);
    const subs = c.subs.filter((s) => s.agreementStatus === 'Executed');
    const subOpts = subs.map((s) => ({ id: s.id, label: s.name }));
    if (mon.overdue) push(F('monitoring-guide'), 'late', 'A monitoring meeting was due ' + mdy(mon.next) + ' (' + mon.label + ').', { due: mon.next, subs: subOpts });
    else if (mon.next && P.util.diffDays(today, mon.next) <= 21) push(F('monitoring-guide'), 'now', 'Next monitoring meeting is due ' + mdy(mon.next) + ' (' + mon.label + ').', { due: mon.next, subs: subOpts });
    else push(F('monitoring-guide'), mon.next ? 'later' : 'optional', mon.next ? 'Next monitoring meeting is due ' + mdy(mon.next) + ' (' + mon.label + ').' : 'Set the award start date and risk level so the app can schedule meetings.', { due: mon.next, subs: subOpts });
  }
  // 07 recoupment
  const rec0 = c.recoup.find((x) => !x.initiatedAt && x.status !== 'Closed');
  if (!covered) push(F('recoupment-notices'), 'na', notCovered);
  else if (rec0) push(F('recoupment-notices'), 'now', 'A recoupment of ' + moneyPlain(num(rec0.amount)) + ' has been determined and no notice has gone out.', { rec: rec0.id });
  else push(F('recoupment-notices'), 'optional', 'Only if funds must be returned (unspent advance or unsupported costs).');
  // 11 + 10 closeout
  const d = end ? P.closeoutDates(end, c.settings) : null;
  const co = c.closeouts[0];
  if (!covered) { push(F('closeout-email'), 'na', notCovered); push(F('closeout-cover-sheet'), 'na', notCovered); }
  else if (!d) { push(F('closeout-email'), 'later', 'Enter the award end date.'); push(F('closeout-cover-sheet'), 'later', 'Enter the award end date.'); }
  else {
    const toNotice = P.util.diffDays(today, d.notice);
    const sentNotice = co && co.steps && co.steps.notice && co.steps.notice.done;
    if (sentNotice) push(F('closeout-email'), 'done', 'Closeout notice sent.');
    else if (toNotice < 0) push(F('closeout-email'), 'late', 'The closeout notice was due ' + mdy(d.notice) + ' (45 days before the period ends).', { due: d.notice });
    else if (toNotice <= 30) push(F('closeout-email'), 'now', 'Send the closeout notice by ' + mdy(d.notice) + '.', { due: d.notice });
    else push(F('closeout-email'), 'later', 'Send by ' + mdy(d.notice) + ' (45 days before the period ends).', { due: d.notice });
    const coDone = co && co.steps && co.steps.approve && co.steps.approve.done;
    if (coDone) push(F('closeout-cover-sheet'), 'done', 'Closeout approved.');
    else if (today > end) push(F('closeout-cover-sheet'), today > d.complete ? 'late' : 'now', 'Finish the cover sheet and checklist by ' + mdy(d.complete) + '.', { due: d.complete });
    else push(F('closeout-cover-sheet'), P.util.diffDays(today, end) <= 60 ? 'soon' : 'later', 'Start it as the award ends. Due ' + mdy(d.complete) + '.', { due: d.complete });
  }
  // Until the program lead confirms whether the County policy covers the award, nothing is scheduled or called late.
  if (cov.status === 'confirm') out.forEach((it) => { if (['late', 'now', 'soon', 'done'].includes(it.status)) { it.status = 'later'; it.why = 'Not scheduled yet. First confirm whether the County policy covers this award (fund source and agreement date on the Award Profile).'; it.due = ''; } });
  out.sort((a, b) => (sev[a.status] - sev[b.status]) || ((a.due || '9').localeCompare(b.due || '9')));
  return { grantId, grant: g.name, covered: cov.status === 'covered', coverage: cov, items: out, reference: REFERENCE.map((r) => ({ id: r.id, no: r.no, title: r.title, ext: r.ext, note: r.note })), org: c.org, details: { programNo: g.programNo || '', awardRef: g.awardRef || '', granteeName: g.granteeName || '', granteeUei: g.granteeUei || '', supplierId: g.supplierId || '' }, grantee: c.grantee };
}

/** Forms that need attention across every award (for the "what to do next" screen). */
function dueSoon(store, today) {
  const out = [];
  flat(store.list('grants')).forEach((g) => {
    const cat = catalog(store, g.id, today, {}); if (!cat) return;
    cat.items.filter((i) => i.status === 'late' || i.status === 'now').forEach((i) => out.push({ grantId: g.id, grant: g.name, id: i.id, no: i.no, title: i.title, status: i.status, why: i.why, due: i.due || '', missing: i.missing.length }));
  });
  return out;
}

module.exports = { FORMS, REFERENCE, build, catalog, dueSoon, gather, mdy, byId };
