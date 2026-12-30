/* Post-Award > Finance & Time Import.
 *
 * The program lead gets spending, invoice, staff-effort and drawdown exports from Finance. This screen reads the CSV,
 * matches it to awards, shows exactly what will change, and only then writes it. A second card says whether the
 * numbers in the app and the money agree. Both talk to /api/finance/* (lib/finimport.js).
 */
(function () {
  'use strict';
  let A = null;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (s == null ? '' : String(s)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => '$' + Math.round(+n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const money2 = (n) => { const v = +n || 0; return (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  const api = (m, u, b) => window.CCHApi(m, u, b);
  const pill = (c, t) => '<span class="pill ' + c + '">' + esc(t) + '</span>';
  const S = { kinds: [], can: true, kind: 'ledger', grantId: '', file: null, mapping: null, pv: null, busy: '', err: '', done: null, recon: null, hist: [], showPick: true,
    opts: { mode: 'replace', createLines: true, maskStaff: true, fullPeriodHours: '', pctIsFraction: false, asOf: '', skipErrors: false, allowDuplicate: false } };
  const KIND_HELP = { ledger: 'Export the general-ledger expense detail for the award from Oracle (or ask Fiscal). One row per charge, with the budget category or account.', invoices: 'The invoice or vendor payment list for the award.', payroll: 'The payroll effort report: one row per person and pay period, with percent of time or hours charged to the award.', drawdowns: 'Your cash-receipts or reimbursement report from the funder.' };
  const go = (tab, label) => '<a href="#" data-fgo="' + esc(tab) + '">' + esc(label) + '</a>';

  // ---------------------------------------------------------------- loading
  function loadKinds() { return api('GET', '/api/finance/kinds').then((r) => { if (r.ok) { S.kinds = r.data.kinds; S.can = r.data.canImport; } }); }
  function loadRecon() { return api('GET', '/api/finance/reconcile').then((r) => { if (r.ok) { S.recon = r.data; drawRecon(); } }).catch(() => {}); }
  function loadHist() { return api('GET', '/api/c/financeimports').then((r) => { if (r.ok) { S.hist = (r.data.docs || []).map((d) => Object.assign({ id: d.id }, d.data)).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 12); drawHist(); } }).catch(() => {}); }

  // ---------------------------------------------------------------- do the numbers agree?
  function reconHtml() {
    const R = S.recon; if (!R) return '<p class="muted small">Checking…</p>';
    const aw = R.awards; if (!aw.length) return '<p class="empty">No awards yet.</p>';
    const sevPill = (s) => (s >= 3 ? pill('red', 'Fix now') : (s === 2 ? pill('yellow', 'Look at this') : pill('grey', 'For your information')));
    return aw.slice().sort((a, b) => ((b.flags[0] || {}).sev || 0) - ((a.flags[0] || {}).sev || 0)).map((a) => '<div style="padding:12px 0; border-top:1px solid var(--border);">'
      + '<div style="display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap;"><div><b>' + esc(a.grant) + '</b>' + (a.lead ? ' <span class="small muted">· ' + esc(a.lead) + '</span>' : '') + '</div>'
      + '<div class="small muted">Approved ' + money(a.approved) + ' · Spent ' + money(a.spent) + ' · Budget lines ' + money(a.expended) + ' · Cash drawn ' + money(a.drawn) + '</div></div>'
      + (a.flags.length ? a.flags.map((f) => '<div style="display:flex; gap:8px; align-items:flex-start; margin-top:6px;">' + sevPill(f.sev) + '<span style="flex:1;">' + esc(f.text) + '</span>' + go(f.tab, 'Open') + '</div>').join('') : '<div style="margin-top:6px;">' + pill('green', 'Agrees') + ' <span class="small muted">Nothing looks off in the numbers entered.</span></div>')
      + '</div>').join('');
  }
  function drawRecon() { const el = $('fin-recon'); if (el) el.innerHTML = reconHtml(); }
  function histHtml() {
    if (!S.hist.length) return '<p class="empty">Nothing has been imported yet.</p>';
    return '<div class="scroll"><table><tr><th>When</th><th>File</th><th>Kind</th><th>By</th><th>Added</th><th>Updated</th><th>Skipped</th></tr>' + S.hist.map((h) => '<tr><td>' + esc(String(h.at || '').slice(0, 16).replace('T', ' ')) + '</td><td>' + esc(h.fileName || '(unnamed)') + '</td><td>' + esc((S.kinds.find((k) => k.id === h.kind) || {}).label || h.kind) + '</td><td>' + esc(h.by) + '</td><td>' + (+h.added || 0) + '</td><td>' + (+h.updated || 0) + '</td><td>' + (+h.skipped || 0) + '</td></tr>').join('') + '</table></div>';
  }
  function drawHist() { const el = $('fin-hist'); if (el) el.innerHTML = histHtml(); }

  // ---------------------------------------------------------------- preview of one file
  const STAT = { new: ['green', 'New'], update: ['yellow', 'Changes'], skip: ['grey', 'Skipped'], error: ['red', 'Problem'] };
  function mappingHtml(open) {
    const P = S.pv; if (!P || !P.fields) return '';
    return '<details' + (open ? ' open' : '') + ' style="margin-top:12px;"><summary style="cursor:pointer;"><b>Columns in your file</b> <span class="small muted">(' + (open ? 'tell the app which column is which' : 'check that these were matched correctly') + ')</span></summary>'
      + '<div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:10px; margin-top:10px;">'
      + P.fields.map((f) => '<div class="field"><label>' + esc(f.label) + (f.req ? ' *' : '') + '</label><select data-fmap="' + esc(f.key) + '"><option value="">— not in my file —</option>'
        + P.headers.map((h) => '<option value="' + esc(h) + '"' + ((P.mapping || {})[f.key] === h ? ' selected' : '') + '>' + esc(h) + '</option>').join('') + '</select></div>').join('') + '</div>'
      + (P.ignored && P.ignored.length ? '<p class="small muted" style="margin-top:8px;">Not read, on purpose: ' + P.ignored.map(esc).join(', ') + '. Pay, ID and personal columns are never imported.</p>' : '') + '</details>';
  }
  function previewHtml() {
    const P = S.pv; if (!P) return '';
    if (P.needsMapping) return '<div class="banner warn" style="margin-top:12px;"><b>One more step.</b> The app could not tell which column holds: ' + P.missing.map(esc).join('; ') + '.</div>' + mappingHtml(true);
    const sm = P.summary; const n = sm.new + sm.updated; const stat = (v, l, bad) => '<div class="stat"><div class="num ' + (bad ? 'bad' : '') + '">' + v + '</div><div class="muted small">' + l + '</div></div>';
    let h = '<div class="grid-stats" style="margin-top:14px;">' + stat(sm.new, 'New') + stat(sm.updated, 'Changed') + stat(sm.skipped, 'Skipped (already there)') + stat(sm.errors, 'Rows with a problem', sm.errors > 0) + '</div>';
    if (P.warnings && P.warnings.length) h += P.warnings.map((w) => '<div class="banner warn" style="margin-top:10px;">' + esc(w) + '</div>').join('');
    if (sm.byGrant && sm.byGrant.length) {
      h += '<div class="scroll" style="margin-top:12px;"><table><tr><th>Award</th><th>Rows</th><th>Total in file</th>' + (S.kind === 'ledger' ? '<th>Spent to date</th>' : '') + '</tr>' + sm.byGrant.map((g) => '<tr><td>' + esc(g.name) + '</td><td>' + g.rows + '</td><td>' + money2(g.total) + '</td>' + (S.kind === 'ledger' ? '<td>' + money(g.spentWas) + ' → <b>' + money(g.spentNow) + '</b></td>' : '') + '</tr>').join('') + '</table></div>';
    }
    h += mappingHtml(false);
    h += '<div class="scroll" style="margin-top:12px;"><table><tr><th></th><th>Row</th><th>Award</th><th>Item</th><th>Was</th><th>Will be</th><th>Note</th></tr>' + P.rows.map((r) => { const st = STAT[r.status] || STAT.skip;
      return '<tr><td>' + pill(st[0], st[1]) + '</td><td>' + (r.n || '') + '</td><td>' + esc(r.grant || '') + '</td><td>' + esc(r.what || '') + '</td><td>' + (r.was != null ? (S.kind === 'payroll' ? r.was + '%' : money2(r.was)) : '') + '</td><td>' + (r.now != null ? (S.kind === 'payroll' ? r.now + '%' : money2(r.now)) : '') + '</td><td class="small">' + esc(r.msg || '') + '</td></tr>'; }).join('') + '</table></div>'
      + (P.moreRows ? '<p class="small muted">…and ' + P.moreRows + ' more rows not shown.</p>' : '');
    const blocked = sm.errors > 0 && !S.opts.skipErrors;
    h += '<div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap; margin-top:14px;">'
      + '<button class="primary" type="button" data-fact="import" ' + (S.can && n > 0 && !blocked && !S.busy ? '' : 'disabled') + '>' + (S.busy === 'import' ? 'Importing…' : 'Import ' + n + ' change' + (n === 1 ? '' : 's')) + '</button>'
      + (sm.errors ? '<label class="check"><input type="checkbox" data-fopt="skipErrors" ' + (S.opts.skipErrors ? 'checked' : '') + '> Skip the ' + sm.errors + ' row' + (sm.errors > 1 ? 's' : '') + ' with problems and import the rest</label>' : '')
      + (S.err && /already imported/.test(S.err) ? '<label class="check"><input type="checkbox" data-fopt="allowDuplicate" ' + (S.opts.allowDuplicate ? 'checked' : '') + '> Import again anyway</label>' : '') + '</div>';
    return h;
  }

  // ---------------------------------------------------------------- the page
  function optionsHtml() {
    const o = S.opts; let h = '';
    if (S.kind === 'ledger') h += '<div style="display:flex; gap:18px; flex-wrap:wrap; align-items:flex-end; margin-top:10px;"><div class="field"><label>Does this file replace or add to what is in the app?</label><select data-fopt="mode"><option value="replace"' + (o.mode === 'replace' ? ' selected' : '') + '>Replace: it shows everything spent so far</option><option value="add"' + (o.mode === 'add' ? ' selected' : '') + '>Add: it shows only this period</option></select></div>'
      + '<div class="field"><label>Numbers are as of (optional)</label><input type="date" data-fopt="asOf" value="' + esc(o.asOf) + '"></div>'
      + '<label class="check"><input type="checkbox" data-fopt="createLines" ' + (o.createLines ? 'checked' : '') + '> Add a budget line for any category that is not there yet</label></div>';
    if (S.kind === 'payroll') h += '<div style="display:flex; gap:18px; flex-wrap:wrap; align-items:flex-end; margin-top:10px;"><label class="check"><input type="checkbox" data-fopt="maskStaff" ' + (o.maskStaff ? 'checked' : '') + '> Keep only initials and the last 4 of the employee ID (recommended)</label>'
      + '<div class="field"><label>Hours in a full period (only if the file has hours but no total)</label><input type="number" min="1" step="any" data-fopt="fullPeriodHours" value="' + esc(o.fullPeriodHours) + '" placeholder="e.g. 80"></div>'
      + '<label class="check"><input type="checkbox" data-fopt="pctIsFraction" ' + (o.pctIsFraction ? 'checked' : '') + '> Values are fractions (0.5 means 50%)</label></div>';
    return h;
  }
  function render() {
    const el = $('finBody'); if (!el || !A) return;
    const k = S.kinds.find((x) => x.id === S.kind) || { label: '', help: '' };
    const grants = A.grants.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
    let h = '<div class="stack">';
    h += '<div class="card"><h2 style="margin-bottom:6px;">Finance &amp; time import</h2>'
      + '<p style="margin:0 0 10px;">Typing numbers from Oracle into this app is slow, and it is where mistakes creep in. Export the report from Finance as a <b>CSV file</b>, choose it below, look at what will change, then import. Nothing is saved until you press Import, and the same file cannot go in twice by accident.</p>'
      + '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;"><span class="small muted">Blank files to copy the layout from:</span>' + (S.kinds.length ? S.kinds.map((x) => '<a class="ghost" style="padding:6px 10px; border:1px solid var(--border); border-radius:8px; text-decoration:none;" href="/api/finance/template/' + esc(x.id) + '">' + esc(x.label) + '</a>').join('') : '') + '</div>'
      + '<p class="small muted" style="margin:10px 0 0;">In Excel: File &gt; Save As &gt; CSV. Pay, salary, ID, birth date and bank columns are skipped even if they are in the file.</p></div>';
    h += '<div class="card"><h2 style="margin-bottom:6px;">Do the numbers agree?</h2><p class="small muted" style="margin:0 0 6px;">Compares what is entered for each award with the award, the budget lines, invoices and cash drawn.</p><div id="fin-recon">' + reconHtml() + '</div></div>';
    h += '<div class="card"><h2 style="margin-bottom:6px;">Import a file</h2>' + (S.can ? '' : '<div class="banner warn" style="margin-bottom:10px;">Your role can see these numbers but cannot import. Ask a Program Lead, Fiscal Lead or Grants Admin.</div>')
      + '<div style="display:flex; gap:14px; flex-wrap:wrap;"><div class="field" style="min-width:260px;"><label>What is in the file?</label><select data-fkind>' + S.kinds.map((x) => '<option value="' + esc(x.id) + '"' + (x.id === S.kind ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select></div>'
      + '<div class="field" style="min-width:260px;"><label>Which award?</label><select data-fgrant><option value="">The file has a column that names the award</option>' + grants.map((g) => '<option value="' + esc(g.id) + '"' + (g.id === S.grantId ? ' selected' : '') + '>All rows are for: ' + esc(g.name) + '</option>').join('') + '</select></div></div>'
      + '<p class="small muted" style="margin:8px 0 0;">' + esc(KIND_HELP[S.kind] || k.help || '') + '</p>' + optionsHtml()
      + '<div id="fin-drop" style="margin-top:12px; border:2px dashed var(--border); border-radius:12px; padding:18px; text-align:center;">'
      + (S.file ? '<b>' + esc(S.file.name) + '</b> <span class="small muted">(' + S.file.rows + ' lines)</span> <button class="ghost" type="button" data-fact="clear">Choose a different file</button>'
        : '<label style="cursor:pointer;"><input type="file" data-ffile accept=".csv,.tsv,.txt,text/csv" style="display:none;"><span class="primary" style="display:inline-block; padding:10px 16px; border-radius:10px; background:var(--accent); color:#1d1608; font-weight:700;">Choose a CSV file</span></label> <span class="small muted">or drop it here</span>')
      + '</div>'
      + (S.busy === 'preview' ? '<p class="muted" style="margin-top:12px;">Reading the file…</p>' : '')
      + (S.err ? '<div class="banner bad" style="margin-top:12px;">' + esc(S.err) + '</div>' : '')
      + (S.done ? '<div class="banner good" style="margin-top:12px;"><b>Done.</b> ' + S.done.added + ' added, ' + S.done.updated + ' changed, ' + S.done.skipped + ' skipped. See it in ' + go('budget', 'Budget') + ', ' + go('cash', 'Invoices & Drawdowns') + ' or ' + go('effort', 'Time & Effort') + '.</div>' : '')
      + previewHtml() + '</div>';
    h += '<div class="card"><h2 style="margin-bottom:6px;">Recent imports</h2><div id="fin-hist">' + histHtml() + '</div></div>';
    h += '<p class="small muted">This reads a file you export. It is not a live link to Oracle, so it is only as current as the file. A planning aid: Finance\'s records are the official numbers.</p></div>';
    el.innerHTML = h;
    const dz = $('fin-drop'); if (dz) { dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.style.background = 'var(--panel-2)'; }); dz.addEventListener('dragleave', () => { dz.style.background = ''; }); dz.addEventListener('drop', (e) => { e.preventDefault(); dz.style.background = ''; const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) readFile(f); }); }
  }

  // ---------------------------------------------------------------- actions
  const payload = () => Object.assign({ kind: S.kind, text: S.file.text, fileName: S.file.name, grantId: S.grantId, mapping: S.mapping }, S.opts);
  function preview() {
    if (!S.file) return; S.busy = 'preview'; S.err = ''; S.done = null; render();
    api('POST', '/api/finance/preview', payload()).then((r) => {
      S.busy = '';
      if (!r.ok) { S.pv = null; S.err = (r.data && r.data.error) || 'Could not read that file.'; } else { S.pv = r.data; if (!S.mapping) S.mapping = Object.assign({}, r.data.mapping); }
      render();
    }).catch(() => { S.busy = ''; S.err = 'Network problem. Try again.'; render(); });
  }
  function readFile(f) {
    if (f.size > 5 * 1024 * 1024) { S.err = 'That file is larger than 5 MB. Export a shorter period.'; render(); return; }
    const fr = new FileReader();
    fr.onload = () => { const t = String(fr.result || ''); S.file = { name: f.name, text: t, rows: Math.max(0, t.split(/\r?\n/).filter((x) => x.trim()).length - 1) }; S.mapping = null; S.pv = null; S.opts.skipErrors = false; S.opts.allowDuplicate = false; preview(); };
    fr.onerror = () => { S.err = 'Could not read that file.'; render(); };
    fr.readAsText(f);
  }
  function doImport() {
    if (!S.file || S.busy) return; S.busy = 'import'; S.err = ''; render();
    api('POST', '/api/finance/import', payload()).then((r) => {
      S.busy = '';
      if (!r.ok) { S.err = (r.data && r.data.error) || 'Could not import.'; render(); return; }
      S.done = r.data; S.pv = null; S.file = null; S.mapping = null; S.opts.skipErrors = false; S.opts.allowDuplicate = false; render(); loadRecon(); loadHist();
      if (A.logAct) { try { A.logAct(S.grantId || '', 'Imported finance file: ' + r.data.added + ' added, ' + r.data.updated + ' changed'); } catch (e) { /* log is optional */ } }
    }).catch(() => { S.busy = ''; S.err = 'Network problem. Nothing was imported.'; render(); });
  }

  document.addEventListener('click', (e) => {
    if (!A) return; const t = e.target;
    const g = t.closest && t.closest('[data-fgo]'); if (g && g.closest('#finBody')) { e.preventDefault(); A.setTab(g.dataset.fgo); return; }
    const b = t.closest && t.closest('[data-fact]'); if (!b || !b.closest('#finBody')) return;
    if (b.dataset.fact === 'import') doImport();
    if (b.dataset.fact === 'clear') { S.file = null; S.pv = null; S.mapping = null; S.err = ''; S.done = null; render(); }
  });
  document.addEventListener('change', (e) => {
    if (!A) return; const t = e.target; if (!t.closest || !t.closest('#finBody')) return;
    if (t.matches('[data-ffile]')) { const f = t.files && t.files[0]; if (f) readFile(f); return; }
    if (t.matches('[data-fkind]')) { S.kind = t.value; S.mapping = null; S.pv = null; S.err = ''; S.done = null; if (S.file) preview(); else render(); return; }
    if (t.matches('[data-fgrant]')) { S.grantId = t.value; S.pv = null; if (S.file) preview(); else render(); return; }
    if (t.dataset.fmap !== undefined) { S.mapping = Object.assign({}, S.mapping || {}, { [t.dataset.fmap]: t.value }); preview(); return; }
    if (t.dataset.fopt) { const k = t.dataset.fopt; S.opts[k] = t.type === 'checkbox' ? t.checked : t.value; if (['skipErrors', 'allowDuplicate'].includes(k)) { render(); return; } if (S.file) preview(); else render(); }
  });

  window.CCHFinanceUI = {
    guideItems() {
      const out = []; if (!S.recon) return out;
      S.recon.awards.forEach((a) => a.flags.filter((f) => f.sev >= 2).forEach((f) => out.push({ sev: f.sev >= 3 ? 3 : 2, grantId: a.grantId, grant: a.grant, kind: 'Finance', text: f.text, why: '', tab: f.tab, due: '' })));
      return out;
    }
  };

  function start() {
    loadKinds().then(() => { render(); loadRecon(); loadHist(); });
    ['grants', 'budgetlines', 'invoices', 'drawdowns'].forEach((c) => { try { let t = null; A.db.collection(c).onSnapshot(() => { clearTimeout(t); t = setTimeout(loadRecon, 1500); }, () => {}); } catch (e) { /* the screen still works without live refresh */ } });
    setInterval(() => { if (!document.hidden) loadRecon(); }, 60000);
  }
  let tries = 0; const wait = setInterval(() => { if (window.CCHApp && window.CCHApp.db && window.CCHApi) { clearInterval(wait); A = window.CCHApp; start(); } else if (++tries > 300) clearInterval(wait); }, 120);
})();
