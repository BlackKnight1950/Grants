/* Compliance rules for a program lead: what federal, Illinois (GATA) and County money each require, as pure functions.
 *
 * Used by the browser (window.CCHCompliance) and by the tests (require). Dates are ISO strings (YYYY-MM-DD).
 *
 * This is a planning aid. It was written from public sources (2 CFR 200 as revised effective Oct 1, 2024, the Illinois GATA
 * rules at 44 Ill. Adm. Code 7000, and the State's program page for SOR) in Dec 2026. The award agreement always controls:
 * where it sets a date, a threshold or a report, use that. Every obligation carries its source so it can be checked.
 * Where the app cannot know a date (the agreement sets it) it asks for the date instead of guessing one.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CCHCompliance = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 86400000;
  const parse = (s) => new Date(s + 'T00:00:00Z');
  const iso = (d) => d.toISOString().slice(0, 10);
  const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * DAY));
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / DAY);
  const addMonths = (s, n) => { const d = parse(s); const y = d.getUTCFullYear(), m = d.getUTCMonth() + n, day = d.getUTCDate(); const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return iso(new Date(Date.UTC(y, m, Math.min(day, last)))); };
  const monthEnd = (s) => { const d = parse(s); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };
  const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';
  const num = (v) => (has(v) && !isNaN(+v) ? +v : 0);

  const AS_OF = 'December 2026';
  // Where these rules came from and how fresh they are. A Grants Admin records an in-house review in Admin > Audit & Security.
  // Change `version` and `updated` whenever you change a rule, and add a line to RULES-CHANGELOG.md.
  const META = {
    version: '2026.12.1', updated: '2026-12-24', reviewEveryDays: 180,
    basis: [
      '2 CFR 200 (Uniform Guidance) as revised effective October 1, 2024',
      'Illinois GATA, 44 Ill. Adm. Code 7000, and the State of Illinois CSFA program pages',
      '2 CFR 200.332 (pass-through entity requirements)',
      'Cook County Financial Management and Monitoring Policy v1.0 (DBMS templates dated 11/20/26)'
    ],
    notReviewedBy: 'Written from public sources. Not a legal opinion and not yet reviewed by CCH Legal, Grants Finance or DBMS unless a review is recorded in the app.'
  };
  const COUNTY_FUNDS = ['County General Fund', 'County Equity Fund', 'County Opioid Fund'];
  const FED_FLOW = ['Federal money, paid to CCH directly', 'Federal money passed through the State', 'No federal money'];
  const PROGRAM_TYPES = ['SOR (State Opioid Response)', 'County Opioid Remediation Fund', 'Other'];
  const AUDIT_STATUS = ['Not asked yet', 'Not required (under $1M federal)', 'Required, not received', 'Received and reviewed'];
  const DE_MINIMIS_CHANGE = '2024-10-01';   // awards made on or after this date use the 15% de minimis rate and $10,000 equipment threshold

  // ---------------------------------------------------------------- which rule sets apply
  function programOf(g) {
    const t = (g.programType || '').toLowerCase(); const n = g.name || '';
    if (t.indexOf('sor') === 0 || (!t && /\bSOR\b|State Opioid Response/i.test(n))) return 'sor';
    if (t.indexOf('county opioid') === 0 || (!t && /Opioid Remediation/i.test(n))) return 'remediation';
    return '';
  }
  function detect(g) {
    const fs = g.fundSource || ''; const ff = g.federalFlow || ''; const confirm = []; const why = [];
    let county = false, federal = false, state = false, direct = false;
    if (COUNTY_FUNDS.indexOf(fs) >= 0) { county = true; why.push('County money'); }
    if (fs === 'Federal') { federal = true; why.push('Federal money'); }
    if (fs === 'State pass-through') { state = true; why.push('State pass-through money'); }
    if (fs.indexOf('Mixed') === 0) { county = true; state = !!(has(g.csfaNo) || /illinois|state|IDHS/i.test(g.passThrough || '')); why.push('Mixed funding'); if (!has(g.federalFlow)) confirm.push('Mixed funding: say whether federal money is part of it (Award Profile, "Federal money involved") so the right rules apply.'); }
    if (ff === FED_FLOW[0]) { federal = true; direct = true; why.push('federal money paid to CCH directly'); }
    else if (ff === FED_FLOW[1]) { federal = true; state = true; direct = false; why.push('federal money passed through the State'); }
    else if (ff === FED_FLOW[2]) { federal = false; }
    else if (federal || fs.indexOf('Mixed') === 0) { /* federal inferred from the fund source */ }
    if (fs === 'Federal' && !has(ff)) { direct = !has(g.passThrough); if (has(g.passThrough) && /illinois|state|IDHS/i.test(g.passThrough)) state = true; }
    if (fs === 'State pass-through' && !has(ff)) { federal = true; confirm.push('State pass-through money is often federal money passed through the State (SOR is). Set "Federal money involved" on the Award Profile. Until then the federal rules are applied too, to be safe.'); why.push('assumed to include federal money'); }
    const known = county || federal || state;
    if (!known) confirm.unshift('Enter the fund source on the Award Profile. The app cannot tell which rules apply until then.');
    return { county, federal, state, direct, passThrough: federal && !direct, program: programOf(g), known, confirm, why: why.join(', ') };
  }
  const deMinimisLimit = (g) => (g.agreementEffective && g.agreementEffective < DE_MINIMIS_CHANGE ? 10 : 15);
  const equipmentThreshold = (g) => (g.agreementEffective && g.agreementEffective < DE_MINIMIS_CHANGE ? 5000 : 10000);

  // ---------------------------------------------------------------- status helpers
  // status: overdue (past a date), due (within 30 days), open (needs your input), later, ok, na
  const RANK = { overdue: 4, due: 3, open: 2, later: 1, ok: 0, na: -1 };
  function byDate(due, today, leadDays) {
    if (!due) return 'open';
    if (due < today) return 'overdue';
    return diffDays(today, due) <= (leadDays == null ? 30 : leadDays) ? 'due' : 'later';
  }
  const rec = (ctx, key, period) => (ctx.obligations || []).find((o) => o.key === key && (o.period || '') === (period || ''));

  // recent periods of a recurring check. Only the latest completed period and the current one, so a new user is not buried in history.
  function periodsFor(cadence, g, today) {
    const out = []; const start = g.agreementEffective || g.startDate || g.totalStart || '2000-01-01'; const end = g.endDate || g.totalEnd || '9999-12-31';
    if (cadence === 'monthly') {
      for (let k = -1; k <= 0; k++) {
        const d = addMonths(today.slice(0, 7) + '-01', k); const pe = monthEnd(d); const ps = d;
        if (pe < start || ps > end) continue;
        out.push({ period: d.slice(0, 7), label: new Date(d + 'T00:00:00Z').toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }), due: monthEnd(addDays(pe, 1)) });
      }
    } else if (cadence === 'quarterly') {
      const m = +today.slice(5, 7); const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1; const cur = today.slice(0, 4) + '-' + String(qStartMonth).padStart(2, '0') + '-01';
      for (let k = -1; k <= 0; k++) {
        const ps = addMonths(cur, k * 3); const pe = monthEnd(addMonths(ps, 2));
        if (pe < start || ps > end) continue;
        out.push({ period: ps.slice(0, 4) + '-Q' + (Math.floor((+ps.slice(5, 7) - 1) / 3) + 1), label: ps.slice(0, 4) + ' quarter ' + (Math.floor((+ps.slice(5, 7) - 1) / 3) + 1), due: addDays(pe, 30) });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- the checks
  /** CCH-wide standing items. They apply once to every federal or State award. org = the "org" settings document. */
  function orgItems(org, today, det) {
    const o = org || {}; const out = []; if (!det || !(det.federal || det.state)) return out;
    const add = (x) => out.push(Object.assign({ scope: 'org', manual: false, tab: 'compliance', owner: 'You, with CCH Finance' }, x));
    add({ id: 'org-uei', title: 'CCH\'s Unique Entity ID (UEI) is on file', what: 'Every federal and State agreement and report asks for it. Enter it in the standing card below.', cite: '2 CFR 25.200; SAM.gov', status: has(o.uei) ? 'ok' : 'open', why: has(o.uei) ? 'UEI ' + o.uei : 'No UEI entered yet.' });
    add({ id: 'org-sam', title: 'SAM.gov registration is active', what: 'It must be current when an agreement is signed and renewed every 12 months. Ask CCH Finance who owns the registration and when it expires.', cite: '2 CFR 25.200; Illinois requires a current SAM.gov registration of grantees (CSFA eligibility)', due: o.samExpires || '', status: has(o.samExpires) ? byDate(o.samExpires, today, 60) : 'open', why: has(o.samExpires) ? 'Expires ' + o.samExpires : 'Enter the expiration date from SAM.gov.' });
    if (det.state) {
      add({ id: 'org-gata', title: 'Illinois GATA registration and pre-qualification confirmed', what: 'In the State\'s Grantee Portal, confirm CCH is registered and pre-qualified (not on the federal exclusion list or the HFS sanctions list). Check it at least once a year and before each award or renewal.', cite: '30 ILCS 708; 44 Ill. Adm. Code 7000.320; gata.illinois.gov', due: has(o.gataChecked) ? addDays(o.gataChecked, 365) : '', status: has(o.gataChecked) ? byDate(addDays(o.gataChecked, 365), today, 60) : 'open', why: has(o.gataChecked) ? 'Last confirmed ' + o.gataChecked : 'Enter the date you last confirmed it in the Grantee Portal.', verify: true });
      add({ id: 'org-icq', title: 'Fiscal and administrative risk assessment (ICQ) is current', what: 'The State requires the organization to complete the Internal Controls Questionnaire in the Grantee Portal before awards are made, and the result sets how closely the State monitors you. Only the entity administrator can complete it.', cite: '44 Ill. Adm. Code 7000.340', due: has(o.icqDate) ? addDays(o.icqDate, 365) : '', status: has(o.icqDate) ? byDate(addDays(o.icqDate, 365), today, 60) : 'open', why: has(o.icqDate) ? 'Completed ' + o.icqDate : 'Enter the date it was last completed.', verify: true });
      add({ id: 'org-icr', title: 'Indirect cost rate election is recorded in the State system', what: 'Illinois centralizes indirect cost rates. Elect the de minimis rate (up to 15% of modified total direct costs) or a negotiated rate in the Grantee Portal. The State\'s manual says that with no election on record, no indirect cost reimbursement is allowed.', cite: '44 Ill. Adm. Code 7000.420; gata.illinois.gov indirect cost rate system', status: has(o.icresDate) ? 'ok' : 'open', why: has(o.icresDate) ? 'Elected ' + o.icresDate : 'Enter the date the election was made (a de minimis election stays in effect until changed).' });
    }
    return out;
  }

  /** Items for one award. ctx = { today, g, org, subs, reports, timeeffort, obligations, amendments } */
  function awardItems(ctx) {
    const { today, g } = ctx; const det = detect(g); const out = []; const subs = ctx.subs || []; const reports = ctx.reports || [];
    const add = (x) => out.push(Object.assign({ scope: 'award', grantId: g.id, manual: false, tab: 'pol-profile', owner: 'You' }, x));
    const manualItem = (x, period) => {
      const r = rec(ctx, x.key || x.id, period || '');
      let status = x.status; let why = x.why;
      if (r && r.na) { status = 'na'; why = 'Marked not applicable' + (r.note ? ': ' + r.note : '') + '.'; }
      else if (r && r.doneAt) { status = 'ok'; why = 'Done ' + r.doneAt + (r.by ? ' by ' + r.by : '') + (r.note ? '. ' + r.note : ''); }
      add(Object.assign({}, x, { manual: true, period: period || '', status, why }));
    };

    // 1. the agreement itself
    const missingTerms = [];
    if (!has(g.fundSource)) missingTerms.push('fund source'); if (!has(g.awardRef)) missingTerms.push('agreement or NOFO number'); if (!has(g.agreementEffective)) missingTerms.push('agreement effective date');
    if (!has(g.programLead)) missingTerms.push('program lead'); if (!has(g.endDate || g.totalEnd)) missingTerms.push('end date');
    add({ id: 'a-terms', title: 'Agreement terms are recorded in the app', what: 'Enter the fund source, agreement number, effective date and who the program lead is. Every other rule is worked out from these.', cite: 'Your award agreement', status: missingTerms.length ? 'open' : 'ok', why: missingTerms.length ? 'Missing: ' + missingTerms.join(', ') + '.' : 'Recorded.' });

    // 2. federal / State facts the reports ask for
    if (det.federal || det.state) {
      const miss = [];
      if (det.federal && !has(g.fedAgency)) miss.push('federal agency'); if (det.federal && !has(g.aln)) miss.push('Assistance Listing (ALN)'); if (det.federal && !has(g.fain)) miss.push('federal award ID (FAIN)');
      if (det.passThrough && !has(g.passThrough)) miss.push('pass-through entity'); if (det.state && !has(g.csfaNo)) miss.push('State CSFA number');
      add({ id: 'a-fedfacts', title: 'Federal and State award identifiers are recorded', what: 'Copy them from the Notice of Award or the State agreement. Financial reports, the annual audit schedule of federal awards and any subaward notice all need the ALN and award ID.', cite: '2 CFR 200.211, 200.332; 44 Ill. Adm. Code 7000.370', status: miss.length ? 'open' : 'ok', why: miss.length ? 'Missing: ' + miss.join(', ') + '.' : 'Recorded.' });
      // indirect
      const rate = has(g.indirectRate) ? +g.indirectRate : null; const lim = deMinimisLimit(g);
      let st = 'ok', why = 'Indirect is ' + (rate == null ? 'not set' : rate + '%') + '.';
      if (rate == null) { st = 'open'; why = 'Enter the indirect rate in the budget so the app can check it.'; }
      else if (rate > lim && !g.indirectApproved) { st = 'overdue'; why = 'The rate is ' + rate + '%. Without a negotiated rate the de minimis limit for this award is ' + lim + '% of modified total direct costs' + (lim === 10 ? ' (the agreement predates Oct 1, 2024)' : '') + '. Get approval or lower it.'; }
      else if (rate > 0 && det.state) { st = 'ok'; why = rate + '% is within the ' + lim + '% de minimis limit. Make sure CCH\'s election is recorded in the State system (standing items).'; }
      add({ id: 'a-indirect', title: 'Indirect rate follows the rules', what: 'The de minimis rate is up to ' + lim + '% of modified total direct costs (the first $50,000 of each subaward counts). A negotiated rate or approval is needed above it. Some State budget forms ask for program-office approval above 10%, so check your agreement.', cite: '2 CFR 200.414(f); 200.1 (MTDC)', tab: 'budget', status: st, why });
    }

    // 3. reports calendar
    const mine = reports.filter((r) => r.grantId === g.id);
    add({ id: 'a-reports', title: 'The funder\'s reports are on the calendar', what: 'Reports and their dates come from the agreement, not from this app. Add each one with its first due date. The suggestions below are a starting point.', cite: 'Your award agreement (2 CFR 200.328, 200.329 for federal awards)', tab: 'reports', status: mine.length ? 'ok' : 'open', why: mine.length ? mine.length + ' on the calendar.' : 'None entered yet.' });
    mine.forEach((r) => {
      const done = has(r.submittedAt) || /submitted|accepted|complete|done/i.test(r.status || '');
      if (done) return;
      add({ id: 'a-rep-' + r.id, key: 'a-rep-' + r.id, title: 'Send: ' + (r.name || 'report'), what: 'Due ' + (r.due || 'date not entered') + (r.freq ? ' (' + r.freq + ')' : '') + '. Mark it submitted on Reports & Performance.', cite: 'Your award agreement', tab: 'reports', due: r.due || '', status: byDate(r.due, today), why: r.due ? (r.due < today ? Math.abs(diffDays(today, r.due)) + ' days late.' : 'Due in ' + diffDays(today, r.due) + ' days.') : 'Enter the due date.', owner: r.owner || 'You' });
    });

    // 4. time and effort when salaries are charged
    if ((det.federal || det.state) && num(g.personnelBudget) > 0) {
      const te = (ctx.timeeffort || []).filter((t) => t.grantId === g.id);
      const late = te.filter((t) => has(t.due) && t.due < today && !has(t.certifiedAt));
      let st = 'ok', why = 'Certifications are up to date.', due = '';
      if (!te.length) { st = 'open'; why = 'No time-and-effort certifications set up. Charge salaries only with after-the-fact records.'; }
      else if (late.length) { st = 'overdue'; due = late.map((t) => t.due).sort()[0]; why = late.length + ' certification' + (late.length > 1 ? 's' : '') + ' past due.'; }
      add({ id: 'a-effort', title: 'Staff time and effort is certified', what: 'Salaries charged to the award must be backed by records that reflect the work actually done, signed by the employee or a supervisor. Do it at least every six months, and more often if your agreement says so.', cite: '2 CFR 200.430(i)', tab: 'effort', due, status: st, why });
    }

    // 5. recurring checks you do yourself
    periodsFor('quarterly', g, today).forEach((p) => manualItem({ id: 'a-budget', key: 'a-budget', title: 'Compare spending to budget (' + p.label + ')', what: 'Check each budget line against the approved budget. If transfers between lines pass the threshold in your agreement, you may need the funder\'s written approval before you spend.', cite: '2 CFR 200.308; 200.302', tab: 'budget', due: p.due, status: byDate(p.due, today), why: 'Your own check, by ' + p.due + '.' }, p.period));
    if (det.program === 'sor') {
      periodsFor('monthly', g, today).forEach((p) => manualItem({ id: 'a-gpra', key: 'a-gpra', title: 'SOR client data entered (' + p.label + ')', what: 'The State\'s SOR program collects the federal GPRA interview at intake, six-month follow-up and discharge. Enter the month\'s interviews and chase follow-ups that are coming due. Confirm the data system and the follow-up rate your agreement requires.', cite: 'State program page CSFA 444-26-1755 (SOR); your IDHS agreement', tab: 'measures', due: p.due, status: byDate(p.due, today), why: 'Your own check, by ' + p.due + '.', verify: true }, p.period));
    }
    if (det.program === 'remediation') {
      manualItem({ id: 'a-uses', key: 'a-uses', title: 'Each spending category is tied to an approved opioid abatement use', what: 'Opioid settlement money may be spent only on the approved uses (Exhibit E of the national settlement agreements, Schedules A and B). For every budget category, write down which approved use it supports so you can answer when asked.', cite: 'National opioid settlement agreements, Exhibit E; Cook County Remediation Fund rules', tab: 'budget', status: 'open', why: 'Not recorded yet.', verify: true });
    }

    // 6. closeout for federal and State money (County money follows the County policy tabs)
    const end = g.endDate || g.totalEnd;
    if ((det.federal || det.state) && end) {
      const due = addDays(end, 120); const near = diffDays(today, end) <= 90;
      manualItem({ id: 'a-closeout', key: 'a-closeout', title: 'Closeout: final reports filed and every obligation paid', what: 'Federal default: liquidate all obligations and send the final financial and performance reports within 120 days after the end date. Your agreement may set a shorter deadline. Keep records at least three years after the final financial report.', cite: '2 CFR 200.344, 200.334; 44 Ill. Adm. Code 7000.430 (records)', tab: 'closeout', due, status: near ? byDate(due, today, 120) : 'later', why: 'Period ends ' + end + '. Federal default deadline ' + due + '.' });
    }

    // 7. subrecipients
    if (det.federal || det.state) {
      subs.filter((s) => s.grantId === g.id).forEach((s) => {
        const nm = s.name || 'Subrecipient'; const started = has(s.start) && s.start <= today; const sub = (x) => add(Object.assign({ scope: 'sub', subId: s.id, subName: nm, tab: 'subs' }, x));
        sub({ id: 's-sam:' + s.id, title: nm + ': check federal exclusion lists before the agreement', what: 'Search the subrecipient in SAM.gov exclusions and print or save the result. Do it before signing, and again at renewal.', cite: '2 CFR 180.300; 200.332', status: has(s.samCheck) ? 'ok' : (started ? 'overdue' : 'open'), why: has(s.samCheck) ? 'Checked ' + s.samCheck : (started ? 'The agreement has started and no check is recorded.' : 'No check recorded yet.') });
        sub({ id: 's-risk:' + s.id, title: nm + ': risk assessment done', what: 'Rate the subrecipient\'s risk of non-compliance from its experience, audits, systems and staff. The rating sets how closely you monitor.', cite: '2 CFR 200.332', status: (has(s.riskDate) && has(s.risk) && s.risk !== 'Not assessed') ? 'ok' : (started ? 'overdue' : 'open'), why: (has(s.riskDate) && has(s.risk) && s.risk !== 'Not assessed') ? s.risk + ' risk, assessed ' + s.riskDate : 'No risk rating recorded.' });
        const freq = num(s.monitorFreq) || ({ High: 1, Medium: 2, Low: 3 }[s.risk] || 0); let nextMon = '';
        if (freq && has(s.lastMonitored)) nextMon = addMonths(s.lastMonitored, freq); else if (freq && has(s.start)) nextMon = addMonths(s.start, freq);
        if (has(s.agreementStatus) && s.agreementStatus === 'Executed') sub({ id: 's-mon:' + s.id, title: nm + ': monitoring review', what: 'Review reports, invoices against the budget and performance against the agreement, then log the review on the Subrecipients tab and follow up on any finding.', cite: '2 CFR 200.332', due: nextMon, status: nextMon ? byDate(nextMon, today) : 'open', why: nextMon ? 'Next review ' + nextMon : 'Set a risk level so the interval can be worked out.' });
        const a = s.auditStatus || '';
        const auditOk = a.indexOf('Not required') === 0 || a.indexOf('Received') === 0;
        sub({ id: 's-audit:' + s.id, title: nm + ': single audit status', what: 'A subrecipient that spent $1,000,000 or more in federal awards in its fiscal year needs a single audit, due nine months after year end. Ask, get the report if required, and follow up on findings that touch your award.', cite: '2 CFR 200.501, 200.512, 200.332', status: auditOk ? 'ok' : (a.indexOf('Required') === 0 ? 'overdue' : 'open'), why: a ? a + (has(s.auditReviewed) ? ' (reviewed ' + s.auditReviewed + ')' : '') : 'Not asked yet.' });
        if (det.direct && num(s.amount) >= 30000) sub({ id: 's-ffata:' + s.id, title: nm + ': subaward reported in the federal system (FFATA)', what: 'As the direct recipient of federal money, CCH reports subawards of $30,000 or more in the federal subaward reporting system by the end of the month after the award.', cite: '2 CFR 170, Appendix A', status: has(s.ffataReported) ? 'ok' : (started ? 'overdue' : 'open'), why: has(s.ffataReported) ? 'Reported ' + s.ffataReported : 'Not recorded as reported.' });
      });
    }
    return { det, items: out };
  }

  /** Everything for one award, with the CCH-wide standing items first. */
  function evaluate(ctx) {
    const a = awardItems(ctx); const o = orgItems(ctx.org, ctx.today, a.det);
    const items = o.concat(a.items).map((x) => Object.assign({ rank: RANK[x.status] }, x));
    const count = (s) => items.filter((x) => x.status === s).length;
    return { det: a.det, items, org: o, summary: { overdue: count('overdue'), due: count('due'), open: count('open'), ok: count('ok'), later: count('later') } };
  }

  /** Funder reports usually required for this kind of award. The user confirms each against the agreement and enters a first due date. */
  function suggestedReports(g) {
    const det = detect(g); const out = [];
    if (det.program === 'sor') {
      out.push({ name: 'SOR biannual progress report', freq: 'Twice a year', why: 'The State\'s SOR program page lists a biannual progress report.', cite: 'CSFA 444-26-1755' });
      out.push({ name: 'SOR annual federal financial report (SF-425)', freq: 'Annual', why: 'The State\'s SOR program page lists an annual SF-425. CCH usually reports to IDHS on the schedule in its agreement.', cite: 'CSFA 444-26-1755' });
    }
    if (det.state && det.program !== 'sor') out.push({ name: 'Quarterly financial and program report', freq: 'Quarterly', why: 'State agreements usually require periodic reports, most often quarterly. Use the dates in your Uniform Grant Agreement.', cite: '44 Ill. Adm. Code 7000.370' });
    if (det.direct) {
      out.push({ name: 'Federal Financial Report (SF-425)', freq: 'Per award terms', why: 'Direct federal awards require financial reports on the schedule in the Notice of Award.', cite: '2 CFR 200.328' });
      out.push({ name: 'Performance progress report', freq: 'Per award terms', why: 'Direct federal awards require performance reports on the schedule in the Notice of Award.', cite: '2 CFR 200.329' });
    }
    if (det.program === 'remediation') out.push({ name: 'Opioid remediation spending report', freq: 'Ask the funding office', why: 'Ask the County office that funds this award which spending report it wants, and when.', cite: 'County Remediation Fund rules' });
    if (det.federal || det.state) out.push({ name: 'Final financial and performance report', freq: 'Once', why: 'Due after the end date. The federal default is 120 days. Your agreement may be shorter.', cite: '2 CFR 200.344' });
    return out;
  }

  // ---------------------------------------------------------------- "Can I charge this?"
  const COSTS = [
    { k: 'Salaries and wages', v: 'ok', t: 'Allowable if reasonable, for work on the award, and backed by time-and-effort records.', c: '2 CFR 200.430' },
    { k: 'Fringe benefits', v: 'ok', t: 'Allowable at the actual or approved rate for the people charged to the award.', c: '2 CFR 200.431' },
    { k: 'Supplies under the equipment threshold', v: 'ok', t: 'Allowable if needed for the work. The threshold for equipment is $10,000 per unit for awards from Oct 1, 2024 ($5,000 before). Computers below it count as supplies.', c: '2 CFR 200.314; 200.453' },
    { k: 'Equipment at or above the threshold', v: 'ask', t: 'Usually allowable if in the approved budget. Many funders want written approval first, and you must keep an inventory and follow disposition rules. Check the agreement before buying.', c: '2 CFR 200.313; 200.439' },
    { k: 'Travel', v: 'ok', t: 'Allowable if reasonable and for the award. Follow CCH travel policy. Airfare, lodging and meals must follow the funder\'s limits.', c: '2 CFR 200.475' },
    { k: 'Training and professional development', v: 'ok', t: 'Allowable when it improves skills for work on the award.', c: '2 CFR 200.472' },
    { k: 'Meals, snacks and refreshments', v: 'ask', t: 'Generally allowable only as part of allowable travel, a conference, or participant support. Food for staff meetings is usually not. Ask the funder in writing.', c: '2 CFR 200.432; 200.456' },
    { k: 'Participant incentives and gift cards', v: 'ask', t: 'Depends on the funder. Cash and gift cards are often restricted or need advance approval. Get written approval and keep a sign-for log.', c: '2 CFR 200.456; your agreement' },
    { k: 'Consultants and contracts', v: 'ask', t: 'Allowable if procured under CCH rules (competition above the County\'s thresholds, Board approval over $150,000) and the vendor is not excluded in SAM.gov. Do the exclusion check before signing.', c: '2 CFR 200.317 to 200.327; 180.300' },
    { k: 'Memberships, subscriptions, professional dues', v: 'ok', t: 'Allowable when they relate to the award and are not for lobbying.', c: '2 CFR 200.454' },
    { k: 'Advertising and recruitment', v: 'ok', t: 'Allowable for program outreach, recruiting and required notices. Promotional items and giveaways are not.', c: '2 CFR 200.421' },
    { k: 'Rent and space', v: 'ok', t: 'Allowable if reasonable and not already in the indirect rate. Do not charge the same cost directly and indirectly.', c: '2 CFR 200.465; 200.403(d)' },
    { k: 'Costs before the start date', v: 'ask', t: 'Pre-award costs need the funder\'s written approval and must fit the budget.', c: '2 CFR 200.458' },
    { k: 'Alcoholic beverages', v: 'no', t: 'Unallowable.', c: '2 CFR 200.423' },
    { k: 'Entertainment (shows, parties, social events)', v: 'no', t: 'Unallowable unless it has a real programmatic purpose and the funder approved it in advance.', c: '2 CFR 200.438' },
    { k: 'Fundraising', v: 'no', t: 'Unallowable.', c: '2 CFR 200.442' },
    { k: 'Lobbying', v: 'no', t: 'Unallowable. Federal money may not be used to influence legislation or elections.', c: '2 CFR 200.450' },
    { k: 'Donations and contributions', v: 'no', t: 'Unallowable.', c: '2 CFR 200.434' },
    { k: 'Fines, penalties and late fees', v: 'no', t: 'Unallowable (with narrow exceptions).', c: '2 CFR 200.441' },
    { k: 'Bad debts', v: 'no', t: 'Unallowable.', c: '2 CFR 200.426' },
    { k: 'Needles and syringes (SOR and other SAMHSA money)', v: 'ask', t: 'Federal SAMHSA money has restrictions on buying syringes. Read the NOFO and the State\'s terms and ask your program officer before buying anything in harm reduction supplies.', c: 'Your NOFO and agreement' }
  ];

  // ---------------------------------------------------------------- who to ask
  const OFFICES = [
    { id: 'finance', office: 'CCH Grants Finance', for: 'Grants intake form to DBMS, budget set-up, invoices and drawdowns, expense packages, SAM.gov and audit questions.', route: 'Direct contact' },
    { id: 'dbms', office: 'DBMS (County Department of Budget and Management Services)', for: 'Questions on the County Financial Management and Monitoring Policy, advance eligibility, grant set-up in the County\'s books.', route: 'Direct contact' },
    { id: 'legal', office: 'CCH Legal and Risk Management', for: 'Agreement review before signature, insurance and indemnification, anything the funder asks you to sign.', route: 'App Connection tab, Request Submission' },
    { id: 'hr', office: 'CCH Human Resources and Agency Staffing', for: 'Job descriptions, Requests to Hire, offers, temporary staff.', route: 'App Connection tab, Request Submission' },
    { id: 'procurement', office: 'CCH and County Procurement', for: 'Contracts, vendors, purchases above the small-purchase limits, anything over $150,000.', route: 'Direct contact' },
    { id: 'board', office: 'CCH Board of Directors', for: 'Approval of awards and contracts before they take effect.', route: 'Board and Lead Times tab' },
    { id: 'funder', office: 'Funder program officer (for SOR: IDHS Division of Substance Use Prevention and Recovery)', for: 'Prior approvals, budget changes, extensions, report questions, what a cost allows.', route: 'Direct contact. Keep the answer in writing.' },
    { id: 'comptroller', office: 'County Comptroller and Chief Financial Officer\'s office', for: 'Risk level, insurance waiver, recoupment under the County policy.', route: 'Through DBMS' }
  ];

  return { AS_OF, META, COUNTY_FUNDS, FED_FLOW, PROGRAM_TYPES, AUDIT_STATUS, COSTS, OFFICES, RANK, detect, programOf, orgItems, awardItems, evaluate, suggestedReports, periodsFor, byDate, deMinimisLimit, equipmentThreshold,
    util: { addDays, addMonths, diffDays, monthEnd, parse, iso, has } };
});
