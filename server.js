'use strict';
/**
 * CCH Grants Command Center: server (Smartsheet edition)
 *
 * - Serves the single-page app. Sign-in is not enabled yet (see lib/auth.js).
 * - Stores every record in Smartsheet: one sheet per collection (lib/schema.js), cached in memory (lib/store.js).
 * - Exposes a small REST API that public/shim.js uses to emulate the claude.ai "db" and "user"
 *   capabilities, so app/app.js runs unchanged.
 * - Who the user is comes from lib/auth.js (everyone is an editor for now).
 */
const express = require('express');
const path = require('path');
const { SmartsheetClient } = require('./lib/smartsheet');
const { Store } = require('./lib/store');
const { COLLECTIONS, LimitError } = require('./lib/schema');
const auth = require('./lib/auth');
const { createAudit } = require('./lib/audit');
const chat = require('./lib/chat');
const sample = require('./lib/sample');
const forms = require('./lib/forms');
const guards = require('./lib/guards');
const fin = require('./lib/finimport');
const notify = require('./lib/notify');
const mailer = require('./lib/mailer');
const secure = require('./lib/secure');
const csv = require('./lib/csv');
const records = require('./lib/records');
const rules = require('./app/compliance-rules');

// Pages that may show this app inside a frame (the GitHub Pages front door). Override with the FRAME_ANCESTORS env var.
const FRAME_ANCESTORS = (process.env.FRAME_ANCESTORS || "'self' https://blackknight1950.github.io").replace(/[;\r\n]/g, ' ');
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_DOC_BYTES = 64 * 1024;

const TZ = process.env.APP_TIMEZONE || 'America/Chicago';
const todayLocal = () => { if (/^\d{4}-\d{2}-\d{2}$/.test(process.env.APP_TODAY || '')) return process.env.APP_TODAY; try { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()); } catch (e) { return new Date().toISOString().slice(0, 10); } };

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function loadConfig(overrides) {
  return Object.assign({ identify: auth.identify }, overrides || {});
}

function createStore(overrides) {
  const e = process.env;
  if (!e.SMARTSHEET_ACCESS_TOKEN && !(overrides && overrides.token)) throw new Error('SMARTSHEET_ACCESS_TOKEN is required.');
  const o = overrides || {};
  const client = new SmartsheetClient({ token: o.token || e.SMARTSHEET_ACCESS_TOKEN, base: o.base || e.SMARTSHEET_API_BASE || undefined,
    rateLimitWaitMs: o.rateLimitWaitMs, backoffMs: o.backoffMs, perMinute: o.perMinute });
  let sheetIds = o.sheetIds;
  if (!sheetIds) {
    if (e.SHEET_IDS) { try { sheetIds = JSON.parse(e.SHEET_IDS); } catch (x) { throw new Error('SHEET_IDS is not valid JSON.'); } }
    else { try { sheetIds = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, 'sheets.json'), 'utf8')); } catch (x) { sheetIds = {}; } }
    delete sheetIds._note;
  }
  return new Store(client, { sheetIds, folderId: o.folderId || e.SMARTSHEET_FOLDER_ID, pollMs: o.pollMs || (parseInt(e.POLL_SECONDS, 10) || 20) * 1000, idleMs: o.idleMs,
    sheetPrefix: o.sheetPrefix, log: o.log });
}

function createApp(store, cfg) {
  const audit = (cfg && cfg.audit) || createAudit(store);
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.set('trust proxy', 1); // Render terminates TLS in front of the app

  // ---------- security headers ----------
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", 'font-src https://fonts.gstatic.com',
        "img-src 'self' data:", "connect-src 'self'", "frame-src https://app.smartsheet.com https://app.smartsheetgov.com https://app.smartsheet.eu", "frame-ancestors " + FRAME_ANCESTORS, "base-uri 'none'", "form-action 'self'"].join('; '),
      'Strict-Transport-Security': 'max-age=15552000; includeSubDomains',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
      'X-Permitted-Cross-Domain-Policies': 'none',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups'
    });
    next();
  });

  // ---------- who is this? (see lib/auth.js) ----------
  const identify = (cfg && cfg.identify) || auth.identify;
  app.use((req, res, next) => { const u = identify(req, store); req.session = u ? { r: u.role, u: u.name, id: u.uid || u.name, pr: u.pr || 'open', mode: u.mode || 'open', mc: !!u.mustChange } : null; next(); });
  // A working session stays alive on page loads, saves and the app's "still here" ping; background refreshes do not count.
  app.use((req, res, next) => { if (req.session && (req.method !== 'GET' || req.path === '/' || req.path === '/index.html')) auth.refresh(req, res); next(); });
  auth.mount(app, express, { store, audit, today: todayLocal }); // adds /login, /logout (and /password) when AUTH_MODE=password or accounts
  const signInMode = () => auth.mode() === 'password' || auth.mode() === 'accounts';

  const needApi = (req, res, next) => {
    if (!req.session) return res.status(401).json({ error: 'Sign in required.' });
    if (req.session.mc && req.path !== '/me') return res.status(403).json({ error: 'Choose your own password first.', code: 'password' });
    next();
  };
  const needPage = (req, res, next) => {
    if (!req.session) return signInMode() ? res.redirect(302, '/login') : res.status(401).send('Sign-in required.');
    if (req.session.mc) return res.redirect(302, '/password');
    next();
  };
  const needEditor = (req, res, next) => (req.session && req.session.r === 'editor' ? next() : res.status(403).json({ error: 'Editor access required.' }));
  // Backup, Import and the sample data move whole datasets, so only a Grants Admin may use them. With sign-in off there are no roles, so everyone is allowed (as before).
  const isAdminSession = (s) => !!s && s.r === 'editor' && (s.mode === 'open' || s.pr === 'Grants Admin');
  const needAdmin = (what) => (req, res, next) => {
    if (isAdminSession(req.session)) return next();
    if (req.session) audit.add({ user: req.session.id, action: 'Access Denied', area: 'Admin', field: 'Tried to ' + what, recordId: req.method + ' ' + req.path });
    res.status(403).json({ error: 'Only a Grants Admin can ' + what + '.' });
  };
  const needAjax = (req, res, next) => {
    if (req.get('x-requested-with') !== 'cch') return res.status(400).json({ error: 'Bad request.' });
    if (req.method !== 'DELETE' && !(req.get('content-type') || '').toLowerCase().startsWith('application/json')) return res.status(415).json({ error: 'JSON required.' });
    next();
  };
  const needReady = (req, res, next) => {
    if (store.ready) return next();
    res.set('Retry-After', '3');
    res.status(503).json({ error: store.initError ? 'Cannot reach Smartsheet: ' + store.initError : 'Starting up. Connecting to Smartsheet…' });
  };

  // ---------- health (no Smartsheet call, so it never burns API quota) ----------
  app.get('/healthz', (req, res) => res.json({ ok: true, ready: store.ready }));

  // ---------- app shell and assets ----------
  app.get('/shim.js', (req, res) => res.sendFile(path.join(__dirname, 'public', 'shim.js')));
  app.get(['/', '/index.html'], needPage, (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'app', 'index.html')); });
  app.get('/policy.js', needPage, (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'app', 'policy.js')); });
  app.get('/policy-rules.js', needPage, (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'app', 'policy-rules.js')); });
  app.get('/boardcal.js', needPage, (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'app', 'boardcal.js')); });
  app.get('/compliance-rules.js', needPage, (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'app', 'compliance-rules.js')); });
  app.get('/compliance.js', needPage, (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'app', 'compliance.js')); });
  ['finance', 'reminders', 'security', 'chat'].forEach((n) => app.get('/' + n + '.js', needPage, (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'app', n + '.js')); }));
  app.get('/forms.js', needPage, (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'app', 'forms.js')); });
  app.get('/app.js', needPage, (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'app', 'app.js')); });
  app.get('/import', needPage, (req, res) => { if (!isAdminSession(req.session)) return res.status(403).send('Only a Grants Admin can import data.'); res.sendFile(path.join(__dirname, 'public', 'import.html')); });
  app.get('/import.js', needPage, (req, res) => res.sendFile(path.join(__dirname, 'public', 'import.js')));
  app.get('/sheets', needPage, (req, res) => {
    if (!isAdminSession(req.session)) return res.status(403).send('Only a Grants Admin can see the sheet list.');
    const rows = store.status().filter((s) => !COLLECTIONS[s.collection].hidden).map((s) => '<tr><td>' + (s.permalink ? '<a href="' + esc(s.permalink) + '" target="_blank" rel="noopener">' + esc(s.sheet) + '</a>' : esc(s.sheet)) + '</td><td>' + s.rows + '</td><td>' + (s.lastSync ? esc(new Date(s.lastSync).toISOString().slice(11, 19) + ' UTC') : '—') + '</td></tr>').join('');
    res.set('Cache-Control', 'no-store').type('html').send('<!DOCTYPE html><meta charset="utf-8"><title>Data in Smartsheet</title><body style="font-family:Arial,sans-serif;background:#f7f5f0;color:#12203a;padding:30px"><div style="max-width:640px;margin:0 auto;background:#fff;border:1px solid #d8d3c7;border-radius:14px;padding:24px 28px"><h1 style="font-size:22px;margin:0 0 8px">Data in Smartsheet</h1><p style="color:#5b6572;font-size:14px;line-height:1.5">Every record in this app is a row in one of these sheets. You can filter, report and share them in Smartsheet. Please do not rename or delete columns, or edit the <b>_id</b> and <b>_extra</b> columns.</p><table style="width:100%;border-collapse:collapse;font-size:14px"><tr style="text-align:left;color:#5b6572"><th>Sheet</th><th>Rows</th><th>Last checked</th></tr>' + rows + '</table><p><a href="/" style="color:#5c4518">Back to the app</a></p></div></body>');
  });


  // ---------- calendar feed (token link, no sign-in so Outlook can read it) ----------
  app.get('/cal/:tok', secure.rateLimit({ max: 60, keyFn: (req) => req.ip, message: 'Too many requests.' }), (req, res) => {
    const scope = notify.verifyToken(String(req.params.tok || '').replace(/\.ics$/, '')); if (!scope) return res.status(404).type('text').send('Not found.');
    if (!store.ready) return res.status(503).set('Retry-After', '30').type('text').send('Starting up.');
    res.set({ 'Cache-Control': 'private, max-age=900', 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="cch-grants.ics"' }).send(notify.ics(store, todayLocal(), scope));
  });
  // ---------- morning trigger for an outside scheduler (GitHub Actions, Render cron, Power Automate) ----------
  app.post('/cron/digest', secure.rateLimit({ max: 12, keyFn: (req) => req.ip, message: 'Too many requests.' }), async (req, res, next) => {
    try {
      const want = process.env.CRON_TOKEN; if (!want || want.length < 16) return res.status(404).type('text').send('Not found.');
      const got = (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || req.get('x-cron-token') || '';
      const a = Buffer.from(String(got)), b = Buffer.from(want);
      if (a.length !== b.length || !require('crypto').timingSafeEqual(a, b)) { audit.add({ user: 'cron', action: 'Access Denied', area: 'Cron', field: 'Wrong token', recordId: req.ip }); return res.status(401).type('text').send('No.'); }
      if (!store.ready) return res.status(503).json({ error: 'Starting up. Try again in a minute.' });
      const out = await notify.runDaily({ store, audit, today: todayLocal(), by: 'cron' });
      res.json({ ok: out.ok, skipped: out.skipped || '', sheet: out.sheet ? { rows: out.sheet.total, added: out.sheet.added, updated: out.sheet.updated, removed: out.sheet.removed } : undefined, sent: (out.results || []).filter((x) => x.status === 'sent').length, results: (out.results || []).map((x) => ({ status: x.status })) });
    } catch (e) { next(e); }
  });

  // ---------- API ----------
  const api = express.Router();
  api.use(needApi);
  api.use(secure.rateLimit({ max: parseInt(process.env.API_RATE_PER_MINUTE, 10) || 1500 }));
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); store.touch(); next(); });
  const slow = (n) => secure.rateLimit({ max: n, message: 'That is a lot of requests for that. Wait a minute and try again.' });
  api.post('/ping', needAjax, (req, res) => res.json({ ok: true })); // the app calls this when the person is using it, which keeps the session alive
  const checkColl = (req, res, next) => (COLLECTIONS[req.params.coll] && !COLLECTIONS[req.params.coll].hidden ? next() : res.status(404).json({ error: 'Unknown collection.' }));
  // ---------- audit trail (who added, changed or deleted what) ----------
  const fieldTitles = (coll) => { const m = {}; COLLECTIONS[coll].fields.forEach((f) => { m[f.key] = f.title; }); return (k) => m[k] || k; };
  const brief = (coll, d) => { const f = COLLECTIONS[coll].fields[0]; return f && d ? String(d[f.key] == null ? '' : d[f.key]).slice(0, 120) : ''; };
  const record = (req, action, coll, id, extra) => { if (coll === 'activity') return; audit.add(Object.assign({ user: req.session.id, action, area: COLLECTIONS[coll].sheet, recordId: id }, extra)); };
  const recordEdits = (req, coll, id, prev, next, keys) => { audit.changes(prev, next, keys, fieldTitles(coll)).slice(0, 25).forEach((c) => record(req, 'Record Edited', coll, id, { field: c.field, oldValue: c.oldValue, newValue: c.newValue })); };
  const checkId2 = (name) => (req, res, next) => (ID_RE.test(String(req.params[name] || '')) ? next() : res.status(400).json({ error: 'Bad id.' }));
  const checkId = (req, res, next) => (ID_RE.test(req.params.id) ? next() : res.status(400).json({ error: 'Bad id.' }));
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const bodyDoc = (req, key) => { const d = req.body && req.body[key]; if (!isObj(d) || Buffer.byteLength(JSON.stringify(d)) > MAX_DOC_BYTES) return null; return d; };

  api.get('/me', (req, res) => res.json({ role: req.session.r, name: req.session.u, uid: req.session.id, pr: req.session.pr, mode: req.session.mode, mustChange: req.session.mc, ready: store.ready }));
  auth.mountAdmin(api, { store, audit, needAjax, today: todayLocal }); // accounts mode: add people, set initial passwords (Grants Admin only)

  api.get('/c/:coll', needReady, checkColl, (req, res) => {
    const coll = req.params.coll;
    const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 5000, 5000));
    const etag = store.etag(coll, limit);
    res.set('ETag', etag);
    if (req.get('if-none-match') === etag) return res.status(304).end();
    res.json({ docs: store.list(coll, limit) });
  });
  api.post('/c/:coll', needEditor, needAjax, needReady, checkColl, async (req, res, next) => {
    try {
      const data = bodyDoc(req, 'data'); if (!data) return res.status(400).json({ error: 'Invalid document.' });
      const bad = guards.check(req.params.coll, 'create', null, data, null, req.session, store, todayLocal()); if (bad) return res.status(bad.status).json({ error: bad.error });
      const id = await store.add(req.params.coll, data); record(req, 'Record Added', req.params.coll, id, { newValue: brief(req.params.coll, data) });
      res.status(201).json({ id });
    } catch (e) { next(e); }
  });
  api.put('/c/:coll/:id', needEditor, needAjax, needReady, checkColl, checkId, async (req, res, next) => {
    try {
      const data = bodyDoc(req, 'data'); if (!data) return res.status(400).json({ error: 'Invalid document.' });
      const bad = guards.check(req.params.coll, 'update', req.params.id, data, store.get(req.params.coll, req.params.id), req.session, store, todayLocal()); if (bad) return res.status(bad.status).json({ error: bad.error });
      const prev = store.get(req.params.coll, req.params.id);
      await store.set(req.params.coll, req.params.id, data);
      if (prev) recordEdits(req, req.params.coll, req.params.id, prev, data, null); else record(req, 'Record Added', req.params.coll, req.params.id, { newValue: brief(req.params.coll, data) });
      res.json({ id: req.params.id });
    } catch (e) { next(e); }
  });
  api.patch('/c/:coll/:id', needEditor, needAjax, needReady, checkColl, checkId, async (req, res, next) => {
    try {
      const patch = bodyDoc(req, 'patch'); if (!patch) return res.status(400).json({ error: 'Invalid patch.' });
      const prev = store.get(req.params.coll, req.params.id);
      if (prev) { const bad = guards.check(req.params.coll, 'update', req.params.id, Object.assign({}, prev, patch), prev, req.session, store, todayLocal()); if (bad) return res.status(bad.status).json({ error: bad.error }); }
      const r = await store.patch(req.params.coll, req.params.id, patch); if (r === null) return res.status(404).json({ error: 'Not found.' });
      if (prev) recordEdits(req, req.params.coll, req.params.id, prev, Object.assign({}, prev, patch), Object.keys(patch));
      res.json({ id: r });
    } catch (e) { next(e); }
  });
  api.delete('/c/:coll/:id', needEditor, needAjax, needReady, checkColl, checkId, async (req, res, next) => {
    try {
      const bad = guards.check(req.params.coll, 'delete', req.params.id, null, store.get(req.params.coll, req.params.id), req.session, store, todayLocal()); if (bad) return res.status(bad.status).json({ error: bad.error });
      const gone = store.get(req.params.coll, req.params.id);
      await store.remove(req.params.coll, req.params.id); record(req, 'Record Deleted', req.params.coll, req.params.id, { oldValue: brief(req.params.coll, gone) });
      res.status(204).end();
    } catch (e) { next(e); }
  });

  api.get('/export', needAdmin('download a backup'), needReady, (req, res) => {
    audit.add({ user: req.session.id, action: 'Backup Downloaded', area: 'Backup', field: 'Records exported', newValue: String(store.exportOps().length) });
    const sec = (store.list('settings').find((d) => d.id === 'security') || { data: {} }).data; store.set('settings', 'security', Object.assign({}, sec, { lastBackupAt: todayLocal() })).catch(() => {});
    res.set('Content-Disposition', 'attachment; filename="cch-grants-export-' + new Date().toISOString().slice(0, 10) + '.json"');
    res.json({ exportedAt: new Date().toISOString(), ops: store.exportOps() });
  });
  api.post('/import', needAdmin('import data'), needAjax, needReady, async (req, res, next) => {
    const ops = req.body && req.body.ops; const overwrite = !!(req.body && req.body.overwrite);
    if (!Array.isArray(ops) || ops.length > 20000) return res.status(400).json({ error: 'Expected {ops:[…]} with up to 20,000 items.' });
    const groups = {}; let rejected = 0;
    for (const o of ops) {
      const parts = String((o && o.path) || '').split('/');
      if (!o || o.op !== 'set' || parts.length !== 2 || !COLLECTIONS[parts[0]] || COLLECTIONS[parts[0]].hidden || !ID_RE.test(parts[1]) || !isObj(o.data) || Buffer.byteLength(JSON.stringify(o.data)) > MAX_DOC_BYTES) { rejected++; continue; }
      (groups[parts[0]] = groups[parts[0]] || []).push({ id: parts[1], data: o.data });
    }
    try {
      let added = 0, skipped = 0;
      for (const [coll, items] of Object.entries(groups)) { const r = await store.importMany(coll, items, overwrite); added += r.added; skipped += r.skipped; }
      if (added) audit.add({ user: req.session.id, action: 'Record Added', area: 'Import', field: 'Records imported', newValue: String(added) });
      res.json({ added, skipped, rejected });
    } catch (e) { next(e); }
  });
  // Sample data for the County Policy phase: one invented award, tagged "demo-", loaded and removed in one click.
  // ---------- County forms, prefilled (lib/forms.js) ----------
  // Which forms an award needs, and the County's own template filled in from what the app already knows.
  api.get('/forms/due', needReady, (req, res, next) => { try { res.json({ items: forms.dueSoon(store, todayLocal()) }); } catch (e) { next(e); } });
  api.get('/forms/:grant', needReady, checkId2('grant'), (req, res, next) => {
    try { const c = forms.catalog(store, req.params.grant, todayLocal(), { sub: String(req.query.sub || '') }); if (!c) return res.status(404).json({ error: 'Award not found.' }); res.json(c); } catch (e) { next(e); }
  });
  api.get('/forms/:grant/:form/download', needReady, checkId2('grant'), async (req, res, next) => {
    try {
      const q = req.query; const opts = { me: req.session.u && req.session.mode !== 'open' ? req.session.u : '', sub: String(q.sub || ''), period: /^\d{4}-\d{2}$/.test(q.period || '') ? q.period : '', rec: String(q.rec || ''), fy: /^\d{4}$/.test(q.fy || '') ? q.fy : '' };
      const r = await forms.build(store, String(req.params.form), req.params.grant, todayLocal(), opts);
      audit.add({ user: req.session.id, action: 'Form Downloaded', area: 'Forms', field: String(req.params.form), newValue: r.filename, recordId: req.params.grant });
      res.set({ 'Content-Type': r.mime, 'Content-Disposition': 'attachment; filename="' + r.filename.replace(/"/g, '') + '"' }).send(r.buffer);
    } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); next(e); }
  });
  // Remove awards you do not manage, with every record that hangs off them (Grants Admin only, and it asks twice in the app).
  api.post('/admin/remove-awards', needAdmin('remove awards'), needAjax, needReady, async (req, res, next) => {
    try {
      const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.filter((x) => typeof x === 'string' && ID_RE.test(x)).slice(0, 50) : [];
      if (!ids.length) return res.status(400).json({ error: 'Choose at least one award.' });
      const removed = {}; const names = [];
      for (const id of ids) {
        const g = store.get('grants', id); if (!g) continue; names.push(g.name || id);
        for (const [coll, def] of Object.entries(COLLECTIONS)) {
          if (def.hidden || coll === 'grants') continue;
          const linked = def.fields.some((f) => f.key === 'grantId'); const byName = coll === 'risks';
          if (!linked && !byName) continue;
          for (const d of store.list(coll)) {
            const hit = linked ? d.data.grantId === id : (d.data.grantName && d.data.grantName === g.name);
            if (hit) { await store.remove(coll, d.id); removed[coll] = (removed[coll] || 0) + 1; }
          }
        }
        await store.remove('grants', id); removed.grants = (removed.grants || 0) + 1;
      }
      audit.add({ user: req.session.id, action: 'Record Deleted', area: 'Awards removed', field: 'Awards removed with their records', oldValue: names.join('; ').slice(0, 300), newValue: JSON.stringify(removed).slice(0, 300) });
      res.json({ removed, names });
    } catch (e) { next(e); }
  });
  const needSampleAdmin = needAdmin('load or remove the sample data');
  api.get('/admin/sample', needSampleAdmin, needReady, (req, res) => res.json({ loaded: sample.present(store).length > 0, count: sample.present(store).length, name: sample.NAME }));
  api.post('/admin/sample', needSampleAdmin, needAjax, needReady, async (req, res, next) => {
    try {
      const action = req.body && req.body.action;
      if (action === 'load') { const n = await sample.load(store, todayLocal()); audit.add({ user: req.session.id, action: 'Record Added', area: 'Sample data', field: 'Sample records loaded', newValue: String(n) }); return res.json({ loaded: true, count: n }); }
      if (action === 'remove') { const n = await sample.remove(store); audit.add({ user: req.session.id, action: 'Record Deleted', area: 'Sample data', field: 'Sample records removed', oldValue: String(n) }); return res.json({ loaded: false, removed: n }); }
      res.status(400).json({ error: 'Use action "load" or "remove".' });
    } catch (e) { next(e); }
  });

  // ---------- finance and time data import (lib/finimport.js) ----------
  const finInput = (b) => ({ kind: String(b.kind || ''), text: typeof b.text === 'string' ? b.text : '', mapping: isObj(b.mapping) ? b.mapping : null, grantId: typeof b.grantId === 'string' && ID_RE.test(b.grantId) ? b.grantId : '', mode: b.mode === 'add' ? 'add' : 'replace',
    createLines: b.createLines !== false, maskStaff: b.maskStaff !== false, fullPeriodHours: +b.fullPeriodHours || 0, pctIsFraction: !!b.pctIsFraction, asOf: typeof b.asOf === 'string' ? b.asOf : '', fileName: typeof b.fileName === 'string' ? b.fileName : '',
    allowDuplicate: !!b.allowDuplicate, skipErrors: !!b.skipErrors });
  api.get('/finance/kinds', (req, res) => res.json({ kinds: Object.entries(fin.KINDS).map(([id, k]) => ({ id, label: k.label, help: k.help, fields: k.fields.map((f) => ({ key: f.key, label: f.label, req: !!f.req })) })), canImport: fin.canImport(req.session) }));
  api.get('/finance/template/:kind', (req, res) => {
    const t = fin.template(String(req.params.kind)); if (!t) return res.status(404).json({ error: 'Unknown kind.' });
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="cch-grants-' + String(req.params.kind).replace(/[^a-z]/g, '') + '-template.csv"' }).send(t);
  });
  api.post('/finance/preview', needEditor, needAjax, needReady, slow(30), (req, res, next) => {
    try { const p = fin.plan(store, finInput(req.body || {}), todayLocal(), req.session); if (!p.ok) return res.status(p.status || 400).json({ error: p.error }); delete p.writes; res.json(p); } catch (e) { next(e); }
  });
  api.post('/finance/import', needEditor, needAjax, needReady, slow(10), async (req, res, next) => {
    try { const r = await fin.apply(store, audit, finInput(req.body || {}), todayLocal(), req.session); if (!r.ok) return res.status(r.status || 400).json(r); res.json(r); } catch (e) { next(e); }
  });
  api.get('/finance/reconcile', needReady, (req, res) => res.json({ today: todayLocal(), awards: fin.reconcile(store, todayLocal()).filter((a) => req.session.mode === 'open' || req.session.pr !== 'Program Lead' || !a.lead || fin.canTouch(req.session, store.get('grants', a.grantId) || {})) }));

  // ---------- reminders: email, calendar feed (lib/notify.js) ----------
  const myEmail = (req) => (req.session.mode !== 'open' && /@/.test(req.session.id) ? String(req.session.id).toLowerCase() : '');
  const publicBase = (req) => String(process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || (req.protocol + '://' + req.get('host'))).replace(/\/+$/, '');
  api.get('/reminders', needReady, (req, res) => {
    const today = todayLocal(); const cfg = notify.config(store); const email = myEmail(req); const isAdm = isAdminSession(req.session);
    const me = email ? (notify.recipients(store).find((r) => r.email === email) || { email, name: req.session.u, scope: 'mine' }) : { email: '', name: req.session.u, scope: isAdm ? 'all' : 'mine' };
    const items = notify.collect(store, today, { daysAhead: cfg.daysAhead });
    const mine = req.session.mode === 'open' ? items : notify.itemsFor(items, me);
    const u = email ? store.list('appusers', 5000).find((d) => String(d.data.email).toLowerCase() === email) : null;
    const sh = store.sheetInfo('deadlines');
    res.json({ today, channel: cfg.channel, fallbackEmail: isAdm ? cfg.fallbackEmail : '', sheet: isAdm && sh ? { permalink: sh.permalink, rows: sh.rows } : null, enabled: cfg.enabled, hour: cfg.hour, daysAhead: cfg.daysAhead, recipients: isAdm ? cfg.recipients : [], via: mailer.configured(), calendar: !!notify.calToken('*'), cron: !!process.env.CRON_TOKEN, tz: TZ,
      myEmail: email, myPref: u && u.data.notify === 'off' ? 'off' : 'daily', mine: mine.slice(0, 60).map((x) => ({ sev: x.sev, kind: x.kind, grant: x.grant, title: x.title, due: x.due, tab: x.tab })), total: mine.length, accountRecipients: isAdm ? notify.recipients(store).map((r) => ({ email: r.email, name: r.name, scope: r.scope })) : [] });
  });
  api.post('/reminders/config', needAdmin('change reminder settings'), needAjax, needReady, async (req, res, next) => {
    try {
      const b = req.body || {}; const prev = notify.config(store);
      const recips = (Array.isArray(b.recipients) ? b.recipients : []).slice(0, 50).map((r) => ({ name: String((r && r.name) || '').trim().slice(0, 120), email: String((r && r.email) || '').trim().toLowerCase().slice(0, 120), scope: r && r.scope === 'all' ? 'all' : 'mine' })).filter((r) => mailer.EMAIL_RE.test(r.email));
      const fb = String(b.fallbackEmail || '').trim().toLowerCase(); if (fb && !mailer.EMAIL_RE.test(fb)) return res.status(400).json({ error: 'The fallback address is not a valid email.' });
      const next = { channel: ['email', 'smartsheet', 'both'].includes(b.channel) ? b.channel : 'smartsheet', fallbackEmail: fb, enabled: b.enabled === true, hour: Number.isInteger(b.hour) && b.hour >= 0 && b.hour <= 23 ? b.hour : 7, daysAhead: [3, 7, 14, 30].includes(+b.daysAhead) ? +b.daysAhead : 7, recipients: recips };
      await store.set('settings', 'notify', next);
      if (prev.channel !== next.channel) audit.add({ user: req.session.id, action: 'Setting Changed', area: 'Reminders', field: 'How reminders are sent', oldValue: prev.channel, newValue: next.channel });
      if (prev.enabled !== next.enabled) audit.add({ user: req.session.id, action: 'Setting Changed', area: 'Reminders', field: 'Email reminders', oldValue: prev.enabled ? 'on' : 'off', newValue: next.enabled ? 'on' : 'off' });
      if (JSON.stringify(prev.recipients) !== JSON.stringify(next.recipients)) audit.add({ user: req.session.id, action: 'Setting Changed', area: 'Reminders', field: 'Extra recipients', newValue: String(next.recipients.length) });
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
  api.post('/reminders/prefs', needAjax, needReady, async (req, res, next) => {
    try {
      const email = myEmail(req); if (!email) return res.status(400).json({ error: 'Personal reminder settings need a signed-in account.' });
      const a = store.list('appusers', 5000).find((d) => String(d.data.email).toLowerCase() === email); if (!a) return res.status(404).json({ error: 'No account found.' });
      const v = req.body && req.body.notify === 'off' ? 'off' : 'daily'; await store.patch('appusers', a.id, { notify: v });
      audit.add({ user: req.session.id, action: 'Setting Changed', area: 'Reminders', field: 'My reminder email', newValue: v === 'off' ? 'off' : 'on' });
      res.json({ ok: true, notify: v });
    } catch (e) { next(e); }
  });
  api.post('/reminders/run', needAdmin('send reminders'), needAjax, needReady, slow(6), async (req, res, next) => {
    try {
      const b = req.body || {}; const dry = b.mode !== 'send'; const me = myEmail(req);
      const only = b.mode === 'test' ? (me || String(b.to || '').toLowerCase()) : '';
      if (b.mode === 'test' && !mailer.EMAIL_RE.test(only)) return res.status(400).json({ error: 'Enter an email address to send the test to.' });
      if (b.mode === 'test') {
        const d = { subject: 'Grants Command Center: test reminder', text: 'This is a test message from the Grants Command Center. If you can read it, reminder email is working.', html: '<p>This is a test message from the Grants Command Center. If you can read it, reminder email is working.</p>' };
        const r = await mailer.send(Object.assign({ to: only }, d));
        await store.add('notifications', { subject: d.subject, to: only, at: new Date().toISOString(), day: todayLocal(), status: r.ok ? 'Sent' : (r.via ? 'Failed' : 'Not sent: email is not set up'), via: r.via || '', items: 0, late: 0, error: r.ok ? '' : String(r.error || ''), kind: 'test' }).catch(() => {});
        return res.json({ ok: r.ok, via: r.via || 'none', error: r.ok ? '' : r.error });
      }
      const out = await notify.runDigest({ store, audit, today: todayLocal(), force: !dry, dryRun: dry, by: req.session.id });
      res.json(out);
    } catch (e) { next(e); }
  });
  api.get('/reminders/log', needAdmin('read the reminder log'), needReady, (req, res) => res.json({ rows: store.list('notifications', 300).map((d) => d.data).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 200) }));
  // The Smartsheet-automation channel: keep the sheet current, and look at the rules someone created on it.
  api.post('/reminders/sync', needAdmin('update the reminder sheet'), needAjax, needReady, slow(10), async (req, res, next) => {
    try { res.json(await notify.syncSheet({ store, audit, today: todayLocal(), by: req.session.id, dryRun: !!(req.body && req.body.dryRun) })); } catch (e) { next(e); }
  });
  api.get('/reminders/automation', needAdmin('check the Smartsheet automation'), needReady, slow(10), async (req, res, next) => {
    try { res.json(await notify.checkAutomation(store)); } catch (e) { next(e); }
  });
  api.get('/reminders/calendar-link', needReady, (req, res) => {
    const scope = myEmail(req) || '*'; const tok = notify.calToken(scope);
    if (!tok) return res.json({ enabled: false, why: 'Set SESSION_SECRET (or CAL_SECRET) on the host to turn on the calendar link.' });
    audit.add({ user: req.session.id, action: 'Calendar Link Created', area: 'Reminders', field: 'Scope', newValue: scope === '*' ? 'all awards' : 'mine' });
    res.json({ enabled: true, url: publicBase(req) + '/cal/' + tok + '.ics', scope: scope === '*' ? 'all awards' : 'your awards' });
  });

  // ---------- help assistant (lib/chat.js). The key stays on the host. ----------
  api.get('/chat/status', needReady, (req, res) => {
    const st = chat.status(store); const adm = isAdminSession(req.session);
    res.json(adm ? { enabled: st.enabled, configured: st.configured, shareAward: st.shareAward, provider: st.provider, model: st.model, admin: true } : { enabled: st.enabled, admin: false });
  });
  api.post('/chat', needAjax, needReady, slow(20), async (req, res, next) => {
    try {
      const out = await chat.answer({ store, notify, body: req.body || {}, session: req.session, today: todayLocal(), admin: isAdminSession(req.session), log: (m) => console.error(m) });
      if (out.status === 200) audit.add({ user: req.session.id, action: 'Assistant Used', area: 'Assistant', field: 'Question asked' });
      res.status(out.status).json(out.body);
    } catch (e) { next(e); }
  });
  api.post('/admin/chat/test', needAdmin('test the assistant connection'), needAjax, needReady, slow(10), async (req, res, next) => {
    try { const out = await chat.test({ log: (m) => console.error(m) }); audit.add({ user: req.session.id, action: 'Setting Checked', area: 'Assistant', field: 'Connection test', newValue: out.body.ok ? 'worked' : 'failed' }); res.status(out.status).json(out.body); } catch (e) { next(e); }
  });
  api.post('/admin/chat', needAdmin('change the assistant settings'), needAjax, needReady, async (req, res, next) => {
    try {
      const b = req.body || {}; const prev = chat.settings(store); const next2 = { enabled: b.enabled !== false, shareAward: b.shareAward === true };
      await store.set('settings', 'chat', next2);
      if ((prev.enabled !== false) !== next2.enabled) audit.add({ user: req.session.id, action: 'Setting Changed', area: 'Assistant', field: 'Help assistant', oldValue: prev.enabled === false ? 'off' : 'on', newValue: next2.enabled ? 'on' : 'off' });
      if ((prev.shareAward === true) !== next2.shareAward) audit.add({ user: req.session.id, action: 'Setting Changed', area: 'Assistant', field: 'Share award summary with the assistant', oldValue: prev.shareAward === true ? 'on' : 'off', newValue: next2.shareAward ? 'on' : 'off' });
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // ---------- audit log viewer and export (Grants Admin) ----------
  const auditRows = async (q) => {
    const all = (await store.readRecent('auditlog', Math.min(5000, parseInt(q.load, 10) || 2000))).map((d) => d.data);
    const has = (v, s) => !s || String(v || '').toLowerCase().includes(String(s).toLowerCase());
    const from = /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : ''; const to = /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? q.to : '';
    const rows = all.filter((r) => has(r.user, q.user) && (!q.action || r.action === q.action) && has(r.area, q.area)
      && (!from || String(r.ts).slice(0, 10) >= from) && (!to || String(r.ts).slice(0, 10) <= to)
      && (!q.q || [r.user, r.action, r.area, r.recordId, r.field, r.oldValue, r.newValue].some((v) => has(v, q.q))));
    return { all, rows };
  };
  api.get('/admin/audit', needAdmin('read the audit log'), needReady, slow(30), async (req, res, next) => {
    try {
      const { all, rows } = await auditRows(req.query || {}); const lim = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 200, 1000));
      res.json({ loaded: all.length, matched: rows.length, rows: rows.slice(0, lim), actions: Array.from(new Set(all.map((r) => r.action))).filter(Boolean).sort(), users: Array.from(new Set(all.map((r) => r.user))).filter(Boolean).sort().slice(0, 200), enabled: audit.enabled });
    } catch (e) { next(e); }
  });
  api.get('/admin/audit.csv', needAdmin('export the audit log'), needReady, slow(6), async (req, res, next) => {
    try {
      const { rows } = await auditRows(req.query || {});
      const head = ['When (UTC)', 'User', 'Action', 'Area', 'Record', 'Field', 'Old value', 'New value'];
      audit.add({ user: req.session.id, action: 'Audit Exported', area: 'Audit log', field: 'Rows exported', newValue: String(rows.length) });
      res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="cch-grants-audit-' + todayLocal() + '.csv"' }).send(csv.stringify(head, rows.map((r) => [r.ts, r.user, r.action, r.area, r.recordId, r.field, r.oldValue, r.newValue])));
    } catch (e) { next(e); }
  });
  api.get('/admin/selfcheck', needAdmin('see the security check'), needReady, (req, res) => {
    const sec = (store.list('settings').find((d) => d.id === 'security') || { data: {} }).data; const rev = (store.list('settings').find((d) => d.id === 'rules') || { data: {} }).data;
    res.json({ today: todayLocal(), checks: secure.selfCheck({ store, audit, today: todayLocal(), auth, rules }), security: { tokenRotatedAt: sec.tokenRotatedAt || '', lastBackupAt: sec.lastBackupAt || '' }, rules: { meta: rules.META, review: { reviewedBy: rev.reviewedBy || '', reviewedAt: rev.reviewedAt || '', note: rev.note || '' } }, inventory: records.inventory(store), version: require('./package.json').version });
  });
  api.post('/admin/security', needAdmin('record security details'), needAjax, needReady, async (req, res, next) => {
    try {
      const d = String((req.body && req.body.tokenRotatedAt) || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > todayLocal()) return res.status(400).json({ error: 'Enter the date the Smartsheet token was replaced (not in the future).' });
      const sec = (store.list('settings').find((x) => x.id === 'security') || { data: {} }).data; await store.set('settings', 'security', Object.assign({}, sec, { tokenRotatedAt: d }));
      audit.add({ user: req.session.id, action: 'Setting Changed', area: 'Security', field: 'Smartsheet token replaced on', newValue: d }); res.json({ ok: true });
    } catch (e) { next(e); }
  });
  api.get('/rules', needReady, (req, res) => { const rev = (store.list('settings').find((d) => d.id === 'rules') || { data: {} }).data; res.json({ meta: rules.META, review: { reviewedBy: rev.reviewedBy || '', reviewedAt: rev.reviewedAt || '', note: rev.note || '' }, today: todayLocal() }); });
  api.post('/admin/rules-review', needAdmin('record a rules review'), needAjax, needReady, async (req, res, next) => {
    try {
      const b = req.body || {}; const by = String(b.reviewedBy || '').trim().slice(0, 160); const at = String(b.reviewedAt || '');
      if (!by) return res.status(400).json({ error: 'Enter who reviewed the rules (name and office).' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(at) || at > todayLocal()) return res.status(400).json({ error: 'Enter the review date (not in the future).' });
      await store.set('settings', 'rules', { reviewedBy: by, reviewedAt: at, note: String(b.note || '').trim().slice(0, 400), version: rules.META.version });
      audit.add({ user: req.session.id, action: 'Setting Changed', area: 'Compliance rules', field: 'Rules reviewed', newValue: by + ' on ' + at + ' (rules ' + rules.META.version + ')' }); res.json({ ok: true });
    } catch (e) { next(e); }
  });

  api.get('/status', needEditor, (req, res) => res.json({ ready: store.ready, requestsLastMinute: store.c.usedLastMinute(), sheets: store.status() }));

  app.use('/api', express.json({ limit: '8mb' }), api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return;
    const isApi = req.path.startsWith('/api');
    if (err instanceof LimitError) return res.status(413).json({ error: err.message });
    if (err && err.conflict) return res.status(409).json({ error: err.message });
    if (err && (err.status === 429 || err.retryable)) { console.error(err.message); return res.status(503).json({ error: 'Smartsheet is busy. Try again in a moment.' }); }
    if (err && err.status) { console.error(err.message); return res.status(502).json({ error: 'Smartsheet rejected the request.' }); }
    console.error(err);
    if (isApi) return res.status(500).json({ error: 'Server error.' });
    res.status(500).send('Server error.');
  });
  return app;
}

async function main() {
  const cfg = loadConfig();
  const store = createStore();
  const audit = createAudit(store); cfg.audit = audit;
  const app = createApp(store, cfg);
  const port = parseInt(process.env.PORT, 10) || 3000;
  app.listen(port, () => console.log('CCH Grants Command Center listening on ' + port));
  // Connect to Smartsheet in the background so the web service starts (and passes health checks) right away.
  const connect = async () => {
    try {
      store.initError = null; await store.init(); console.log('Connected to Smartsheet. ' + Object.keys(COLLECTIONS).length + ' sheets ready.');
      try { await auth.bootstrap(store, audit); } catch (e) { console.error('Could not create the first administrator: ' + e.message); }
    }
    catch (e) { store.initError = e.message; console.error('Smartsheet connection failed: ' + e.message + ' (retrying in 30s)'); setTimeout(connect, 30000); }
  };
  connect();
  notify.startScheduler({ store, audit, today: todayLocal, tz: TZ });
  // Render stops the old copy on every deploy: write any audit entries still waiting before exiting.
  process.on('SIGTERM', () => { const t = setTimeout(() => process.exit(0), 4000); audit.flush().catch(() => {}).then(() => { clearTimeout(t); process.exit(0); }); });
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });

module.exports = { createApp, createStore, loadConfig };
