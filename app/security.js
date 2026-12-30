/* Admin > Audit & Security (Grants Admin only).
 *
 * One page for the questions an IT security reviewer, an auditor or a new administrator asks:
 *   - Is it locked down? (a plain-language check of the real settings)
 *   - Were the compliance rules reviewed by someone at CCH, and when?
 *   - Who did what, and when? (searchable audit log, CSV export)
 *   - What data does the app hold, and how long must it be kept? (data inventory)
 */
(function () {
  'use strict';
  let A = null; let D = null;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (s == null ? '' : String(s)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = (m, u, b) => window.CCHApi(m, u, b);
  const pill = (c, t) => '<span class="pill ' + c + '">' + esc(t) + '</span>';
  const toast = (m, bad) => { try { const t = document.getElementById('toast'); if (t) { t.textContent = m; t.className = 'toast show' + (bad ? ' bad' : ''); setTimeout(() => { t.className = 'toast'; }, 3500); return; } } catch (e) { /* fall through */ } };
  const Q = { q: '', user: '', action: '', area: '', from: '', to: '' };
  const L = { rows: null, loaded: 0, matched: 0, actions: [], users: [], busy: false, err: '', denied: false };
  const STAT = { ok: ['green', 'OK'], warn: ['yellow', 'Check'], bad: ['red', 'Fix'] };

  function loadCheck() {
    return api('GET', '/api/admin/selfcheck').then((r) => { if (r.status === 403) { L.denied = true; return; } if (r.ok) D = r.data; });
  }
  const qs = (extra) => Object.entries(Object.assign({}, Q, extra || {})).filter(([, v]) => v).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  function loadAudit() {
    L.busy = true; L.err = ''; render();
    return api('GET', '/api/admin/audit?limit=200&' + qs()).then((r) => {
      L.busy = false;
      if (!r.ok) { L.err = (r.data && r.data.error) || 'Could not read the audit log.'; render(); return; }
      L.rows = r.data.rows; L.loaded = r.data.loaded; L.matched = r.data.matched; L.actions = r.data.actions; L.users = r.data.users; L.enabled = r.data.enabled; render();
    }).catch(() => { L.busy = false; L.err = 'Network problem.'; render(); });
  }
  const daysAgo = (d) => (d ? Math.round((Date.parse(D.today + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 86400000) : null);

  function rulesCard() {
    const m = D.rules.meta; const rv = D.rules.review; const age = daysAgo(rv.reviewedAt);
    const state = !rv.reviewedAt ? ['yellow', 'Not reviewed at CCH'] : (age > m.reviewEveryDays ? ['yellow', 'Review is due'] : ['green', 'Reviewed']);
    return '<div class="card"><h2 style="margin-bottom:6px;">Compliance rules: version and review</h2><div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:8px;">' + pill(state[0], state[1]) + '<span class="small muted">Rules version ' + esc(m.version) + ', updated ' + esc(m.updated) + '</span></div>'
      + '<p style="margin:0 0 6px;">' + esc(m.notReviewedBy) + '</p><p class="small muted" style="margin:0 0 4px;">Built from:</p><ul class="small" style="margin:0 0 10px; padding-left:20px;">' + m.basis.map((b) => '<li>' + esc(b) + '</li>').join('') + '</ul>'
      + (rv.reviewedAt ? '<div class="banner good" style="margin-bottom:10px;"><b>Last review:</b> ' + esc(rv.reviewedBy) + ' on ' + esc(rv.reviewedAt) + (rv.note ? '. ' + esc(rv.note) : '') + (rv.version && rv.version !== m.version ? ' <b>(of rules ' + esc(rv.version) + '; the rules have changed since)</b>' : '') + '</div>' : '')
      + '<p class="small muted" style="margin:0 0 6px;">When Grants Finance, Legal or DBMS has checked the rules against the agreements CCH holds, record it here. The Compliance tab then shows who reviewed them and when, and asks again after ' + m.reviewEveryDays + ' days.</p>'
      + '<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end;"><div class="field" style="flex:1; min-width:220px;"><label>Reviewed by (name and office)</label><input id="rr-by" placeholder="Name, Grants Finance"></div><div class="field"><label>Date</label><input id="rr-at" type="date" value="' + esc(D.today) + '" max="' + esc(D.today) + '"></div><div class="field" style="flex:1; min-width:220px;"><label>What was reviewed (optional)</label><input id="rr-note" placeholder="e.g. SOR and Opioid Remediation sets only"></div><button class="primary" type="button" data-sact="rules">Record review</button></div></div>';
  }
  function checkCard() {
    const ch = D.checks; const bad = ch.filter((c) => c.status === 'bad').length; const warn = ch.filter((c) => c.status === 'warn').length;
    return '<div class="card"><h2 style="margin-bottom:6px;">Security check</h2><div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;">' + (bad ? pill('red', bad + ' to fix') : pill('green', 'Nothing to fix')) + (warn ? pill('yellow', warn + ' to check') : '') + '<span class="small muted">App version ' + esc(D.version) + '. This reads the real host settings; it does not guess.</span></div>'
      + ch.map((c) => { const st = STAT[c.status] || STAT.warn; return '<div style="display:flex; gap:10px; align-items:flex-start; padding:9px 0; border-top:1px solid var(--border);">' + pill(st[0], st[1]) + '<div style="flex:1;"><b>' + esc(c.title) + '</b><div class="small">' + esc(c.detail) + '</div>' + (c.fix ? '<div class="small muted" style="margin-top:2px;"><b>To do:</b> ' + esc(c.fix) + '</div>' : '') + '</div></div>'; }).join('')
      + '<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-top:12px;"><div class="field"><label>Smartsheet token last replaced on</label><input id="sec-tok" type="date" max="' + esc(D.today) + '" value="' + esc(D.security.tokenRotatedAt) + '"></div><button class="ghost" type="button" data-sact="token">Save date</button></div></div>';
  }
  function auditCard() {
    const opt = (arr, cur) => '<option value="">All</option>' + arr.map((x) => '<option' + (x === cur ? ' selected' : '') + '>' + esc(x) + '</option>').join('');
    return '<div class="card"><h2 style="margin-bottom:6px;">Audit log</h2><p class="small muted" style="margin:0 0 8px;">Every sign-in, failed sign-in, record change (old and new value), form download, import, backup, reminder run, and refused request. Passwords are never written. Rows are only ever added; the app cannot edit or delete them.</p>'
      + (L.enabled === false ? '<div class="banner bad" style="margin-bottom:8px;">The audit log is switched off (AUDIT_LOG=0).</div>' : '')
      + '<div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px;">'
      + '<div class="field"><label>Search</label><input id="aq-q" value="' + esc(Q.q) + '" placeholder="any text"></div>'
      + '<div class="field"><label>Person</label><select id="aq-user">' + opt(L.users, Q.user) + '</select></div>'
      + '<div class="field"><label>Action</label><select id="aq-action">' + opt(L.actions, Q.action) + '</select></div>'
      + '<div class="field"><label>Area</label><input id="aq-area" value="' + esc(Q.area) + '" placeholder="e.g. Grants"></div>'
      + '<div class="field"><label>From</label><input id="aq-from" type="date" value="' + esc(Q.from) + '"></div><div class="field"><label>To</label><input id="aq-to" type="date" value="' + esc(Q.to) + '"></div></div>'
      + '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px; align-items:center;"><button class="primary" type="button" data-sact="search">' + (L.busy ? 'Reading…' : 'Search') + '</button><a class="ghost" style="padding:8px 12px; border:1px solid var(--border); border-radius:8px; text-decoration:none;" href="/api/admin/audit.csv?' + qs() + '">Download as CSV</a>'
      + (L.rows ? '<span class="small muted">Searched the latest ' + L.loaded.toLocaleString('en-US') + ' entries; ' + L.matched.toLocaleString('en-US') + ' match' + (L.matched > L.rows.length ? ', showing ' + L.rows.length : '') + '. Older entries stay in the "App Audit Log" sheet in Smartsheet.</span>' : '') + '</div>'
      + (L.err ? '<div class="banner bad" style="margin-top:10px;">' + esc(L.err) + '</div>' : '')
      + (L.rows ? (L.rows.length ? '<div class="scroll" style="margin-top:10px;"><table><tr><th>When (UTC)</th><th>Person</th><th>Action</th><th>Area</th><th>Record</th><th>Field</th><th>Was</th><th>Now</th></tr>' + L.rows.map((r) => '<tr><td class="small">' + esc(String(r.ts || '').slice(0, 19).replace('T', ' ')) + '</td><td class="small">' + esc(r.user) + '</td><td>' + (/Denied|Failed/.test(r.action) ? pill('red', r.action) : esc(r.action)) + '</td><td class="small">' + esc(r.area) + '</td><td class="small">' + esc(r.recordId) + '</td><td class="small">' + esc(r.field) + '</td><td class="small">' + esc(r.oldValue) + '</td><td class="small">' + esc(r.newValue) + '</td></tr>').join('') + '</table></div>' : '<p class="empty">No entries match.</p>') : '')
      + '</div>';
  }
  function inventoryCard() {
    const who = { none: 'None', names: 'Names', emails: 'Emails and names' };
    return '<div class="card"><h2 style="margin-bottom:6px;">What data the app holds</h2><p class="small muted" style="margin:0 0 8px;">The app is built to hold award, budget and schedule data. It is not built to hold patient information, Social Security numbers, bank accounts, salaries or birth dates, and the finance import skips columns that look like those. Retention below is what drives the period; Records Management and Legal set the actual schedule.</p>'
      + '<div class="scroll"><table><tr><th>Sheet</th><th>Rows</th><th>Holds</th><th>People in it</th><th>Keep for</th><th>In backup</th></tr>' + D.inventory.map((r) => '<tr><td><b>' + esc(r.sheet) + '</b></td><td>' + (r.writeOnly ? '<span class="muted small">not counted</span>' : (r.rows == null ? '—' : r.rows)) + '</td><td class="small">' + esc(r.holds) + '</td><td class="small">' + esc(who[r.people] || r.people) + '</td><td class="small">' + esc(r.keep) + '</td><td>' + (r.inBackup ? 'Yes' : 'No') + '</td></tr>').join('') + '</table></div>'
      + '<div style="margin-top:10px;"><button class="ghost" type="button" data-sact="print">Print this page for the IT review</button></div></div>';
  }
  function render() {
    const el = $('auditBody'); if (!el) return;
    if (L.denied) { el.innerHTML = '<div class="card"><h2>Audit &amp; Security</h2><p>Only a Grants Admin can see this page.</p></div>'; return; }
    if (!D) { el.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>'; return; }
    const keep = ['aq-q', 'aq-area'].map((id) => { const x = $(id); return x && document.activeElement === x ? [id, x.selectionStart] : null; }).filter(Boolean)[0];
    el.innerHTML = '<div class="stack">' + checkCard() + rulesCard() + auditCard() + inventoryCard() + '<p class="small muted">Documents for the IT review are in the <code>docs</code> folder of the repository: IT-SECURITY-REVIEW.md, RECORDS.md, SUPPORT.md and PILOT.md.</p></div>';
    if (keep) { const x = $(keep[0]); if (x) { x.focus(); try { x.setSelectionRange(keep[1], keep[1]); } catch (e) { /* ignore */ } } }
  }
  const readQ = () => { Q.q = ($('aq-q') || {}).value || ''; Q.user = ($('aq-user') || {}).value || ''; Q.action = ($('aq-action') || {}).value || ''; Q.area = ($('aq-area') || {}).value || ''; Q.from = ($('aq-from') || {}).value || ''; Q.to = ($('aq-to') || {}).value || ''; };

  document.addEventListener('click', (e) => {
    if (!A) return; const b = e.target.closest && e.target.closest('[data-sact]'); if (!b || !b.closest('#auditBody')) return; const a = b.dataset.sact;
    if (a === 'print') { window.print(); return; }
    if (a === 'search') { readQ(); loadAudit(); }
    if (a === 'rules') { api('POST', '/api/admin/rules-review', { reviewedBy: ($('rr-by') || {}).value, reviewedAt: ($('rr-at') || {}).value, note: ($('rr-note') || {}).value }).then((r) => { if (!r.ok) { toast((r.data && r.data.error) || 'Could not save.', true); return; } toast('Review recorded.'); loadCheck().then(render); }); }
    if (a === 'token') { api('POST', '/api/admin/security', { tokenRotatedAt: ($('sec-tok') || {}).value }).then((r) => { if (!r.ok) { toast((r.data && r.data.error) || 'Could not save.', true); return; } toast('Saved.'); loadCheck().then(render); }); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target && /^aq-/.test(e.target.id || '')) { readQ(); loadAudit(); } });
  function activePanel() { const p = document.querySelector('.panel.active'); return p ? p.id.replace('panel-', '') : ''; }
  let last = '';
  function tick() { const p = activePanel(); if (p === 'audit' && last !== 'audit') { loadCheck().then(() => { render(); if (!L.denied && !L.rows) loadAudit(); }); } last = p; }
  function start() {
    window.addEventListener('hashchange', () => setTimeout(tick, 0));
    document.getElementById('tabNav').addEventListener('click', () => setTimeout(tick, 0));
    document.getElementById('phaseNav').addEventListener('click', () => setTimeout(tick, 0));
    setTimeout(tick, 200);
  }
  let tries = 0; const wait = setInterval(() => { if (window.CCHApp && window.CCHApp.db && window.CCHApi) { clearInterval(wait); A = window.CCHApp; start(); } else if (++tries > 300) clearInterval(wait); }, 120);
})();
