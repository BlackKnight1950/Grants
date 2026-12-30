/* Start Here: "What to do next" and "Forms".
 *
 * This app stands in for a project coordinator. The two screens here answer the program lead's two questions:
 *   1. What do I need to do next, in plain words?
 *   2. Which County forms do I need to send, and can you fill them in for me?
 * The server does the filling (lib/forms.js). This file only shows the list and the download buttons.
 */
(function () {
  'use strict';
  let A = null;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (s == null ? '' : String(s)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { cat: null, catKey: '', due: [], dueAt: 0, err: '', busy: false, sub: '', pick: {}, showAll: false, removeSel: {}, removeMsg: '', removeArm: false };
  const STATUS = { late: ['red', 'Late'], now: ['red', 'Do now'], soon: ['yellow', 'Coming up'], later: ['grey', 'Later'], optional: ['grey', 'Only if needed'], done: ['green', 'Done'], na: ['grey', 'Not required'] };
  const pill = (cls, t) => '<span class="pill ' + cls + '">' + esc(t) + '</span>';
  const GO = { org: ['forms', 'Your details (below)'], award: ['pol-profile', 'Award Profile'], advances: ['pol-advances', 'Advances'], insurance: ['pol-insurance', 'Insurance'], recoup: ['pol-recoup', 'Recoupment'], closeout: ['pol-closeout', 'Closeout'], budget: ['budget', 'Budget'], cash: ['cash', 'Invoices & Drawdowns'], requests: ['requests', 'Requests & Staffing'] };
  const ORG = [['orgName', 'Organization name', 'Cook County Health'], ['deptName', 'County department name', 'Cook County Health'], ['deptNo', 'County department number', ''], ['uei', 'Unique Entity ID (UEI)', ''], ['supplierId', 'Supplier / grantee ID', ''], ['address', 'Address', ''],
    ['contactName', 'Department contact name', ''], ['contactTitle', 'Contact title', ''], ['contactEmail', 'Contact email', ''], ['contactPhone', 'Contact phone', ''], ['cfoName', 'Chief financial officer (or equivalent)', ''], ['cfoTitle', 'CFO title', ''], ['fiscalLeadName', 'Fiscal lead name', '']];

  const api = (url) => fetch(url, { credentials: 'same-origin' }).then((r) => r.json().then((j) => { if (!r.ok) throw new Error(j.error || ('Error ' + r.status)); return j; }));
  const post = (url, body) => fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'cch' }, body: JSON.stringify(body) }).then((r) => r.json().then((j) => { if (!r.ok) throw new Error(j.error || ('Error ' + r.status)); return j; }));
  const curGrant = () => A.grants.find((g) => g.id === A.sel) || A.grants[0] || null;
  const activePanel = () => { const p = document.querySelector('.panel.active'); return p ? p.id.replace('panel-', '') : ''; };

  // ---------------------------------------------------------------- loading
  let loadTimer = null;
  function load(force) {
    const g = curGrant(); if (!g) { S.cat = null; return; }
    const key = g.id + '|' + S.sub;
    if (!force && S.catKey === key && S.cat && Date.now() - (S.catAt || 0) < 4000) return;
    S.catKey = key; S.catAt = Date.now();
    api('/api/forms/' + encodeURIComponent(g.id) + (S.sub ? '?sub=' + encodeURIComponent(S.sub) : '')).then((c) => { S.cat = c; S.err = ''; draw(); }).catch((e) => { S.err = e.message; draw(); });
  }
  function loadDue() { api('/api/forms/due').then((j) => { S.due = j.items || []; S.dueAt = Date.now(); draw(); }).catch(() => {}); }
  function refreshSoon() { clearTimeout(loadTimer); loadTimer = setTimeout(() => { S.catAt = 0; load(true); loadDue(); }, 700); }

  // ---------------------------------------------------------------- Forms tab
  function dlUrl(item, extra) {
    const g = curGrant(); const q = [];
    const e = Object.assign({}, S.pick[item.id] || {}, extra || {});
    if (S.sub) q.push('sub=' + encodeURIComponent(S.sub));
    ['period', 'rec', 'fy'].forEach((k) => { if (e[k]) q.push(k + '=' + encodeURIComponent(e[k])); });
    if (e.sub) { const i = q.findIndex((x) => x.indexOf('sub=') === 0); if (i >= 0) q.splice(i, 1); q.push('sub=' + encodeURIComponent(e.sub)); }
    return '/api/forms/' + encodeURIComponent(g.id) + '/' + encodeURIComponent(item.id) + '/download' + (q.length ? '?' + q.join('&') : '');
  }
  const picker = (item, key, label, opts) => (opts && opts.length ? '<div class="field" style="min-width:200px; max-width:280px;"><label>' + label + '</label><select data-pick="' + item.id + '" data-key="' + key + '">' + opts.map((o) => '<option value="' + esc(o[0]) + '" ' + (((S.pick[item.id] || {})[key] || (item[key === 'rec' ? 'rec' : key] || '')) === o[0] ? 'selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></div>' : '');
  function itemCard(it) {
    const st = STATUS[it.status] || STATUS.later; const na = it.status === 'na';
    const pk = [];
    if (it.id === 'expense-package' && it.periods && it.periods.length) pk.push(picker(it, 'period', 'Reporting month', it.periods.map((p) => [p, p])));
    if (it.id === 'advance-request' && it.recs && it.recs.length > 1) pk.push(picker(it, 'rec', 'Which advance', it.recs.map((r) => [r.id, r.label])));
    if (it.id === 'monitoring-guide' && it.subs && it.subs.length) pk.push(picker(it, 'sub', 'Meeting with', [['', 'The award as a whole']].concat(it.subs.map((s) => [s.id, s.label]))));
    const miss = it.missing || [];
    const missHtml = miss.length && !na ? '<div style="margin-top:10px;"><b class="flag-warn">Not in the app yet:</b> ' + miss.map((m) => { const go = GO[m.where] || GO.award; return esc(m.label) + ' <a href="#" data-go="' + (m.where === 'org' ? 'org' : go[0]) + '" class="small">[' + esc(go[1]) + ']</a>'; }).join(' · ') + '<div class="small muted">Download anyway and the County file will have those cells empty for you to finish.</div></div>' : '';
    const leave = it.leave && it.leave.length && !na ? '<details style="margin-top:8px;"><summary class="small" style="cursor:pointer;">What you still do by hand</summary><ul class="small" style="margin:6px 0 0 18px;">' + it.leave.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></details>' : '';
    const btn = na ? '' : '<a class="dl' + (it.status === 'late' || it.status === 'now' ? ' main' : '') + '" href="' + esc(dlUrl(it)) + '" download>Download prefilled .' + esc(it.ext) + '</a>';
    return '<div class="card" style="padding:16px 20px; ' + (na ? 'opacity:.7;' : '') + '"><div style="display:flex; gap:12px; justify-content:space-between; flex-wrap:wrap; align-items:flex-start;"><div style="flex:1; min-width:260px;">'
      + '<div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;"><h3 style="margin:0;">' + esc(it.title) + '</h3>' + pill(st[0], st[1]) + '<span class="small muted">County form ' + esc(it.no) + '</span></div>'
      + '<p style="margin:6px 0 0;">' + esc(it.why) + '</p>'
      + (na ? '' : '<p class="small muted" style="margin:6px 0 0;"><b>Who fills it in:</b> ' + esc(it.who) + ' · <b>Where it goes:</b> ' + esc(it.to) + '</p>') + '</div>'
      + '<div style="display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap;">' + pk.join('') + btn + '</div></div>' + missHtml + leave + '</div>';
  }
  function orgCard() {
    const o = (S.cat && S.cat.org) || {}; const off = A.canWrite ? '' : 'disabled';
    return '<div class="card" id="forms-org"><h2 style="margin-bottom:6px;">Your details, saved once</h2><p class="small muted" style="margin-bottom:12px;">Every County form asks for these. Type them here one time and the app puts them on each form for you.</p><div style="display:flex; gap:14px; flex-wrap:wrap;">'
      + ORG.map((f) => '<div class="field" style="flex:1; min-width:220px;"><label>' + esc(f[1]) + '</label><input type="text" data-org="' + f[0] + '" value="' + esc(o[f[0]] == null ? '' : o[f[0]]) + '" placeholder="' + esc(f[2]) + '" ' + off + '></div>').join('') + '</div></div>';
  }
  function renderForms(el) {
    const g = curGrant();
    if (!g) { el.innerHTML = '<div class="card"><p class="empty">Add an award first, then the forms it needs will show up here.</p></div>'; return; }
    if (!S.cat || S.cat.grantId !== g.id) { el.innerHTML = '<div class="card"><p class="empty">' + (S.err ? esc(S.err) : 'Working out which forms ' + esc(g.name) + ' needs…') + '</p></div>'; return; }
    const c = S.cat; const subs = (A.subs || []).filter((s) => s.grantId === g.id);
    const gsel = subs.length ? '<div class="field" style="max-width:340px; margin-top:12px;"><label>Grantee named on the forms</label><select id="forms-sub"><option value="">' + esc((c.org && c.org.orgName) || 'Cook County Health') + (g.cchRole === 'Passing County money down to subrecipients' ? ' (or pick a subrecipient)' : '') + '</option>' + subs.map((s) => '<option value="' + esc(s.id) + '" ' + (S.sub === s.id ? 'selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select></div>' : '';
    const inScope = c.items.filter((i) => i.status !== 'na'); const out = c.items.filter((i) => i.status === 'na');
    const lateN = c.items.filter((i) => i.status === 'late' || i.status === 'now').length;
    const intro = '<div class="card"><h2 style="margin-bottom:6px;">Forms for ' + esc(g.name) + '</h2>'
      + '<p style="margin:0 0 6px;">' + (lateN ? '<b>' + lateN + ' form' + (lateN > 1 ? 's' : '') + ' need' + (lateN > 1 ? '' : 's') + ' your attention now.</b> ' : 'Nothing is due right now. ') + 'Each form below is the County\'s own file with your award\'s details already typed in. Download it, add the parts only a person can (signatures, narrative answers), and send it.</p>'
      + '<p class="small muted" style="margin:0;">Then come back and record what the County answered, so the app can keep the clocks right.</p>' + gsel + '</div>';
    const covBanner = c.coverage.status === 'not' ? '<div class="banner warn">' + esc(c.coverage.reason || '') + ' So the County forms below are marked "Not required". If DBMS says the policy does cover this award, <a href="#" data-go="pol-profile">record that in the Award Profile</a>.</div>'
      : (c.coverage.status === 'confirm' ? '<div class="banner warn">Not confirmed yet whether the County policy covers this award. ' + esc(c.coverage.reason || '') + ' The forms are ready in the meantime. <a href="#" data-go="pol-profile">Open the Award Profile</a>.</div>' : '');
    const ref = '<div class="card"><h2 style="margin-bottom:6px;">Read before you send</h2><p class="small muted" style="margin-bottom:10px;">The County\'s own checklists show what they look for. Blank copies.</p>'
      + c.reference.map((r) => '<div style="display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:8px 0; border-top:1px solid var(--border);"><div><b>' + esc(r.title) + '</b> <span class="small muted">County form ' + esc(r.no) + '</span><div class="small muted">' + esc(r.note) + '</div></div><a class="dl" href="/api/forms/' + encodeURIComponent(g.id) + '/' + r.id + '/download" download>Download</a></div>').join('') + '</div>';
    el.innerHTML = '<div class="stack">' + intro + covBanner + inScope.map(itemCard).join('') + (out.length ? '<details class="card" style="padding:14px 20px;"><summary style="cursor:pointer;"><b>Not required for this award (' + out.length + ')</b></summary><div style="margin-top:10px; display:grid; gap:10px;">' + out.map(itemCard).join('') + '</div></details>' : '') + ref + orgCard() + '</div>';
  }

  // ---------------------------------------------------------------- What to do next
  function guideItems() {
    const out = []; const today = A.today;
    S.due.forEach((f) => out.push({ sev: f.status === 'late' ? 3 : 2, grantId: f.grantId, grant: f.grant, kind: 'Form', text: 'Send the ' + f.title + (f.due ? ' (due ' + A.fd(f.due) + ')' : ''), why: f.why, tab: 'forms', due: f.due || '', form: f }));
    try {
      const PU = window.CCHPolicyUI; const PP = window.CCHPolicy;
      if (PU && PU.ctx && PP && PP.attention) PP.attention(PU.ctx()).forEach((x) => out.push({ sev: x.sev >= 2 ? 3 : 1, grantId: x.grantId, grant: x.grant, kind: x.kind, text: x.text, why: '', tab: x.tab || 'pol-dash', due: x.due || '' }));
    } catch (e) { console.error('guide', e); }
    try { if (window.CCHComplianceUI) window.CCHComplianceUI.guideItems().forEach((x) => out.push(x)); } catch (e) { console.error('guide compliance', e); }
    try { if (window.CCHFinanceUI) window.CCHFinanceUI.guideItems().forEach((x) => out.push(x)); } catch (e) { console.error('guide finance', e); }
    const diff = (x, y) => Math.round((Date.parse(y + 'T00:00:00Z') - Date.parse(x + 'T00:00:00Z')) / 86400000);
    (A.tasks || []).forEach((t) => {
      if (t.done || !t.due) return; const g = A.grants.find((x) => x.id === t.grantId); if (!g) return;
      const late = t.due < today; if (!late && diff(today, t.due) > 14) return;
      out.push({ sev: late ? 2 : 1, grantId: g.id, grant: g.name, kind: t.track || 'Task', text: t.title, why: late ? 'Overdue since ' + A.fd(t.due) : 'Due ' + A.fd(t.due), tab: 'detail', due: t.due });
    });
    out.sort((a, b) => b.sev - a.sev || (a.due || '9').localeCompare(b.due || '9'));
    return out;
  }
  function renderGuide(el) {
    if (!A.grants.length) { el.innerHTML = '<div class="card"><h2>Welcome</h2><p>There are no awards in the app yet. Add one on <a href="#" data-go="intake">New Award</a>, and this page will tell you what to do first.</p></div>'; return; }
    const items = guideItems(); const lim = S.showAll ? 200 : 12;
    const sevCls = { 3: ['red', 'Do first'], 2: ['yellow', 'Soon'], 1: ['grey', 'On your radar'] };
    const rows = items.slice(0, lim).map((x) => '<div style="display:flex; gap:12px; justify-content:space-between; flex-wrap:wrap; padding:12px 0; border-top:1px solid var(--border);"><div style="flex:1; min-width:260px;"><div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' + pill(sevCls[x.sev][0], sevCls[x.sev][1]) + '<b>' + esc(x.text) + '</b></div><div class="small muted" style="margin-top:4px;">' + esc(x.grant) + ' · ' + esc(x.kind) + (x.due ? ' · ' + esc(A.fd(x.due)) : '') + (x.why ? ' · ' + esc(x.why) : '') + '</div></div><div style="align-self:center;"><button class="ghost" data-open="' + esc(x.tab) + '|' + esc(x.grantId) + '">' + (x.kind === 'Form' ? 'Get the form' : 'Open') + '</button></div></div>').join('');
    const formsDue = S.due.length;
    el.innerHTML = '<div class="stack"><div class="card"><h2 style="margin-bottom:6px;">What to do next</h2>'
      + '<p style="margin:0 0 8px;">This is your grants coordinator. It watches each award\'s dates and the County rules, tells you what is next in plain words, and fills in the County forms so you are not starting from a blank page.</p>'
      + '<div style="display:flex; gap:10px; flex-wrap:wrap;"><div class="banner ' + (items.length ? 'warn' : 'good') + '" style="flex:1; min-width:200px;"><b>' + items.length + '</b> thing' + (items.length === 1 ? '' : 's') + ' to do</div><div class="banner ' + (formsDue ? 'warn' : 'good') + '" style="flex:1; min-width:200px;"><b>' + formsDue + '</b> form' + (formsDue === 1 ? '' : 's') + ' to prepare</div></div></div>'
      + '<div class="card"><h2 style="margin-bottom:6px;">Do these in order</h2><p class="small muted" style="margin-bottom:8px;">Most urgent first. Mark a task done, or record the County\'s answer, and it drops off this list.</p>'
      + (rows || '<p class="empty">You are caught up. Nothing is late or due in the next two weeks.</p>')
      + (items.length > lim ? '<div style="margin-top:10px;"><button class="ghost" id="guide-more">Show all ' + items.length + '</button></div>' : '') + '</div>'
      + '<div class="card"><h2 style="margin-bottom:6px;">How this works</h2><ol style="margin:0 0 0 18px; line-height:1.7;"><li><b>Keep each award\'s details current.</b> Dates, budget, payment method and who is who. Everything else is worked out from them.</li><li><b>Open Forms.</b> The app lists the County forms each award needs and fills them in from what you entered.</li><li><b>Finish and send.</b> Add signatures and narrative answers, send the form to DBMS or whoever the list says.</li><li><b>Record the answer.</b> When the County replies, enter it in the matching tab so the next deadline starts counting.</li></ol></div></div>';
  }

  // ---------------------------------------------------------------- Remove awards (Grants Admin)
  function renderAwards(el) {
    const rows = A.grants.map((g) => '<label class="check" style="display:flex; gap:10px; padding:8px 0; border-top:1px solid var(--border); align-items:center;"><input type="checkbox" data-rm="' + esc(g.id) + '" ' + (S.removeSel[g.id] ? 'checked' : '') + '> <span><b>' + esc(g.name) + '</b> <span class="small muted">' + esc(g.funder || '') + '</span></span></label>').join('');
    const n = Object.keys(S.removeSel).filter((k) => S.removeSel[k]).length;
    el.innerHTML = '<div class="card"><h2 style="margin-bottom:6px;">Remove awards you do not manage</h2><p class="small muted" style="margin-bottom:10px;">Tick the awards to remove. Everything saved under them goes too: tasks, budget, invoices, reports, packages and so on. This cannot be undone, so download a backup first (Admin &gt; Settings).</p>'
      + (rows || '<p class="empty">No awards.</p>')
      + '<div style="margin-top:14px; display:flex; gap:10px; align-items:center; flex-wrap:wrap;"><button class="ghost danger" id="rm-go" ' + (n ? '' : 'disabled') + '>' + (S.removeArm ? 'Click again to remove ' + n + ' award' + (n > 1 ? 's' : '') + ' for good' : 'Remove ' + n + ' selected') + '</button>' + (S.removeMsg ? '<span class="small">' + esc(S.removeMsg) + '</span>' : '') + '</div></div>';
  }

  // ---------------------------------------------------------------- wiring
  // A refresh that changes nothing is skipped, and nothing is redrawn while someone is typing in the panel.
  function draw() {
    if (!A) return; const p = activePanel();
    const map = { forms: ['formsBody', renderForms], guide: ['guideBody', renderGuide], awardsadmin: ['awardsAdminBody', renderAwards] };
    const m = map[p]; if (!m) return; const el = $(m[0]); if (!el) return;
    const ae = document.activeElement; if (ae && el.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.type !== 'checkbox' && el.__last) return;
    const tmp = document.createElement('div'); m[1](tmp); const html = tmp.innerHTML;
    if (el.__last === html) return; el.__last = html; el.innerHTML = html;
  }
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]'); if (go) { e.preventDefault(); const t = go.dataset.go; if (t === 'org') { const o = $('forms-org'); if (o) o.scrollIntoView({ behavior: 'smooth' }); } else A.setTab(t); return; }
    const op = e.target.closest('[data-open]'); if (op) { const [tab, gid] = op.dataset.open.split('|'); if (gid) A.selectGrant(gid); A.setTab(tab); S.catAt = 0; load(true); return; }
    if (e.target.id === 'guide-more') { S.showAll = true; draw(); return; }
    if (e.target.id === 'rm-go') {
      const ids = Object.keys(S.removeSel).filter((k) => S.removeSel[k]); if (!ids.length) return;
      if (!S.removeArm) { S.removeArm = true; draw(); return; }
      S.removeMsg = 'Removing…'; draw();
      post('/api/admin/remove-awards', { ids }).then((j) => { S.removeSel = {}; S.removeArm = false; S.removeMsg = 'Removed ' + (j.names || []).join(', ') + '.'; draw(); A.refresh(); refreshSoon(); }).catch((x) => { S.removeArm = false; S.removeMsg = x.message; draw(); });
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'forms-sub') { S.sub = t.value; S.catAt = 0; load(true); return; }
    if (t.dataset && t.dataset.pick) { const id = t.dataset.pick; S.pick[id] = Object.assign({}, S.pick[id] || {}, { [t.dataset.key]: t.value }); draw(); return; }
    if (t.dataset && t.dataset.rm) { S.removeSel[t.dataset.rm] = t.checked; S.removeArm = false; S.removeMsg = ''; draw(); return; }
    if (t.dataset && t.dataset.org) {
      if (!A.canWrite || !A.db) return; const cur = Object.assign({}, (S.cat && S.cat.org) || {}, (A.settings && A.settings.org) || {}); cur[t.dataset.org] = t.value.trim(); if (A.settings) A.settings.org = cur;
      if (S.cat) S.cat.org = cur;
      A.db.collection('settings').doc('org').set(cur).then(() => { S.catAt = 0; load(true); }).catch((x) => console.error(x));
    }
  });
  const gs = document.getElementById('gsel'); if (gs) gs.addEventListener('change', () => setTimeout(() => { S.sub = ''; draw(); load(); }, 0));   // picking another award loads its forms
  window.addEventListener('hashchange', () => setTimeout(() => { draw(); load(); loadDue(); }, 0));
  function start() {
    ['grants', 'advelig', 'advances', 'epackages', 'insurance', 'recoup', 'closeoutrec', 'meetings', 'settings', 'budgetlines', 'invoices', 'subs', 'tasks'].forEach((c) => { try { A.db.collection(c).onSnapshot(() => refreshSoon(), () => {}); } catch (e) { /* tab still works without live refresh */ } });
    setInterval(() => { if (document.hidden) return; draw(); }, 5000);
    refreshSoon();
  }
  let tries = 0; const wait = setInterval(() => { if (window.CCHApp && window.CCHApp.db) { clearInterval(wait); A = window.CCHApp; start(); } else if (++tries > 300) clearInterval(wait); }, 120);
})();
