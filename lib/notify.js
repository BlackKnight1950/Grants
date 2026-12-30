'use strict';
/**
 * Reminders: the part of this app that reaches people who are not looking at it.
 *
 *   collect()        everything that is late or coming up, across compliance, tasks, reports, effort certifications,
 *                    County forms and finance data, each tied to an award and its program lead
 *   buildDigest()    one plain email per person: what is late, what is due soon, a link back to the app
 *   runDigest()      who gets what, once per day, logged in the "Reminder Emails" sheet
 *   startScheduler() checks every 10 minutes whether today's emails are due (the app must be awake; see CRON_TOKEN)
 *   ics()            a calendar feed people subscribe to in Outlook or Google Calendar, with a reminder on each deadline
 *
 * Email never carries dollar amounts, salaries or staff names. It names the award, the thing to do and the date.
 * Nothing is sent until a Grants Admin turns reminders on in the Reminders tab.
 */
const crypto = require('crypto');
const CC = require('../app/compliance-rules');
const forms = require('./forms');
const fin = require('./finimport');
const mailer = require('./mailer');

const key = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9@.]+/g, '');
const flat = (list) => list.map((d) => Object.assign({ id: d.id }, d.data));
const doc = (store, id) => { const d = store.list('settings').find((x) => x.id === id); return d ? d.data : {}; };
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const SEV = { overdue: 3, due: 2, open: 1, later: 0 };
const KIND_TAB = { Compliance: 'compliance', Task: 'detail', Report: 'reports', 'Time and effort': 'effort', Form: 'forms', Finance: 'budget' };

function config(store) {
  const c = doc(store, 'notify');
  const channel = ['email', 'smartsheet', 'both'].includes(c.channel) ? c.channel : 'smartsheet';
  return { channel, fallbackEmail: mailer.EMAIL_RE.test(String(c.fallbackEmail || '')) ? String(c.fallbackEmail).toLowerCase() : '', enabled: c.enabled === true, hour: Number.isInteger(c.hour) && c.hour >= 0 && c.hour <= 23 ? c.hour : 7, daysAhead: [3, 7, 14, 30].includes(+c.daysAhead) ? +c.daysAhead : 7, recipients: Array.isArray(c.recipients) ? c.recipients.filter((r) => r && mailer.EMAIL_RE.test(String(r.email || ''))).slice(0, 50) : [] };
}

// ---------------------------------------------------------------- what is due
function collect(store, today, opts) {
  const o = opts || {}; const out = [];
  const grants = flat(store.list('grants')); const subs = flat(store.list('subs')); const reports = flat(store.list('reports')); const te = flat(store.list('timeeffort'));
  const obs = flat(store.list('obligations')); const amend = flat(store.list('amendments')); const tasks = flat(store.list('tasks'));
  const org = doc(store, 'org');
  const push = (g, x) => out.push(Object.assign({ grantId: g ? g.id : '', grant: g ? g.name : 'All federal and State awards', lead: g ? (g.programLead || '') : '' }, x));
  const agg = { state: false, federal: false, direct: false };
  for (const g of grants) {
    const ctx = { today, g, org, subs: subs.filter((s) => s.grantId === g.id), reports: reports.filter((r) => r.grantId === g.id), timeeffort: te.filter((t) => t.grantId === g.id), obligations: obs.filter((x) => x.grantId === g.id), amendments: amend };
    let ev; try { ev = CC.evaluate(ctx); } catch (e) { continue; }
    agg.state = agg.state || ev.det.state; agg.federal = agg.federal || ev.det.federal; agg.direct = agg.direct || ev.det.direct;
    ev.items.filter((x) => x.scope !== 'org' && x.status in SEV).forEach((x) => push(g, { kind: 'Compliance', sev: SEV[x.status], status: x.status, title: x.title, due: x.due || '', tab: 'compliance', key: 'c|' + x.key + '|' + (x.period || '') }));
    tasks.filter((t) => t.grantId === g.id && !t.done && t.due).forEach((t) => push(g, { kind: 'Task', sev: t.due < today ? 3 : 2, status: t.due < today ? 'overdue' : 'due', title: t.title, due: t.due, tab: 'detail', key: 't|' + t.id }));
    reports.filter((r) => r.grantId === g.id && r.due && !/submitted|accepted|complete|closed/i.test(r.status || '')).forEach((r) => push(g, { kind: 'Report', sev: r.due < today ? 3 : 2, status: r.due < today ? 'overdue' : 'due', title: r.name, due: r.due, tab: 'reports', key: 'r|' + r.id }));
    te.filter((t) => t.grantId === g.id && t.due && t.status !== 'Certified').forEach((t) => push(g, { kind: 'Time and effort', sev: t.due < today ? 3 : 2, status: t.due < today ? 'overdue' : 'due', title: 'Time and effort certification, ' + (t.period || 'period'), due: t.due, tab: 'effort', key: 'e|' + t.id }));
  }
  if (agg.state || agg.federal) CC.orgItems(org, today, agg).filter((x) => x.status in SEV).forEach((x) => push(null, { kind: 'Compliance', sev: SEV[x.status], status: x.status, title: x.title, due: x.due || '', tab: 'compliance', org: true, key: 'o|' + x.key + '|' + (x.period || '') }));
  try { forms.dueSoon(store, today).forEach((f) => push(grants.find((g) => g.id === f.grantId) || { id: f.grantId, name: f.grant }, { kind: 'Form', sev: f.status === 'late' ? 3 : 2, status: f.status === 'late' ? 'overdue' : 'due', title: (f.no ? 'Form ' + f.no + ': ' : '') + f.title, due: f.due || '', tab: 'forms', key: 'f|' + f.id + '|' + f.grantId })); } catch (e) { /* forms are optional here */ }
  // finance: say that something needs a look, never how much
  const SAFE = { budget: 'Spending and budget lines need a look', cash: 'Cash drawn or unposted invoices need a look', spend: 'Spending pace is off the plan', finimport: 'Finance numbers are out of date' };
  fin.reconcile(store, today).forEach((r) => { const g = grants.find((x) => x.id === r.grantId); const seen = new Set(); r.flags.filter((f) => f.sev >= 2 || (o.includeStale && f.tab === 'finimport')).forEach((f) => { if (seen.has(f.tab)) return; seen.add(f.tab); push(g, { kind: 'Finance', sev: f.sev >= 3 ? 3 : 2, status: f.sev >= 3 ? 'overdue' : 'due', title: SAFE[f.tab] || 'Finance numbers need a look', detail: f.text, due: '', tab: f.tab, key: 'm|' + r.grantId + '|' + f.tab }); }); });
  const horizon = addDays(today, o.daysAhead || 7);
  const keep = out.filter((x) => (o.all ? true : x.sev >= 3 || (x.sev === 2 && (!x.due || x.due <= horizon)) || x.sev === 1));
  return keep.sort((a, b) => b.sev - a.sev || (a.due || '9999').localeCompare(b.due || '9999') || a.grant.localeCompare(b.grant));
}

// ---------------------------------------------------------------- who gets what
function recipients(store) {
  const out = new Map(); const cfg = config(store);
  for (const u of flat(store.list('appusers'))) {
    if (u.active !== true || !mailer.EMAIL_RE.test(String(u.email || '')) || String(u.notify || '').toLowerCase() === 'off' || u.role === 'Viewer') continue;
    out.set(String(u.email).toLowerCase(), { email: String(u.email).toLowerCase(), name: u.name || u.email, scope: u.role === 'Grants Admin' ? 'all' : 'mine', userId: u.id });
  }
  for (const r of cfg.recipients) { const e = String(r.email).toLowerCase(); out.set(e, { email: e, name: r.name || e, scope: r.scope === 'all' ? 'all' : 'mine', userId: (out.get(e) || {}).userId }); }
  return [...out.values()];
}
const isMine = (item, r) => !!item.lead && (key(item.lead) === key(r.name) || key(item.lead) === key(r.email));
const itemsFor = (items, r) => items.filter((x) => (r.scope === 'all' ? true : isMine(x, r)));

const fmtDate = (d) => { if (!d) return ''; const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); if (!m) return d; return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + (+m[3]); };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const appUrl = () => String(process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');

/** Returns null when there is nothing worth an email. */
function buildDigest(r, items, today) {
  const mine = itemsFor(items, r); const late = mine.filter((x) => x.sev >= 3); const soon = mine.filter((x) => x.sev === 2); const need = mine.filter((x) => x.sev === 1);
  if (!late.length && !soon.length) return null;
  const url = appUrl();
  const line = (x) => '• ' + x.title + ' — ' + x.grant + (x.due ? ' (' + (x.sev >= 3 ? 'was due ' : 'due ') + fmtDate(x.due) + ')' : '');
  const cap = (arr) => arr.slice(0, 12); const more = (arr) => (arr.length > 12 ? ['  …and ' + (arr.length - 12) + ' more in the app.'] : []);
  const text = ['Hello ' + (String(r.name).split(/\s+/)[0] || 'there') + ',', '',
    late.length ? 'LATE (' + late.length + ')' : '', ...cap(late).map(line), ...(late.length ? more(late) : []), late.length ? '' : null,
    soon.length ? 'COMING UP (' + soon.length + ')' : '', ...cap(soon).map(line), ...(soon.length ? more(soon) : []), soon.length ? '' : null,
    need.length ? need.length + ' more item' + (need.length > 1 ? 's' : '') + ' need information from you (dates or details the app is waiting for).' : null, need.length ? '' : null,
    url ? 'Open the app: ' + url + '  (Start Here > What To Do Next)' : 'Open the Grants Command Center and go to Start Here > What To Do Next.', '',
    'This is a planning reminder, not legal advice. Your award agreement controls. To stop these emails, open Start Here > Reminders in the app.'
  ].filter((x) => x !== null).join('\n');
  const li = (x) => '<li style="margin:3px 0">' + esc(x.title) + ' <span style="color:#5b6572">— ' + esc(x.grant) + (x.due ? ', ' + (x.sev >= 3 ? 'was due ' : 'due ') + esc(fmtDate(x.due)) : '') + '</span></li>';
  const html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#12203a;max-width:620px"><p>Hello ' + esc(String(r.name).split(/\s+/)[0] || 'there') + ',</p>'
    + (late.length ? '<p style="margin:12px 0 4px"><b style="color:#b3432b">Late (' + late.length + ')</b></p><ul style="margin:0;padding-left:20px">' + cap(late).map(li).join('') + '</ul>' + (late.length > 12 ? '<p style="color:#5b6572">…and ' + (late.length - 12) + ' more in the app.</p>' : '') : '')
    + (soon.length ? '<p style="margin:12px 0 4px"><b style="color:#8a5a00">Coming up (' + soon.length + ')</b></p><ul style="margin:0;padding-left:20px">' + cap(soon).map(li).join('') + '</ul>' + (soon.length > 12 ? '<p style="color:#5b6572">…and ' + (soon.length - 12) + ' more in the app.</p>' : '') : '')
    + (need.length ? '<p style="color:#5b6572">' + need.length + ' more item' + (need.length > 1 ? 's' : '') + ' need information from you.</p>' : '')
    + (url ? '<p><a href="' + esc(url) + '" style="background:#12203a;color:#fff;padding:9px 14px;border-radius:8px;text-decoration:none">Open the app</a></p>' : '')
    + '<p style="color:#5b6572;font-size:12px">A planning reminder, not legal advice. Your award agreement controls. To stop these emails, open Start Here &gt; Reminders in the app.</p></div>';
  const subject = 'Grants: ' + (late.length ? late.length + ' late' + (soon.length ? ', ' : '') : '') + (soon.length ? soon.length + ' coming up' : '') + ' (' + fmtDate(today) + ')';
  return { subject, text, html, late: late.length, soon: soon.length, total: late.length + soon.length };
}

// ---------------------------------------------------------------- Smartsheet automations
/*
 * Instead of sending mail itself, the app can keep a sheet ("Deadline Reminders") current: one row per late or coming-up item,
 * with the program lead's email in a contact column. A Smartsheet automation (Remind someone, Alert someone) on that sheet sends
 * the email from Smartsheet, inside the County's own tenant. The app cannot create the rules (Smartsheet's API only lists,
 * changes and deletes them), so someone creates them once; see docs/SMARTSHEET-REMINDERS.md.
 * Rows carry award names, task names and dates. Never amounts, salaries or staff names (same rule as the email).
 */
const SHEET_HORIZON = 14; const SHEET_MAX = 500;
const nextMonday = (ymd) => { const d = new Date(Date.parse(ymd + 'T00:00:00Z')).getUTCDay(); return addDays(ymd, ((1 - d + 7) % 7) || 7); };
const rowId = (x) => 'dl-' + crypto.createHash('sha1').update([x.key, x.grantId, x.due].join('|')).digest('hex').slice(0, 14);

function contactFor(store, cfg, lead) {
  const users = flat(store.list('appusers')).filter((u) => u.active === true && mailer.EMAIL_RE.test(String(u.email || '')));
  if (lead) {
    const u = users.find((x) => key(x.name) === key(lead) || key(x.email) === key(lead));
    if (u) return String(u.notify || '').toLowerCase() === 'off' ? null : String(u.email).toLowerCase(); // null = this person opted out
  }
  if (cfg.fallbackEmail) return cfg.fallbackEmail;
  const adm = users.find((u) => u.role === 'Grants Admin' && String(u.notify || '').toLowerCase() !== 'off'); if (adm) return String(adm.email).toLowerCase();
  const all = cfg.recipients.find((r) => r.scope === 'all'); return all ? String(all.email).toLowerCase() : '';
}

/** What the sheet should hold today. No writes. */
function sheetRows(store, today) {
  const cfg = config(store); const have = new Map(flat(store.list('deadlines')).map((r) => [r.id, r]));
  const items = collect(store, today, { daysAhead: SHEET_HORIZON }).filter((x) => x.sev >= 2 && x.due);
  const rows = new Map(); let noContact = 0; let optedOut = 0;
  for (const x of items) {
    const email = contactFor(store, cfg, x.lead); if (email === null) { optedOut++; continue; } if (!email) noContact++;
    const id = rowId(x); if (rows.has(id)) continue;
    const late = x.due < today; const prev = have.get(id);
    rows.set(id, { id, data: { title: x.title, award: x.grant, kind: x.kind, due: x.due, status: late ? 'Late' : 'Due soon', email, person: x.lead || '', nudgeOn: late ? (prev && prev.nudgeOn && prev.nudgeOn >= today ? prev.nudgeOn : nextMonday(today)) : '', link: appUrl(), grantId: x.grantId || '', key: x.key || '' } });
    if (rows.size >= SHEET_MAX) break;
  }
  return { rows, have, noContact, optedOut, capped: rows.size >= SHEET_MAX };
}
const SAME = ['title', 'award', 'kind', 'due', 'status', 'email', 'person', 'nudgeOn', 'link', 'grantId', 'key'];
async function syncSheet(opts) {
  const { store, audit, today } = opts; const { rows, have, noContact, optedOut, capped } = sheetRows(store, today);
  const add = [], upd = [], del = [];
  for (const [id, r] of rows) { const h = have.get(id); if (!h) add.push(r); else if (SAME.some((k) => String(h[k] == null ? '' : h[k]) !== String(r.data[k] == null ? '' : r.data[k]))) upd.push(r); }
  for (const id of have.keys()) if (!rows.has(id)) del.push(id);
  if (opts.dryRun) return { ok: true, dryRun: true, total: rows.size, added: add.length, updated: upd.length, removed: del.length, noContact, optedOut, capped };
  if (add.length || upd.length) await store.importMany('deadlines', add.concat(upd), true);
  for (const id of del) await store.remove('deadlines', id);
  const changed = add.length + upd.length + del.length;
  if (changed && audit && opts.by) audit.add({ user: opts.by, action: 'Reminder Sheet Updated', area: 'Reminders', field: 'Rows added / updated / removed', newValue: add.length + ' / ' + upd.length + ' / ' + del.length });
  return { ok: true, total: rows.size, added: add.length, updated: upd.length, removed: del.length, noContact, optedOut, capped };
}

/** Lists the automation rules on the reminder sheet, if Smartsheet lets us see them. */
async function checkAutomation(store) {
  const info = store.sheetInfo('deadlines'); if (!info || !info.id) return { ok: false, error: 'The reminder sheet does not exist yet.' };
  try {
    const r = await store.c.get('/sheets/' + info.id + '/automationrules');
    const rules = (r.data || []).map((x) => ({ name: x.name || '(unnamed)', enabled: x.enabled !== false, type: (x.action && x.action.type) || '' }));
    return { ok: true, rules, active: rules.filter((x) => x.enabled).length, permalink: info.permalink };
  } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 200), permalink: info.permalink }; }
}

/** One daily pass: the sheet and/or the email, as chosen. */
async function runDaily(opts) {
  const cfg = config(opts.store); const out = { ok: true, channel: cfg.channel };
  if (!cfg.enabled && !opts.force) return { ok: true, skipped: 'Reminders are turned off.', results: [] };
  if (cfg.channel !== 'email') out.sheet = await syncSheet(opts);
  if (cfg.channel !== 'smartsheet') Object.assign(out, await runDigest(opts)); else out.results = [];
  return out;
}

// ---------------------------------------------------------------- sending
let running = false;
/**
 * opts: { store, audit, today, force, dryRun, onlyTo, by }
 * force = ignore "reminders are off" and "already sent today" (used by the Send now button)
 * dryRun = build and return what would be sent, send nothing, log nothing
 */
async function runDigest(opts) {
  const { store, audit, today } = opts;
  if (running) return { ok: false, error: 'A reminder run is already in progress.' };
  running = true;
  try {
    const cfg = config(store);
    if (!cfg.enabled && !opts.force && !opts.dryRun) return { ok: true, skipped: 'Reminders are turned off.', results: [] };
    const items = collect(store, today, { daysAhead: cfg.daysAhead });
    let list = recipients(store); if (opts.onlyTo) list = list.filter((r) => r.email === String(opts.onlyTo).toLowerCase());
    const logs = flat(store.list('notifications')).filter((n) => n.day === today && n.kind === 'digest');
    const results = [];
    for (const r of list) {
      const d = buildDigest(r, items, today);
      if (!d) { results.push({ to: r.email, status: 'nothing to report' }); continue; }
      const mineLogs = logs.filter((n) => n.to === r.email);
      if (opts.dryRun) { results.push({ to: r.email, status: 'preview', subject: d.subject, text: d.text, late: d.late, items: d.total }); continue; }
      if (!opts.force) {
        if (mineLogs.some((n) => n.status === 'Sent')) { results.push({ to: r.email, status: 'already sent today' }); continue; }
        if (mineLogs.length >= 3) { results.push({ to: r.email, status: 'gave up for today after 3 tries' }); continue; }
        if (mineLogs.some((n) => /^Not sent/.test(n.status))) { results.push({ to: r.email, status: 'email is not set up' }); continue; }
      }
      const sent = await (opts.send || mailer.send)({ to: r.email, subject: d.subject, text: d.text, html: d.html });
      const status = sent.ok ? 'Sent' : (sent.via ? 'Failed' : 'Not sent: email is not set up');
      await store.add('notifications', { subject: d.subject, to: r.email, at: new Date().toISOString(), day: today, status, via: sent.via || '', items: d.total, late: d.late, error: sent.ok ? '' : String(sent.error || '').slice(0, 200), kind: 'digest' }).catch(() => {});
      if (sent.ok && r.userId) store.patch('appusers', r.userId, { lastDigest: today }).catch(() => {});
      results.push({ to: r.email, status: sent.ok ? 'sent' : (sent.via ? 'failed: ' + sent.error : 'email is not set up'), items: d.total, late: d.late });
    }
    if (!opts.dryRun && audit && results.some((x) => x.status === 'sent')) audit.add({ user: opts.by || 'system', action: 'Reminder Sent', area: 'Reminders', field: 'Digest emails sent', newValue: String(results.filter((x) => x.status === 'sent').length) });
    return { ok: true, via: mailer.configured() || 'none', results };
  } finally { running = false; }
}

const localHour = (tz) => { try { return parseInt(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hour12: false }).format(new Date()), 10) % 24; } catch (e) { return new Date().getUTCHours(); } };
function startScheduler(ctx) {
  const { store, audit, today, tz, everyMs } = ctx; let doneDay = ''; let lastSync = 0;
  const tick = async () => {
    try {
      if (!store.ready) return; const d = today(); const cfg = config(store); if (!cfg.enabled) return;
      if (cfg.channel !== 'email' && Date.now() - lastSync > 55 * 60 * 1000) { lastSync = Date.now(); await syncSheet({ store, audit, today: d }); }
      if (cfg.channel !== 'smartsheet' && doneDay !== d && localHour(tz) >= cfg.hour) {
        const r = await runDigest({ store, audit, today: d, by: 'system' });
        if (r.ok && r.results && !r.results.some((x) => /^failed/.test(x.status))) doneDay = d;
      }
    } catch (e) { console.error('reminder run failed: ' + e.message); }
  };
  const t = setInterval(tick, everyMs || 10 * 60 * 1000); if (t.unref) t.unref();
  return { tick, stop: () => clearInterval(t) };
}

// ---------------------------------------------------------------- calendar feed (.ics)
const secret = () => { const s = process.env.CAL_SECRET || process.env.SESSION_SECRET || ''; return s.length >= 16 ? s : ''; };
const b64 = (s) => Buffer.from(s).toString('base64url');
const hmac = (scope) => crypto.createHmac('sha256', secret()).update('cal|' + scope).digest('base64url').slice(0, 32);
/** A link that works without signing in, so Outlook can read it. Anyone holding it can read titles and dates. */
function calToken(scope) { if (!secret()) return ''; const s = String(scope || '*').toLowerCase(); return b64(s) + '.' + hmac(s); }
function verifyToken(tok) {
  if (!secret()) return null; const [a, sig] = String(tok || '').split('.'); if (!a || !sig) return null;
  let scope; try { scope = Buffer.from(a, 'base64url').toString(); } catch (e) { return null; }
  const want = hmac(scope); const x = Buffer.from(want), y = Buffer.from(sig); if (x.length !== y.length || !crypto.timingSafeEqual(x, y)) return null;
  return scope;
}
const icsEsc = (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (l) => { if (l.length <= 74) return l; const parts = []; let i = 0; parts.push(l.slice(0, 74)); i = 74; while (i < l.length) { parts.push(' ' + l.slice(i, i + 73)); i += 73; } return parts.join('\r\n'); };
const compact = (ymd) => ymd.replace(/-/g, '');

function ics(store, today, scope) {
  const all = collect(store, today, { all: true, daysAhead: 365 });
  const who = scope === '*' ? null : (recipients(store).find((r) => r.email === scope) || { email: scope, name: scope, scope: 'mine' });
  const items = (who ? itemsFor(all, who) : all).filter((x) => x.due && x.due >= addDays(today, -30) && x.due <= addDays(today, 365));
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CCH Grants Command Center//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:CCH Grants deadlines', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  for (const x of items) {
    const uid = crypto.createHash('sha1').update([x.key, x.grantId, x.due].join('|')).digest('hex').slice(0, 24) + '@cchgrants';
    L.push('BEGIN:VEVENT', 'UID:' + uid, 'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + compact(x.due), 'DTEND;VALUE=DATE:' + compact(addDays(x.due, 1)),
      fold('SUMMARY:' + icsEsc((x.sev >= 3 && x.due < today ? 'LATE: ' : '') + x.title + ' (' + x.grant + ')')),
      fold('DESCRIPTION:' + icsEsc(x.kind + (appUrl() ? '. Open ' + appUrl() : '') + '. A planning reminder; your award agreement controls.')), 'TRANSP:TRANSPARENT');
    if (x.sev >= 2 && x.due >= today) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Grants deadline tomorrow', 'TRIGGER:-PT15H', 'END:VALARM'); // 9 AM the day before
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.join('\r\n') + '\r\n';
}

module.exports = { sheetRows, syncSheet, checkAutomation, runDaily, collect, recipients, buildDigest, runDigest, startScheduler, ics, calToken, verifyToken, config, itemsFor, isMine, localHour };
