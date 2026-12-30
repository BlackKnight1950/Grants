/* Cook County Financial Management & Monitoring Policy v1.0: the rules as pure functions.
 *
 * Used by the browser (window.CCHPolicy) and by the server (require). Dates are ISO strings (YYYY-MM-DD).
 * Every check carries the policy section it comes from, so DBMS can trace it. Where the policy text is
 * ambiguous the stricter reading is the default and a setting (settings doc "policy") can change it.
 *
 * County fiscal year: Dec 1 to Nov 30. FY27 runs Dec 1, 2026 to Nov 30, 2027.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CCHPolicy = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 86400000;
  const parse = (s) => new Date(s + 'T00:00:00Z');
  const iso = (d) => d.toISOString().slice(0, 10);
  const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * DAY));
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / DAY);
  const addMonths = (s, n) => { const d = parse(s); const y = d.getUTCFullYear(), m = d.getUTCMonth() + n, day = d.getUTCDate(); const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return iso(new Date(Date.UTC(y, m, Math.min(day, last)))); };
  const monthEnd = (s) => { const d = parse(s); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };
  const ym = (s) => String(s).slice(0, 7);
  const num = (x) => (x === null || x === undefined || x === '' ? 0 : (Number.isFinite(+x) ? +x : 0));
  const same = (a, b) => !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  const money = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n || 0);

  const POLICY_EFFECTIVE = '2026-12-01';
  const DEFAULTS = {
    pkgReview: 15, pkgApprove: 15, resubProgram: 15, resubFiscal: 7, reReview: 15,
    advCycle: 30, advWindowDays: 14, advPct: 25,
    reconProgramReview: 15, reconFiscalConcern: 7, reconComplete: 30,
    reconProcessedAfterFY: 14, comptrollerAfterFY: 30, recoupInitiate: 30, repayDays: 30,
    closeoutNotice: 45, closeoutReports: 30, closeoutLiquidate: 60, closeoutComplete: 60, closeoutLiquidateAfterFY: 14,
    retainYears: 3, retainProofYears: 5, lateAdvMonths: 9, mtdcSub: 50000, deMinimis: 15,
    clockReading: 'strict',     // strict: review and approval both 15 days from submission. sequential: 15 days, then 15 more.
    capReading: 'outstanding'   // outstanding: a new advance plus the unreconciled balance may not exceed 25%. perAdvance: 25% each time.
  };
  const cfg = (settings) => Object.assign({}, DEFAULTS, (settings && settings.policy) || {});

  // ---------- vocabularies ----------
  const COUNTY_FUNDS = ['County General Fund', 'County Equity Fund', 'County Opioid Fund'];
  const FUND_SOURCES = COUNTY_FUNDS.concat(['Federal', 'State pass-through', 'Mixed (County plus federal or state)', 'Other']);
  const AGREEMENT_TYPES = ['New agreement', 'Renewal / extension'];
  const PAY_METHODS = ['Reimbursement', 'Equity/capacity advance', 'Program-based advance'];
  const RISK_LEVELS = ['Low', 'Medium', 'High'];
  const CCH_ROLES = ['Grantee (County pays CCH)', 'Passing County money down to subrecipients', 'Department (CCH oversees a grantee)'];
  const ROLES = ['Grants Admin', 'Program Lead', 'Fiscal Lead', 'Department Leadership', 'DBMS', 'Comptroller', 'OCFO', 'Grantee', 'Viewer'];
  const PKG_STATUS = ['Not submitted', 'Submitted', 'Reviewed', 'Returned', 'Approved'];
  const PKG_CONTENTS = [['summary', 'Expense Summary Report'], ['itemized', 'Itemized Invoice Report'], ['payroll', 'Payroll Report'], ['indirect', 'Indirect-cost calculation tab'], ['mapping', 'Budget category mapping'], ['proof', 'Proof of payment'], ['invoices', 'Supporting invoices']];
  const GATA = ['Personnel (Salary and Wages)', 'Fringe Benefits', 'Travel', 'Equipment', 'Supplies', 'Contractual Services and Subawards', 'Consultant (Professional Service)', 'Construction', 'Occupancy (Rent and Utilities)', 'Research and Development (R&D)', 'Telecommunications', 'Training and Education', 'Direct Administrative Costs', 'Miscellaneous Costs', 'Grant Exclusive Line Item(s)', 'Indirect Costs'];
  // Categories that MTDC leaves out by default (policy IX / VII table). Subawards need the $50,000 split, handled in mtdcBase().
  const GATA_NOT_BASE = new Set(['Equipment', 'Construction', 'Occupancy (Rent and Utilities)', 'Telecommunications', 'Grant Exclusive Line Item(s)', 'Indirect Costs']);
  const LEGACY_TO_GATA = { 'Personnel': GATA[0], 'Fringe': GATA[1], 'Contractual / subrecipients': GATA[5], 'Supplies': GATA[4], 'Equipment': GATA[3], 'Travel': GATA[2], 'Training': GATA[11], 'Other direct': GATA[13], 'Direct Costs': GATA[13], 'Indirect': GATA[15] };
  const gataOf = (c) => LEGACY_TO_GATA[c] || c;
  const isIndirectCat = (c) => c === 'Indirect' || c === GATA[15];
  const isSubawardCat = (c) => c === 'Contractual / subrecipients' || c === GATA[5];

  // Who may do what. 'Grants Admin' is the CCH grants office acting for the Department.
  const PERMS = {
    'package.prepare': ['Grantee', 'Grants Admin'],
    'package.review': ['Program Lead', 'Grants Admin'],
    'package.approve': ['Fiscal Lead', 'Grants Admin'],
    'advance.request': ['Grantee', 'Program Lead', 'Grants Admin'],
    'advance.programReview': ['Program Lead', 'Grants Admin'],
    'advance.fiscalReview': ['Fiscal Lead', 'Grants Admin'],
    // Answers that come back from DBMS, the Comptroller, OCFO or department leadership are recorded by the
    // Program Lead (or Fiscal Lead / Grants Admin). The app is the program lead's tool, so those offices are not app users.
    'advance.dbms': ['Program Lead', 'Fiscal Lead', 'Grants Admin', 'DBMS'],
    'recoup.initiate': ['Program Lead', 'Fiscal Lead', 'Department Leadership', 'Grants Admin'],
    'closeout.review': ['Program Lead', 'Fiscal Lead', 'Grants Admin'],
    'closeout.approve': ['Program Lead', 'Fiscal Lead', 'Department Leadership', 'Grants Admin'],
    'risk.set': ['Program Lead', 'Fiscal Lead', 'Comptroller', 'Grants Admin'],
    'insurance.waiver': ['Program Lead', 'Fiscal Lead', 'OCFO', 'Grants Admin']
  };
  const can = (role, action) => !role || role === 'open' || (PERMS[action] || []).includes(role);

  // ---------- fiscal calendar (Dec 1 to Nov 30) ----------
  const fiscalYear = (d) => { const y = +d.slice(0, 4), m = +d.slice(5, 7); return m >= 12 ? y + 1 : y; };
  const fyStart = (fy) => (fy - 1) + '-12-01';
  const fyEnd = (fy) => fy + '-11-30';
  const quarterStarts = (fy) => [fyStart(fy), fy + '-03-01', fy + '-06-01', fy + '-09-01'];
  const fyEndOnOrAfter = (d) => fyEnd(fiscalYear(d));
  function advanceWindows(fy, c) { const n = (c || DEFAULTS).advWindowDays; return quarterStarts(fy).map((s, i) => ({ q: i + 1, start: s, end: addDays(s, n - 1) })); }
  function windowStatus(date, c) {
    const fy = fiscalYear(date); const ws = advanceWindows(fy, c).concat(advanceWindows(fy + 1, c).slice(0, 1));
    const inW = ws.find((w) => date >= w.start && date <= w.end);
    const next = ws.find((w) => w.start > date);
    return { inWindow: !!inW, window: inW || null, next: next || null, fy };
  }
  function fyDates(fy, c) {
    const k = c || DEFAULTS; const e = fyEnd(fy);
    return { fy, start: fyStart(fy), end: e, equityReconStart: addMonths(fyStart(fy), 9), processedBy: addDays(e, k.reconProcessedAfterFY), comptrollerBy: addDays(e, k.comptrollerAfterFY),
      recoupFrom: addDays(e, k.comptrollerAfterFY), repayLatest: (fy + 1) + '-01-30', quarters: quarterStarts(fy), windows: advanceWindows(fy, k) };
  }

  // ---------- 1. does the policy apply? (F1) ----------
  function coverage(g, settings) {
    const fs = g.fundSource || '';
    const eff = g.agreementEffective || '';
    if (g.policyApplies === 'Yes') return { status: 'covered', reason: 'Marked as covered (confirmed by DBMS).', from: ym(eff && eff > POLICY_EFFECTIVE ? eff : POLICY_EFFECTIVE) };
    if (g.policyApplies === 'No') return { status: 'not', reason: 'Marked as not covered (confirmed by DBMS).' };
    if (!fs) return { status: 'confirm', reason: 'Enter the fund source. The policy covers County-only money (General, Equity, Opioid).' };
    if (fs === 'Federal' || fs === 'State pass-through') return { status: 'not', reason: 'Federal and state pass-through money is outside the policy (policy sec. I, p.4).' };
    if (fs === 'Other') return { status: 'confirm', reason: 'Fund source is "Other". Ask DBMS whether the policy applies.' };
    if (fs.indexOf('Mixed') === 0) return { status: 'confirm', reason: 'Mixed funding. The policy covers County-only awards, so DBMS must decide (sec. VII: a NICRA is not automatic once federal funds are added).' };
    if (!eff) return { status: 'confirm', reason: 'County fund. Enter the agreement effective date. The policy covers agreements effective Dec 1, 2026 or later, and renewals or extensions.' };
    if (g.agreementType === 'Renewal / extension') return { status: 'covered', reason: 'County-only renewal or extension (covered).', from: ym(eff > POLICY_EFFECTIVE ? eff : POLICY_EFFECTIVE) };
    if (eff >= POLICY_EFFECTIVE) return { status: 'covered', reason: 'County-only agreement effective ' + eff + ' (on or after Dec 1, 2026).', from: ym(eff) };
    return { status: 'not', reason: 'Agreement took effect before Dec 1, 2026 and is not a renewal or extension. Set "Policy applies" to Yes if DBMS says it is covered.' };
  }
  const isCovered = (g, s) => coverage(g, s).status === 'covered';

  // ---------- 2. monthly Expense Report Package (F2) ----------
  const pkgDueDate = (period) => monthEnd(addMonths(period + '-01', 1));
  const effSubmit = (p) => p.resubmittedAt || p.submittedAt || '';
  function packagePeriods(g, today, settings) {
    const cov = coverage(g, settings); if (cov.status !== 'covered') return [];
    const end = (g.totalEnd || g.endDate || today); const last = ym(end < today ? end : today);
    const out = []; let m = cov.from; for (let i = 0; i < 120 && m <= last; i++) { out.push(m); m = ym(addMonths(m + '-01', 1)); }
    return out;
  }
  const contentsMissing = (p) => PKG_CONTENTS.filter(([k]) => !(p.chk && p.chk[k])).map((x) => x[1]);
  const sodConflicts = (p) => {
    const out = []; const a = p.preparedBy, b = p.programReviewer, c = p.fiscalApprover;
    if (same(a, b)) out.push('The same person prepared and reviewed this package.');
    if (same(a, c)) out.push('The same person prepared and approved this package.');
    if (same(b, c)) out.push('The same person reviewed and approved this package.');
    return out;
  };
  function priorUnapproved(p, pkgs) {
    return pkgs.filter((x) => x.grantId === p.grantId && x.id !== p.id && x.period < p.period && x.status !== 'Approved').sort((a, b) => a.period.localeCompare(b.period));
  }
  function packageState(p, ctx) {
    const c = cfg(ctx.settings); const today = ctx.today; const due = pkgDueDate(p.period); const s = effSubmit(p);
    const out = { due, flags: [], late: false, stage: '', nextDue: due, nextAction: '', severity: 0 };
    const flag = (sev, t) => { out.flags.push(t); if (sev > out.severity) out.severity = sev; };
    const monthOver = today > monthEnd(p.period + '-01');
    if (p.status === 'Approved') { out.stage = 'Approved'; out.nextDue = ''; out.done = true; return out; }
    if (p.status === 'Returned') {
      const days = p.returnedBy === 'Fiscal Lead' ? c.resubFiscal : c.resubProgram;
      out.nextDue = p.returnedAt ? addDays(p.returnedAt, days) : '';
      out.stage = 'Returned to grantee by the ' + (p.returnedBy || 'Program Lead');
      out.nextAction = 'Grantee resubmits within ' + days + ' days';
      if (out.nextDue && today > out.nextDue) { out.late = true; flag(2, 'Resubmission was due ' + out.nextDue + ' (' + days + ' days after return, sec. V.1 Step 3).'); }
      return out;
    }
    if (p.status === 'Submitted' || p.status === 'Reviewed') {
      const reviewDue = addDays(s, c.pkgReview);
      const approveDue = c.clockReading === 'sequential' ? addDays(p.programReviewedAt || reviewDue, c.pkgApprove) : addDays(s, c.pkgApprove);
      if (p.status === 'Submitted') { out.stage = 'Waiting for Program Lead review'; out.nextDue = reviewDue; out.nextAction = 'Program Lead reviews by ' + reviewDue;
        if (today > reviewDue) { out.late = true; flag(2, 'Program Lead review was due ' + reviewDue + '.'); } }
      else { out.stage = 'Waiting for Fiscal Lead approval'; out.nextDue = approveDue; out.nextAction = 'Fiscal Lead approves or denies by ' + approveDue;
        if (today > approveDue) { out.late = true; flag(2, 'Fiscal Lead decision was due ' + approveDue + '.'); } }
      if (!p.cfoCertified) flag(1, 'No CFO certification recorded.');
      { const o = reviewOpen(p); if (o.length) flag(1, 'Review checklist has ' + o.length + ' item' + (o.length > 1 ? 's' : '') + ' marked No. Resolve them before approval.'); else if (reviewDone(p) < REVIEW_ITEMS.length && p.status === 'Reviewed') flag(1, 'Review checklist is ' + reviewDone(p) + ' of ' + REVIEW_ITEMS.length + ' complete.'); }
      const miss = contentsMissing(p); if (miss.length) flag(1, 'Package contents not confirmed: ' + miss.join(', ') + '.');
      sodConflicts(p).forEach((t) => flag(2, t));
      return out;
    }
    // Not submitted
    if (!monthOver) { out.stage = 'Month still open'; out.nextAction = 'Prepare after month end; due ' + due; return out; }
    out.stage = today > due ? 'LATE: not submitted' : 'Due ' + due;
    out.nextAction = 'Grantee submits by ' + due + (p.zeroActivity ? ' (zero-activity report)' : '');
    if (today > due) { out.late = true; flag(2, 'Package was due ' + due + ' and has not been submitted (sec. V.1.1; late reports can make a grantee delinquent).'); }
    else if (diffDays(today, due) <= 7) flag(1, 'Due in ' + diffDays(today, due) + ' days.');
    return out;
  }
  function canApprovePackage(p, pkgs, settings) {
    const why = [];
    if (p.status !== 'Reviewed') why.push('The Program Lead review must be recorded first.');
    if (!p.programReviewedAt || !p.programReviewer) why.push('Record who reviewed it and when.');
    if (!p.fiscalApprover) why.push('Record the Fiscal Lead approver.');
    if (!p.cfoCertified) why.push('The grantee CFO certification is missing.');
    const miss = contentsMissing(p); if (miss.length) why.push('Package contents missing: ' + miss.join(', ') + '.');
    sodConflicts(p).forEach((t) => why.push(t));
    const prior = priorUnapproved(p, pkgs);
    if (prior.length) why.push('Month ' + prior[0].period + ' is not approved yet. A month cannot be approved before the one before it is reconciled and approved (sec. V.1 Step 3).');
    return { ok: !why.length, reasons: why };
  }

  // ---------- 3. advances (F3, F4) ----------
  const advBase = (el) => num(el && el.eligibleBase);
  const advCap = (el, c) => advBase(el) * (c || DEFAULTS).advPct / 100;
  const isIssued = (a) => !!a.issuedAt && a.dbmsDecision !== 'Denied';
  const advOpen = (a) => (isIssued(a) ? Math.max(0, num(a.amount) - num(a.liquidated) - num(a.returned)) : 0);
  function delinquency(grantId, ctx) {
    const reasons = []; const c = cfg(ctx.settings); const today = ctx.today;
    (ctx.pkgs || []).filter((p) => p.grantId === grantId).forEach((p) => { const st = packageState(p, ctx); if (st.late && p.status !== 'Approved') reasons.push(p.period + ': ' + (p.status === 'Returned' ? 'resubmission is late' : (p.status === 'Not submitted' ? 'package not submitted' : 'review or approval is overdue (Department side)'))); });
    (ctx.advs || []).filter((a) => a.grantId === grantId).forEach((a) => {
      if (!isIssued(a) || advOpen(a) <= 0 || !a.fy) return; const d = fyDates(+a.fy, c);
      if (a.method === 'Program-based advance' && today > d.processedBy) reasons.push('Advance ' + (a.title || a.fy) + ' was not reconciled by ' + d.processedBy + '.');
      else if (a.method === 'Equity/capacity advance' && today > d.comptrollerBy) reasons.push('Equity advance ' + (a.title || a.fy) + ' has an unreturned balance after ' + d.comptrollerBy + '.');
    });
    (ctx.recoup || []).filter((r) => r.grantId === grantId && r.status !== 'Closed').forEach((r) => { const st = recoupState(r, ctx); if (st.repayDue && today > st.repayDue && st.open > 0) reasons.push('Repayment of ' + money(st.open) + ' was due ' + st.repayDue + '.'); });
    (ctx.insurance || []).filter((i) => i.grantId === grantId && insuranceState(i, ctx).lapsed).forEach((i) => reasons.push('Insurance lapsed for ' + (i.party || 'a party') + '.'));
    return { delinquent: reasons.length > 0, reasons };
  }
  // The checks behind the Advance Manager. Everything blocks except "warns".
  function advanceCheck(a, ctx) {
    const c = cfg(ctx.settings); const today = ctx.today; const blocks = [], warns = [], info = [];
    const grantAdvs = (ctx.advs || []).filter((x) => x.grantId === a.grantId && x.id !== a.id && x.dbmsDecision !== 'Denied');
    const el = (ctx.elig || []).find((e) => e.grantId === a.grantId && +e.fy === +a.fy && e.method === a.method) || (ctx.elig || []).find((e) => e.grantId === a.grantId && +e.fy === +a.fy);
    const amount = num(a.amount);
    if (!a.fy) blocks.push('Choose the fiscal year.');
    if (!el || el.status !== 'Approved') blocks.push('Advance eligibility is not approved for FY' + a.fy + '. Eligibility comes first and is approved by DBMS after the agreement is executed (sec. V.2.1, V.3.1).');
    else if (el.method && a.method && el.method !== a.method) blocks.push('Eligibility was approved for a different method (' + el.method + ').');
    if (ctx.grantDelinquency && ctx.grantDelinquency.delinquent) blocks.push('The grantee is delinquent, so no new advance can be issued until it is resolved: ' + ctx.grantDelinquency.reasons.slice(0, 3).join(' ') );
    const cap = advCap(el, c);
    if (el && advBase(el) > 0) {
      if (a.method === 'Equity/capacity advance') {
        if (amount > cap) blocks.push('The advance is ' + money(amount) + '. The limit is ' + c.advPct + '% of first-year eligible budgeted costs, ' + money(cap) + ' (sec. V.2.1).');
        if (grantAdvs.some((x) => +x.fy === +a.fy && x.method === a.method)) blocks.push('An equity/capacity advance was already requested for FY' + a.fy + '. Only one advance is allowed, and no further advance in the same fiscal year (sec. V.2.1).');
      } else if (a.method === 'Program-based advance') {
        const out = grantAdvs.filter((x) => x.method === a.method).reduce((s, x) => s + advOpen(x), 0);
        if (c.capReading === 'outstanding') {
          if (amount + out > cap) blocks.push('This advance (' + money(amount) + ') plus the ' + money(out) + ' still unreconciled is ' + money(amount + out) + '. The limit is ' + c.advPct + '% of eligible annual costs, ' + money(cap) + '. (Stricter reading of sec. V.3.1; change it in Rules & Assumptions once DBMS confirms.)');
        } else if (amount > cap) blocks.push('The advance is ' + money(amount) + '. The limit per advance is ' + c.advPct + '% of eligible annual costs, ' + money(cap) + '.');
        info.push('Room under the limit: ' + money(Math.max(0, cap - out)) + '.');
      }
    } else if (el) blocks.push('Enter the eligible budgeted costs on the eligibility record so the ' + c.advPct + '% limit can be checked.');
    if (a.method === 'Program-based advance') {
      const when = a.plannedIssue || a.issuedAt;
      if (!when) warns.push('Enter the planned issue date. Program-based advances are issued only in the first ' + c.advWindowDays + ' days of a fiscal quarter.');
      else { const w = windowStatus(when, c); if (!w.inWindow) blocks.push('Issue date ' + when + ' is outside the quarterly window. Program-based advances are issued only in the first ' + c.advWindowDays + ' days of each fiscal quarter. Next window: ' + (w.next ? w.next.start + ' to ' + w.next.end : 'n/a') + ' (sec. V.3.1).'); }
    }
    if (a.fy && +a.fy > 0) {
      const prior = (ctx.advs || []).filter((x) => x.grantId === a.grantId && +x.fy < +a.fy && isIssued(x) && advOpen(x) > 0);
      if (prior.length) blocks.push('A prior-year advance is not fully reconciled (' + money(prior.reduce((s, x) => s + advOpen(x), 0)) + ' open). A later-year advance needs the prior one fully reconciled (sec. V.2.5).');
    }
    // Expense Report Review Checklist, part 4: no advance request on or after 9 months before the agreement ends unless DBMS formally approves it.
    const ag = (ctx.grants || []).find((x) => x.id === a.grantId); const agEnd = ag && (ag.totalEnd || ag.endDate); const reqOn = a.requestedAt || a.plannedIssue;
    if (agEnd && reqOn && reqOn >= addMonths(agEnd, -c.lateAdvMonths)) {
      if (!String(a.lateApproval || '').trim()) blocks.push('The request is dated ' + reqOn + ', which is within ' + c.lateAdvMonths + ' months of the agreement ending (' + agEnd + '). It needs formal DBMS approval first. Record who approved it in "DBMS approval for a late request".');
      else info.push('Late-in-term advance approved by DBMS: ' + a.lateApproval + '.');
    }
    if (el && el.nonprofitOver500k) warns.push('Nonprofit with more than $500,000 in annual revenue: additional eligibility criteria apply (sec. V.2.1, V.3.1).');
    if (a.requestedAt) { const dl = addDays(a.requestedAt, c.advCycle); info.push('Request, review and approval must finish by ' + dl + ' (' + c.advCycle + ' days).'); if (!a.dbmsDecidedAt && today > dl) warns.push('The ' + c.advCycle + '-day request-to-approval cycle ended ' + dl + '.'); }
    if (same(a.programLeadBy, a.fiscalLeadBy)) blocks.push('The Program Lead and Fiscal Lead reviews must be done by different people.');
    return { blocks, warns, info, cap, base: advBase(el) };
  }
  function canDecideAdvance(a, ctx) {
    const r = advanceCheck(a, ctx); const why = r.blocks.slice();
    if (!a.programLeadReviewAt) why.push('Record the Program Lead review.');
    if (!a.fiscalLeadReviewAt) why.push('Record the Fiscal Lead review.');
    return { ok: !why.length, reasons: why };
  }
  function advanceState(a, ctx) {
    const c = cfg(ctx.settings); const today = ctx.today; const flags = []; let sev = 0; const flag = (s, t) => { flags.push(t); if (s > sev) sev = s; };
    if (a.dbmsDecision === 'Approved' && !a.comptrollerNotifiedAt) flag(1, 'DBMS approved this advance. DBMS must notify the Comptroller.');
    if (a.requestedAt && !a.dbmsDecidedAt && today > addDays(a.requestedAt, c.advCycle)) flag(2, 'Past the ' + c.advCycle + '-day request-to-approval limit.');
    if (isIssued(a) && a.fy && advOpen(a) > 0) {
      const d = fyDates(+a.fy, c);
      if (a.method === 'Program-based advance') {
        if (today > d.comptrollerBy) flag(2, 'Unliquidated at ' + d.comptrollerBy + '. The Comptroller must be notified and the balance recouped (repayment due no later than ' + d.repayLatest + ').');
        else if (today > d.processedBy) flag(2, 'Reconciliation was due ' + d.processedBy + ' (14 days after year end).');
        else if (diffDays(today, d.processedBy) <= 60 && today > d.start) flag(1, 'Reconcile by ' + d.processedBy + '.');
      } else if (a.method === 'Equity/capacity advance') {
        if (today >= d.equityReconStart && today <= d.end) flag(1, 'Reconciliation period (last 3 months of the fiscal year). Stop reimbursing and reconcile the advance.');
        if (today > d.end && today <= d.comptrollerBy) flag(1, 'Return any excess by ' + d.comptrollerBy + ' (30 days after year end).');
        if (today > d.comptrollerBy) flag(2, 'Balance not returned or reconciled by ' + d.comptrollerBy + '. Notify the Comptroller and recoup.');
      }
    }
    return { flags, severity: sev, open: advOpen(a) };
  }

  // ---------- 4. recoupment (F5) ----------
  function recoupState(r, ctx) {
    const c = cfg(ctx.settings); const today = ctx.today; const flags = []; let sev = 0; const flag = (s, t) => { flags.push(t); if (s > sev) sev = s; };
    const initiateDue = r.determinedAt ? addDays(r.determinedAt, c.recoupInitiate) : '';
    let repayDue = r.initiatedAt ? addDays(r.initiatedAt, c.repayDays) : '';
    if (r.initiatedAt && r.type === 'Unreconciled advance' && r.fy) { const lim = (+r.fy + 1) + '-01-30'; if (repayDue > lim) repayDue = lim; }
    if (!r.initiatedAt && initiateDue) { if (today > initiateDue) flag(2, 'Department Leadership had to start recoupment by ' + initiateDue + '.'); else flag(1, 'Start recoupment by ' + initiateDue + '.'); }
    const missing = [['noticeComptroller', 'Comptroller'], ['noticeDbms', 'DBMS'], ['noticeLegal', 'Department Legal'], ['noticeOcfo', 'OCFO']].filter(([k]) => r.initiatedAt && !r[k]).map((x) => x[1]);
    if (missing.length) flag(1, 'Notify: ' + missing.join(', ') + '.');
    const open = Math.max(0, num(r.amount) - num(r.receivedAmount));
    if (repayDue && open > 0 && today > repayDue) flag(2, 'Repayment of ' + money(open) + ' was due ' + repayDue + '.');
    return { initiateDue, repayDue, open, flags, severity: sev };
  }

  // ---------- 5. risk-based monitoring (F6) ----------
  const CADENCE = { High: 1, Medium: 2, Low: 3 };
  const cadenceMonths = (risk) => CADENCE[risk] || null;
  const cadenceLabel = (risk) => ({ High: 'monthly', Medium: 'every other month', Low: 'quarterly' }[risk] || 'quarterly (risk not set)');
  function subFreq(s) { const r = cadenceMonths(s.risk); const own = +s.monitorFreq || 0; const base = r || 3; return own > 0 && own < base ? own : base; }
  function nextMonitorDate(last, risk, start) { const m = cadenceMonths(risk) || 3; const b = last || start; return b ? addMonths(b, m) : ''; }
  function awardMonitoring(g, meetings, today) {
    const mine = meetings.filter((m) => m.grantId === g.id && !m.subId && m.date).sort((a, b) => b.date.localeCompare(a.date));
    const last = mine[0] ? mine[0].date : '';
    const start = g.agreementEffective || g.totalStart || g.startDate || '';
    const risk = g.finalRisk || '';
    const next = nextMonitorDate(last, risk, start);
    const flags = [];
    if (!risk) flags.push('The Comptroller\'s final risk level is not recorded, so the meeting cadence is assumed quarterly.');
    if (next && next < today) flags.push('A monitoring meeting was due ' + next + '.');
    return { last, next, risk, label: cadenceLabel(risk), flags, overdue: !!(next && next < today), count: mine.length };
  }
  const retainUntil = (date) => (date ? addMonths(date, 12 * DEFAULTS.retainYears) : '');
  const canDeleteRecord = (date, today) => !date || today >= retainUntil(date);

  // ---------- 6. indirect costs on MTDC (F7) ----------
  const MTDC_IN = [['personnel', 'Salaries and wages'], ['fringe', 'Fringe benefits'], ['supplies', 'Materials and supplies'], ['travel', 'Travel'], ['training', 'Training'], ['contracts', 'Contracts and services (vendors)'], ['consultants', 'Consultants'], ['otherDirect', 'Other direct costs'], ['marketing', 'Marketing and outreach']];
  const MTDC_OUT = [['equipment', 'Equipment'], ['capital', 'Capital expenditures'], ['rent', 'Rent'], ['participant', 'Participant support'], ['patient', 'Patient-care charges'], ['tuition', 'Tuition remission, scholarships, fellowships'], ['utilities', 'Utilities, phone and internet'], ['technology', 'Technology and equipment'], ['unspecAdmin', 'Unspecified administrative costs']];
  /** rows: indirectcalc docs for one grant. subAmounts per row: row.subawards = {subId: amountThisMonth}. */
  function mtdcSeries(rows, rate, settings) {
    const c = cfg(settings); const cap = c.mtdcSub; const cum = {}; let cumMax = 0, cumClaimed = 0, creditOpen = 0;
    const sorted = rows.slice().sort((a, b) => (a.period || '').localeCompare(b.period || ''));
    return sorted.map((r) => {
      const inc = MTDC_IN.reduce((s, [k]) => s + num(r[k]), 0);
      const exc = MTDC_OUT.reduce((s, [k]) => s + num(r[k]), 0);
      let subIn = 0, subOut = 0; const subs = r.subawards || {}; const detail = [];
      Object.keys(subs).forEach((id) => { const amt = num(subs[id]); const before = cum[id] || 0; const room = Math.max(0, cap - before); const inn = Math.min(amt, room); subIn += inn; subOut += amt - inn; cum[id] = before + amt; detail.push({ id, amount: amt, included: inn, excluded: amt - inn }); });
      const base = inc + subIn; const rr = rate != null && rate !== '' ? +rate : c.deMinimis; const max = base * rr / 100; const claimed = num(r.claimed);
      const over = Math.max(0, claimed - max); cumMax += max; cumClaimed += claimed;
      const flags = [];
      if (rr > c.deMinimis) flags.push('The rate ' + rr + '% is above the ' + c.deMinimis + '% de minimis rate. A NICRA does not apply to County-only awards unless DBMS approves (sec. VII).');
      if (over > 0.5) flags.push('Claimed ' + money(claimed) + ' is ' + money(over) + ' over ' + rr + '% of MTDC (' + money(max) + '). Credit it on a later report, linked to ' + r.period + ' (sec. VII).');
      if (over > 0.5 && cumClaimed <= cumMax + 0.5) flags.push('This looks like catch-up accrual: earlier months claimed less than the maximum. Accruing unclaimed percentage points is prohibited.');
      const creditApplied = num(r.creditApplied); creditOpen += over - creditApplied;
      return { id: r.id, period: r.period, included: inc, subIncluded: subIn, subExcluded: subOut, excluded: exc, base, max, claimed, over, creditApplied, creditOpen: Math.round(creditOpen * 100) / 100, flags, detail, rate: rr };
    });
  }
  /** Budget-tab version: approximate base from budget-line expenditures and invoices paid to subrecipients. */
  function mtdcBase(lines, subSpend, settings) {
    const cap = cfg(settings).mtdcSub; let base = 0; let subExcl = 0; let subIncl = 0; let excluded = 0;
    lines.forEach((l) => { const cat = l.category; const x = num(l.expended); if (isIndirectCat(cat)) return; if (!l.inBase) { excluded += x; return; } base += x; });
    (subSpend || []).forEach((s) => { const x = num(s.spent); const out = Math.max(0, x - cap); subExcl += out; subIncl += x - out; });
    // Subaward spend sits inside the contractual line, which is counted in full above. Take out the part over the cap.
    const hasSubLine = lines.some((l) => isSubawardCat(l.category) && l.inBase);
    if (hasSubLine) base -= Math.min(subExcl, base);
    return { base, subExcluded: subExcl, subIncluded: subIncl, excluded };
  }

  // ---------- 7. insurance (F10) ----------
  function insuranceState(i, ctx) {
    const today = ctx.today; const flags = []; let sev = 0; const flag = (s, t) => { flags.push(t); if (s > sev) sev = s; };
    const waived = i.status === 'Waiver approved' || i.status === 'Fiscal agent provides coverage';
    let lapsed = false;
    if (!waived) {
      if (i.executedAt && (!i.certReceivedAt || i.certReceivedAt > i.executedAt)) flag(2, 'Evidence of coverage was required before the agreement was executed (' + i.executedAt + ').');
      if (!i.certReceivedAt && !i.executedAt) flag(1, 'No certificate of insurance on file yet.');
      if (i.expires) {
        if (i.expires < today) { lapsed = true; flag(2, 'Coverage expired ' + i.expires + '. Coverage must be maintained and any lapse reported.'); if (!i.lapseReportedAt) flag(2, 'Lapse not yet reported.'); }
        else if (diffDays(today, i.expires) <= 30) flag(1, 'Coverage expires in ' + diffDays(today, i.expires) + ' days.');
        else if (diffDays(today, i.expires) <= 60) flag(0, 'Coverage expires in ' + diffDays(today, i.expires) + ' days.');
      } else if (i.certReceivedAt) flag(1, 'Enter the expiry date.');
    }
    if (i.status === 'Waiver requested' && !i.waiverDecision) flag(1, 'Waiver request pending a decision by the Bureau of Finance (BOF). A request does not waive anything until BOF approves it.');
    if (i.status === 'Waiver requested' && !i.waiverDecision && i.executedAt) flag(2, 'The agreement was executed while the waiver was still undecided. If the waiver is denied, proof of coverage was due before execution.');
    if (i.waiverDecision === 'Denied' && !i.certReceivedAt) flag(2, 'The waiver was denied. Proof of the required coverage is needed before the agreement is executed and for the whole grant period.');
    if (i.status === 'Waiver requested' || i.status === 'Waiver approved') {
      if (!i.riskMgmtAt) flag(0, 'Risk Management consultation not recorded (BOF waiver form).');
      if (!i.legalAt) flag(0, 'Department Legal consultation not recorded (BOF waiver form).');
    }
    if (i.status === 'Fiscal agent provides coverage') {
      if (!i.fiscalAgent) flag(1, 'Name the fiscal agent.');
      if (!i.fiscalAgentOcfoAt) flag(1, 'OCFO approval of the fiscal agent is not recorded.');
      if (!i.fiscalAgentDocAt) flag(1, 'The fiscal agent arrangement is not documented.');
      if (i.executedAt && (!i.certReceivedAt || i.certReceivedAt > i.executedAt)) flag(2, 'The fiscal agent\'s evidence of insurance was due before the agreement was executed (' + i.executedAt + ').');
    }
    return { flags, severity: sev, lapsed };
  }

  // ---------- 8. closeout (F11) ----------
  const CLOSEOUT_STEPS = [
    ['notice', 'Initiate closeout: send the County-approved closeout notice', 'Department', 'sec. XI Step 1'],
    ['reports', 'Grantee submits outstanding financial, performance and other reports', 'Grantee', 'sec. XI Step 2'],
    ['settle', 'Settlement of accounts: refund unobligated cash, liquidate all obligations', 'Grantee', 'sec. XI Step 2'],
    ['subsettle', 'Grantee settles all accounts with subawardees and subcontractors', 'Grantee', 'sec. XI Step 2'],
    ['invoices', 'Invoice review: all packages complete; invoices and proof of payment uploaded; EBS matches; budget not exceeded', 'Program Lead', 'sec. XI Step 2'],
    ['fin', 'Financial review complete', 'Fiscal Lead', 'sec. XI Step 2'],
    ['perf', 'Program performance review complete (monitoring meetings held at the right cadence; notes stored)', 'Program Lead', 'sec. XI Step 2'],
    ['payreq', 'Payment requests reviewed for accuracy and completion and approved; support on file (itemized invoice and payroll reports, invoices, receipts, a memo for any credits)', 'Program Lead', 'Cover sheet 3'],
    ['proofpay', 'Grantee will keep proof of payment for 5 years after the end of the agreement term', 'Program Lead', 'Cover sheet 3'],
    ['nicra', 'If the grantee charged a NICRA, the NICRA is uploaded to SharePoint', 'Fiscal Lead', 'Cover sheet 3'],
    ['ebs', 'Final approved payment requests processed in EBS and sent to Accounts Payable with the Comptroller\'s Office', 'Fiscal Lead', 'Cover sheet 3'],
    ['reconcile', 'Total grantee spend confirmed; DBMS told right away of any under- or over-spend against the award', 'Fiscal Lead', 'Cover sheet 3'],
    ['recoup', 'Unspent advance funds recouped, repayment shown in program accounting, recoupment memo and emails uploaded', 'Department Leadership', 'Cover sheet 3'],
    ['je', 'Comptroller notified (cc DBMS) with the memo; expense adjustment requested by JE batch with the check; memo confirming receipt uploaded', 'Fiscal Lead', 'Cover sheet 3'],
    ['metrics', 'County-required metrics, and any other performance data or deliverables, stored on SharePoint', 'Program Lead', 'Cover sheet 4'],
    ['cap', 'Capital expenditure review (mark not applicable if none)', 'Program Lead', 'sec. XI Step 2'],
    ['agreement', 'Executed agreement and every executed amendment uploaded; older versions renamed "Archive"', 'Program Lead', 'Cover sheet 5'],
    ['riskdocs', 'Risk assessments and Financial Management Letters stored with a PDF of the email', 'Program Lead', 'Cover sheet 5'],
    ['monitordocs', 'Site visits and other monitoring activities recorded with notes and action items attached', 'Program Lead', 'Cover sheet 5'],
    ['retain', 'All other County records for the agreement uploaded; grantee will keep agreement records at least 3 years after the period of performance', 'Program Lead', 'Cover sheet 5'],
    ['noticepdf', 'Closeout Notification Letter and a PDF of the email to the grantee uploaded', 'Program Lead', 'Cover sheet 5'],
    ['extforms', 'Grantee Closeout Form and Certification Form uploaded', 'Program Lead', 'Cover sheet 5'],
    ['comp', 'Compliance review: insurance, audit reports, risk assessments, site visits, record retention', 'Program Lead', 'sec. XI Step 2'],
    ['cover', 'Closeout Cover Sheet completed', 'Program Lead', 'sec. XI Step 3'],
    ['capcover', 'Capital Expenditure Cover Sheet completed (mark not applicable if none)', 'Program Lead', 'sec. XI Step 3'],
    ['approve', 'Department Leadership approves final closeout', 'Department Leadership', 'sec. XI Step 3'],
    ['upload', 'Forms uploaded to the DBMS SharePoint with the required file name', 'Program Lead', 'sec. XI Step 3'],
    ['finalnotice', 'Written confirmation of closure sent to the grantee, naming its continuing duties (records, access, audit help, funds due from later refunds or corrections)', 'Program Lead', 'Manual 6.4']
  ];
  function closeoutDates(periodEnd, settings) {
    const c = cfg(settings); if (!periodEnd) return null;
    const fyE = fyEndOnOrAfter(periodEnd);
    const liq60 = addDays(periodEnd, c.closeoutLiquidate); const liqFy = addDays(fyE, c.closeoutLiquidateAfterFY);
    const liquidate = liqFy < liq60 && liqFy >= periodEnd ? liqFy : liq60;
    return { notice: addDays(periodEnd, -c.closeoutNotice), reports: addDays(periodEnd, c.closeoutReports), liquidate, liquidateRule: liquidate === liq60 ? '60 days after the period ends' : '14 days after the fiscal year ends', complete: addDays(periodEnd, c.closeoutComplete), retainUntil: addMonths(periodEnd, 12 * c.retainYears), retainProofUntil: addMonths(periodEnd, 12 * c.retainProofYears) };
  }
  const coverSheetName = (program, grantee) => String(program || 'PROGRAM NAME') + '_' + String(grantee || 'GRANTEE NAME') + '_Closeout Cover Sheet';
  function closeoutState(rec, g, ctx) {
    const today = ctx.today; const steps = rec.steps || {}; const d = closeoutDates(rec.periodEnd || (g && (g.totalEnd || g.endDate)), ctx.settings);
    const flags = []; let sev = 0; const flag = (s, t) => { flags.push(t); if (s > sev) sev = s; };
    if (!d) return { flags: ['Set the period of performance end date.'], severity: 1, done: 0, total: CLOSEOUT_STEPS.length, dates: null };
    const done = CLOSEOUT_STEPS.filter(([k]) => steps[k] && (steps[k].done || steps[k].na)).length;
    const st = (k) => steps[k] && (steps[k].done || steps[k].na);
    if (!st('notice') && today > d.notice) flag(2, 'The closeout notice was due ' + d.notice + ' (45 days before the period ends).');
    if (!st('reports') && today > d.reports) flag(2, 'Grantee reports were due ' + d.reports + '.');
    if (!st('settle') && today > d.liquidate) flag(2, 'Obligations had to be liquidated by ' + d.liquidate + ' (' + d.liquidateRule + ').');
    if (done < CLOSEOUT_STEPS.length && today > d.complete) flag(2, 'Closeout had to be complete by ' + d.complete + ' (60 days).');
    const who = []; CLOSEOUT_STEPS.forEach(([k]) => { if (steps[k] && steps[k].by) who.push(steps[k].by); });
    return { flags, severity: sev, done, total: CLOSEOUT_STEPS.length, dates: d };
  }
  function canApproveCloseout(rec) {
    const steps = rec.steps || {}; const why = [];
    CLOSEOUT_STEPS.forEach(([k, label]) => { if (k === 'approve' || k === 'upload' || k === 'finalnotice') return; if (!(steps[k] && (steps[k].done || steps[k].na))) why.push('Not finished: ' + label + '.'); });
    const ap = steps.approve && steps.approve.by;
    const prep = ['cover', 'fin', 'invoices', 'perf', 'comp'].map((k) => steps[k] && steps[k].by).filter(Boolean);
    if (ap && prep.some((p) => same(p, ap))) why.push('The approver also prepared part of the review. Department Leadership should approve separately.');
    return { ok: !why.length, reasons: why };
  }

  // ---------- 9. the attention list (F14) ----------
  // ---------- Expense Report Review Checklist (County template 06) ----------
  const REVIEW_ITEMS = [
    ['Accuracy', 'acc1', 'Amounts on each form equal the totals shown on it.'],
    ['Accuracy', 'acc2', 'Category totals on the Itemized Invoice Report and Payroll Summary Report equal the Expense Summary Report.'],
    ['Accuracy', 'acc3', 'Invoices and proofs of payment match the Itemized Invoice Report (non-payroll) and the Payroll Summary Report.'],
    ['Accuracy', 'acc4', 'The indirect rate (15%) is applied the same way in every reporting period.'],
    ['Accuracy', 'acc5', 'Payroll percentages were applied correctly to gross wages for the period.'],
    ['Eligibility', 'elg1', 'Each invoice sits in the right budget category (pens listed as Payroll must be corrected).'],
    ['Eligibility', 'elg2', 'Expenses are within the approved budget. A category with no budget is removed and, if paid from an advance, recouped.'],
    ['Eligibility', 'elg3', 'Expenses clearly further the program, are reasonable, and are within the scope of the program.'],
    ['Completeness', 'cmp1', 'The grantee CFO (or equivalent) signed and certified every required form.'],
    ['Completeness', 'cmp2', 'Nothing is missing before approval is given and the package passes to the next approver.'],
    ['Completeness', 'cmp3', 'Every required County approval is collected before any payment starts.'],
    ['Parameters', 'par1', 'Equity/capacity advance: no more than 25% of the grantee\'s annual budget.'],
    ['Parameters', 'par2', 'Program-level advance: clearly needed because of how the program is designed (if reimbursement is possible, it may be rejected).'],
    ['Parameters', 'par3', 'No advance request on or after 9 months before the agreement ends unless DBMS formally approved it.'],
    ['Parameters', 'par4', 'Total reimbursement requested is within the fiscal-year allocation and the total program allocation.'],
    ['Parameters', 'par5', 'No budget category is over its amount unless a budget transfer was approved.'],
    ['Parameters', 'par6', 'The grantee follows the reporting cadence in its Financial Management Letter.']
  ];
  const reviewDone = (p) => { const r = (p && p.rev) || {}; return REVIEW_ITEMS.filter(([, k]) => r[k] === 'yes' || r[k] === 'na').length; };
  const reviewOpen = (p) => { const r = (p && p.rev) || {}; return REVIEW_ITEMS.filter(([, k]) => r[k] === 'no'); };
  // Self-assessment total score to risk level (County Grantee Self-Assessment workbook, Final Review tab).
  const RISK_BANDS = [['Low', 24, 35], ['Medium', 12, 23], ['High', 0, 11]];
  function riskFromScore(score) { if (score === '' || score === null || score === undefined || !Number.isFinite(+score) || +score < 0) return ''; const n = Math.floor(+score); const b = RISK_BANDS.find(([, lo, hi]) => n >= lo && n <= hi); return b ? b[0] : (n > 35 ? 'Low' : ''); }
  function attention(ctx) {
    const items = []; const today = ctx.today; const c = cfg(ctx.settings);
    const gname = (id) => { const g = (ctx.grants || []).find((x) => x.id === id); return g ? g.name : 'Unknown grant'; };
    const add = (sev, grantId, kind, text, due, tab) => items.push({ sev, grantId, grant: gname(grantId), kind, text, due: due || '', tab: tab || '' });
    (ctx.grants || []).forEach((g) => {
      const cov = coverage(g, ctx.settings);
      if (cov.status === 'confirm') add(1, g.id, 'Coverage', 'Policy coverage is undecided: ' + cov.reason, '', 'pol-profile');
      if (cov.status !== 'covered') return;
      if (!g.payMethod) add(1, g.id, 'Profile', 'Payment method is not recorded.', '', 'pol-profile');
      if (!g.finalRisk) add(1, g.id, 'Risk', 'Comptroller\'s final risk level is not recorded. Meeting cadence defaults to quarterly.', '', 'pol-profile');
      const mon = awardMonitoring(g, ctx.meetings || [], today); if (mon.overdue) add(2, g.id, 'Monitoring', 'Monitoring meeting overdue (' + mon.label + ' cadence). Was due ' + mon.next + '.', mon.next, 'pol-monitor');
    });
    (ctx.pkgs || []).forEach((p) => { const g = (ctx.grants || []).find((x) => x.id === p.grantId); if (!g) return; const st = packageState(p, ctx); st.flags.forEach((f) => add(st.severity, p.grantId, 'Expense package ' + p.period, f, st.nextDue, 'pol-packages')); });
    (ctx.advs || []).forEach((a) => { const st = advanceState(a, ctx); st.flags.forEach((f) => add(st.severity, a.grantId, 'Advance', f, '', 'pol-advances')); });
    (ctx.recoup || []).forEach((r) => { const st = recoupState(r, ctx); if (r.status !== 'Closed') st.flags.forEach((f) => add(st.severity, r.grantId, 'Recoupment', f, st.repayDue || st.initiateDue, 'pol-recoup')); });
    (ctx.subs || []).forEach((s) => { if (s.agreementStatus !== 'Executed') return; const n = nextMonitorDate(s.lastMonitored, s.risk, s.start); if (!s.risk || s.risk === 'Not assessed') add(1, s.grantId, 'Subrecipient risk', s.name + ': risk not assessed. Cadence defaults to quarterly.', '', 'subs'); if (n && n < today) add(2, s.grantId, 'Subrecipient monitoring', s.name + ': review overdue since ' + n + ' (' + cadenceLabel(s.risk) + ').', n, 'subs'); });
    (ctx.insurance || []).forEach((i) => { const st = insuranceState(i, ctx); st.flags.forEach((f) => { if (st.severity > 0) add(st.severity, i.grantId, 'Insurance', (i.party || 'Party') + ': ' + f, i.expires, 'pol-insurance'); }); });
    (ctx.closeouts || []).forEach((r) => { const g = (ctx.grants || []).find((x) => x.id === r.grantId); const st = closeoutState(r, g, ctx); st.flags.forEach((f) => add(st.severity, r.grantId, 'Closeout', f, '', 'pol-closeout')); });
    (ctx.grants || []).forEach((g) => { if (!isCovered(g, ctx.settings)) return; const e = g.totalEnd || g.endDate; if (!e) return; const d = closeoutDates(e, ctx.settings); if (!(ctx.closeouts || []).some((r) => r.grantId === g.id) && diffDays(today, d.notice) <= 30 && today <= d.complete) add(today > d.notice ? 2 : 1, g.id, 'Closeout', 'Closeout notice goes out by ' + d.notice + ' (45 days before the period ends). Open the closeout record.', d.notice, 'pol-closeout'); });
    const mt = {}; (ctx.calcs || []).forEach((r) => { (mt[r.grantId] = mt[r.grantId] || []).push(r); });
    Object.keys(mt).forEach((gid) => { const g = (ctx.grants || []).find((x) => x.id === gid); if (!g) return; mtdcSeries(mt[gid], g.indirectRate, ctx.settings).forEach((row) => { if (row.over > 0.5) add(2, gid, 'Indirect ' + row.period, 'Over-claimed by ' + money(row.over) + (row.creditApplied >= row.over ? ' (credited).' : '. A credit is due on a later report.'), '', 'pol-indirect'); }); });
    return items.filter((x) => x.sev > 0).sort((a, b) => b.sev - a.sev || (a.due || '9').localeCompare(b.due || '9'));
  }
  function summary(ctx) {
    const covered = (ctx.grants || []).filter((g) => isCovered(g, ctx.settings));
    const pk = (ctx.pkgs || []).map((p) => packageState(p, ctx));
    const att = attention(ctx);
    return {
      covered: covered.length, confirm: (ctx.grants || []).filter((g) => coverage(g, ctx.settings).status === 'confirm').length,
      pkgLate: pk.filter((s) => s.late).length, pkgOpen: (ctx.pkgs || []).filter((p) => p.status !== 'Approved' && (p.status !== 'Not submitted' || ctx.today > monthEnd(p.period + '-01'))).length,
      advActions: (ctx.advs || []).filter((a) => advanceState(a, ctx).flags.length).length,
      recoupOpen: (ctx.recoup || []).filter((r) => r.status !== 'Closed' && recoupState(r, ctx).open > 0).length,
      attention: att.length, red: att.filter((x) => x.sev >= 2).length
    };
  }

  return { DEFAULTS, POLICY_EFFECTIVE, cfg, COUNTY_FUNDS, FUND_SOURCES, AGREEMENT_TYPES, PAY_METHODS, RISK_LEVELS, CCH_ROLES, ROLES, PERMS, can, PKG_STATUS, PKG_CONTENTS, GATA, GATA_NOT_BASE, LEGACY_TO_GATA, gataOf, isIndirectCat, isSubawardCat,
    util: { parse, iso, addDays, diffDays, addMonths, monthEnd, ym, num, same, money },
    fiscalYear, fyStart, fyEnd, fyDates, quarterStarts, advanceWindows, windowStatus, fyEndOnOrAfter,
    coverage, isCovered, packagePeriods, pkgDueDate, packageState, canApprovePackage, priorUnapproved, contentsMissing, sodConflicts, effSubmit,
    advCap, advBase, advOpen, isIssued, delinquency, advanceCheck, canDecideAdvance, advanceState,
    recoupState, cadenceMonths, cadenceLabel, subFreq, nextMonitorDate, awardMonitoring, retainUntil, canDeleteRecord,
    REVIEW_ITEMS, reviewDone, reviewOpen, RISK_BANDS, riskFromScore, MTDC_IN, MTDC_OUT, mtdcSeries, mtdcBase, insuranceState, CLOSEOUT_STEPS, closeoutDates, coverSheetName, closeoutState, canApproveCloseout, attention, summary };
});
