/* County Financial Management & Monitoring Policy screens.
 * Loads after app.js and reads the app through window.CCHApp. The rules themselves live in policy-rules.js
 * (the server runs the same file), so what the screen allows is what the server will accept.
 */
(function () {
  'use strict';
  const P = window.CCHPolicy; const U = P.util;
  let A = null;
  const COLL = ['epackages', 'advelig', 'advances', 'recoup', 'meetings', 'insurance', 'closeoutrec', 'indirectcalc'];
  const D = {}; COLL.forEach((c) => { D[c] = []; });
  let ME = { name: 'CCH user', role: 'editor', pr: 'open', mode: 'open' };
  const ui = { pkg: null, calcPeriod: '', docType: 'closeoutNotice', docRec: '', actDate: '' };
  let actorName = ''; try { actorName = localStorage.getItem('cchActor') || ''; } catch (e) {}

  // ---------- small helpers ----------
  const esc = (s) => (s == null ? '' : String(s)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => A.money(n); const fd = (s) => A.fd(s);
  const $ = (id) => document.getElementById(id);
  const today = () => A.today; const actDate = () => ui.actDate || A.today;
  const settingsDoc = () => ({ policy: (A.settings && A.settings.policy) || {} });
  const CC = () => window.CCHCompliance;
  const cfg = () => P.cfg(settingsDoc());
  const cur = () => A.grants.find((g) => g.id === A.sel) || null;
  const who = () => (ME.mode !== 'open' ? ME.name : (actorName || '').trim());
  const canWrite = () => !!A.canWrite;
  const dis = () => (canWrite() ? '' : 'disabled');
  const mine = (coll, g) => D[coll].filter((x) => x.grantId === g.id);
  const sevCls = (s) => (s >= 2 ? 'red' : s === 1 ? 'yellow' : 'green');
  const pill = (s, t) => '<span class="pill ' + sevCls(s) + '">' + esc(t) + '</span>';
  const banner = (cls, html) => '<div class="banner ' + cls + '">' + html + '</div>';
  const card = (title, intro, body) => '<div class="card"><h2 style="margin-bottom:6px;">' + title + '</h2>' + (intro ? '<p class="small muted" style="margin-bottom:12px;">' + intro + '</p>' : '') + body + '</div>';
  const stat = (num, label, cls) => '<div class="stat"><div class="num ' + (cls || '') + '">' + num + '</div><div class="muted small">' + label + '</div></div>';
  const nice = (s) => String(s == null ? '' : s).replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (m) => A.fd(m));
  const flagList = (arr, cls) => (arr && arr.length ? '<ul class="small ' + (cls || '') + '" style="margin:6px 0 0; padding-left:18px;">' + arr.map((x) => '<li>' + esc(nice(x)) + '</li>').join('') + '</ul>' : '');
  const tbl = (heads, rows, minw) => '<div class="scroll"><table' + (minw ? ' style="min-width:' + minw + 'px;"' : '') + '><tr>' + heads.map((h) => '<th>' + h + '</th>').join('') + '</tr>' + rows.join('') + '</table></div>';
  const btn = (act, label, data, extra) => '<button class="ghost" type="button" data-pa="' + act + '" ' + Object.keys(data || {}).map((k) => 'data-' + k + '="' + esc(data[k]) + '"').join(' ') + ' ' + (extra || '') + '>' + label + '</button>';
  const addDays = U.addDays; const diffDays = U.diffDays; const same = U.same;

  // Inline editors write straight through app.js's delegated handler (class "cf"). Server guards still apply.
  function cf(coll, r, f, o) {
    o = o || {}; const v = r[f]; const off = (!canWrite() || o.locked) ? 'disabled' : '';
    const at = 'class="cf" data-coll="' + coll + '" data-id="' + esc(r.id) + '" data-f="' + f + '" data-t="' + (o.t || 'text') + '" ' + off;
    if (o.t === 'select') { const opts = o.opts.map((x) => (Array.isArray(x) ? x : [x, x])); const known = opts.some((x) => String(x[0]) === String(v == null ? '' : v)); return '<select ' + at + '>' + (known || v == null ? '' : '<option selected>' + esc(v) + '</option>') + opts.map((x) => '<option value="' + esc(x[0]) + '" ' + (String(x[0]) === String(v == null ? '' : v) ? 'selected' : '') + '>' + esc(x[1]) + '</option>').join('') + '</select>'; }
    if (o.t === 'check') return '<input type="checkbox" ' + at + ' ' + (v ? 'checked' : '') + '>';
    return '<input type="' + (o.t || 'text') + '" ' + at + ' value="' + (v == null ? '' : esc(v)) + '" ' + (o.t === 'number' ? 'step="any" min="0"' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + '>';
  }
  const lab = (label, inner, w) => '<div class="field" style="flex:1; min-width:' + (w || 150) + 'px;"><label>' + label + '</label>' + inner + '</div>';
  const sel = (id, opts, v) => '<select id="' + id + '">' + opts.map((x) => { const a = Array.isArray(x) ? x : [x, x]; return '<option value="' + esc(a[0]) + '" ' + (String(a[0]) === String(v) ? 'selected' : '') + '>' + esc(a[1]) + '</option>'; }).join('') + '</select>';
  const inp = (id, type, v, extra) => '<input type="' + (type || 'text') + '" id="' + id + '" ' + (type === 'number' ? 'step="any" min="0"' : '') + ' value="' + (v == null ? '' : esc(v)) + '" ' + (extra || '') + '>';

  function put(el, html) {
    // A refresh that changes nothing is skipped, so a click is never lost to a re-render that lands between mouse-down and mouse-up.
    if (el.__last === html && el.innerHTML) { syncActor(el); return; }
    el.__last = html;
    const keep = {}; el.querySelectorAll('form.pform [id]').forEach((x) => { keep[x.id] = x.type === 'checkbox' ? x.checked : x.value; });
    const act = document.activeElement; const aid = act && act.id && el.contains(act) ? act.id : null;
    el.innerHTML = html;
    Object.keys(keep).forEach((id) => { const x = $(id); if (x) { if (x.type === 'checkbox') x.checked = keep[id]; else if (keep[id] !== '') x.value = keep[id]; } });
    if (aid && $(aid) && $(aid).focus) $(aid).focus();
    syncActor(el);
  }
  // The typed name lives in state, not in the markup, so leaving the box does not rebuild the page under the pointer.
  function syncActor(el) { const a = el.querySelector('#pol-actor'); if (a && a.value !== actorName) a.value = actorName; }
  let toastEl = null; let toastT = null;
  function toast(msg, bad) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:620px;z-index:9999;padding:12px 18px;border-radius:10px;font-size:14px;line-height:1.45;box-shadow:0 6px 24px rgba(0,0,0,.25);'; document.body.appendChild(toastEl); }
    toastEl.style.background = bad ? '#b3432b' : '#12203a'; toastEl.style.color = '#fff'; toastEl.textContent = msg; toastEl.style.display = 'block';
    clearTimeout(toastT); toastT = setTimeout(() => { toastEl.style.display = 'none'; }, bad ? 9000 : 4000);
  }
  const col = (n) => A.db.collection(n);
  const upd = (coll, id, patch) => col(coll).doc(id).update(patch);
  async function run(fn) { try { await fn(); } catch (e) { console.error(e); if (!(e && e.handled)) toast((e && e.message) || 'That did not save.', true); } }
  // DBMS answers come from outside the app. The program lead records them, and can type who at DBMS gave the answer (blank = just "DBMS").
  const askDbms = () => { const v = window.prompt('Who at DBMS gave this answer? (optional)', ''); return v === null ? null : (v.trim() || 'DBMS'); };
  const needWho = () => { if (who()) return true; toast('Type your name in "Acting as" first. Sign-offs are recorded under it.', true); return false; };

  function ctx() {
    return { today: today(), grants: A.grants, pkgs: D.epackages, elig: D.advelig, advs: D.advances, recoup: D.recoup, meetings: D.meetings, subs: A.subs, insurance: D.insurance, closeouts: D.closeoutrec, calcs: D.indirectcalc, invoices: A.invoices, settings: settingsDoc() };
  }
  const fyNow = () => P.fiscalYear(today());
  const fyList = () => { const f = fyNow(); return [f - 1, f, f + 1]; };

  function identityBar() {
    const open = ME.mode === 'open';
    const who1 = open ? lab('Acting as (recorded on sign-offs)', '<input type="text" id="pol-actor" value="" placeholder="Your name" ' + dis() + '>', 220)
      : '<div class="field" style="flex:1; min-width:220px;"><label>Sign-offs recorded as</label><div style="padding:8px 0;"><b>' + esc(ME.name) + '</b> · ' + esc(ME.pr || ME.role) + '</div></div>';
    const note = open
      ? 'Sign-in is off, so the app cannot prove who clicked. The name you type is recorded, and the rules still stop one person from preparing, reviewing and approving the same package. Turn on sign-in in the Users &amp; Roles tab to enforce roles.'
      : 'Role checks are on. You can record only the decisions your role allows.';
    return '<div class="card" style="padding:12px 18px;"><div style="display:flex; gap:14px; align-items:flex-end; flex-wrap:wrap;">' + who1
      + '<div class="field" style="max-width:170px;"><label>Date to record</label><input type="date" id="pol-actdate" value="' + esc(actDate()) + '"></div>'
      + '<p class="small muted" style="flex:3; min-width:260px; margin:0;">' + note + ' The date defaults to today. Change it to back-date a sign-off that already happened.</p></div></div>';
  }
  // The "does the policy apply here" gate used by the per-grant tabs.
  function gate(g, records) {
    const cv = P.coverage(g, settingsDoc());
    if (cv.status === 'covered') return { html: '', block: false, cv };
    const msg = '<b>' + (cv.status === 'not' ? 'The County policy does not apply to this award.' : 'Not yet confirmed that the County policy applies to this award.') + '</b> ' + esc(nice(cv.reason)) + ' ' + btn('goto', 'Open Award Profile', { tab: 'pol-profile' });
    return { html: banner(cv.status === 'not' ? 'warn' : 'warn', msg), block: !(records && records > 0), cv };
  }
  const noGrant = '<div class="card"><p class="empty">No grant selected. Add one on the New Award tab.</p></div>';

  // ================= DASHBOARD =================
  function dash(el) {
    const c = ctx(); const s = P.summary(c); const att = P.attention(c); const k = cfg();
    const fy = fyNow(); const fy1 = P.fyDates(fy, k);
    const toStart = diffDays(today(), P.POLICY_EFFECTIVE);
    const pre = toStart > 0 ? banner('warn', '<b>The policy takes effect Dec 1, 2026 (in ' + toStart + ' days).</b> It covers new County-only agreements effective on or after that date, and renewals or extensions.') : '';
    const rows = A.grants.map((g) => { const cv = P.coverage(g, c.settings); return '<tr><td><b>' + esc(g.name) + '</b><div class="small muted">' + esc(g.fundSource || 'Fund source not entered') + '</div></td><td>' + (cv.status === 'covered' ? pill(0, 'Covered') : cv.status === 'confirm' ? pill(1, 'Confirm') : pill(0, 'Not covered')) + '</td><td class="small muted" style="max-width:420px;">' + esc(nice(cv.reason)) + '</td><td>' + esc(g.payMethod || '—') + '</td><td>' + (g.finalRisk ? esc(g.finalRisk) : '<span class="flag-warn">not set</span>') + '</td><td>' + btn('goto', 'Open profile', { tab: 'pol-profile', grant: g.id }) + '</td></tr>'; });
    const attRows = att.slice(0, 80).map((x) => '<tr><td>' + pill(x.sev, x.sev >= 2 ? 'Act now' : 'Watch') + '</td><td><b>' + esc(x.grant) + '</b><div class="small muted">' + esc(x.kind) + '</div></td><td>' + esc(x.text) + '</td><td>' + (x.due ? fd(x.due) : '—') + '</td><td>' + (x.tab ? btn('goto', 'Open', { tab: x.tab, grant: x.grantId }) : '') + '</td></tr>');
    const key = [
      ['Fiscal year ' + fy, fd(fy1.start) + ' to ' + fd(fy1.end)],
      ['Program-based advance windows (first 14 days of each quarter)', fy1.windows.map((w) => fd(w.start) + ' to ' + fd(w.end)).join(' · ')],
      ['Equity/capacity advance: reconciliation period', 'Starts ' + fd(fy1.equityReconStart) + ' (last 3 months of the year)'],
      ['Reconciliations processed by', fd(fy1.processedBy) + ' (14 days after year end)'],
      ['Comptroller told of unliquidated advances; excess equity advance returned by', fd(fy1.comptrollerBy) + ' (30 days after year end)'],
      ['Latest repayment date for recouped advances', fd(fy1.repayLatest)]
    ];
    put(el, identityBar()
      + pre
      + '<div class="grid-stats">' + stat(s.covered, 'Awards covered by the policy') + stat(s.confirm, 'Awards to confirm with DBMS', s.confirm ? 'bad' : '') + stat(s.pkgLate, 'Late expense packages', s.pkgLate ? 'bad' : '') + stat(s.pkgOpen, 'Packages in progress') + stat(s.advActions, 'Advances needing action', s.advActions ? 'bad' : '') + stat(s.recoupOpen, 'Open recoupments', s.recoupOpen ? 'bad' : '') + stat(s.red, 'Act-now items', s.red ? 'bad' : '') + '</div>'
      + card('What needs attention', 'Everything the policy puts a clock on, across all covered awards, most urgent first. Open an item to fix it where it lives.', att.length ? tbl(['', 'Award', 'What', 'Due', ''], attRows, 760) : '<p class="empty">Nothing is overdue or at risk right now.</p>')
      + card('Coverage by award', 'The policy applies to County-only money (General, Equity, Opioid) on agreements effective on or after Dec 1, 2026, and to renewals or extensions. Federal and state pass-through awards are outside it.', A.grants.length ? tbl(['Award', 'Policy', 'Why', 'Payment method', 'Comptroller risk', ''], rows, 900) : '<p class="empty">No grants yet.</p>')
      + card('Key dates for this fiscal year', 'The fiscal year runs Dec 1 to Nov 30. These dates drive the advance and reconciliation checks.', '<table>' + key.map((x) => '<tr><td style="width:46%;"><b>' + esc(x[0]) + '</b></td><td>' + esc(x[1]) + '</td></tr>').join('') + '</table>'));
  }
  function portfolio() {
    const box = $('pfPolicy'); if (!box || !A || !A.db) return;
    const c = ctx(); const s = P.summary(c); const att = P.attention(c);
    box.style.display = 'block';
    const top = att.slice(0, 4).map((x) => '<tr><td style="width:84px;">' + pill(x.sev, x.sev >= 2 ? 'Act now' : 'Watch') + '</td><td><b>' + esc(x.grant) + '</b> · ' + esc(x.kind) + '<div class="small muted">' + esc(nice(x.text)) + '</div></td></tr>').join('');
    box.innerHTML = '<h2 style="margin-bottom:6px;">County Financial Management Policy</h2><p class="small muted" style="margin-bottom:12px;">' + s.covered + ' of ' + A.grants.length + ' awards are covered' + (s.confirm ? ', ' + s.confirm + ' need a coverage decision from DBMS' : '') + '. ' + (att.length ? s.red + ' act-now and ' + (att.length - s.red) + ' watch items.' : 'No open policy items.') + '</p>' + (top ? '<table>' + top + '</table>' : '') + '<div style="margin-top:10px;">' + btn('goto', 'Open the Policy Dashboard', { tab: 'pol-dash' }) + '</div>';
  }
  function briefLines() {
    const c = ctx(); const s = P.summary(c); const att = P.attention(c); const L = [];
    L.push(s.covered + ' awards covered' + (s.confirm ? ' (' + s.confirm + ' to confirm with DBMS)' : '') + '; ' + s.pkgLate + ' late expense packages; ' + s.advActions + ' advances need action; ' + s.recoupOpen + ' open recoupments.');
    att.filter((x) => x.sev >= 2).slice(0, 5).forEach((x) => L.push(x.grant + ' — ' + x.kind + ': ' + x.text));
    return L;
  }

  // ================= AWARD PROFILE =================
  function profile(el) {
    const g = cur(); if (!g) { put(el, noGrant); return; }
    const c = ctx(); const cv = P.coverage(g, c.settings); const k = cfg();
    const methodHelp = {
      'Reimbursement': 'The grantee spends first and the County reimburses after the monthly package is approved. No advance.',
      'Equity/capacity advance': 'One advance per fiscal year, up to ' + k.advPct + '% of first-year eligible budgeted costs. Reconcile in the last 3 months of the year (from ' + fd(P.fyDates(fyNow(), k).equityReconStart) + '). Return any excess within 30 days after year end.',
      'Program-based advance': 'Up to ' + k.advPct + '% of eligible annual program-delivery costs. Issued only in the first ' + k.advWindowDays + ' days of a fiscal quarter, reconciled monthly. All reconciliations processed by 14 days after year end. Unreconciled balances are recouped.'
    };
    const cfx = (f, o) => cf('grants', g, f, o);
    const mon = P.awardMonitoring(g, D.meetings, today());
    const periods = P.packagePeriods(g, today(), c.settings);
    const end = A.awardEnd(g); const co = end ? P.closeoutDates(end, c.settings) : null;
    const facts = [['Covered from', cv.status === 'covered' ? cv.from : '—'], ['Expense packages expected', periods.length ? periods.length + ' months so far, first month ' + periods[0] : '—'], ['Monitoring meetings', mon.label + (mon.next ? ', next by ' + fd(mon.next) : '')], ['Closeout notice goes out by', co ? fd(co.notice) + ' (45 days before the period ends)' : '—'], ['Closeout complete by', co ? fd(co.complete) : '—']];
    put(el, identityBar()
      + banner(cv.status === 'covered' ? 'good' : 'warn', '<b>' + (cv.status === 'covered' ? 'The County policy applies to ' + esc(g.name) + '.' : cv.status === 'not' ? 'The County policy does not apply.' : 'Coverage is not confirmed yet.') + '</b> ' + esc(nice(cv.reason)))
      + card('Policy profile: ' + esc(g.name), 'These answers decide which rules the app applies to this award. If DBMS tells you the policy does or does not apply, record that in "Policy applies".',
        '<div style="display:flex; gap:14px; flex-wrap:wrap;">'
        + lab('Fund source', cfx('fundSource', { t: 'select', opts: [['', 'Not entered yet']].concat(P.FUND_SOURCES) }), 240)
        + lab('Agreement type', cfx('agreementType', { t: 'select', opts: [['', 'Not entered yet']].concat(P.AGREEMENT_TYPES) }), 200)
        + lab('Agreement effective date', cfx('agreementEffective', { t: 'date' }), 170)
        + lab('Policy applies (DBMS decision)', cfx('policyApplies', { t: 'select', opts: [['', 'Work it out from the fund source and dates'], ['Yes', 'Yes, DBMS says it applies'], ['No', 'No, DBMS says it does not apply']] }), 260)
        + '</div><div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:14px;">'
        + lab('What is CCH on this award?', cfx('cchRole', { t: 'select', opts: [['', 'Not entered yet']].concat(P.CCH_ROLES) }), 300)
        + lab('Payment method', cfx('payMethod', { t: 'select', opts: [['', 'Not entered yet']].concat(P.PAY_METHODS) }), 220)
        + lab('Indirect rate (%)', cfx('indirectRate', { t: 'number' }), 120)
        + lab('Comptroller final risk level', cfx('finalRisk', { t: 'select', opts: [['', 'Not set']].concat(P.RISK_LEVELS) }), 190)
        + lab('Risk level date', cfx('finalRiskDate', { t: 'date' }), 150)
        + lab('Self-assessment total score', cfx('riskScore', { t: 'number' }), 170)
        + (P.riskFromScore(g.riskScore) ? '<div style="align-self:flex-end; padding-bottom:8px;">' + pill(P.riskFromScore(g.riskScore) === 'High' ? 2 : P.riskFromScore(g.riskScore) === 'Medium' ? 1 : 0, 'Score says ' + P.riskFromScore(g.riskScore) + (g.finalRisk && g.finalRisk !== P.riskFromScore(g.riskScore) ? ' (Comptroller set ' + g.finalRisk + ')' : '')) + '</div>' : '')
        + '</div>'
        + '<div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:14px;">'
        + lab('Grant agreement number', cfx('awardRef', { t: 'text' }), 190)
        + lab('County GL program number', cfx('programNo', { t: 'text', ph: '5 digits' }), 170)
        + lab('Grantee on County forms', cfx('granteeName', { t: 'text', ph: 'Leave blank if it is CCH' }), 220)
        + lab('Grantee UEI', cfx('granteeUei', { t: 'text' }), 150)
        + lab('Grantee supplier ID', cfx('supplierId', { t: 'text' }), 150)
        + lab('Indirect cost option', cfx('indirectOption', { t: 'select', opts: [['', 'Not chosen yet'], 'Option 1: 15% de minimis MTDC', 'Option 2: NICRA', 'Option 3: No indirect reimbursement'] }), 250)
        + '</div><h3 style="margin:18px 0 4px;">Federal and State rules</h3><p class="small muted" style="margin:0 0 8px;">These choose which federal (2 CFR 200) and Illinois (GATA) obligations the Compliance tab shows. Copy them from the Notice of Award or State agreement.</p>'
        + '<div style="display:flex; gap:14px; flex-wrap:wrap;">'
        + lab('Program lead (who runs this award)', cfx('programLead', { t: 'text' }), 240)
        + lab('Program type', cfx('programType', { t: 'select', opts: [['', 'Work it out from the name']].concat(CC().PROGRAM_TYPES) }), 240)
        + lab('Federal money involved', cfx('federalFlow', { t: 'select', opts: [['', 'Not answered yet']].concat(CC().FED_FLOW) }), 300)
        + lab('Federal agency', cfx('fedAgency', { t: 'text', ph: 'e.g. SAMHSA' }), 160)
        + lab('Assistance Listing (ALN)', cfx('aln', { t: 'text', ph: 'e.g. 93.788' }), 150)
        + lab('Federal award ID (FAIN)', cfx('fain', { t: 'text' }), 170)
        + lab('Pass-through entity', cfx('passThrough', { t: 'text', ph: 'e.g. IDHS' }), 170)
        + lab('State CSFA number', cfx('csfaNo', { t: 'text', ph: 'e.g. 444-26-1747' }), 170)
        + '</div><p class="small muted" style="margin-top:6px;">These fill the County forms for you. Your own details (department number, CFO, contact) are saved once on the Forms tab.</p>'
        + (g.payMethod && methodHelp[g.payMethod] ? '<p class="small" style="margin-top:14px;"><b>' + esc(g.payMethod) + ':</b> ' + esc(methodHelp[g.payMethod]) + '</p>' : '')
        + '<p class="small muted" style="margin-top:10px;">The Comptroller sets the final risk level. It sets how often CCH must meet with a grantee: high monthly, medium every other month, low quarterly. County-only indirect costs use the 15% de minimis rate on modified total direct costs. With sign-in on, only the Comptroller and Grants Admin can change the risk level. The County Self-Assessment workbook adds up the points from the grantee\'s answers (experience and capacity, policies, audit) and shows Low at 24 to 35, Medium at 12 to 23 and High at 0 to 11. Enter the workbook\'s total here to see the calculated level. The Comptroller can adjust it and sets the final level.</p>')
      + card('Dates that follow from this profile', '', '<table>' + facts.map((x) => '<tr><td style="width:40%;"><b>' + esc(x[0]) + '</b></td><td>' + esc(x[1]) + '</td></tr>').join('') + '</table>'));
  }

  // ================= EXPENSE PACKAGES =================
  const PKG_FIELDS = ['summary', 'itemized', 'payroll', 'indirect', 'mapping', 'proof', 'invoices'];
  function pkgNextSteps(p, st, pk) {
    const locked = p.status === 'Approved'; const out = [];
    const g = '<div class="small muted">' + esc(nice(st.nextAction || '')) + '</div>';
    if (p.status === 'Not submitted' || p.status === 'Returned') out.push(btn('pkg-submit', p.status === 'Returned' ? 'Grantee resubmits' : 'Record submission', { id: p.id }, dis()));
    if (p.status === 'Submitted') out.push(btn('pkg-review', 'Record Program Lead review', { id: p.id }, dis()));
    if (p.status === 'Reviewed') { const r = P.canApprovePackage(Object.assign({}, p, { fiscalApprover: who() }), D.epackages, settingsDoc()); out.push(btn('pkg-approve', 'Record Fiscal Lead approval', { id: p.id }, (r.ok && canWrite()) ? '' : 'disabled title="' + esc(r.reasons.join(' ')) + '"')); }
    if (p.status === 'Submitted' || p.status === 'Reviewed') out.push(btn('pkg-return', 'Return to grantee', { id: p.id }, dis()));
    return (locked ? '<span class="flag-ok">Approved and locked</span>' : out.join(' ')) + g;
  }
  function packages(el) {
    const g = cur(); if (!g) { put(el, noGrant); return; }
    const mineP = mine('epackages', g).sort((a, b) => b.period.localeCompare(a.period));
    const gt = gate(g, mineP.length); if (gt.block) { put(el, gt.html); return; }
    const c = ctx(); const states = {}; mineP.forEach((p) => { states[p.id] = P.packageState(p, c); });
    const late = mineP.filter((p) => states[p.id].late).length; const approved = mineP.filter((p) => p.status === 'Approved').length;
    const periods = P.packagePeriods(g, today(), c.settings); const missing = periods.filter((m) => !mineP.some((p) => p.period === m));
    const k = cfg();
    const rows = mineP.map((p) => { const st = states[p.id]; const sel = ui.pkg === p.id;
      return '<tr class="' + (sel ? '' : 'click') + '" data-pa="pkg-open" data-id="' + esc(p.id) + '" style="' + (sel ? 'background:var(--panel-2);' : '') + '"><td><b>' + esc(p.period) + '</b>' + (p.zeroActivity ? '<div class="small muted">zero activity</div>' : '') + '</td><td>' + fd(P.pkgDueDate(p.period)) + '</td><td>' + esc(p.status) + '</td><td>' + esc(st.stage) + (st.nextDue && !st.done ? '<div class="small muted">next date ' + fd(st.nextDue) + '</div>' : '') + '</td><td>' + (p.amount ? money(p.amount) : '—') + '</td><td>' + pill(st.severity, st.done ? 'Approved' : st.severity >= 2 ? 'Late or blocked' : st.severity === 1 ? 'Watch' : 'On track') + '</td></tr>'; });
    let detail = '';
    const p = mineP.find((x) => x.id === ui.pkg);
    if (p) {
      const st = states[p.id]; const locked = p.status === 'Approved'; const e = (f, o) => cf('epackages', p, f, Object.assign({ locked }, o));
      const chk = p.chk || {};
      const miss = P.contentsMissing(p); const sod = P.sodConflicts(p); const prior = P.priorUnapproved(p, D.epackages);
      detail = card('Package ' + esc(p.period) + ': ' + esc(p.status),
        'Due ' + fd(P.pkgDueDate(p.period)) + ' (last day of the following month, even with no activity). Program Lead review within ' + k.pkgReview + ' days of submission; Fiscal Lead decision within ' + k.pkgApprove + ' days of submission' + (k.clockReading === 'sequential' ? ' of the review' : '') + '. If returned: the grantee has ' + k.resubProgram + ' days after a Program Lead return or ' + k.resubFiscal + ' days after a Fiscal Lead non-approval, then the re-review takes ' + k.reReview + ' days.',
        (st.flags.length ? banner(st.severity >= 2 ? 'bad' : 'warn', st.flags.map((x) => esc(nice(x))).join('<br>')) + '<div style="height:12px;"></div>' : '')
        + (prior.length && !locked ? banner('warn', 'Month ' + esc(prior[0].period) + ' is not approved yet, so this month cannot be approved. Each month must be reconciled and approved in order.') + '<div style="height:12px;"></div>' : '')
        + '<div style="display:flex; gap:14px; flex-wrap:wrap;">' + lab('Prepared by (grantee)', e('preparedBy'), 200) + lab('Grantee CFO', e('cfoName'), 200) + lab('Total reported ($)', e('amount', { t: 'number' }), 140) + lab('Indirect claimed ($)', e('indirectClaimed', { t: 'number' }), 140)
        + '<label class="check" style="min-width:200px;">' + e('cfoCertified', { t: 'check' }) + ' CFO certification attached</label><label class="check" style="min-width:200px;">' + e('zeroActivity', { t: 'check' }) + ' Zero-activity month</label></div>'
        + '<h3 style="margin:16px 0 8px;">Package contents</h3><div style="display:flex; gap:6px 24px; flex-wrap:wrap;">' + P.PKG_CONTENTS.map(([key, label]) => '<label class="check" style="min-width:280px; padding:2px 0;"><input type="checkbox" data-pc="pkg-chk" data-id="' + esc(p.id) + '" data-key="' + key + '" ' + (chk[key] ? 'checked' : '') + ' ' + ((canWrite() && !locked) ? '' : 'disabled') + '> ' + esc(label) + '</label>').join('') + '</div>'
        + (miss.length && !p.zeroActivity ? '<p class="small flag-warn" style="margin-top:6px;">Missing: ' + esc(miss.join(', ')) + '. The package cannot be approved without them.</p>' : '')
        + '<h3 style="margin:16px 0 4px;">Review checklist (County Expense Report Review Checklist)</h3><p class="small muted" style="margin:0 0 6px;">' + P.reviewDone(p) + ' of ' + P.REVIEW_ITEMS.length + ' answered. A No flags the package; it does not block approval on its own.</p>'
        + ['Accuracy', 'Eligibility', 'Completeness', 'Parameters'].map((sec) => '<div style="margin-top:6px;"><b class="small">' + sec + '</b>' + P.REVIEW_ITEMS.filter((x) => x[0] === sec).map(([, key, label]) => '<div style="display:flex; gap:10px; align-items:center; padding:2px 0;"><select data-pc="pkg-rev" data-id="' + esc(p.id) + '" data-key="' + key + '" style="width:90px;" ' + ((canWrite() && !locked) ? '' : 'disabled') + '>' + [['', '—'], ['yes', 'Yes'], ['no', 'No'], ['na', 'N/A']].map(([v, t2]) => '<option value="' + v + '"' + (((p.rev || {})[key] || '') === v ? ' selected' : '') + '>' + t2 + '</option>').join('') + '</select><span class="small">' + esc(label) + '</span></div>').join('') + '</div>').join('')
        + '<h3 style="margin:16px 0 8px;">Sign-offs</h3>'
        + tbl(['Step', 'Who', 'When', 'Deadline'], [
          '<tr><td><b>1. Grantee submits</b></td><td>' + esc(p.preparedBy || '—') + '</td><td>' + (p.submittedAt ? fd(p.submittedAt) : '—') + (p.resubmittedAt ? '<div class="small muted">resubmitted ' + fd(p.resubmittedAt) + '</div>' : '') + '</td><td>' + fd(P.pkgDueDate(p.period)) + '</td></tr>',
          '<tr><td><b>2. Program Lead review</b></td><td>' + esc(p.programReviewer || '—') + '</td><td>' + (p.programReviewedAt ? fd(p.programReviewedAt) : '—') + '</td><td>' + (P.effSubmit(p) ? fd(addDays(P.effSubmit(p), k.pkgReview)) : '—') + '</td></tr>',
          '<tr><td><b>3. Fiscal Lead decision</b></td><td>' + esc(p.fiscalApprover || '—') + '</td><td>' + (p.fiscalApprovedAt ? fd(p.fiscalApprovedAt) : '—') + '</td><td>' + (P.effSubmit(p) ? fd(k.clockReading === 'sequential' && p.programReviewedAt ? addDays(p.programReviewedAt, k.pkgApprove) : addDays(P.effSubmit(p), k.pkgApprove)) : '—') + '</td></tr>'], 600)
        + (p.returnedAt ? '<p class="small" style="margin-top:8px;"><b>Returned</b> by the ' + esc(p.returnedBy) + ' on ' + fd(p.returnedAt) + (p.returnReason ? ': ' + esc(p.returnReason) : '') + '.</p>' : '')
        + flagList(sod, 'flag-bad')
        + '<div style="margin-top:14px; display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end;">' + pkgNextSteps(p, st) + '</div>'
        + ((p.status === 'Submitted' || p.status === 'Reviewed') ? '<div class="field" style="margin-top:12px; max-width:560px;"><label>Reason for returning (shown to the grantee)</label><input type="text" id="pkg-reason" ' + dis() + ' placeholder="What is missing or wrong"></div>' : '')
        + '<div class="field" style="margin-top:12px; max-width:560px;"><label>Note</label>' + cf('epackages', p, 'note', {}) + '</div>');
    }
    put(el, identityBar() + gt.html
      + '<div class="grid-stats">' + stat(mineP.length, 'Packages on this award') + stat(approved, 'Approved') + stat(late, 'Late or blocked', late ? 'bad' : '') + stat(missing.length, 'Months with no package record', missing.length ? 'bad' : '') + '</div>'
      + card('Monthly Expense Report Packages: ' + esc(g.name), 'One package per month, due the last day of the following month, even when nothing was spent. Preparation, review and approval must be three different people, and a month cannot be approved until the month before it is.',
        (missing.length ? '<div style="margin-bottom:12px;">' + btn('pkg-gen', 'Create ' + missing.length + ' missing monthly package' + (missing.length > 1 ? 's' : ''), {}, dis()) + ' <span class="small muted">' + esc(missing[0]) + (missing.length > 1 ? ' to ' + esc(missing[missing.length - 1]) : '') + '</span></div>' : '')
        + (mineP.length ? tbl(['Month', 'Due', 'Status', 'Where it stands', 'Reported', ''], rows, 780) + '<p class="small muted" style="margin-top:8px;">Click a month to open it.</p>' : '<p class="empty">No packages yet. Create them with the button above.</p>'))
      + detail);
  }

  // ================= ADVANCES =================
  const ELIG_STATUS = ['Pending', 'Approved', 'Denied'];
  function advCtx(a) { const c = ctx(); c.advs = c.advs.filter((x) => x.id !== a.id); c.grantDelinquency = P.delinquency(a.grantId, ctx()); return c; }
  function advances(el) {
    const g = cur(); if (!g) { put(el, noGrant); return; }
    const eligs = mine('advelig', g).sort((a, b) => (+b.fy || 0) - (+a.fy || 0)); const advs = mine('advances', g).sort((a, b) => (+b.fy || 0) - (+a.fy || 0) || (b.requestedAt || '').localeCompare(a.requestedAt || ''));
    const gt = gate(g, eligs.length + advs.length); if (gt.block) { put(el, gt.html); return; }
    const c = ctx(); const k = cfg(); const del = P.delinquency(g.id, c); const fy = fyNow();
    const wins = P.advanceWindows(fy, k).concat(P.advanceWindows(fy + 1, k).slice(0, 1));
    const ws = P.windowStatus(today(), k);
    const eligRows = eligs.map((e) => { const cap = P.advCap(e, k); return '<tr><td><b>FY' + esc(e.fy) + '</b><div class="small muted">' + esc(e.method) + '</div></td><td>' + cf('advelig', e, 'eligibleBase', { t: 'number' }) + '<div class="small muted">limit ' + money(cap) + ' (' + k.advPct + '%)</div><div class="small muted" style="margin-top:6px;">Total fiscal-year budget</div>' + cf('advelig', e, 'fyBudget', { t: 'number' }) + ((+e.fyBudget || 0) > 0 ? '<div class="small muted">limit is ' + (P.advCap(e, k) / (+e.fyBudget || 0) * 100).toFixed(1) + '% of it</div>' : '') + '</td><td><label class="check" style="min-width:0;">' + cf('advelig', e, 'nonprofitOver500k', { t: 'check' }) + ' over $500k revenue</label></td><td>' + cf('advelig', e, 'formSubmittedAt', { t: 'date' }) + '<div class="small muted" style="margin-top:6px;">DBMS reference / form ID</div>' + cf('advelig', e, 'refNo', { t: 'text' }) + '</td><td>' + pill(e.status === 'Approved' ? 0 : e.status === 'Denied' ? 2 : 1, e.status || 'Pending') + (e.decidedAt ? '<div class="small muted">' + fd(e.decidedAt) + ' · ' + esc(e.decidedBy || '') + '</div>' : '') + '</td><td>' + (e.status === 'Approved' ? '' : btn('el-approve', 'DBMS approved', { id: e.id }, dis())) + ' ' + (e.status === 'Denied' ? '' : btn('el-deny', 'DBMS denied', { id: e.id }, dis())) + ' ' + btn('rm', 'Remove', { coll: 'advelig', id: e.id }, dis()) + '</td></tr>'; });
    const advCards = advs.map((a) => {
      const cc = advCtx(a); const chk = P.advanceCheck(a, cc); const st = P.advanceState(a, c); const dec = P.canDecideAdvance(a, cc); const issued = P.isIssued(a);
      const d = a.fy ? P.fyDates(+a.fy, k) : null; const locked = !!a.issuedAt; const e2 = (f, o) => cf('advances', a, f, Object.assign({ locked }, o));
      const step = (label, who2, at, button) => '<tr><td><b>' + label + '</b></td><td>' + esc(who2 || '—') + '</td><td>' + (at ? fd(at) : '—') + '</td><td>' + (button || '') + '</td></tr>';
      return '<div class="card" style="background:var(--panel-2);"><div style="display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap;"><h3>FY' + esc(a.fy) + ' · ' + esc(a.method) + ' · ' + money(a.amount) + '</h3><div>' + (a.dbmsDecision === 'Denied' ? pill(2, 'Denied') : issued ? pill(st.severity, 'Issued') : a.dbmsDecision === 'Approved' ? pill(0, 'Approved, not issued') : pill(1, 'In review')) + '</div></div>'
        + '<div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:10px;">' + lab('Requested', e2('requestedAt', { t: 'date' }), 140) + lab('Amount ($)', e2('amount', { t: 'number' }), 120) + lab('Planned issue date', e2('plannedIssue', { t: 'date' }), 150) + lab('Purpose', e2('purpose'), 240) + lab('DBMS approval for a late request (last 9 months of the agreement)', e2('lateApproval'), 300) + '</div>'
        + (chk.blocks.length ? '<div style="margin-top:10px;">' + banner('bad', '<b>Cannot be approved as it stands:</b>' + flagList(chk.blocks)) + '</div>' : '') + (chk.warns.length ? '<div style="margin-top:8px;">' + banner('warn', flagList(chk.warns)) + '</div>' : '') + (chk.info.length ? '<p class="small muted" style="margin-top:8px;">' + chk.info.map((x) => esc(nice(x))).join(' ') + '</p>' : '')
        + '<h3 style="margin:14px 0 6px;">Sign-offs</h3>' + tbl(['Step', 'Who', 'When', ''], [
          step('Program Lead review', a.programLeadBy, a.programLeadReviewAt, a.programLeadReviewAt ? '' : btn('adv-pl', 'Record review', { id: a.id }, dis())),
          step('Fiscal Lead review', a.fiscalLeadBy, a.fiscalLeadReviewAt, a.fiscalLeadReviewAt ? '' : btn('adv-fl', 'Record review', { id: a.id }, dis())),
          step('DBMS decision (record the answer DBMS sent you): ' + (a.dbmsDecision || 'waiting'), a.dbmsBy, a.dbmsDecidedAt, a.dbmsDecision ? '' : btn('adv-approve', 'DBMS approved', { id: a.id }, dis()) + ' ' + btn('adv-deny', 'DBMS denied', { id: a.id }, dis())),
          step('Comptroller notified of approval', '', a.comptrollerNotifiedAt, (a.dbmsDecision === 'Approved' && !a.comptrollerNotifiedAt) ? btn('adv-notify', 'Record notice', { id: a.id }, dis()) : ''),
          step('Advance issued', '', a.issuedAt, (a.dbmsDecision === 'Approved' && !a.issuedAt) ? btn('adv-issue', 'Record issue date', { id: a.id }, dis()) : '')], 560)
        + (!dec.ok && !a.dbmsDecision ? '<p class="small muted" style="margin-top:6px;">Heads up before you send this to DBMS: ' + esc(dec.reasons.join(' ')) + '</p>' : '')
        + (issued ? '<h3 style="margin:14px 0 6px;">Reconciliation</h3><div style="display:flex; gap:14px; flex-wrap:wrap;">' + lab('Reconciled to expenses ($)', cf('advances', a, 'liquidated', { t: 'number' }), 170) + lab('Returned to County ($)', cf('advances', a, 'returned', { t: 'number' }), 160) + lab('Reconciled on', cf('advances', a, 'reconciledAt', { t: 'date' }), 150) + '<div class="field" style="flex:1; min-width:180px;"><label>Still open</label><div style="padding:8px 0;"><b class="' + (st.open > 0 ? 'flag-warn' : 'flag-ok') + '">' + money(st.open) + '</b></div></div></div>'
          + (d ? '<p class="small muted" style="margin-top:6px;">' + (a.method === 'Program-based advance' ? 'Reconcile monthly. All reconciliations processed by ' + fd(d.processedBy) + '; the Comptroller is told of anything unliquidated by ' + fd(d.comptrollerBy) + '; repayment is due no later than ' + fd(d.repayLatest) + '.' : 'Reconcile in the last 3 months of the year (from ' + fd(d.equityReconStart) + '). Return any excess by ' + fd(d.comptrollerBy) + '.') + '</p>' : '') : '')
        + flagList(st.flags, 'flag-warn') + '<div style="margin-top:10px;">' + (a.issuedAt || a.dbmsDecision === 'Approved' ? '' : btn('rm', 'Remove request', { coll: 'advances', id: a.id }, dis())) + (st.open > 0 && d && today() > d.comptrollerBy ? ' ' + btn('recoup-from', 'Start recoupment for ' + money(st.open), { id: a.id }, dis()) : '') + '</div></div>';
    });
    put(el, identityBar() + gt.html
      + (del.delinquent ? banner('bad', '<b>This grantee is delinquent, so no new advance can be issued.</b>' + flagList(del.reasons)) : banner('good', 'No delinquency found. Late or unreconciled items would block new advances.'))
      + card('Advance windows', 'Program-based advances are issued only in the first ' + k.advWindowDays + ' days of each fiscal quarter. ' + (ws.inWindow ? '<b class="flag-ok">A window is open now, until ' + fd(ws.window.end) + '.</b>' : 'The next window opens ' + (ws.next ? fd(ws.next.start) : 'n/a') + '.'), '<div class="grid-stats">' + wins.map((w) => '<div class="stat"><div class="muted small">' + (w.start === wins[0].start ? 'FY' + fy + ' Q1' : 'Window') + '</div><div style="font-weight:700;">' + fd(w.start) + '</div><div class="small muted">to ' + fd(w.end) + '</div></div>').join('') + '</div>')
      + card('1 · Advance eligibility', 'Eligibility comes first. DBMS approves it after the agreement is executed. Approving eligibility does not authorize payment; each advance still needs its own approval. The limit is ' + k.advPct + '% of the eligible budgeted costs you enter here.',
        (eligs.length ? tbl(['Year and method', 'Eligible budgeted costs', 'Nonprofit flag', 'Form submitted', 'Status', ''], eligRows, 900) : '<p class="empty">No eligibility records yet.</p>')
        + '<h3 style="margin:16px 0 8px;">Add an eligibility record</h3><form class="pform row" data-pf="elig" style="display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end;">' + lab('Fiscal year', sel('el-fy', fyList().map((y) => [y, 'FY' + y]), fy), 120) + lab('Method', sel('el-method', ['Equity/capacity advance', 'Program-based advance'], g.payMethod && g.payMethod !== 'Reimbursement' ? g.payMethod : 'Equity/capacity advance'), 220) + lab('Eligible budgeted costs ($)', inp('el-base', 'number', ''), 170) + lab('Form submitted', inp('el-form', 'date', ''), 150) + '<label class="check" style="min-width:210px;"><input type="checkbox" id="el-np"> Nonprofit over $500k revenue</label><button class="primary" type="submit" ' + dis() + '>Add</button></form>')
      + card('2 · Advance requests', 'Request, both reviews and the DBMS decision must finish within ' + k.advCycle + ' days. Reviews must be done by different people. The Comptroller is told when DBMS approves.',
        (advCards.length ? advCards.join('<div style="height:14px;"></div>') : '<p class="empty">No advance requests yet.</p>')
        + '<h3 style="margin:16px 0 8px;">Request an advance</h3><form class="pform row" data-pf="adv" style="display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end;">' + lab('Fiscal year', sel('av-fy', fyList().map((y) => [y, 'FY' + y]), fy), 120) + lab('Method', sel('av-method', ['Equity/capacity advance', 'Program-based advance'], g.payMethod && g.payMethod !== 'Reimbursement' ? g.payMethod : 'Equity/capacity advance'), 220) + lab('Amount ($)', inp('av-amt', 'number', ''), 130) + lab('Requested', inp('av-req', 'date', today()), 150) + lab('Planned issue date', inp('av-plan', 'date', ''), 150) + lab('Purpose', inp('av-purpose', 'text', ''), 240) + '<button class="primary" type="submit" ' + dis() + '>Add request</button></form>'));
  }

  // ================= RECOUPMENT =================
  function recoup(el) {
    const g = cur(); if (!g) { put(el, noGrant); return; }
    const rs = mine('recoup', g).sort((a, b) => (b.determinedAt || '').localeCompare(a.determinedAt || ''));
    const gt = gate(g, rs.length); if (gt.block) { put(el, gt.html); return; }
    const c = ctx(); const k = cfg(); const advs = mine('advances', g);
    const cand = advs.filter((a) => P.isIssued(a) && a.fy && P.advOpen(a) > 0 && today() > P.fyDates(+a.fy, k).comptrollerBy && !rs.some((r) => r.advanceId === a.id));
    const cards = rs.map((r) => { const st = P.recoupState(r, c); const closed = r.status === 'Closed';
      return '<div class="card" style="background:var(--panel-2);"><div style="display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap;"><h3>' + esc(r.type) + ' · ' + money(r.amount) + (r.fy ? ' · FY' + esc(r.fy) : '') + '</h3>' + (closed ? pill(0, 'Closed') : pill(st.severity, st.severity >= 2 ? 'Overdue' : st.open > 0 ? 'Open' : 'Paid')) + '</div>'
        + '<p class="small muted" style="margin-top:6px;">Determined ' + fd(r.determinedAt) + '. Department Leadership starts recoupment within ' + k.recoupInitiate + ' days' + (st.initiateDue ? ' (by ' + fd(st.initiateDue) + ')' : '') + '. The grantee repays within ' + k.repayDays + ' days of the request' + (st.repayDue ? ' (by ' + fd(st.repayDue) + ')' : '') + (r.type === 'Unreconciled advance' ? ', and no later than Jan 30' : '') + '.</p>'
        + '<div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:10px;">' + lab('Amount ($)', cf('recoup', r, 'amount', { t: 'number' }), 120) + lab('Determined', cf('recoup', r, 'determinedAt', { t: 'date' }), 150) + lab('Repayment request issued', cf('recoup', r, 'initiatedAt', { t: 'date' }), 170) + lab('Received ($)', cf('recoup', r, 'receivedAmount', { t: 'number' }), 120) + lab('Received on', cf('recoup', r, 'receivedAt', { t: 'date' }), 150) + lab('Status', cf('recoup', r, 'status', { t: 'select', opts: ['Open', 'Closed'] }), 110) + '</div>'
        + '<div style="display:flex; gap:6px 24px; flex-wrap:wrap; margin-top:8px;">' + [['noticeComptroller', 'Comptroller notified'], ['noticeDbms', 'DBMS notified'], ['noticeLegal', 'Department Legal notified'], ['noticeOcfo', 'OCFO notified']].map(([f, l]) => '<label class="check" style="min-width:210px; padding:2px 0;">' + cf('recoup', r, f, { t: 'check' }) + ' ' + l + '</label>').join('') + '</div>'
        + flagList(st.flags, 'flag-warn') + '<div style="margin-top:10px;">' + (r.initiatedAt ? '' : btn('rc-start', 'Record repayment request issued', { id: r.id }, dis())) + ' ' + (r.initiatedAt || +r.receivedAmount > 0 ? '' : btn('rm', 'Remove', { coll: 'recoup', id: r.id }, dis())) + '</div></div>'; });
    put(el, identityBar() + gt.html
      + (cand.length ? banner('bad', '<b>' + cand.length + ' advance' + (cand.length > 1 ? 's have' : ' has') + ' an unreconciled balance past the Comptroller notice date.</b> ' + cand.map((a) => 'FY' + esc(a.fy) + ' ' + esc(a.method) + ' (' + money(P.advOpen(a)) + ')' + ' ' + btn('recoup-from', 'Start recoupment', { id: a.id }, dis())).join(' ')) : '')
      + card('Recoupment: ' + esc(g.name), 'When an advance is not reconciled, or a cost is disallowed, the County recovers the money. Department Leadership starts it within ' + k.recoupInitiate + ' days of the determination, the Comptroller, DBMS, Department Legal and OCFO are notified, and the grantee repays within ' + k.repayDays + ' days.',
        (cards.length ? cards.join('<div style="height:14px;"></div>') : '<p class="empty">No recoupments on this award.</p>')
        + '<h3 style="margin:16px 0 8px;">Add a recoupment</h3><form class="pform row" data-pf="recoup" style="display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end;">' + lab('Type', sel('rc-type', ['Unreconciled advance', 'Unspent equity/capacity advance', 'Disallowed cost or overpayment', 'Other']), 230) + lab('Fiscal year', sel('rc-fy', fyList().map((y) => [y, 'FY' + y]), fyNow()), 120) + lab('Amount ($)', inp('rc-amt', 'number', ''), 130) + lab('Determined on', inp('rc-det', 'date', today()), 150) + '<button class="primary" type="submit" ' + dis() + '>Add</button></form>'));
  }

  // ================= MONITORING =================
  const MTG_TYPES = ['Monitoring meeting', 'Site visit', 'Check-in call', 'Corrective action follow-up'];
  function monitor(el) {
    const g = cur(); if (!g) { put(el, noGrant); return; }
    const ms = mine('meetings', g).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const gt = gate(g, ms.length); if (gt.block) { put(el, gt.html); return; }
    const mon = P.awardMonitoring(g, D.meetings, today()); const subs = A.subs.filter((s) => s.grantId === g.id);
    const subRows = subs.map((s) => { const n = P.nextMonitorDate(s.lastMonitored, s.risk, s.start); const over = n && n < today(); return '<tr><td><b>' + esc(s.name) + '</b></td><td>' + esc(s.risk || 'Not assessed') + '</td><td>' + esc(P.cadenceLabel(s.risk)) + '</td><td>' + fd(s.lastMonitored) + '</td><td class="' + (over ? 'flag-bad' : '') + '">' + (n ? fd(n) : '—') + (over ? ' (overdue)' : '') + '</td></tr>'; });
    const rows = ms.map((m) => { const s = subs.find((x) => x.id === m.subId); const keep = P.canDeleteRecord(m.date, today());
      return '<tr><td>' + fd(m.date) + '<div class="small muted">' + esc(m.status || '') + '</div></td><td>' + esc(m.type) + (s ? '<div class="small muted">' + esc(s.name) + '</div>' : '') + '</td><td style="max-width:300px;">' + esc(m.attendees || '') + '</td><td style="max-width:360px;">' + esc(m.notes || '') + (m.followUps ? '<div class="small"><b>Follow-ups:</b> ' + esc(m.followUps) + (m.followUpDue ? ' (due ' + fd(m.followUpDue) + ')' : '') + '</div>' : '') + '</td><td class="small muted">Keep until ' + fd(P.retainUntil(m.date)) + '</td><td>' + (keep ? btn('rm', 'Remove', { coll: 'meetings', id: m.id }, dis()) : '<span class="small muted">Retained</span>') + '</td></tr>'; });
    put(el, identityBar() + gt.html
      + '<div class="grid-stats">' + stat(P.cadenceLabel(g.finalRisk).replace(' (risk not set)', ''), 'Required meeting rate' + (g.finalRisk ? ' (' + esc(g.finalRisk) + ' risk)' : ' (risk not set)')) + stat(mon.last ? fd(mon.last) : '—', 'Last meeting') + stat(mon.next ? fd(mon.next) : '—', 'Next meeting due', mon.overdue ? 'bad' : '') + stat(ms.length, 'Meetings on file') + '</div>'
      + (mon.flags.length ? banner(mon.overdue ? 'bad' : 'warn', mon.flags.map((x) => esc(nice(x))).join('<br>')) : '')
      + card('Monitoring meetings: ' + esc(g.name), 'The Comptroller\'s final risk level sets the minimum rate. Site visits count as meetings. Keep the notes for at least ' + cfg().retainYears + ' years; the app will not let you delete a record before then. Meeting with a subrecipient also updates its last-monitored date.',
        (ms.length ? tbl(['Date', 'Type', 'Attendees', 'Notes and follow-ups', 'Retention', ''], rows, 900) : '<p class="empty">No meetings logged.</p>')
        + '<h3 style="margin:16px 0 8px;">Log a meeting</h3><form class="pform row" data-pf="mtg" style="display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end;">' + lab('Date', inp('mt-date', 'date', today()), 150) + lab('Type', sel('mt-type', MTG_TYPES), 200) + lab('With subrecipient (optional)', sel('mt-sub', [['', 'Award-level (the grantee)']].concat(subs.map((s) => [s.id, s.name]))), 220) + lab('Attendees', inp('mt-att', 'text', ''), 240) + '<div style="flex-basis:100%; height:0;"></div>' + lab('Notes (what was discussed, findings)', '<textarea id="mt-notes" rows="3"></textarea>', 420) + lab('Follow-ups', inp('mt-fu', 'text', ''), 240) + lab('Follow-up due', inp('mt-fud', 'date', ''), 150) + '<button class="primary" type="submit" ' + dis() + '>Save meeting</button></form>')
      + card('Subrecipients', 'Risk-based minimum rates also apply to the subrecipients CCH passes County money to. Set each risk level on the Subrecipients tab.', subs.length ? tbl(['Subrecipient', 'Risk', 'Required rate', 'Last monitored', 'Next due'], subRows, 600) : '<p class="empty">No subrecipients on this award.</p>'));
  }

  // ================= INDIRECT (MTDC) =================
  function indirect(el) {
    const g = cur(); if (!g) { put(el, noGrant); return; }
    const rows = mine('indirectcalc', g).sort((a, b) => (a.period || '').localeCompare(b.period || ''));
    const gt = gate(g, rows.length); if (gt.block) { put(el, gt.html); return; }
    const k = cfg(); const rate = g.indirectRate != null && g.indirectRate !== '' ? +g.indirectRate : null;
    const series = P.mtdcSeries(rows, rate, settingsDoc());
    if (!rows.find((r) => r.period === ui.calcPeriod)) ui.calcPeriod = rows.length ? rows[rows.length - 1].period : '';
    const r = rows.find((x) => x.period === ui.calcPeriod); const sr = series.find((x) => x.period === ui.calcPeriod);
    const subs = A.subs.filter((s) => s.grantId === g.id);
    const sum = series.reduce((a, x) => ({ claimed: a.claimed + x.claimed, max: a.max + x.max, over: a.over + x.over }), { claimed: 0, max: 0, over: 0 });
    const ni = (f) => cf('indirectcalc', r, f, { t: 'number' });
    const grid = (list) => '<div style="display:flex; gap:12px; flex-wrap:wrap;">' + list.map(([f, l]) => lab(l + ' ($)', ni(f), 160)).join('') + '</div>';
    const subIn = r ? subs.map((s) => '<div class="field" style="flex:1; min-width:200px;"><label>' + esc(s.name) + ' ($ this month)</label><input type="number" step="any" min="0" data-pc="calc-sub" data-id="' + esc(r.id) + '" data-sub="' + esc(s.id) + '" value="' + esc((r.subawards || {})[s.id] != null ? r.subawards[s.id] : '') + '" ' + dis() + '></div>').join('') : '';
    const monthRows = series.map((x) => '<tr class="' + (x.period === ui.calcPeriod ? '' : 'click') + '" data-pa="calc-open" data-period="' + esc(x.period) + '" style="' + (x.period === ui.calcPeriod ? 'background:var(--panel-2);' : '') + '"><td><b>' + esc(x.period) + '</b></td><td>' + money(x.base) + '</td><td>' + money(x.max) + '</td><td>' + money(x.claimed) + '</td><td class="' + (x.over > 0.5 ? 'flag-bad' : 'flag-ok') + '">' + (x.over > 0.5 ? money(x.over) + ' over' : 'OK') + '</td><td>' + (x.creditApplied ? money(x.creditApplied) : '—') + '</td></tr>');
    put(el, identityBar() + gt.html
      + '<div class="grid-stats">' + stat((rate != null ? rate : k.deMinimis) + '%', 'Indirect rate used' + (rate == null ? ' (15% default)' : '')) + stat(money(sum.claimed), 'Claimed to date') + stat(money(sum.max), 'Maximum allowed on MTDC') + stat(money(sum.over), 'Over the maximum', sum.over > 0.5 ? 'bad' : '') + stat(money(series.length ? series[series.length - 1].creditOpen : 0), 'Credit still owed', series.length && series[series.length - 1].creditOpen > 0.5 ? 'bad' : '') + '</div>'
      + card('Indirect costs on modified total direct costs: ' + esc(g.name), 'County-only awards may charge up to ' + k.deMinimis + '% of MTDC. MTDC is salaries, fringe, materials and supplies, contracts and services, consultants, travel, training, marketing and outreach, and the first $' + k.mtdcSub.toLocaleString('en-US') + ' of each subaward (cumulative over the life of that subaward). It leaves out equipment, capital, rent, participant support, patient-care charges, tuition and fellowships, and the part of each subaward over $' + k.mtdcSub.toLocaleString('en-US') + '. The rate is a ceiling: you may claim less, but unclaimed points cannot be carried forward. An over-claim is credited on a later report, linked to the month it came from.',
        (rows.length ? tbl(['Month', 'MTDC base', 'Maximum', 'Claimed', 'Check', 'Credit applied'], monthRows, 640) + '<p class="small muted" style="margin-top:8px;">Click a month to edit it.</p>' : '<p class="empty">No monthly calculations yet.</p>')
        + '<h3 style="margin:16px 0 8px;">Add a month</h3><form class="pform row" data-pf="calc" style="display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end;">' + lab('Reporting month', inp('ic-period', 'month', ''), 160) + '<button class="primary" type="submit" ' + dis() + '>Add month</button></form>')
      + (r ? card('Month ' + esc(r.period), 'Enter the month\'s costs. The base and maximum update as you go.',
        '<h3 style="margin:0 0 8px;">Costs in the base</h3>' + grid(P.MTDC_IN)
        + '<h3 style="margin:16px 0 8px;">Costs left out of the base</h3>' + grid(P.MTDC_OUT)
        + (subs.length ? '<h3 style="margin:16px 0 8px;">Subaward spend this month</h3><div style="display:flex; gap:12px; flex-wrap:wrap;">' + subIn + '</div><p class="small muted" style="margin-top:6px;">Only the first $' + k.mtdcSub.toLocaleString('en-US') + ' of each subaward counts toward MTDC, cumulative across months.</p>' : '')
        + '<h3 style="margin:16px 0 8px;">Indirect claimed</h3><div style="display:flex; gap:12px; flex-wrap:wrap;">' + lab('Indirect claimed this month ($)', ni('claimed'), 190) + lab('Credit applied this month ($)', ni('creditApplied'), 190) + lab('Credit is for month (YYYY-MM)', cf('indirectcalc', r, 'creditPeriod', {}), 190) + '</div>'
        + (sr ? '<div class="grid-stats" style="margin-top:14px;">' + stat(money(sr.base), 'MTDC base this month') + stat(money(sr.max), 'Maximum at ' + sr.rate + '%') + stat(money(sr.claimed), 'Claimed') + stat(sr.over > 0.5 ? money(sr.over) : 'None', 'Over-claim', sr.over > 0.5 ? 'bad' : '') + '</div>' + (sr.subExcluded ? '<p class="small muted" style="margin-top:6px;">' + money(sr.subExcluded) + ' of subaward spend this month is over the $' + k.mtdcSub.toLocaleString('en-US') + ' cap and is left out of the base.</p>' : '') + flagList(sr.flags, 'flag-bad') : '')
        + '<div class="field" style="margin-top:12px; max-width:560px;"><label>Note</label>' + cf('indirectcalc', r, 'note', {}) + '</div>'
        + '<div style="margin-top:10px;">' + btn('rm', 'Remove this month', { coll: 'indirectcalc', id: r.id }, dis()) + '</div>') : ''));
  }

  // ================= INSURANCE =================
  const INS_STATUS = ['Certificate needed', 'Active', 'Waiver requested', 'Waiver approved', 'Fiscal agent provides coverage', 'Lapsed'];
  function insurance(el) {
    const g = cur(); if (!g) { put(el, noGrant); return; }
    const rs = mine('insurance', g);
    const gt = gate(g, rs.length); if (gt.block) { put(el, gt.html); return; }
    const c = ctx(); const subs = A.subs.filter((s) => s.grantId === g.id);
    const have = new Set(rs.map((r) => (r.party || '').toLowerCase())); const absent = subs.filter((s) => !have.has((s.name || '').toLowerCase()));
    const cards = rs.map((r) => { const st = P.insuranceState(r, c);
      return '<div class="card" style="background:var(--panel-2);"><div style="display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap;"><h3>' + esc(r.party) + ' · ' + esc(r.coverage || 'Commercial general liability') + '</h3>' + pill(st.severity, st.lapsed ? 'Lapsed' : st.severity >= 2 ? 'Problem' : st.severity === 1 ? 'Watch' : 'In order') + '</div>'
        + '<div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:10px;">' + lab('Carrier', cf('insurance', r, 'carrier', {}), 170) + lab('Policy #', cf('insurance', r, 'policyNo', {}), 150) + lab('Agreement executed', cf('insurance', r, 'executedAt', { t: 'date' }), 150) + lab('Certificate received', cf('insurance', r, 'certReceivedAt', { t: 'date' }), 150) + lab('Effective', cf('insurance', r, 'effective', { t: 'date' }), 140) + lab('Expires', cf('insurance', r, 'expires', { t: 'date' }), 140) + lab('Status', cf('insurance', r, 'status', { t: 'select', opts: INS_STATUS }), 220) + '</div>'
        + '<div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:10px;">' + lab('Waiver requested', cf('insurance', r, 'waiverRequestedAt', { t: 'date' }), 150) + lab('Waiver decision', cf('insurance', r, 'waiverDecision', { t: 'select', opts: [['', 'Pending or none'], 'Approved', 'Denied'] }), 170) + lab('Waiver approver', cf('insurance', r, 'waiverApprover', {}), 170) + lab('Fiscal agent (if it provides coverage)', cf('insurance', r, 'fiscalAgent', {}), 220) + lab('Lapse reported on', cf('insurance', r, 'lapseReportedAt', { t: 'date' }), 150) + '</div>'
        + '<div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:10px;">' + lab('Risk Management consulted', cf('insurance', r, 'riskMgmtAt', { t: 'date' }), 160) + lab('Department Legal consulted', cf('insurance', r, 'legalAt', { t: 'date' }), 160) + lab('OCFO approved fiscal agent', cf('insurance', r, 'fiscalAgentOcfoAt', { t: 'date' }), 170) + lab('Fiscal agent arrangement documented', cf('insurance', r, 'fiscalAgentDocAt', { t: 'date' }), 190) + lab('Why coverage cannot be obtained (steps taken, quotes or declinations)', cf('insurance', r, 'waiverReason', {}), 420) + '</div>'
        + flagList(st.flags, st.severity >= 2 ? 'flag-bad' : 'flag-warn') + '<div style="margin-top:10px;">' + btn('rm', 'Remove', { coll: 'insurance', id: r.id }, dis()) + '</div></div>'; });
    put(el, identityBar() + gt.html
      + card('Insurance: ' + esc(g.name), 'Evidence of commercial general liability coverage must be on file before the agreement is executed, kept in force, and any lapse reported. A waiver may be requested on the County\'s Insurance Waiver Request Form. The Bureau of Finance (BOF) decides it, after Risk Management and Department Legal are consulted where needed. Sending the form waives nothing, and if it is denied, proof of coverage is due before the agreement is executed. If cost is the barrier, insurance can go in the grant budget as an eligible cost, and an OCFO-approved fiscal agent can furnish the coverage. Forms and Notices drafts the waiver form from this record.',
        (absent.length ? '<div style="margin-bottom:12px;">' + btn('ins-subs', 'Add a record for each of ' + absent.length + ' subrecipient' + (absent.length > 1 ? 's' : '') + ' without one', {}, dis()) + '</div>' : '')
        + (cards.length ? cards.join('<div style="height:14px;"></div>') : '<p class="empty">No insurance records yet.</p>')
        + '<h3 style="margin:16px 0 8px;">Add a party</h3><form class="pform row" data-pf="ins" style="display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end;">' + lab('Party (grantee or subrecipient)', inp('in2-party', 'text', '', 'list="polPartyList"'), 280) + '<datalist id="polPartyList">' + subs.map((s) => '<option value="' + esc(s.name) + '">').join('') + '</datalist>' + lab('Agreement executed', inp('in2-exec', 'date', ''), 150) + lab('Expires', inp('in2-exp', 'date', ''), 150) + '<button class="primary" type="submit" ' + dis() + '>Add</button></form>'));
  }

  // ================= POLICY CLOSEOUT =================
  const k5 = () => cfg().retainProofYears;
  function closeout(el) {
    const g = cur(); if (!g) { put(el, noGrant); return; }
    const rec = mine('closeoutrec', g)[0];
    const gt = gate(g, rec ? 1 : 0); if (gt.block) { put(el, gt.html); return; }
    const c = ctx(); const end = A.awardEnd(g); const d = end ? P.closeoutDates(end, c.settings) : null;
    if (!rec) {
      put(el, identityBar() + gt.html + card('Closeout: ' + esc(g.name), 'Closeout follows four steps: the Department sends the closeout notice 45 days before the period ends, the grantee reports and settles, the Department completes four reviews (financial including invoice review, program performance, capital expenditure, compliance), and Department Leadership approves the Closeout Cover Sheet.',
        (d ? '<table>' + [['Period of performance ends', fd(end)], ['Closeout notice goes out by', fd(d.notice)], ['Grantee reports due', fd(d.reports)], ['Obligations liquidated by', fd(d.liquidate) + ' (' + d.liquidateRule + ')'], ['Closeout complete by', fd(d.complete)], ['Keep records until', fd(d.retainUntil)]].map((x) => '<tr><td style="width:40%;"><b>' + x[0] + '</b></td><td>' + esc(x[1]) + '</td></tr>').join('') + '</table>' : '<p class="empty">Set the award end date first.</p>')
        + '<div style="margin-top:14px;">' + btn('co-open', 'Open the closeout record', {}, (dis() || !d) ? 'disabled' : '') + '</div>'));
      return;
    }
    const st = P.closeoutState(rec, g, c); const steps = rec.steps || {}; const locked = !!(steps.approve && steps.approve.done);
    const can = P.canApproveCloseout(rec); const dates = st.dates;
    const fileName = P.coverSheetName(g.name, rec.granteeName || g.funder || g.name);
    const stepRows = P.CLOSEOUT_STEPS.map(([key, label, owner, ref]) => { const s = steps[key] || {}; const fin = s.done || s.na;
      const dis2 = (key === 'approve' && !can.ok) ? 'disabled title="' + esc(can.reasons.join(' ')) + '"' : dis();
      return '<tr><td>' + (fin ? '<span class="flag-ok">' + (s.na ? 'N/A' : 'Done') + '</span>' : '<span class="muted">Open</span>') + '</td><td>' + esc(label) + '<div class="small muted">' + esc(owner) + ' · ' + esc(ref) + '</div></td><td>' + esc(s.by || '—') + '</td><td>' + (s.at ? fd(s.at) : '—') + '</td><td>' + (locked ? '' : (fin ? btn('co-undo', 'Reopen', { key }, dis()) : btn('co-done', 'Mark done', { key }, dis2) + (key !== 'approve' ? ' ' + btn('co-na', 'Not applicable', { key }, dis()) : ''))) + '</td></tr>'; });
    put(el, identityBar() + gt.html
      + '<div class="grid-stats">' + stat(st.done + '/' + st.total, 'Steps done') + stat(dates ? fd(dates.notice) : '—', 'Notice due') + stat(dates ? fd(dates.liquidate) : '—', 'Liquidate by') + stat(dates ? fd(dates.complete) : '—', 'Complete by') + '</div>'
      + (st.flags.length ? banner('bad', st.flags.map((x) => esc(nice(x))).join('<br>')) : '')
      + (locked ? banner('good', '<b>Closeout is approved.</b> The steps are locked. Keep the records until ' + (dates ? fd(dates.retainUntil) : 'the retention date') + ' (grantee: proof of payment ' + k5() + ' years after the agreement term, other records at least 3 years after the period of performance; County: the Local Records Act).') : '')
      + card('Closeout record: ' + esc(g.name), 'Closeout is the point where every earlier control gets checked. The financial review looks at invoices, proof of payment, EBS and the approved budget. The performance review looks at whether monitoring meetings were held at the right rate and the notes stored.',
        tbl(['', 'Step', 'Who', 'When', ''], stepRows, 760)
        + (!can.ok && !locked ? '<p class="small muted" style="margin-top:8px;">Department Leadership approval stays off until: ' + esc(can.reasons.join(' ')) + '</p>' : ''))
      + card('Closeout overview and performance summary', 'These answers fill Sections 1 and 2 of the County Closeout Cover Sheet and the reason line of the closeout email.',
        '<div style="display:flex; gap:14px; flex-wrap:wrap;">' + lab('Reason for closeout', cf('closeoutrec', rec, 'reason', { t: 'select', opts: [['', 'Not entered'], 'Scope is complete / activities concluded', 'Funds fully expended', 'Agreement ending', 'Breach of agreement', 'Other'], locked }), 300) + lab('Desired outcomes achieved?', cf('closeoutrec', rec, 'outcomesMet', { t: 'select', opts: [['', 'Not entered'], 'Yes', 'No'], locked }), 190) + '</div>'
        + '<div class="field" style="margin-top:10px; max-width:640px;"><label>Outcomes explained (what was achieved, or why not)</label>' + cf('closeoutrec', rec, 'outcomesNote', { locked }) + '</div>'
        + '<div class="field" style="margin-top:10px; max-width:640px;"><label>Significant noncompliance and actions taken to resolve it (enter none if none)</label>' + cf('closeoutrec', rec, 'issuesNote', { locked }) + '</div>')
      + card('Cover sheet and file name', 'The County Closeout Cover Sheet and Checklist goes to the DBMS SharePoint under this exact name (the Capital Expenditure Cover Sheet too, if any). Deviations from the process need Department Leadership and DBMS approval.',
        '<div style="display:flex; gap:14px; flex-wrap:wrap;">' + lab('Grantee name', cf('closeoutrec', rec, 'granteeName', { locked }), 260) + lab('Uploaded on', cf('closeoutrec', rec, 'uploadedAt', { t: 'date', locked }), 150) + '</div>'
        + '<p style="margin-top:12px;"><b>File name:</b> <code>' + esc(fileName) + '</code> ' + btn('copy', 'Copy', { text: fileName }) + '</p>'
        + '<div class="field" style="margin-top:10px; max-width:640px;"><label>Approved deviation from the process (name who at DBMS approved it)</label>' + cf('closeoutrec', rec, 'deviation', { locked }) + '</div>'
        + '<div class="field" style="margin-top:10px; max-width:640px;"><label>Note</label>' + cf('closeoutrec', rec, 'note', { locked }) + '</div>'
        + '<div style="margin-top:12px;">' + btn('goto', 'Draft the closeout email', { tab: 'pol-docs', doc: 'closeoutNotice' }) + ' ' + btn('goto', 'Fill the Closeout Cover Sheet', { tab: 'pol-docs', doc: 'closeoutCover' }) + '</div>'));
  }

  // ================= FORMS & NOTICES (F13) =================
  const DOC_TYPES = [
    ['closeoutNotice', 'Closeout notice to the grantee', 'grant'],
    ['pkgReturn', 'Return an expense package to the grantee', 'pkg'],
    ['pkgLate', 'Late expense package reminder', 'pkg'],
    ['advanceMemo', 'Advance request routing memo (to DBMS)', 'adv'],
    ['closeoutCover', 'Closeout Cover Sheet and Checklist (County template)', 'grant'],
    ['recoupNotice', 'Recoupment: external notice to the grantee', 'recoup'],
    ['recoupMemo', 'Recoupment: internal memo to DBMS (cc Comptroller)', 'recoup'],
    ['insuranceNotice', 'Insurance evidence or lapse notice', 'ins'],
    ['insuranceWaiver', 'Insurance Waiver Request Form (to BOF)', 'ins'],
    ['monitorNotes', 'Performance Monitoring Meeting Guide (County template)', 'grant'],
    ['delinqNotice', 'Delinquency notice', 'grant']
  ];
  const TPL = 'Based on the County templates v1.0 (11/20/26).';
  const L = (s) => (s === undefined || s === null || s === '' ? '' : String(s));
  const ph = (s, label) => (L(s) || '[' + label + ']');
  const yn = (s) => (s && s.done ? 'Yes' : s && s.na ? 'N/A' : '[ ] Yes  [ ] N/A');
  function makeDoc(type, g, rec) {
    const k = cfg(); const end = A.awardEnd(g); const start = g.totalStart || g.startDate; const co = end ? P.closeoutDates(end, settingsDoc()) : null; const grantee = g.funder && g.cchRole === 'Passing County money down to subrecipients' ? '[Subrecipient name]' : '[Grantee name]';
    const head = (title) => title + '\n' + TPL + '\n\nAward: ' + g.name + '\nDate: ' + fd(today()) + '\n';
    const sign = '\nContact: [Program Lead name, phone, email]\nCook County Health';
    const prog = g.name; const agr = ph(g.awardRef, 'grant agreement number');
    if (type === 'closeoutNotice') {
      if (!co) return 'Set the award end date first.';
      const cr = (mine('closeoutrec', g)[0] || {});
      return 'Subject: ' + prog + ': ' + (cr.granteeName || '[Grantee name]') + ' - Grantee Closeout Notification\n' + TPL + ' Send it ' + k.closeoutNotice + ' days before the period ends (by ' + fd(co.notice) + ').\n\nHello,\n\nWe are notifying you that your Cook County grant award has been identified for closeout. Your organization has been identified because ' + ph(cr.reason, 'reason for closeout') + '. The closeout process is conducted in accordance with County policy to verify that all grant funds have been properly expended and reported, and that all programmatic and financial requirements have been satisfied.\n\nAs part of the closeout process, please review the attached documents. Please adhere to all deadlines detailed in the Closeout Notification Letter. Additionally, please complete and return the attached Grantee Closeout Spreadsheet and Grantee Closeout Certification Form to [Contact name] at [Contact email] no later than ' + fd(co.reports) + '.\n\nImportant Information\n- Please review all instructions included in the attached documents before completion.\n- Supporting documentation may be requested if additional information is needed during the closeout review.\n- Failure to submit the required documents by the established deadlines may delay completion of the closeout process and impact the County\'s ability to spend all dedicated grant funding.\n- If you have any questions regarding these requirements, please contact [Department contact name] at [email] or [phone].\n\nThank you for your cooperation and timely attention to this matter.\n\nSincerely,\n[Department Contact Name]\n[Title]\nCook County Health\n[Email] | [Phone]\n\nDates for the Closeout Notification Letter (from the County Manual):\n- Period of performance ends: ' + fd(end) + '\n- Grantee reports and closeout forms due: ' + fd(co.reports) + ' (' + k.closeoutReports + ' days after the period ends)\n- Obligations liquidated and unspent cash returned by: ' + fd(co.liquidate) + ' (' + co.liquidateRule + ')\n- County completes closeout by: ' + fd(co.complete) + ' (' + k.closeoutComplete + ' days after the period ends)\n- Grantee keeps proof of payment until ' + fd(co.retainProofUntil) + ' (' + k.retainProofYears + ' years after the agreement term) and other records until ' + fd(co.retainUntil) + ' (' + k.retainYears + ' years after the period of performance)';
    }
    if (type === 'closeoutCover') {
      const cr = mine('closeoutrec', g)[0]; if (!cr) return 'Open the closeout record first (Closeout tab).';
      const s = cr.steps || {}; const fin = (key) => yn(s[key]);
      const row = (key, label) => '  ' + fin(key).padEnd(18) + label;
      return 'GRANTEE CLOSEOUT COVER SHEET AND CHECKLIST\n' + TPL + '\nUpload to the Grants Management SharePoint as: ' + P.coverSheetName(g.name, cr.granteeName || g.funder || g.name) + '\n\nSection 1: Closeout Overview\nGrantee name: ' + ph(cr.granteeName || g.funder, 'grantee name') + '\nGrantee UEI: [UEI]\nGrantee risk level: ' + (g.finalRisk || '[not set]') + '\nProgram number: [program number]\nProgram name: ' + g.name + '\nDepartment: Cook County Health\nReason for closeout: ' + ph(cr.reason, 'Scope complete / Funds fully expended / Agreement ending / Breach of agreement / Other') + '\nSignificant noncompliance and actions taken: ' + ph(cr.issuesNote, 'enter none if none') + '\n\nSection 2: Performance Summary\nProgram description: ' + (g.description || '[describe]') + '\nPeriod of performance: ' + fd(start) + ' to ' + fd(end) + '\nProposed outcomes and goals (from the agreement): [paste from the agreement]\nDesired outcomes achieved: ' + ph(cr.outcomesMet, 'Yes / No') + '\nExplanation: ' + ph(cr.outcomesNote, 'explain') + '\n\nSection 3: Fiscal Review\n' + row('payreq', 'All payment requests reviewed for accuracy and completion and approved') + '\n' + row('payreq', 'Supporting documents on file (itemized invoice report and invoices or receipts, payroll report and documents, a memo for any credits)') + '\n' + row('proofpay', 'Grantee will keep proof of payment for ' + k.retainProofYears + ' years after the agreement term') + '\n' + row('nicra', 'NICRA uploaded, if the grantee charged one') + '\n' + row('ebs', 'Final approved payment requests processed in EBS and sent to Accounts Payable') + '\n' + row('reconcile', 'Total spend confirmed; DBMS told of any under- or over-spend') + '\n' + row('recoup', 'Unspent advance recouped; repayment shown in program accounting; recoupment memo and emails uploaded') + '\n' + row('je', 'Comptroller notified (cc DBMS) with memo; JE batch with check; memo confirming receipt uploaded') + '\n\nSection 4: Performance Review\n' + row('metrics', 'County-required metrics, other performance data and deliverables stored in SharePoint') + '\n\nSection 5: Compliance Review\n' + row('agreement', 'Executed agreement and amendments uploaded; older versions renamed "Archive"') + '\n' + row('riskdocs', 'Risk assessments and Financial Management Letters stored with a PDF of the email') + '\n' + row('monitordocs', 'Site visits and monitoring activities recorded with notes and action items') + '\n' + row('retain', 'Other County records uploaded; grantee keeps records at least ' + k.retainYears + ' years after the period of performance') + '\n' + row('noticepdf', 'Closeout Notification Letter and PDF of the email uploaded') + '\n' + row('extforms', 'Grantee Closeout Form and Certification Form uploaded') + '\n\nSection 6: Affirmation\nCloseout completed by: [Name]\nPosition: [Title]\nDate: [Date]\n\nCapital expenditure review: ' + fin('cap') + ' (the Closeout Manual v1.0 does not mention it; the app keeps it from the Policy sec. XI).';
    }
    if (type === 'pkgReturn') {
      if (!rec) return 'Choose a package.';
      const by = rec.returnedBy || (rec.status === 'Reviewed' ? 'Fiscal Lead' : 'Program Lead'); const days = by === 'Fiscal Lead' ? k.resubFiscal : k.resubProgram; const from = rec.returnedAt || actDate();
      const miss = P.contentsMissing(rec); const open = P.reviewOpen(rec);
      return head('EXPENSE REPORT PACKAGE RETURNED') + 'To: ' + grantee + '\nReporting month: ' + rec.period + '\nReturned by: ' + by + '\n\nYour Monthly Expense Report Package was not approved.\nReason: ' + (rec.returnReason || '[state the reason]') + '\n' + (miss.length ? '\nContents not confirmed: ' + miss.join('; ') + '.\n' : '') + (open.length ? '\nReview checklist items marked No:\n- ' + open.map((x) => x[2]).join('\n- ') + '\n' : '') + '\nPlease correct and resubmit by ' + fd(addDays(from, days)) + ' (' + days + ' days from the date returned). After you resubmit, the re-review takes up to ' + k.reReview + ' days. Later months cannot be approved until this month is reconciled and approved.' + sign;
    }
    if (type === 'pkgLate') {
      if (!rec) return 'Choose a package.';
      return head('EXPENSE REPORT PACKAGE REMINDER') + 'To: ' + grantee + '\nReporting month: ' + rec.period + '\n\nYour Monthly Expense Report Package for ' + rec.period + ' was due ' + fd(P.pkgDueDate(rec.period)) + '. Packages are due the last day of the following month, including months with no activity (submit a zero-activity report).\n\nA late package can make the grantee delinquent, and a delinquent grantee cannot receive a new advance. Please submit it with the CFO certification, Expense Summary Report, Itemized Invoice Report, Payroll Report, indirect-cost calculation tab, budget category mapping, proof of payment and supporting invoices.' + sign;
    }
    if (type === 'advanceMemo') {
      if (!rec) return 'Choose an advance.';
      const cc = advCtx(rec); const chk = P.advanceCheck(rec, cc); const el = D.advelig.find((e) => e.grantId === g.id && +e.fy === +rec.fy);
      const prior = D.advances.filter((a) => a.grantId === g.id && a.id !== rec.id && a.issuedAt && !a.reconciledAt).reduce((t, a) => t + (+a.amount || 0), 0);
      const priorAll = D.advances.filter((a) => a.grantId === g.id && a.id !== rec.id && a.issuedAt && +a.fy === +rec.fy).reduce((t, a) => t + (+a.amount || 0), 0);
      const lastAdv = D.advances.filter((a) => a.grantId === g.id && a.id !== rec.id && a.issuedAt).map((a) => a.issuedAt).sort().pop();
      const fyB = el && +el.fyBudget > 0 ? +el.fyBudget : 0;
      return head('ADVANCE REQUEST: ROUTING MEMO') + 'To: DBMS Grants\nFrom: [Program Lead / Fiscal Lead]\n\nGrantee: ' + grantee + '\nFiscal year: FY' + rec.fy + '\nMethod: ' + rec.method + '\nAmount requested: ' + money(rec.amount) + (fyB ? ' (' + (rec.amount / fyB * 100).toFixed(1) + '% of the FY allocation of ' + money(fyB) + ')' : '\nPercent of the FY allocation: [enter the fiscal-year budget in the eligibility record]') + '\nRequested on: ' + fd(rec.requestedAt) + '\nPlanned issue date: ' + fd(rec.plannedIssue) + '\nPurpose: ' + (rec.purpose || '[state the purpose]') + '\nLast advance issued: ' + (lastAdv ? fd(lastAdv) : 'none on record') + '\nAdvances already issued this fiscal year: ' + money(priorAll) + '\nOutstanding before this request: ' + money(prior) + '; after: ' + money(prior + (+rec.amount || 0)) + '\nExpected reconciliation date: ' + (rec.fy ? fd(P.fyDates(+rec.fy, k).end) : '[date]') + ' (fiscal-year end; reconciliation within ' + k.advWindowDays + ' days after)\n\nEligibility: ' + (el ? el.status + (el.decidedAt ? ' on ' + fd(el.decidedAt) : '') + '; eligible budgeted costs ' + money(el.eligibleBase) + '; ' + k.advPct + '% limit ' + money(P.advCap(el, k)) : 'not recorded') + '\nProgram Lead review: ' + (rec.programLeadReviewAt ? esc2(rec.programLeadBy) + ', ' + fd(rec.programLeadReviewAt) : 'pending') + '\nFiscal Lead review: ' + (rec.fiscalLeadReviewAt ? esc2(rec.fiscalLeadBy) + ', ' + fd(rec.fiscalLeadReviewAt) : 'pending') + '\n' + (chk.blocks.length ? '\nOpen issues:\n- ' + chk.blocks.join('\n- ') + '\n' : '\nNo open issues found by the app.\n') + '\nPlease decide within ' + k.advCycle + ' days of the request (by ' + fd(rec.requestedAt ? addDays(rec.requestedAt, k.advCycle) : '') + '). Eligibility approval does not authorize payment; this advance needs its own approval.' + sign;
    }
    if (type === 'recoupNotice') {
      if (!rec) return 'Choose a recoupment.';
      const st = P.recoupState(rec, ctx()); const basis = /advance/i.test(rec.type || '') ? 'UNSPENT ADVANCE FUNDS' : (rec.type || '[basis]');
      return 'NOTICE OF REQUIRED RETURN OF COOK COUNTY GRANT FUNDS (external notice to grantee)\n' + TPL + ' Department Legal review where required.\n\nDATE: ' + fd(today()) + '\nTO: ' + grantee + ' [authorized representative, title]\nFROM: [Department Leadership name, title], Cook County Health\nPROGRAM: ' + prog + '\nAGREEMENT: ' + agr + '\n\nDear [Grantee contact name]:\n\nCook County has determined that funds issued under the grant agreement identified above must be returned to the County. This notice initiates recoupment under the grant agreement and Cook County financial management requirements.\n\nRecoupment Determination\nAmount due to Cook County: ' + money(rec.amount) + '\nBasis for recoupment: ' + basis + (rec.fy ? ' (FY' + rec.fy + ')' : '') + '\nExplanation: ' + ph(rec.explanation, 'how the amount was calculated and why it is due') + '\nSupporting documentation: [list the attached calculation, review finding, invoice, ledger or correspondence]\n\nRequired Action and Repayment Instructions\nPlease return the amount by ' + (st.repayDue ? fd(st.repayDue) : '[repayment due date]') + (rec.type === 'Unreconciled advance' ? ' (and no later than January 30)' : '') + '. The due date is ' + k.repayDays + ' days after this request.\nPayment method: ' + ph(rec.repayMethod, 'check / electronic transfer / other County-approved method') + '\nPayable to: [payee / beneficiary]\nRemittance address or secure payment instructions: [address]\nReference to include with payment: ' + agr + ', ' + prog + ', [grantee name]\nDepartment contact for payment coordination: [name, title, email, phone]\n\nWithin [number] business days of this notice, please provide written confirmation that:\n- your organization agrees with the amount due, or identifies any specific discrepancy with supporting documentation;\n- payment has been scheduled or issued; and\n- the person providing confirmation is authorized to act for the grantee as the Chief Financial Officer or equivalent.\nSend the confirmation and any support to [department contact name and email]. If electronic payment instructions are needed, contact the Department rather than sending banking information through unsecured email.\n\nFailure to Return Funds\nFailure to return funds by the required deadline may result in remedies available under the grant agreement and County policy, which may include ineligibility for future County grant agreements, suspension or termination of a current agreement, referral for recovery to the fullest extent permitted by law, and other applicable remedies. The County reserves all rights and remedies available under the agreement and law.\n\nQuestions and Records\nQuestions about this notice or the calculation should go to [contact name, title, email, phone]. Please keep a copy of this notice, your response, payment confirmation and related records as the grant agreement and record-retention rules require.\n\nSincerely,\n[Department Leadership name]\n[Title]\nCook County Health\nAttachments: [list]\ncc: Department Legal; [other County stakeholders]';
    }
    if (type === 'recoupMemo') {
      if (!rec) return 'Choose a recoupment.';
      const st = P.recoupState(rec, ctx());
      return 'INTERNAL NOTIFICATION OF GRANT FUND RECOUPMENT (to DBMS, Comptroller copied)\n' + TPL + '\n\nDATE: ' + fd(today()) + '\nTO: [DBMS recipient name and title]\nCC: [Comptroller recipient]; Department Legal; BOF; [other required stakeholders]\nFROM: [Department Leadership name, title], Cook County Health\nRE: Internal Notification of Grant Fund Recoupment\nPROGRAM: ' + prog + '\nGRANTEE: ' + grantee + '\nGRANTEE ID: [supplier / grantee ID]\n\nThis memo provides formal notice that Cook County Health has initiated recoupment from ' + grantee + ' under the grant agreement identified below. The Department requests coordination by DBMS and the Comptroller to support invoicing, receipt, accounting treatment, and documentation of the recovered funds.\n\nGrant and Recoupment Details\nGrant agreement number: ' + agr + '\nPeriod of performance: ' + fd(start) + ' to ' + fd(end) + '\nOriginal award amount: ' + money(g.amount) + '\nPayment type: ' + (/advance/i.test(rec.type || '') ? 'ADVANCE' : '[ADVANCE / REIMBURSEMENT]') + '\nPayment date(s) and identifier(s): ' + ph(rec.paymentRef, 'date, invoice or payment number, amount') + '\nTotal amount to be recouped: ' + money(rec.amount) + '\nBasis for recoupment: ' + (rec.type || '[basis]') + '\nExternal notice date: ' + (rec.initiatedAt ? fd(rec.initiatedAt) : '[date sent or planned]') + '\nRepayment due date: ' + (st.repayDue ? fd(st.repayDue) : '[date]') + '\nProposed payment method: ' + ph(rec.repayMethod, 'check / electronic transfer / credit against future payment / other') + '\nDepartment point of contact: [name, title, email, phone]\n\nBasis and Calculation\n' + ph(rec.explanation, 'a concise factual narrative: how the issue was found, the grant requirement, the calculation, and any grantee communication') + '\n\nDescription | Original amount | Allowable or supported | Amount to recoup\n[line item or payment] | [amount] | [amount] | [amount]\nTotal recoupment: ' + money(rec.amount) + '\n\nAccounting Information\n' + ph(rec.acctRef, 'fund number; office number; program number; object or account number') + '\nProject or ledger details: [EBS project, ledger, purchase order]\nJournal entry or adjustment requested: [describe, if known]\nDisposition of recovered funds: [record, reallocate, credit, or other authorized treatment]\n\nActions Requested and Status\nDBMS action requested: [issue or coordinate invoice; update grants management record; confirm coding]\nComptroller action requested: [record receivable or payment; prepare or review journal entry; confirm receipt]\nDepartment action completed: ' + [rec.noticeLegal ? 'Legal review' : '', rec.initiatedAt ? 'external notice sent ' + fd(rec.initiatedAt) : ''].filter(Boolean).join('; ') + '\nOpen issues or follow-up: [describe or enter none]\n\nPlease confirm receipt of this notification and identify any additional documentation or accounting instructions required. The Department will keep the external notice, this memo, supporting analysis, correspondence, evidence of repayment, and confirmation that the funds were recorded correctly.\n\nApprovals and Review\nDepartment Program/Fiscal Lead: [name / signature] [date]\nDepartment Leadership: [name / signature] [date]\nDepartment Legal review, if required: [name / signature] [date]';
    }
    if (type === 'insuranceNotice') {
      if (!rec) return 'Choose an insurance record.';
      const st = P.insuranceState(rec, ctx());
      return head('INSURANCE: ' + (st.lapsed ? 'LAPSE NOTICE' : 'EVIDENCE OF COVERAGE REQUEST')) + 'To: ' + (rec.party || '[Party]') + '\nCoverage required: commercial general liability\n\n' + (st.lapsed ? 'Our records show your coverage expired on ' + fd(rec.expires) + '. Coverage must be maintained for the life of the agreement and any lapse must be reported. Please send a current certificate of insurance immediately.' : 'Please send a current certificate of insurance showing commercial general liability coverage. Evidence of coverage is required before the agreement is executed' + (rec.expires ? ', and your current coverage expires ' + fd(rec.expires) : '') + '.') + '\n\nIf you cannot obtain the coverage, you may ask for a waiver on the County\'s Insurance Waiver Request Form. The Bureau of Finance decides waivers, and sending the form does not waive anything. Insurance cost can be included in the grant budget.' + sign;
    }
    if (type === 'insuranceWaiver') {
      if (!rec) return 'Choose an insurance record.';
      return 'INSURANCE WAIVER REQUEST (to the Bureau of Finance, BOF)\n' + TPL + '\nThe form is not final until BOF decides. Do not execute the agreement on the strength of a request.\n\nDATE: ' + fd(today()) + '\nDepartment: Cook County Health\nProgram: ' + prog + '\nGrant agreement: ' + agr + '\nParty asking for the waiver: ' + (rec.party || '[grantee or subrecipient]') + '\nCoverage to be waived: ' + (rec.coverage || 'Commercial general liability') + '\nPeriod: ' + fd(start) + ' to ' + fd(end) + '\nAward amount: ' + money(g.amount) + '\n\nJustification (why the coverage cannot be obtained, steps taken, quotes or declinations):\n' + ph(rec.waiverReason, 'enter in the insurance record') + '\n\nConsultations\nRisk Management consulted: ' + (rec.riskMgmtAt ? 'Completed ' + fd(rec.riskMgmtAt) : '[Completed / N/A]') + '\nDepartment Legal consulted: ' + (rec.legalAt ? 'Completed ' + fd(rec.legalAt) : '[Completed / N/A]') + '\n\nAlternative: fiscal agent\n' + (rec.fiscalAgent ? 'Proposed fiscal agent: ' + rec.fiscalAgent + '\nOCFO approval: ' + (rec.fiscalAgentOcfoAt ? fd(rec.fiscalAgentOcfoAt) : '[pending]') + '\nArrangement documented: ' + (rec.fiscalAgentDocAt ? fd(rec.fiscalAgentDocAt) : '[pending]') + '\nEvidence of the fiscal agent\'s insurance is due before the agreement is executed.' : 'None proposed. If a fiscal agent will supply the coverage, OCFO must approve it, the arrangement must be documented, and evidence of insurance must be in hand before execution.') + '\nBudget option: insurance cost may be included as a budget item in the grant.\n\nBOF decision: [Approved / Denied]   Date: [date]   By: [name]';
    }
    if (type === 'monitorNotes') {
      const mon = P.awardMonitoring(g, D.meetings, today());
      const box = (a) => a.map((x) => '[ ] ' + x).join('\n');
      return 'PERFORMANCE MONITORING MEETING GUIDE AND CHECKLIST\n' + TPL + ' It is a guide for regular check-ins; no separate meeting is required. Required rate for this award: ' + mon.label + '.\n\nSection 1: Meeting Information\nProgram: ' + prog + '\nGrantee: ' + grantee + '\nGrant agreement: ' + agr + '\nDate: ' + fd(actDate()) + '\nReporting period discussed: [period]\nRisk level: ' + (g.finalRisk || '[High / Medium / Low]') + '\nDepartment participants: [names and titles]\nGrantee participants: [names and titles]\n\nSection 2: Program Performance Review\n' + box(['Progress toward planned objectives, milestones and deliverables?', 'Activities proceeding according to schedule?', 'Major milestones or deliverables completed since the last check-in?', 'Significant implementation challenges, delays or obstacles?', 'Outputs, outcomes or performance measures trending as expected?', 'Notable successes, accomplishments or lessons learned?', 'Performance concerns needing follow-up or support?']) + '\nNotes:\n\nSection 3: Scope of Work Review\n' + box(['Operating consistently with the approved Scope of Work?', 'Significant changes to activities, service delivery, timelines or target populations?', 'Budget, schedule or Scope of Work modifications anticipated?', 'Participants or beneficiaries being reached as expected?', 'Any change needing Department review, approval or an amendment?']) + '\nNotes:\n\nSection 4: Staffing and Organizational Capacity\n' + box(['Staffing changes since the previous check-in?', 'Leadership, governance or organizational changes that may affect the grant?', 'Enough staffing, systems and capacity to continue?', 'Capacity constraints or resource needs identified?', 'Technical assistance or County support needed?']) + '\nNotes:\n\nSection 5: Compliance and Financial Review\n' + box(['Required program and financial reports submitted?', 'Outstanding deadlines, incomplete submissions or missing documents?', 'Known compliance concerns or deviations from the agreement?', 'Expenditures aligned with the approved budget and program activities?', 'Emerging financial risks, large budget variances or anticipated unspent funds?', 'Unresolved findings, prior action items or corrective actions?']) + '\nNotes:\n\nAction Items and Follow-Up\n# | Action item | Responsible | Due | Status\n1 | | | | [Open / Complete]\n2 | | | | [Open / Complete]\n3 | | | | [Open / Complete]\n\nNext planned check-in: ' + (mon.next ? fd(addDays(actDate(), 31 * (P.cadenceMonths(g.finalRisk) || 3))) : '[date]') + '\nRecord location: [SharePoint site or grants management system]\nKeep these notes at least ' + k.retainYears + ' years.';
    }
    if (type === 'delinqNotice') {
      const del = P.delinquency(g.id, ctx());
      return head('DELINQUENCY NOTICE') + 'To: ' + grantee + '\n\n' + (del.delinquent ? 'The County has found the following items outstanding. Until they are resolved, no new advance can be issued.\n- ' + del.reasons.join('\n- ') : 'No delinquency found as of today.') + sign;
    }
    return '';
  }
  const esc2 = (s) => s || '';
  function docs(el) {
    const g = cur(); if (!g) { put(el, noGrant); return; }
    const dt = DOC_TYPES.find((x) => x[0] === ui.docType) || DOC_TYPES[0]; const need = dt[2];
    const recs = need === 'pkg' ? mine('epackages', g).sort((a, b) => b.period.localeCompare(a.period)).map((p) => [p.id, p.period + ' · ' + p.status]) : need === 'adv' ? mine('advances', g).map((a) => [a.id, 'FY' + a.fy + ' ' + a.method + ' ' + money(a.amount)]) : need === 'recoup' ? mine('recoup', g).map((r) => [r.id, r.type + ' ' + money(r.amount)]) : need === 'ins' ? mine('insurance', g).map((i) => [i.id, i.party]) : [];
    if (need !== 'grant' && !recs.find((r) => r[0] === ui.docRec)) ui.docRec = recs.length ? recs[0][0] : '';
    const coll = { pkg: 'epackages', adv: 'advances', recoup: 'recoup', ins: 'insurance' }[need]; const rec = coll ? D[coll].find((x) => x.id === ui.docRec) : null;
    const text = makeDoc(dt[0], g, rec);
    put(el, identityBar() + card('Forms and notices: ' + esc(g.name), 'Drafts follow the County templates (v1.0, 11/20/26) and are filled from the award\'s own dates and records. Bracketed fields are things the app does not hold: fill them before sending. Nothing here is sent anywhere.',
      '<div style="display:flex; gap:14px; flex-wrap:wrap; align-items:flex-end;">' + lab('Document', sel('doc-type', DOC_TYPES.map((x) => [x[0], x[1]]), ui.docType), 320) + (need !== 'grant' ? lab('Record', recs.length ? sel('doc-rec', recs, ui.docRec) : '<div style="padding:8px 0;" class="muted">No records of this kind on the award yet.</div>', 280) : '') + '</div>'
      + '<textarea id="doc-text" rows="20" style="margin-top:14px; font-family:monospace; font-size:13px;" readonly>' + esc(text) + '</textarea><div style="margin-top:10px;">' + btn('copy-doc', 'Copy text', {}) + '</div>'));
  }

  // ================= RULES & ASSUMPTIONS =================
  const QUESTIONS = [
    ['Who approves an insurance waiver?', 'The Bureau of Finance (BOF), on the County Insurance Waiver Request Form, after Risk Management and Department Legal are consulted where needed. OCFO approves a fiscal agent arrangement instead of a waiver. The earlier doubt (policy says BOF, training deck says OCFO) is settled by the form.'],
    ['Is indirect 10% or 15%?', 'The training deck\'s worked example says 10% but computes 15%. The app uses 15% (policy sec. VII), and flags any rate above it.'],
    ['Do the 15-day review and 15-day approval clocks run together or one after the other?', 'The text reads as both from the date of submission. The app uses that (strict) reading by default. Switch below once DBMS confirms.'],
    ['Does the 25% program-based advance limit apply to each advance, or to the total outstanding?', 'The app uses the stricter reading: a new advance plus the unreconciled balance may not exceed 25%. Switch below once DBMS confirms.'],
    ['Reconciliation date: Dec 14, Dec 30 or Jan 30?', 'Reconciliations are processed within 14 days after year end, the Comptroller is told of unliquidated advances within 30 days after year end, and repayment is due 30 days after the request and no later than Jan 30. The app shows all three.'],
    ['Does the policy apply to mixed County plus federal or state awards?', 'The policy covers County-only awards. The app marks mixed awards "confirm with DBMS". Record the answer in "Policy applies" on the Award Profile.'],
    ['Which Department templates must we use?', 'Use the County templates version 1.0 (11/20/26): closeout cover sheet and checklist, closeout email, recoupment notices, monitoring meeting guide, insurance waiver form, advance forms and checklists, expense report package and review checklist, budget form workbook, and grantee self-assessment. Forms & Notices fills the closeout, recoupment, monitoring and waiver ones from the award\'s records. The Capital Expenditure Cover Sheet was not in the set, and the Closeout Manual v1.0 does not mention a capital expenditure review, so the app keeps that step as optional. Always check the SharePoint copy is the latest version.'],
    ['Who is "DBMS"?', 'The documents call it the Department of Budget and Management Services, the Bureau of Data Management Services and "DMBS". The app uses DBMS throughout.']
  ];
  function rules(el) {
    const k = cfg(); const fy = P.fyDates(fyNow(), k);
    const sw = (key, opts) => '<select data-pc="rule" data-key="' + key + '" ' + dis() + '>' + opts.map(([v, l]) => '<option value="' + v + '" ' + (k[key] === v ? 'selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
    const R = [
      ['Policy effective', 'Dec 1, 2026 for new County-only agreements; also renewals and extensions', 'I'],
      ['Fiscal year', 'Dec 1 to Nov 30. FY' + fyNow() + ' = ' + fd(fy.start) + ' to ' + fd(fy.end), 'Defs'],
      ['Monthly package due', 'Last day of the following month, including zero-activity months', 'V.1'],
      ['Program Lead review', k.pkgReview + ' days from submission', 'V.1 Step 2'],
      ['Fiscal Lead decision', k.pkgApprove + ' days from submission', 'V.1 Step 2'],
      ['Resubmission', k.resubProgram + ' days after Program Lead return; ' + k.resubFiscal + ' days after Fiscal Lead non-approval', 'V.1 Step 3'],
      ['Re-review', k.reReview + ' days', 'V.1 Step 3'],
      ['Sequencing', 'Month N+1 cannot be approved until month N is reconciled and approved', 'V.1 Step 3'],
      ['Separation of duties', 'Preparer, reviewer and approver must be different people', 'III'],
      ['Advance cycle', 'Request, review and approval within ' + k.advCycle + ' days', 'V.2.1, V.3.1'],
      ['Advance limit', k.advPct + '% of eligible budgeted costs (equity: first year; program-based: annual)', 'V.2.1, V.3.1'],
      ['Program-based advance windows', 'First ' + k.advWindowDays + ' days of each fiscal quarter (Dec 1, Mar 1, Jun 1, Sep 1)', 'V.3.1'],
      ['Reconciliations processed', k.reconProcessedAfterFY + ' days after fiscal year end', 'V.3'],
      ['Comptroller notified of unliquidated advances', k.comptrollerAfterFY + ' days after fiscal year end', 'V.3'],
      ['Recoupment', 'Started within ' + k.recoupInitiate + ' days of determination; repay within ' + k.repayDays + ' days of the request, no later than Jan 30', 'V.2, V.3'],
      ['Monitoring meetings', 'High risk monthly, medium every other month, low quarterly. Keep notes ' + k.retainYears + '+ years', 'VIII'],
      ['Indirect costs', 'Up to ' + k.deMinimis + '% of MTDC (County-only). First $' + k.mtdcSub.toLocaleString('en-US') + ' of each subaward. No catch-up accrual', 'VII'],
      ['Budget categories', '16 County budget categories (as on the County budget form and expense report)', 'IX'],
      ['Closeout', 'Notice ' + k.closeoutNotice + ' days before end; reports +' + k.closeoutReports + '; liquidate within ' + k.closeoutLiquidate + ' days or ' + k.closeoutLiquidateAfterFY + ' days after fiscal year end, whichever is first; complete within ' + k.closeoutComplete + ' days', 'XI'],
      ['Insurance', 'Evidence of commercial general liability before execution; maintain; report lapses', 'VI']
    ];
    put(el, identityBar()
      + card('Choices where the policy is ambiguous', 'The app takes the stricter reading until DBMS answers. Change a setting here once you have an answer in writing. This changes only how the app checks; it does not change the policy.',
        '<div style="display:flex; gap:20px; flex-wrap:wrap;">' + lab('Review and approval clocks', sw('clockReading', [['strict', 'Both 15 days from submission (stricter)'], ['sequential', '15 days, then 15 more after the review']]), 320) + lab('25% advance limit', sw('capReading', [['outstanding', 'New advance plus unreconciled balance (stricter)'], ['perAdvance', '25% for each advance']]), 320) + '</div>')
      + card('What the app enforces', 'Each rule shows the policy section it comes from. The server enforces the controls too, not only this screen.', tbl(['Rule', 'What the app applies', 'Policy'], R.map((x) => '<tr><td><b>' + esc(x[0]) + '</b></td><td>' + esc(x[1]) + '</td><td class="muted">' + esc(x[2]) + '</td></tr>'), 700))
      + card('Questions to put to DBMS', 'The two documents disagree with each other, or leave something open, in these places.', '<table>' + QUESTIONS.map((x) => '<tr><td style="width:36%;"><b>' + esc(x[0]) + '</b></td><td>' + esc(x[1]) + '</td></tr>').join('') + '</table>'));
  }

  // ================= USERS & ROLES (F12) =================
  const PERM_LABEL = { 'package.prepare': 'Prepare and submit an expense package', 'package.review': 'Record the Program Lead review', 'package.approve': 'Record the Fiscal Lead approval', 'advance.request': 'Request an advance', 'advance.programReview': 'Program Lead review of an advance', 'advance.fiscalReview': 'Fiscal Lead review of an advance', 'advance.dbms': 'DBMS decision on eligibility and advances', 'recoup.initiate': 'Start a recoupment', 'closeout.review': 'Complete a closeout review', 'closeout.approve': 'Approve closeout', 'risk.set': 'Set the Comptroller\'s final risk level', 'insurance.waiver': 'Decide an insurance waiver' };
  // ---- Sign-in accounts (AUTH_MODE=accounts): the administrator adds people with an initial password; each person then chooses their own ----
  const ACC = { list: null, busy: false, err: '' };
  const isAdmin = () => ME.mode === 'accounts' && ME.pr === 'Grants Admin';
  async function accCall(method, path, body) {
    const r = await fetch('/api/admin' + path, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'cch' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'That did not work (' + r.status + ').');
    return j;
  }
  async function accLoad() {
    if (ACC.busy) return; ACC.busy = true;
    try { ACC.list = (await accCall('GET', '/users')).users; ACC.err = ''; } catch (e) { ACC.err = e.message; ACC.list = ACC.list || []; }
    ACC.busy = false; render();
  }
  const accRun = (fn, okMsg) => run(async () => { await fn(); if (okMsg) toast(okMsg); ACC.list = null; accLoad(); });
  function tempPassword() {
    const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz'; const n = '23456789'; const b = new Uint32Array(14); crypto.getRandomValues(b);
    let out = ''; for (let i = 0; i < 11; i++) out += a[b[i] % a.length]; return out + '-' + n[b[11] % n.length] + n[b[12] % n.length] + n[b[13] % n.length];
  }
  function accounts() {
    if (!isAdmin()) return card('Sign-in accounts', 'Only a Grants Admin adds people or sets initial passwords.', '<p class="small">You can change your own password at any time: <a href="/password">Change my password</a>.</p>');
    if (ACC.list === null) { setTimeout(accLoad, 0); return card('Sign-in accounts', '', '<p class="empty">Loading accounts…</p>'); }
    const fmt = (v) => (v ? esc(String(v).slice(0, 10)) : '—');
    const rows = ACC.list.map((u) => {
      const me = (u.email || '').toLowerCase() === String(ME.uid || '').toLowerCase();
      const state = !u.active ? pill(1, 'Inactive') : u.forceReset ? pill(1, 'Must choose a password') : pill(0, 'Active');
      return '<tr><td><b>' + esc(u.name) + '</b>' + (me ? ' <span class="small muted">(you)</span>' : '') + '</td><td>' + esc(u.email) + '</td><td>' + (me ? esc(u.role) : sel('acc-role-' + esc(u.email), P.ROLES, u.role).replace('<select ', '<select data-pc="acc-role" data-email="' + esc(u.email) + '" ')) + '</td><td>' + state + '</td><td class="small muted">' + fmt(u.lastLogin) + '</td><td class="small muted">' + fmt(u.passwordChanged) + '</td><td>' + (me ? '' : btn('acc-toggle', u.active ? 'Deactivate' : 'Activate', { email: u.email, active: u.active ? '0' : '1' }) + ' ' + btn('acc-pick', 'Reset password', { email: u.email })) + '</td></tr>';
    });
    const gen = '<button class="ghost" type="button" data-pa="acc-gen" data-target="%ID%">Generate</button>';
    return card('Sign-in accounts', 'You are the administrator. Add a person with an initial password and tell them what it is. At their first sign-in the app makes them choose their own, and from then on only they know it. Passwords are stored as one-way hashes; nobody, including you, can read them back.',
      (ACC.err ? banner('warn', esc(ACC.err)) : '')
      + (rows.length ? tbl(['Name', 'Email', 'Role', 'Status', 'Last sign-in', 'Password changed', ''], rows, 900) : '<p class="empty">No accounts yet.</p>')
      + '<h3 style="margin:16px 0 8px;">Add a person</h3><form class="pform row" data-pf="acc-add" style="display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end;">' + lab('Name', inp('ac-name', 'text', '', 'autocomplete="off"'), 190) + lab('Email', inp('ac-email', 'text', '', 'autocomplete="off"'), 230) + lab('Role', sel('ac-role', P.ROLES, 'Program Lead'), 190) + lab('Initial password', inp('ac-pw', 'text', '', 'autocomplete="off" spellcheck="false"'), 210) + gen.replace('%ID%', 'ac-pw') + '<button class="primary" type="submit">Add person</button></form>'
      + '<h3 style="margin:16px 0 8px;">Reset a forgotten password</h3><form class="pform row" data-pf="acc-reset" style="display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end;">' + lab('Person', sel('rs-email', ACC.list.filter((u) => String(u.email).toLowerCase() !== String(ME.uid || '').toLowerCase()).map((u) => [u.email, u.name + ' (' + u.email + ')']), ui.resetEmail || ''), 300) + lab('New initial password', inp('rs-pw', 'text', '', 'autocomplete="off" spellcheck="false"'), 210) + gen.replace('%ID%', 'rs-pw') + '<button class="primary" type="submit">Reset password</button></form>'
      + '<p class="small muted" style="margin-top:12px;">A reset signs the person out everywhere and makes them choose a new password the next time they sign in. Passwords need 10 or more characters with a letter and a number or symbol. Every sign-in, password change, account change and record change is written to the App Audit Log sheet.</p>');
  }

  // ---- Data tools: what Backup and Import are for, and the removable County Policy sample ----
  const SMP = { info: null, busy: false, err: '' };
  async function smpCall(method, body) {
    const r = await fetch('/api/admin/sample', { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'cch' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'That did not work (' + r.status + ').');
    return j;
  }
  async function smpLoad() {
    if (SMP.busy) return; SMP.busy = true;
    try { SMP.info = await smpCall('GET'); SMP.err = ''; } catch (e) { SMP.err = e.message; SMP.info = SMP.info || { loaded: false, count: 0 }; }
    SMP.busy = false; render();
  }
  function dataTools() {
    if (!(ME.mode === 'open' || isAdmin())) return '';
    if (SMP.info === null) setTimeout(smpLoad, 0);
    const on = SMP.info && SMP.info.loaded;
    return card('Data tools', 'Backup and Import (the links in the top-right corner, shown only to a Grants Admin) and the County Policy sample.',
      '<table><tr><td style="width:22%;"><b>Backup</b></td><td>Downloads every record in the app as one file (grants, tasks, risks, packages, advances and so on). Use it before a big change, or to keep a copy outside Smartsheet. It leaves out the sign-in accounts and the audit log, so no passwords are ever in a backup.</td></tr>'
      + '<tr><td><b>Import</b></td><td>Loads records from a backup file into the app. By default it adds only records that are not already there and skips the rest, so running it twice does no harm. Use it to move data between copies of the app, to restore after a mistake, or to load starter data. It is not how you enter day-to-day information; do that on the screens.</td></tr></table>'
      + '<h3 style="margin:16px 0 8px;">County Policy sample</h3>'
      + '<p class="small muted" style="margin-bottom:10px;">One invented award, <b>SAMPLE · Community Recovery Partnership</b>, with example records in every County Policy tab (packages in different stages, an advance moving through review, a recoupment, monitoring meetings, indirect calculations, insurance and a closeout checklist). Nothing in it is real. Every sample record is tagged, so Remove deletes only those and leaves your real grants alone.</p>'
      + (SMP.err ? banner('warn', esc(SMP.err)) : '')
      + (SMP.info === null ? '<p class="empty">Checking…</p>' : '<p>' + (on ? pill(0, 'Loaded') + ' <span class="small muted">' + esc(String(SMP.info.count)) + ' sample records in the app.</span>' : pill(1, 'Not loaded')) + '</p>'
        + '<div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:8px;"><button class="primary" type="button" data-pa="smp-load">' + (on ? 'Reload sample (resets it)' : 'Load the County Policy sample') + '</button>' + (on ? '<button class="ghost" type="button" data-pa="smp-remove">Remove all sample data</button>' : '') + '</div>'));
  }

  function people(el) {
    const open = ME.mode === 'open';
    const perms = Object.keys(P.PERMS).map((a) => '<tr><td>' + esc(PERM_LABEL[a] || a) + '</td><td>' + P.PERMS[a].map(esc).join(', ') + '</td></tr>');
    put(el, banner(open ? 'warn' : 'good', open ? '<b>Sign-in is off.</b> Everyone who opens the app is "CCH user" and can do everything. That is how the app ran before the policy, and it is fine for planning. It cannot prove who approved a package or an advance, and the policy requires separate preparers, reviewers and approvers. Choose a sign-in mode below before you rely on the approvals.' : '<b>Signed in as ' + esc(ME.name) + '</b> with the role ' + esc(ME.pr || ME.role) + '. Role checks are enforced on the server.')
      + card('How to turn sign-in on', 'Sign-in is decided where the app is hosted, not in this screen, so a user cannot switch it off. Set these environment variables on the host (Render: Environment) and redeploy.',
        '<table><tr><td style="width:24%;"><b>AUTH_MODE=accounts</b><div class="small muted">recommended</div></td><td>Built-in sign-in page with accounts kept in the App Users sheet. Set <code>SESSION_SECRET</code> (16+ characters) and, for the very first start only, <code>BOOTSTRAP_ADMIN_EMAIL</code>, <code>BOOTSTRAP_ADMIN_PASSWORD</code> and <code>BOOTSTRAP_ADMIN_NAME</code>. The first administrator signs in, chooses their own password, then adds everyone else here.</td></tr>'
        + '<tr><td style="width:24%;"><b>AUTH_MODE=header</b></td><td>Use when the app sits behind a sign-in layer such as Azure App Service sign-in or a corporate identity proxy that adds the person\'s email in a header. Roles come from the App Users sheet in Smartsheet (columns Email, Name, Role, Active), matched on email. Only use this when the app can be reached only through that layer.</td></tr>'
        + '<tr><td><b>AUTH_MODE=password</b></td><td>Built-in sign-in page. Set <code>APP_USERS</code> (name, email, role, password hash) and <code>SESSION_SECRET</code> (16+ characters). Create hashes with <code>node scripts/hash-password.js</code>.</td></tr>'
        + '<tr><td><b>AUTH_MODE=open</b></td><td>The default. No sign-in. The app asks for a typed name on each sign-off.</td></tr></table>')
      + (ME.mode === 'accounts' ? accounts() : '')
      + dataTools()
      + card('Who can do what', 'Grants Admin is the CCH grants office acting for the Department and can do every step. Everyone else is limited to their own.', tbl(['Action', 'Roles allowed'], perms, 560)));
  }

  // ================= ACTIONS =================
  const find = (coll, id) => D[coll].find((x) => x.id === id);
  const log = (gid, t) => A.logAct(gid, t);
  const need = (cond, msg) => { if (cond) return true; toast(msg, true); return false; };
  const ACT = {
    goto(el) { const d = el.dataset; if (d.doc) ui.docType = d.doc; if (d.grant) A.selectGrant(d.grant); A.setTab(d.tab); render(); },
    rm: (el) => run(async () => { if (!confirm('Remove this record?')) return; await col(el.dataset.coll).doc(el.dataset.id).delete(); }),
    copy: (el) => copyText(el.dataset.text || ''),
    'smp-load': () => run(async () => { toast('Loading the sample…'); await smpCall('POST', { action: 'load' }); toast('Sample loaded. Refreshing…'); setTimeout(() => location.reload(), 700); }),
    'smp-remove': () => run(async () => { if (!confirm('Remove all sample data? Real grants are not touched.')) return; const r = await smpCall('POST', { action: 'remove' }); toast('Removed ' + r.removed + ' sample records. Refreshing…'); setTimeout(() => location.reload(), 700); }),
    'acc-gen': (el) => { const x = $(el.dataset.target); if (x) { x.value = tempPassword(); x.focus(); x.select(); } },
    'acc-pick': (el) => { ui.resetEmail = el.dataset.email; const x = $('rs-email'); if (x) x.value = el.dataset.email; const pw = $('rs-pw'); if (pw) { pw.focus(); } toast('Type or generate a new initial password for ' + el.dataset.email + ', then press Reset password.'); },
    'acc-toggle': (el) => accRun(() => accCall('POST', '/users/update', { email: el.dataset.email, active: el.dataset.active === '1' }), el.dataset.active === '1' ? 'Account activated.' : 'Account deactivated. They are signed out.'),
    'copy-doc': () => copyText(($('doc-text') || {}).value || ''),
    'pkg-open'(el) { ui.pkg = el.dataset.id; render(); },
    'pkg-gen': () => run(async () => {
      const g = cur(); if (!g) return; const have = new Set(mine('epackages', g).map((p) => p.period));
      const ms = P.packagePeriods(g, today(), settingsDoc()).filter((m) => !have.has(m));
      for (const m of ms) await col('epackages').add({ title: m + ' · ' + g.name, grantId: g.id, period: m, status: 'Not submitted', zeroActivity: false, preparedBy: '', cfoCertified: false, chk: {} });
      log(g.id, 'Created ' + ms.length + ' monthly expense package records');
    }),
    'pkg-submit': (el) => run(async () => {
      const p = find('epackages', el.dataset.id); if (!p) return;
      if (!(p.preparedBy || who())) { needWho(); return; }
      const patch = { status: 'Submitted' };
      if (p.status === 'Returned') Object.assign(patch, { resubmittedAt: actDate(), programReviewer: '', programReviewedAt: '', fiscalApprover: '', fiscalApprovedAt: '' }); else patch.submittedAt = actDate();
      if (!p.preparedBy) patch.preparedBy = who();
      await upd('epackages', p.id, patch); log(p.grantId, 'Expense package ' + p.period + (p.status === 'Returned' ? ' resubmitted' : ' submitted'));
    }),
    'pkg-review': (el) => run(async () => {
      const p = find('epackages', el.dataset.id); if (!p || !needWho()) return;
      if (!need(p.preparedBy, 'Record who prepared the package first, so the review can be checked against it.')) return;
      if (!need(!same(who(), p.preparedBy), 'The reviewer must be a different person than the preparer (' + p.preparedBy + ').')) return;
      await upd('epackages', p.id, { status: 'Reviewed', programReviewer: who(), programReviewedAt: actDate() }); log(p.grantId, 'Expense package ' + p.period + ': Program Lead review recorded by ' + who());
    }),
    'pkg-return': (el) => run(async () => {
      const p = find('epackages', el.dataset.id); if (!p || !needWho()) return;
      const reason = (($('pkg-reason') || {}).value || '').trim(); if (!need(reason, 'Say why the package is being returned.')) return;
      const by = p.status === 'Reviewed' ? 'Fiscal Lead' : 'Program Lead';
      await upd('epackages', p.id, { status: 'Returned', returnedBy: by, returnedAt: actDate(), returnReason: reason }); log(p.grantId, 'Expense package ' + p.period + ' returned by ' + by + ': ' + reason);
    }),
    'pkg-approve': (el) => run(async () => {
      const p = find('epackages', el.dataset.id); if (!p || !needWho()) return;
      const r = P.canApprovePackage(Object.assign({}, p, { fiscalApprover: who() }), D.epackages, settingsDoc()); if (!need(r.ok, r.reasons.join(' '))) return;
      await upd('epackages', p.id, { status: 'Approved', fiscalApprover: who(), fiscalApprovedAt: actDate() }); log(p.grantId, 'Expense package ' + p.period + ' approved by ' + who());
    }),
    'el-approve': (el) => run(async () => {
      const e = find('advelig', el.dataset.id); if (!e || !needWho()) return;
      if (!need(P.advBase(e) > 0, 'Enter the eligible budgeted costs first. The ' + cfg().advPct + '% limit is worked out from them.')) return;
      const by = askDbms(); if (by === null) return;
      await upd('advelig', e.id, { status: 'Approved', decidedAt: actDate(), decidedBy: by }); log(e.grantId, 'Advance eligibility FY' + e.fy + ' approved by DBMS (' + by + '), recorded by ' + who());
    }),
    'el-deny': (el) => run(async () => { const e = find('advelig', el.dataset.id); if (!e || !needWho()) return; const by = askDbms(); if (by === null) return; await upd('advelig', e.id, { status: 'Denied', decidedAt: actDate(), decidedBy: by }); log(e.grantId, 'Advance eligibility FY' + e.fy + ' denied by DBMS (' + by + '), recorded by ' + who()); }),
    'adv-pl': (el) => run(async () => { const a = find('advances', el.dataset.id); if (!a || !needWho()) return; if (!need(!same(who(), a.fiscalLeadBy), 'The Program Lead and Fiscal Lead must be different people.')) return; await upd('advances', a.id, { programLeadReviewAt: actDate(), programLeadBy: who() }); log(a.grantId, 'Advance FY' + a.fy + ': Program Lead review by ' + who()); }),
    'adv-fl': (el) => run(async () => { const a = find('advances', el.dataset.id); if (!a || !needWho()) return; if (!need(!same(who(), a.programLeadBy), 'The Program Lead and Fiscal Lead must be different people.')) return; await upd('advances', a.id, { fiscalLeadReviewAt: actDate(), fiscalLeadBy: who() }); log(a.grantId, 'Advance FY' + a.fy + ': Fiscal Lead review by ' + who()); }),
    'adv-approve': (el) => run(async () => {
      const a = find('advances', el.dataset.id); if (!a || !needWho()) return;
      const by = askDbms(); if (by === null) return;
      await upd('advances', a.id, { dbmsDecision: 'Approved', dbmsDecidedAt: actDate(), dbmsBy: by }); log(a.grantId, 'Advance FY' + a.fy + ' approved by DBMS (' + by + '), recorded by ' + who());
    }),
    'adv-deny': (el) => run(async () => { const a = find('advances', el.dataset.id); if (!a || !needWho()) return; const by = askDbms(); if (by === null) return; await upd('advances', a.id, { dbmsDecision: 'Denied', dbmsDecidedAt: actDate(), dbmsBy: by }); log(a.grantId, 'Advance FY' + a.fy + ' denied by DBMS (' + by + '), recorded by ' + who()); }),
    'adv-notify': (el) => run(async () => { const a = find('advances', el.dataset.id); if (!a) return; await upd('advances', a.id, { comptrollerNotifiedAt: actDate() }); log(a.grantId, 'Comptroller notified of advance FY' + a.fy); }),
    'adv-issue': (el) => run(async () => {
      const a = find('advances', el.dataset.id); if (!a) return;
      if (!need(a.dbmsDecision === 'Approved', 'DBMS must approve the advance before it is issued.')) return;
      if (a.method === 'Program-based advance' && !need(P.windowStatus(actDate(), cfg()).inWindow, 'The issue date ' + actDate() + ' is outside the quarterly window (first ' + cfg().advWindowDays + ' days of a fiscal quarter).')) return;
      const dq = P.delinquency(a.grantId, ctx()); if (!need(!dq.delinquent, 'The grantee is delinquent, so the advance cannot be issued. ' + dq.reasons.slice(0, 2).join(' '))) return;
      await upd('advances', a.id, { issuedAt: actDate() }); log(a.grantId, 'Advance FY' + a.fy + ' issued (' + money(a.amount) + ')');
    }),
    'recoup-from': (el) => run(async () => {
      const a = find('advances', el.dataset.id); if (!a) return; const g = A.grants.find((x) => x.id === a.grantId);
      await col('recoup').add({ title: (g ? g.name : '') + ' · FY' + a.fy + ' ' + a.method, grantId: a.grantId, advanceId: a.id, type: a.method === 'Equity/capacity advance' ? 'Unspent equity/capacity advance' : 'Unreconciled advance', fy: +a.fy, determinedAt: actDate(), amount: P.advOpen(a), status: 'Open' });
      log(a.grantId, 'Recoupment started for advance FY' + a.fy + ' (' + money(P.advOpen(a)) + ')'); A.setTab('pol-recoup');
    }),
    'rc-start': (el) => run(async () => { const r = find('recoup', el.dataset.id); if (!r || !needWho()) return; await upd('recoup', r.id, { initiatedAt: actDate() }); log(r.grantId, 'Repayment request issued for ' + money(r.amount)); }),
    'calc-open'(el) { ui.calcPeriod = el.dataset.period; render(); },
    'ins-subs': () => run(async () => {
      const g = cur(); if (!g) return; const have = new Set(mine('insurance', g).map((r) => (r.party || '').toLowerCase()));
      for (const s of A.subs.filter((x) => x.grantId === g.id && !have.has((x.name || '').toLowerCase()))) await col('insurance').add({ party: s.name, grantId: g.id, coverage: 'Commercial general liability', status: 'Certificate needed' });
      log(g.id, 'Added insurance records for subrecipients');
    }),
    'co-open': () => run(async () => { const g = cur(); if (!g) return; await col('closeoutrec').add({ title: 'Closeout · ' + g.name, grantId: g.id, trigger: 'Period of performance end', periodEnd: A.awardEnd(g), steps: {} }); log(g.id, 'Opened the policy closeout record'); }),
    'co-done': (el) => run(async () => { const g = cur(); const rec = g && mine('closeoutrec', g)[0]; if (!rec || !needWho()) return; const s = Object.assign({}, rec.steps || {}); s[el.dataset.key] = { done: true, by: who(), at: actDate() }; await upd('closeoutrec', rec.id, { steps: s }); log(g.id, 'Closeout step done: ' + el.dataset.key); }),
    'co-na': (el) => run(async () => { const g = cur(); const rec = g && mine('closeoutrec', g)[0]; if (!rec || !needWho()) return; const s = Object.assign({}, rec.steps || {}); s[el.dataset.key] = { na: true, by: who(), at: actDate() }; await upd('closeoutrec', rec.id, { steps: s }); }),
    'co-undo': (el) => run(async () => { const g = cur(); const rec = g && mine('closeoutrec', g)[0]; if (!rec) return; const s = Object.assign({}, rec.steps || {}); delete s[el.dataset.key]; await upd('closeoutrec', rec.id, { steps: s }); })
  };
  function copyText(t) { try { navigator.clipboard.writeText(t).then(() => toast('Copied.'), () => toast('Copy blocked here. Select the text and copy it.', true)); } catch (e) { toast('Copy blocked here. Select the text and copy it.', true); } }

  const FORMS = {
    elig(f) { const g = cur(); if (!g) return null; const fy = +$('el-fy').value; const method = $('el-method').value; return ['advelig', { title: 'FY' + fy + ' · ' + method + ' · ' + g.name, grantId: g.id, fy, method, eligibleBase: parseFloat($('el-base').value) || 0, nonprofitOver500k: $('el-np').checked, formSubmittedAt: $('el-form').value || '', status: 'Pending' }, 'Added advance eligibility for FY' + fy]; },
    adv(f) { const g = cur(); if (!g) return null; const fy = +$('av-fy').value; const method = $('av-method').value; const amount = parseFloat($('av-amt').value) || 0; if (amount <= 0) { toast('Enter the amount.', true); return null; } return ['advances', { title: 'FY' + fy + ' · ' + method + ' · ' + g.name, grantId: g.id, fy, method, amount, requestedAt: $('av-req').value || today(), plannedIssue: $('av-plan').value || '', purpose: $('av-purpose').value.trim() }, 'Requested a ' + method.toLowerCase() + ' of ' + money(amount) + ' for FY' + fy]; },
    recoup(f) { const g = cur(); if (!g) return null; const amount = parseFloat($('rc-amt').value) || 0; if (amount <= 0) { toast('Enter the amount.', true); return null; } return ['recoup', { title: $('rc-type').value + ' · ' + g.name, grantId: g.id, type: $('rc-type').value, fy: +$('rc-fy').value, determinedAt: $('rc-det').value || today(), amount, status: 'Open' }, 'Recoupment added: ' + money(amount)]; },
    mtg(f) { const g = cur(); if (!g) return null; const date = $('mt-date').value; if (!date) { toast('Enter the meeting date.', true); return null; } return ['meetings', { title: $('mt-type').value + ' · ' + date + ' · ' + g.name, grantId: g.id, subId: $('mt-sub').value, date, type: $('mt-type').value, attendees: $('mt-att').value.trim(), notes: $('mt-notes').value.trim(), followUps: $('mt-fu').value.trim(), followUpDue: $('mt-fud').value || '', status: 'Held' }, 'Logged a ' + $('mt-type').value.toLowerCase() + ' on ' + date, async (doc) => { if (doc.subId) { const s = A.subs.find((x) => x.id === doc.subId); if (s && (!s.lastMonitored || s.lastMonitored < doc.date)) await upd('subs', s.id, { lastMonitored: doc.date }); } }]; },
    calc(f) { const g = cur(); if (!g) return null; const period = $('ic-period').value; if (!/^\d{4}-\d{2}$/.test(period)) { toast('Choose the reporting month.', true); return null; } if (mine('indirectcalc', g).some((x) => x.period === period)) { toast('That month already has a calculation.', true); ui.calcPeriod = period; return null; } ui.calcPeriod = period; return ['indirectcalc', { title: period + ' · ' + g.name, grantId: g.id, period, subawards: {} }, 'Added the indirect calculation for ' + period]; },
    ins(f) { const g = cur(); if (!g) return null; const party = $('in2-party').value.trim(); if (!party) { toast('Enter the party.', true); return null; } return ['insurance', { party, grantId: g.id, coverage: 'Commercial general liability', executedAt: $('in2-exec').value || '', expires: $('in2-exp').value || '', status: 'Certificate needed' }, 'Added insurance record for ' + party]; },
  };

  document.addEventListener('click', (e) => {
    const t = e.target; if (!t.closest || !A) return;
    if (t.closest('#tabNav,#phaseNav')) { setTimeout(render, 0); return; }
    const el = t.closest('[data-pa]'); if (!el || el.disabled) return;
    const fn = ACT[el.dataset.pa]; if (fn) fn(el);
  });
  document.addEventListener('submit', (e) => {
    const f = e.target; if (!f.classList || !f.classList.contains('pform') || !A) return;
    if (f.dataset.pf === 'acc-add') { e.preventDefault(); const b = { name: $('ac-name').value.trim(), email: $('ac-email').value.trim().toLowerCase(), role: $('ac-role').value, password: $('ac-pw').value }; if (!b.name || !b.email || !b.password) { toast('Enter the name, email and an initial password.', true); return; } accRun(async () => { await accCall('POST', '/users', b); f.reset(); }, 'Added ' + b.name + '. Give them the initial password. They will choose their own at first sign-in.'); return; }
    if (f.dataset.pf === 'acc-reset') { e.preventDefault(); const b = { email: $('rs-email').value, password: $('rs-pw').value }; if (!b.email || !b.password) { toast('Choose the person and enter a new initial password.', true); return; } accRun(async () => { await accCall('POST', '/users/reset', b); ui.resetEmail = ''; f.reset(); }, 'Password reset for ' + b.email + '. They must choose a new one at next sign-in.'); return; }
    e.preventDefault();
    const fn = FORMS[f.dataset.pf]; if (!fn || !canWrite()) return;
    run(async () => { const r = fn(f); if (!r) return; const ref = await col(r[0]).add(r[1]); if (r[3]) await r[3](r[1], ref); if (r[2]) log(r[1].grantId || '', r[2]); f.reset(); render(); });
  });
  let actT = null;
  document.addEventListener('input', (e) => { if (e.target && e.target.id === 'pol-actor') { actorName = e.target.value; try { localStorage.setItem('cchActor', actorName); } catch (x) {} clearTimeout(actT); actT = setTimeout(render, 250); } });
  document.addEventListener('change', (e) => {
    const t = e.target; if (!t || !A) return;
    if (t.id === 'pol-actor') { render(); return; }
    if (t.id === 'pol-actdate') { ui.actDate = t.value && t.value !== A.today ? t.value : ''; render(); return; }
    if (t.id === 'doc-type') { ui.docType = t.value; ui.docRec = ''; render(); return; }
    if (t.id === 'doc-rec') { ui.docRec = t.value; render(); return; }
    const pc = t.dataset && t.dataset.pc;
    if (pc === 'acc-role') { accRun(() => accCall('POST', '/users/update', { email: t.dataset.email, role: t.value }), 'Role changed.'); return; }
    if (!pc || !canWrite()) return;
    if (pc === 'pkg-chk') run(async () => { const p = find('epackages', t.dataset.id); if (!p) return; await upd('epackages', p.id, { chk: Object.assign({}, p.chk || {}, { [t.dataset.key]: t.checked }) }); });
    else if (pc === 'pkg-rev') run(async () => { const p = find('epackages', t.dataset.id); if (!p) return; await upd('epackages', p.id, { rev: Object.assign({}, p.rev || {}, { [t.dataset.key]: t.value }) }); });
    else if (pc === 'calc-sub') run(async () => { const r = find('indirectcalc', t.dataset.id); if (!r) return; const sub = Object.assign({}, r.subawards || {}); if (t.value === '') delete sub[t.dataset.sub]; else sub[t.dataset.sub] = Math.max(0, parseFloat(t.value) || 0); await upd('indirectcalc', r.id, { subawards: sub }); });
    else if (pc === 'rule') run(async () => { const cur2 = Object.assign({}, (A.settings && A.settings.policy) || {}); cur2[t.dataset.key] = t.value; await col('settings').doc('policy').set(cur2); log('', 'Policy setting changed: ' + t.dataset.key + ' = ' + t.value); });
  });

  // ================= WIRING =================
  const RENDER = { 'pol-dash': [dash, 'polDashBody'], 'pol-profile': [profile, 'polProfileBody'], 'pol-packages': [packages, 'polPackagesBody'], 'pol-advances': [advances, 'polAdvancesBody'], 'pol-recoup': [recoup, 'polRecoupBody'], 'pol-monitor': [monitor, 'polMonitorBody'], 'pol-indirect': [indirect, 'polIndirectBody'], 'pol-insurance': [insurance, 'polInsuranceBody'], 'pol-closeout': [closeout, 'polCloseoutBody'], 'pol-docs': [docs, 'polDocsBody'], 'pol-rules': [rules, 'polRulesBody'], 'pol-people': [people, 'polPeopleBody'] };
  function render() {
    if (!A || !A.db) return; const p = document.querySelector('.panel.active'); if (!p) return;
    const r = RENDER[p.id.replace('panel-', '')]; if (!r) return;
    // Only the open tab keeps its markup, so ids (like the "Acting as" box) stay unique on the page.
    Object.keys(RENDER).forEach((k) => { if (RENDER[k] !== r) { const o = $(RENDER[k][1]); if (o && o.innerHTML) { o.innerHTML = ''; o.__last = ''; } } });
    const box = $(r[1]); if (box) try { r[0](box); } catch (e) { console.error('policy tab', e); box.innerHTML = '<div class="card"><p class="empty">This tab hit an error. Reload the page. (' + esc(e.message) + ')</p></div>'; }
  }
  let tmr = null; const schedule = () => { clearTimeout(tmr); tmr = setTimeout(() => { render(); try { portfolio(); } catch (e) {} }, 40); };
  window.CCHPolicyUI = { ctx: () => ctx(), who: () => who(), render: () => { if (A) render(); }, portfolio: () => { if (A) portfolio(); }, briefLines: () => (A && A.db ? briefLines() : []), _state: () => ({ D, ui, ME }) };
  window.addEventListener('hashchange', () => setTimeout(render, 0));

  function start() {
    fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => { ME = { name: j.name || 'CCH user', role: j.role, pr: j.pr || 'open', mode: j.mode || 'open', uid: j.uid || '' }; window.CCH_ME = ME; schedule(); }).catch(() => {});
    COLL.forEach((c) => { try { col(c).onSnapshot((s) => { D[c] = s.docs.map((d) => Object.assign({ id: d.id }, d.data())); schedule(); }, (e) => console.error(c, e)); } catch (e) { console.error(c, e); } });
    schedule();
  }
  let tries = 0; const wait = setInterval(() => { if (window.CCHApp && window.CCHApp.db) { clearInterval(wait); A = window.CCHApp; start(); } else if (++tries > 300) clearInterval(wait); }, 120);
})();
