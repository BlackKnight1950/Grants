/* Start Here: Compliance, All Awards and Who To Ask.
 *
 * A program lead with no coordinator has to know what federal, State and County money each require. The rules live in
 * compliance-rules.js. This file shows them: one list per award (what is overdue, what is coming, what needs input),
 * one table across every award, and a short directory of which office handles what.
 */
(function () {
  'use strict';
  let A = null; const CC = () => window.CCHCompliance;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (s == null ? '' : String(s)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { lead: '', cost: -1, showDone: false, showLater: false };
  // How fresh are the rules, and has anyone at CCH reviewed them? (recorded in Admin > Audit & Security)
  const RV = { at: 0, d: null };
  function loadRules() { if (!window.CCHApi || Date.now() - RV.at < 60000) return; RV.at = Date.now(); window.CCHApi('GET', '/api/rules').then((r) => { if (r.ok) { RV.d = r.data; const el = $('complianceBody'); if (el) el.__last = ''; draw(); } }); }
  function rulesBanner() {
    const d = RV.d; if (!d) return '';
    const days = d.review.reviewedAt ? Math.round((Date.parse(d.today + 'T00:00:00Z') - Date.parse(d.review.reviewedAt + 'T00:00:00Z')) / 86400000) : null;
    if (days == null) return '<div class="banner warn" style="margin-top:10px;"><b>Rules version ' + esc(d.meta.version) + ' (' + esc(d.meta.updated) + ').</b> Built from public sources. No one at CCH has recorded a review yet, so treat this as a planning aid and check anything important with Grants Finance, Legal or your program officer. A Grants Admin records a review in Admin &gt; Audit &amp; Security.</div>';
    if (days > d.meta.reviewEveryDays) return '<div class="banner warn" style="margin-top:10px;"><b>Rules review is due.</b> Last reviewed by ' + esc(d.review.reviewedBy) + ' on ' + esc(d.review.reviewedAt) + ' (' + days + ' days ago). Rules change; ask for a fresh review.</div>';
    return '<div class="banner good" style="margin-top:10px;"><b>Rules version ' + esc(d.meta.version) + '.</b> Reviewed by ' + esc(d.review.reviewedBy) + ' on ' + esc(d.review.reviewedAt) + (d.review.version && d.review.version !== d.meta.version ? '. <b>The rules have changed since that review.</b>' : '.') + '</div>';
  }
  const pill = (cls, t) => '<span class="pill ' + cls + '">' + esc(t) + '</span>';
  const ST = { overdue: ['red', 'Late'], due: ['yellow', 'Due soon'], open: ['yellow', 'Needs you'], later: ['grey', 'Coming up'], ok: ['green', 'Done'], na: ['grey', 'Not applicable'] };
  const FREQ_MAP = { 'Twice a year': 'Semiannual', Annual: 'Annual', Quarterly: 'Quarterly', Once: 'One-time' };
  const activePanel = () => { const p = document.querySelector('.panel.active'); return p ? p.id.replace('panel-', '') : ''; };
  const curGrant = () => A.grants.find((g) => g.id === A.sel) || A.grants[0] || null;
  const who = () => { try { return (window.CCHPolicyUI && window.CCHPolicyUI.who && window.CCHPolicyUI.who()) || ''; } catch (e) { return ''; } };
  const fd = (d) => (d && A.fd ? A.fd(d) : (d || ''));

  const ctxFor = (g) => ({
    today: A.today, g, org: (A.settings && A.settings.org) || {},
    subs: (A.subs || []).filter((s) => s.grantId === g.id), reports: (A.reports || []).filter((r) => r.grantId === g.id),
    timeeffort: (A.timeeffort || []).filter((t) => t.grantId === g.id), obligations: (A.obligations || []).filter((o) => o.grantId === g.id), amendments: A.amendments || []
  });
  const evalGrant = (g) => CC().evaluate(ctxFor(g));
  const standing = () => {
    const gs = A.grants; const agg = { state: false, federal: false, direct: false };
    gs.forEach((g) => { const d = CC().detect(g); agg.state = agg.state || d.state; agg.federal = agg.federal || d.federal; agg.direct = agg.direct || d.direct; });
    return (agg.state || agg.federal) ? CC().orgItems((A.settings && A.settings.org) || {}, A.today, agg) : [];
  };

  // ---------------------------------------------------------------- shown on "What To Do Next"
  function guideItems() {
    if (!A || !CC()) return [];
    const out = [];
    standing().forEach((x) => { if (['overdue', 'due', 'open'].includes(x.status)) out.push({ sev: x.status === 'overdue' ? 3 : (x.status === 'due' ? 2 : 1), grantId: '', grant: 'All federal and State awards', kind: 'Compliance', text: x.title, why: x.why, tab: 'compliance', due: x.due || '' }); });
    A.grants.forEach((g) => {
      evalGrant(g).items.filter((x) => x.scope !== 'org' && ['overdue', 'due', 'open'].includes(x.status)).forEach((x) => out.push({ sev: x.status === 'overdue' ? 3 : (x.status === 'due' ? 2 : 1), grantId: g.id, grant: g.name, kind: 'Compliance', text: x.title, why: x.why, tab: 'compliance', due: x.due || '' }));
    });
    return out;
  }
  window.CCHComplianceUI = { guideItems };

  // ---------------------------------------------------------------- Compliance (one award)
  function itemRow(it, g) {
    const st = ST[it.status] || ST.open; const w = A.canWrite;
    const acts = [];
    if (it.manual && w && it.status !== 'ok' && it.status !== 'na') {
      acts.push('<button class="ghost" type="button" data-cx="done" data-key="' + esc(it.key) + '" data-period="' + esc(it.period || '') + '" data-title="' + esc(it.title) + '" data-gid="' + esc(g.id) + '">Mark done</button>');
      acts.push('<button class="ghost" type="button" data-cx="na" data-key="' + esc(it.key) + '" data-period="' + esc(it.period || '') + '" data-title="' + esc(it.title) + '" data-gid="' + esc(g.id) + '">Does not apply</button>');
    }
    if (it.manual && w && (it.status === 'ok' || it.status === 'na')) {
      const r = (A.obligations || []).find((o) => o.grantId === g.id && o.key === it.key && (o.period || '') === (it.period || ''));
      if (r) acts.push('<button class="ghost" type="button" data-cx="undo" data-id="' + esc(r.id) + '">Reopen</button>');
    }
    if (it.tab && it.tab !== 'compliance' && it.status !== 'ok') acts.push('<button class="ghost" type="button" data-go="' + esc(it.tab) + '">Open the tab</button>');
    return '<div style="display:flex; gap:12px; justify-content:space-between; flex-wrap:wrap; padding:12px 0; border-top:1px solid var(--border);"><div style="flex:1; min-width:280px;">'
      + '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' + pill(st[0], st[1]) + '<b>' + esc(it.title) + '</b>' + (it.verify ? '<span class="small muted" title="Check this against your agreement">(confirm in your agreement)</span>' : '') + '</div>'
      + '<div class="small" style="margin-top:4px;">' + esc(it.why || '') + (it.due && it.status !== 'ok' ? ' <span class="muted">Date: ' + esc(fd(it.due)) + '</span>' : '') + '</div>'
      + '<div class="small muted" style="margin-top:4px;">' + esc(it.what) + '</div>'
      + '<div class="small muted" style="margin-top:2px;">Source: ' + esc(it.cite) + (it.owner ? ' · Who: ' + esc(it.owner) : '') + '</div></div>'
      + '<div style="display:flex; gap:8px; align-items:flex-start; flex-wrap:wrap;">' + acts.join('') + '</div></div>';
  }
  const orgFld = (k, label, type, ph) => { const o = (A.settings && A.settings.org) || {}; return '<div class="field" style="flex:1; min-width:200px;"><label>' + esc(label) + '</label><input type="' + (type || 'text') + '" data-corg="' + k + '" value="' + esc(o[k] == null ? '' : o[k]) + '" placeholder="' + esc(ph || '') + '" ' + (A.canWrite ? '' : 'disabled') + '></div>'; };

  function renderCompliance(el) {
    loadRules();
    const g = curGrant();
    if (!g) { el.innerHTML = '<div class="card"><p class="empty">Add an award first. The rules that apply to it will be listed here.</p></div>'; return; }
    const ev = evalGrant(g); const det = ev.det; const sm = ev.summary;
    const chips = []; if (det.county) chips.push('County Financial Management Policy'); if (det.federal) chips.push('Federal Uniform Guidance (2 CFR 200)'); if (det.state) chips.push('Illinois GATA'); if (det.program === 'sor') chips.push('SOR program terms'); if (det.program === 'remediation') chips.push('Opioid settlement uses');
    const itemsAward = ev.items.filter((x) => x.scope !== 'org');
    const now = itemsAward.filter((x) => ['overdue', 'due', 'open'].includes(x.status)).sort((a, b) => b.rank - a.rank || (a.due || '9').localeCompare(b.due || '9'));
    const later = itemsAward.filter((x) => x.status === 'later'); const done = itemsAward.filter((x) => x.status === 'ok' || x.status === 'na');
    const sOrg = standing(); const orgNow = sOrg.filter((x) => ['overdue', 'due', 'open'].includes(x.status)).length;
    const mineNames = new Set((A.reports || []).filter((r) => r.grantId === g.id).map((r) => (r.name || '').toLowerCase()));
    const sugg = CC().suggestedReports(g).map((x, i) => ({ x, i })).filter((r) => !mineNames.has(r.x.name.toLowerCase()));
    const county = det.county ? '<div class="banner good" style="margin-top:10px;">County money also follows the County Financial Management Policy. Those items are on <a href="#" data-go="pol-dash">County Policy</a> and in <a href="#" data-go="forms">Forms</a>.</div>' : '';
    let h = '<div class="stack">';
    h += '<div class="card"><h2 style="margin-bottom:6px;">Compliance: ' + esc(g.name) + '</h2>'
      + '<p style="margin:0 0 8px;">What this award requires of you, and where you stand. The app picks the rules from the fund source and program on the <a href="#" data-go="pol-profile">Award Profile</a>.</p>'
      + (chips.length ? '<div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:8px;">' + chips.map((c) => pill('grey', c)).join('') + '</div>' : '')
      + rulesBanner()
      + (det.confirm.map((q) => '<div class="banner warn" style="margin-top:8px;">' + esc(q) + ' <a href="#" data-go="pol-profile">Open the Award Profile</a></div>').join(''))
      + '<div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:10px;"><div class="banner ' + (sm.overdue ? 'bad' : 'good') + '" style="flex:1; min-width:150px;"><b>' + sm.overdue + '</b> late</div><div class="banner ' + (sm.due ? 'warn' : 'good') + '" style="flex:1; min-width:150px;"><b>' + sm.due + '</b> due in 30 days</div><div class="banner ' + (sm.open ? 'warn' : 'good') + '" style="flex:1; min-width:150px;"><b>' + sm.open + '</b> need your input</div>' + (orgNow ? '<div class="banner warn" style="flex:1; min-width:150px;"><b>' + orgNow + '</b> CCH-wide <a href="#" data-go="compliance" data-scroll="cx-standing">(below)</a></div>' : '') + '</div>'
      + county + '</div>';
    h += '<div class="card"><h2 style="margin-bottom:6px;">Do these</h2>' + (now.length ? now.map((x) => itemRow(x, g)).join('') : '<p class="empty">Nothing is late or needs input for this award.</p>') + '</div>';
    if (later.length) h += '<div class="card"><h2 style="margin-bottom:6px;">Coming up</h2>' + later.map((x) => itemRow(x, g)).join('') + '</div>';
    if (sugg.length) {
      h += '<div class="card"><h2 style="margin-bottom:6px;">Reports this kind of award usually needs</h2><p class="small muted" style="margin-bottom:8px;">Check each against your agreement, enter its first due date, and add it to the Reports calendar. If it does not apply, ignore it.</p>'
        + sugg.map((r) => '<div style="display:flex; gap:12px; justify-content:space-between; flex-wrap:wrap; align-items:flex-end; padding:10px 0; border-top:1px solid var(--border);"><div style="flex:1; min-width:260px;"><b>' + esc(r.x.name) + '</b> <span class="small muted">' + esc(r.x.freq) + '</span><div class="small muted">' + esc(r.x.why) + ' Source: ' + esc(r.x.cite) + '</div></div>'
          + '<div style="display:flex; gap:8px; align-items:flex-end;"><div class="field"><label>First due date</label><input type="date" data-rdue="' + r.i + '" ' + (A.canWrite ? '' : 'disabled') + '></div><button class="ghost" type="button" data-cx="addrep" data-i="' + r.i + '" ' + (A.canWrite ? '' : 'disabled') + '>Add to calendar</button></div></div>').join('') + '</div>';
    }
    h += '<div class="card" id="cx-standing"><h2 style="margin-bottom:6px;">CCH standing (applies to every federal and State award)</h2><p class="small muted" style="margin-bottom:10px;">These belong to the organization, so enter them once. Ask CCH Finance if you do not know them.</p>'
      + (sOrg.length ? sOrg.map((x) => itemRow(x, g)).join('') : '<p class="empty">None of your awards are federal or State money, so nothing is needed here.</p>')
      + '<div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:12px;">' + orgFld('uei', 'Unique Entity ID (UEI)', 'text') + orgFld('samExpires', 'SAM.gov registration expires', 'date') + orgFld('gataChecked', 'GATA registration and pre-qualification last confirmed', 'date') + orgFld('icqDate', 'Internal Controls Questionnaire (ICQ) last completed', 'date') + orgFld('icresDate', 'Indirect cost rate election made on', 'date') + '</div></div>';
    h += '<div class="card"><h2 style="margin-bottom:6px;">Can I charge this to the award?</h2><p class="small muted" style="margin-bottom:8px;">A quick check against the federal cost principles. Your agreement and the funder\'s answer in writing come first.</p>'
      + '<div class="field" style="max-width:420px;"><label>What do you want to buy or pay for?</label><select id="cx-cost"><option value="-1">Choose one</option>' + CC().COSTS.map((c, i) => '<option value="' + i + '"' + (S.cost === i ? ' selected' : '') + '>' + esc(c.k) + '</option>').join('') + '</select></div><div id="cx-cost-out" style="margin-top:10px;">' + costOut(S.cost, g) + '</div></div>';
    if (done.length) h += '<div class="card"><details' + (S.showDone ? ' open' : '') + '><summary style="cursor:pointer;"><b>Done or not applicable (' + done.length + ')</b></summary>' + done.map((x) => itemRow(x, g)).join('') + '</details></div>';
    h += '<p class="small muted">A planning aid built from public rules as of ' + esc(CC().AS_OF) + ': 2 CFR 200 as revised effective Oct 1, 2024, Illinois GATA (44 Ill. Adm. Code 7000), and the State\'s program pages. It is not legal advice and it does not replace your award agreement, which controls. Items marked "confirm in your agreement" depend on terms the app cannot see.</p></div>';
    el.innerHTML = h;
  }
  function costOut(i, g) {
    const c = CC().COSTS[i]; if (!c) return '<span class="muted small">Pick an item to see the rule.</span>';
    const v = { ok: ['green', 'Usually allowable'], ask: ['yellow', 'Ask first'], no: ['red', 'Not allowable'] }[c.v];
    let extra = ''; if (/threshold/i.test(c.k) || /Equipment/.test(c.k)) extra = '<div class="small muted" style="margin-top:4px;">For this award the equipment threshold is $' + CC().equipmentThreshold(g).toLocaleString('en-US') + ' per unit.</div>';
    return pill(v[0], v[1]) + ' <b>' + esc(c.k) + '</b><div style="margin-top:6px;">' + esc(c.t) + '</div>' + extra + '<div class="small muted" style="margin-top:4px;">Source: ' + esc(c.c) + '</div>';
  }

  // ---------------------------------------------------------------- All Awards
  function renderAll(el) {
    if (!A.grants.length) { el.innerHTML = '<div class="card"><p class="empty">No awards yet.</p></div>'; return; }
    const rows = A.grants.map((g) => { const ev = evalGrant(g); const it = ev.items.filter((x) => x.scope !== 'org'); const rp = (A.reports || []).filter((r) => r.grantId === g.id && !['Submitted', 'Accepted'].includes(r.status) && r.due).sort((a, b) => a.due.localeCompare(b.due))[0];
      const risks = (A.risks || []).filter((r) => r.grantName === g.name && !/closed|resolved/i.test(r.status || '')).length; return { g, ev, det: ev.det, od: it.filter((x) => x.status === 'overdue').length, due: it.filter((x) => x.status === 'due').length, open: it.filter((x) => x.status === 'open').length, rp, risks, lead: g.programLead || g.manager || '' }; });
    const leads = Array.from(new Set(rows.map((r) => r.lead || '(none entered)'))).sort();
    const shown = rows.filter((r) => !S.lead || (r.lead || '(none entered)') === S.lead).sort((a, b) => (b.od - a.od) || (b.due - a.due) || (b.open - a.open));
    const tot = shown.reduce((s, r) => ({ od: s.od + r.od, due: s.due + r.due, open: s.open + r.open, amt: s.amt + (+r.g.amount || 0) }), { od: 0, due: 0, open: 0, amt: 0 });
    const sOrg = standing(); const orgNow = sOrg.filter((x) => ['overdue', 'due', 'open'].includes(x.status));
    const stat = (n, l, bad) => '<div class="stat"><div class="num ' + (bad ? 'bad' : '') + '">' + n + '</div><div class="muted small">' + l + '</div></div>';
    el.innerHTML = '<div class="stack"><div class="card"><h2 style="margin-bottom:6px;">All awards</h2><p style="margin:0 0 10px;">Every award CCH runs through this app, the rules that apply, and what needs attention. Pick a program lead to see just their awards.</p>'
      + '<div class="field" style="max-width:300px;"><label>Program lead</label><select id="aw-lead"><option value="">Everyone</option>' + leads.map((l) => '<option value="' + esc(l) + '"' + (S.lead === l ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></div>'
      + '<div class="grid-stats" style="margin-top:12px;">' + stat(shown.length, 'Awards') + stat('$' + Math.round(tot.amt).toLocaleString('en-US'), 'Total awarded') + stat(tot.od, 'Items late', tot.od) + stat(tot.due, 'Due in 30 days', tot.due) + stat(tot.open, 'Need your input', tot.open) + '</div>'
      + (orgNow.length ? '<div class="banner warn" style="margin-top:10px;"><b>' + orgNow.length + '</b> CCH-wide item' + (orgNow.length > 1 ? 's' : '') + ' need attention (SAM.gov, GATA, indirect election). <a href="#" data-go="compliance">Open Compliance</a></div>' : '') + '</div>'
      + '<div class="card"><div class="scroll"><table><tr><th>Award</th><th>Program lead</th><th>Rules</th><th>Ends</th><th>Spent</th><th>Next funder report</th><th>Compliance</th><th>Risks</th><th></th></tr>'
      + shown.map((r) => { const g = r.g; const end = g.endDate || g.totalEnd || ''; const left = end ? Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(A.today + 'T00:00:00Z')) / 86400000) : null; const sp = (+g.amount ? Math.round((+g.spentToDate || 0) / +g.amount * 100) : 0);
        const rules = [r.det.county ? 'County' : '', r.det.federal ? 'Federal' : '', r.det.state ? 'GATA' : ''].filter(Boolean).join(' · ') || '<span class="flag-warn">fund source?</span>';
        return '<tr><td><b>' + esc(g.name) + '</b><div class="small muted">' + esc(g.funder || '') + '</div></td><td>' + (r.lead ? esc(r.lead) : '<span class="muted">not entered</span>') + '</td><td class="small">' + rules + '</td>'
          + '<td>' + (end ? esc(fd(end)) + '<div class="small ' + (left != null && left < 90 ? 'flag-warn' : 'muted') + '">' + (left < 0 ? 'ended' : left + ' days') + '</div>' : '—') + '</td><td>' + sp + '%</td>'
          + '<td>' + (r.rp ? esc(fd(r.rp.due)) + '<div class="small ' + (r.rp.due < A.today ? 'flag-bad' : 'muted') + '">' + esc(r.rp.name) + '</div>' : '<span class="muted">none on calendar</span>') + '</td>'
          + '<td>' + (r.od ? pill('red', r.od + ' late') + ' ' : '') + (r.due ? pill('yellow', r.due + ' soon') + ' ' : '') + (r.open ? pill('yellow', r.open + ' need input') : '') + (!r.od && !r.due && !r.open ? pill('green', 'On track') : '') + '</td>'
          + '<td>' + (r.risks || '—') + '</td><td><button class="ghost" type="button" data-open="compliance|' + esc(g.id) + '">Open</button></td></tr>'; }).join('')
      + '</table></div></div></div>';
  }

  // ---------------------------------------------------------------- Who To Ask
  function renderWho(el) {
    const dir = (A.settings && A.settings.directory) || {};
    el.innerHTML = '<div class="stack"><div class="card"><h2 style="margin-bottom:6px;">Who to ask</h2><p style="margin:0 0 10px;">Grants work crosses several offices that do not talk to each other. This is which office handles what, and how to reach it. Type the contact once and it is saved for everyone.</p>'
      + '<div class="scroll"><table><tr><th>Office</th><th>Ask them about</th><th>How to reach them</th><th>Contact name</th><th>Email or phone</th></tr>'
      + CC().OFFICES.map((o) => { const d = dir[o.id] || {}; const dis = A.canWrite ? '' : 'disabled';
        const route = /App Connection/.test(o.route) ? '<a href="#" data-go="connsubmit">' + esc(o.route) + '</a>' : (/Board and Lead/.test(o.route) ? '<a href="#" data-go="calendar">' + esc(o.route) + '</a>' : esc(o.route));
        return '<tr><td><b>' + esc(o.office) + '</b></td><td class="small">' + esc(o.for) + '</td><td class="small">' + route + '</td><td><input type="text" data-dir="' + o.id + '|name" value="' + esc(d.name || '') + '" ' + dis + '></td><td><input type="text" data-dir="' + o.id + '|contact" value="' + esc(d.contact || '') + '" ' + dis + '></td></tr>'; }).join('')
      + '</table></div></div></div>';
  }

  // ---------------------------------------------------------------- drawing
  function draw() {
    if (!A || !CC()) return; const p = activePanel();
    const map = { compliance: ['complianceBody', renderCompliance], allawards: ['allAwardsBody', renderAll], whoask: ['whoAskBody', renderWho] };
    const m = map[p]; if (!m) return; const el = $(m[0]); if (!el) return;
    const ae = document.activeElement; if (ae && el.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.type !== 'checkbox' && el.__last) return;
    const tmp = document.createElement('div'); m[1](tmp); const html = tmp.innerHTML;
    if (el.__last === html) return; el.__last = html; el.innerHTML = html;
  }
  const toast = (m, bad) => { try { const t = document.getElementById('toast'); if (t) { t.textContent = m; t.className = 'toast show' + (bad ? ' bad' : ''); setTimeout(() => { t.className = 'toast'; }, 3500); return; } } catch (e) { /* fall through */ } console.log(m); };
  const saveOrg = (k, v) => { const cur = Object.assign({}, (A.settings && A.settings.org) || {}); cur[k] = v; if (A.settings) A.settings.org = cur; return A.db.collection('settings').doc('org').set(cur); };

  document.addEventListener('click', (e) => {
    if (!A) return;
    const go = e.target.closest('[data-go]'); if (go && go.closest('#complianceBody, #allAwardsBody, #whoAskBody')) { e.preventDefault(); const t = go.dataset.go; if (t === 'compliance' && go.dataset.scroll) { const x = $(go.dataset.scroll); if (x) x.scrollIntoView({ behavior: 'smooth' }); } else A.setTab(t); return; }
    const op = e.target.closest('[data-open]'); if (op && op.closest('#allAwardsBody')) { const [tab, gid] = op.dataset.open.split('|'); if (gid) A.selectGrant(gid); A.setTab(tab); return; }
    const b = e.target.closest('[data-cx]'); if (!b || !A.canWrite) return; const d = b.dataset;
    if (d.cx === 'done') { A.db.collection('obligations').add({ title: d.title, grantId: d.gid, key: d.key, period: d.period, doneAt: A.today, by: who(), note: '', na: false }).then(() => { A.logAct && A.logAct(d.gid, 'Compliance item done: ' + d.title); draw(); }).catch((x) => toast(x.message, true)); }
    if (d.cx === 'na') { const why = window.prompt('Why does this not apply? (a few words)', ''); if (why === null) return; A.db.collection('obligations').add({ title: d.title, grantId: d.gid, key: d.key, period: d.period, doneAt: '', by: who(), note: why.trim(), na: true }).then(() => { A.logAct && A.logAct(d.gid, 'Compliance item marked not applicable: ' + d.title); draw(); }).catch((x) => toast(x.message, true)); }
    if (d.cx === 'undo') { A.db.collection('obligations').doc(d.id).delete().then(draw).catch((x) => toast(x.message, true)); }
    if (d.cx === 'addrep') {
      const g = curGrant(); const s = CC().suggestedReports(g)[+d.i]; const inp = document.querySelector('[data-rdue="' + d.i + '"]'); if (!g || !s) return;
      if (!inp || !inp.value) { toast('Enter the first due date from your agreement.', true); return; }
      A.db.collection('reports').add({ grantId: g.id, name: s.name, freq: FREQ_MAP[s.freq] || 'One-time', due: inp.value, owner: g.programLead || '', status: 'Not started', submittedAt: '' }).then(() => { A.logAct && A.logAct(g.id, 'Added report to calendar: ' + s.name); draw(); }).catch((x) => toast(x.message, true));
    }
  });
  document.addEventListener('change', (e) => {
    if (!A) return; const t = e.target;
    if (t.id === 'cx-cost') { S.cost = +t.value; const o = $('cx-cost-out'); const g = curGrant(); if (o && g) o.innerHTML = costOut(S.cost, g); return; }
    if (t.id === 'aw-lead') { S.lead = t.value; const el = $('allAwardsBody'); if (el) { el.__last = ''; } draw(); return; }
    if (t.dataset && t.dataset.corg && A.canWrite) { saveOrg(t.dataset.corg, t.value.trim()).then(() => { const el = $('complianceBody'); if (el) el.__last = ''; draw(); }).catch((x) => toast(x.message, true)); return; }
    if (t.dataset && t.dataset.dir && A.canWrite) { const [id, f] = t.dataset.dir.split('|'); const cur = Object.assign({}, (A.settings && A.settings.directory) || {}); cur[id] = Object.assign({}, cur[id] || {}, { [f]: t.value.trim() }); if (A.settings) A.settings.directory = cur; A.db.collection('settings').doc('directory').set(cur).catch((x) => toast(x.message, true)); }
  });
  const gs = document.getElementById('gsel'); if (gs) gs.addEventListener('change', () => setTimeout(() => { const el = $('complianceBody'); if (el) el.__last = ''; draw(); }, 0));
  window.addEventListener('hashchange', () => setTimeout(draw, 0));
  function start() {
    ['grants', 'subs', 'reports', 'timeeffort', 'obligations', 'settings', 'risks'].forEach((c) => { try { A.db.collection(c).onSnapshot(() => setTimeout(draw, 300), () => {}); } catch (e) { /* the tab still works without live refresh */ } });
    setInterval(() => { if (!document.hidden) draw(); }, 5000);
    draw();
  }
  let tries = 0; const wait = setInterval(() => { if (window.CCHApp && window.CCHApp.db) { clearInterval(wait); A = window.CCHApp; start(); } else if (++tries > 300) clearInterval(wait); }, 120);
})();
