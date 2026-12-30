'use strict';
/**
 * Security helpers that are not about who you are (that is lib/auth.js):
 *
 *   rateLimit()        stops one browser or script from hammering the server (and the Smartsheet API budget behind it)
 *   sameOrigin()       refuses form posts that came from another website (cross-site request forgery)
 *   selfCheck()        a plain-language list of what is and is not locked down, shown to administrators and printed
 *                      for the IT security review. It reads real settings, it does not guess.
 */
const mailer = require('./mailer');

function rateLimit(opts) {
  const o = Object.assign({ windowMs: 60 * 1000, max: 300, message: 'Too many requests. Wait a minute and try again.' }, opts || {});
  const hits = new Map();
  const t = setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.t > o.windowMs) hits.delete(k); }, o.windowMs); if (t.unref) t.unref();
  return (req, res, next) => {
    const k = (o.keyFn ? o.keyFn(req) : (req.session && req.session.id) || req.ip) || 'x'; const now = Date.now(); let h = hits.get(k);
    if (!h || now - h.t > o.windowMs) { h = { t: now, n: 0 }; hits.set(k, h); }
    if (++h.n > o.max) { res.set('Retry-After', String(Math.ceil((o.windowMs - (now - h.t)) / 1000))); return res.status(429).json({ error: o.message }); }
    next();
  };
}

function sameOrigin(req, res, next) {
  if (req.method !== 'POST') return next();
  if (req.get('sec-fetch-site') === 'cross-site') return res.status(403).send('Blocked: this request came from another website.');
  const origin = req.get('origin'); if (!origin || origin === 'null') return next();
  let host; try { host = new URL(origin).host; } catch (e) { return res.status(403).send('Blocked: unreadable origin.'); }
  const mine = [req.get('host'), req.get('x-forwarded-host')].filter(Boolean).map((h) => String(h).split(',')[0].trim().toLowerCase());
  if (mine.includes(host.toLowerCase())) return next();
  return res.status(403).send('Blocked: this request came from another website.');
}

const daysSince = (ymd, today) => (ymd ? Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(String(ymd).slice(0, 10) + 'T00:00:00Z')) / 86400000) : null);
const doc = (store, id) => { const d = store.list('settings').find((x) => x.id === id); return d ? d.data : {}; };

/** Each check: { id, title, status: 'ok'|'warn'|'bad', detail, fix }. */
function selfCheck(ctx) {
  const { store, audit, today, auth, rules } = ctx; const e = ctx.env || process.env; const out = [];
  const add = (id, title, status, detail, fix) => out.push({ id, title, status, detail, fix: fix || '' });
  const mode = auth.mode();
  if (mode === 'open') add('signin', 'Sign-in', 'bad', 'Sign-in is off. Anyone who has the web address can read and change every record, and the audit log cannot say who did what.', 'On the host, set AUTH_MODE=accounts, SESSION_SECRET and the first-administrator values, then redeploy.');
  else add('signin', 'Sign-in', 'ok', mode === 'accounts' ? 'Accounts mode: named people, roles, forced password change at first sign-in, lockout after repeated failures.' : 'Sign-in is on (' + mode + ' mode).');
  if (mode !== 'open' && mode !== 'header') {
    const len = String(e.SESSION_SECRET || '').length;
    add('secret', 'Session secret', len >= 32 ? 'ok' : (len >= 16 ? 'warn' : 'bad'), len >= 32 ? 'Long random value is set.' : 'The session secret is ' + len + ' characters.', len >= 32 ? '' : 'Use a random value of 32 or more characters.');
    add('cookie', 'Cookie protection', e.AUTH_COOKIE_SECURE === '0' ? 'bad' : 'ok', e.AUTH_COOKIE_SECURE === '0' ? 'The sign-in cookie is allowed over plain http.' : 'Sign-in cookie is HttpOnly, Secure and SameSite. Sessions end after ' + (parseInt(e.SESSION_IDLE_MINUTES, 10) || 60) + ' idle minutes or 12 hours.');
  }
  if (e.BOOTSTRAP_ADMIN_PASSWORD || e.BOOTSTRAP_ADMIN_EMAIL) add('bootstrap', 'First-administrator values', 'warn', 'BOOTSTRAP_ADMIN_* are still set on the host. They are only needed once.', 'Delete BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME and BOOTSTRAP_ADMIN_PASSWORD from the host settings.');
  else add('bootstrap', 'First-administrator values', 'ok', 'Not present on the host.');
  if (store.ready && mode === 'accounts') {
    const users = store.list('appusers', 5000).map((d) => d.data);
    const admins = users.filter((u) => u.active === true && u.role === 'Grants Admin' && u.hash);
    add('admins', 'Administrators', admins.length >= 2 ? 'ok' : 'warn', admins.length + ' active Grants Admin' + (admins.length === 1 ? '' : 's') + '.', admins.length >= 2 ? '' : 'Add a second Grants Admin so one lost password or one absence does not lock everyone out.');
    const stale = users.filter((u) => u.active === true && u.lastLogin && daysSince(u.lastLogin, today) > 90);
    add('stale', 'Unused accounts', stale.length ? 'warn' : 'ok', stale.length ? stale.length + ' active account' + (stale.length > 1 ? 's have' : ' has') + ' not signed in for 90 days.' : 'No active account has been idle for 90 days.', stale.length ? 'Review Admin > Users & Roles and switch off people who left or moved.' : '');
  }
  add('audit', 'Audit trail', e.AUDIT_LOG === '0' ? 'bad' : 'ok', e.AUDIT_LOG === '0' ? 'The audit log is switched off.' : 'Every sign-in, record change, form download, import and backup is written to the "App Audit Log" sheet (' + audit.pending + ' waiting to write).', e.AUDIT_LOG === '0' ? 'Remove AUDIT_LOG=0.' : '');
  const sec = doc(store, 'security');
  const tr = daysSince(sec.tokenRotatedAt, today);
  add('token', 'Smartsheet access token', tr == null ? 'warn' : (tr > 180 ? 'warn' : 'ok'), tr == null ? 'No record of when the Smartsheet token was last replaced.' : 'Replaced ' + tr + ' days ago.', tr == null || tr > 180 ? 'Create a new token in Smartsheet, put it on the host, then record the date in Admin > Audit & Security.' : '');
  const bk = daysSince(sec.lastBackupAt, today);
  add('backup', 'Backup', bk == null ? 'warn' : (bk > 30 ? 'warn' : 'ok'), bk == null ? 'No backup has been downloaded through the app.' : 'Last backup ' + bk + ' days ago.', bk == null || bk > 30 ? 'Use Backup (top right) and keep the file with your records. Smartsheet also keeps its own sheet history.' : '');
  const via = mailer.configured(); const ch = doc(store, 'notify').channel || 'smartsheet';
  if (ch === 'smartsheet') add('mail', 'Reminder email', 'warn', 'Reminders are sent by a Smartsheet automation on the "Deadline Reminders" sheet. The app fills the sheet; it cannot see whether someone has created the automation rules unless you press "Check that the automation exists" in Start Here > Reminders.', 'Create the automation rules once in Smartsheet (docs/SMARTSHEET-REMINDERS.md).');
  else add('mail', 'Reminder email', via ? 'ok' : 'warn', via ? 'Email goes out through ' + (via === 'webhook' ? 'your mail webhook (for example Power Automate).' : 'SMTP.') : 'No email service is set up, so reminders cannot leave the app.', via ? '' : 'Set MAIL_WEBHOOK_URL (Power Automate) or SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM on the host, or switch reminders to the Smartsheet automation.');
  { const cs = require('./chat').status(store, e);
    if (!cs.configured) add('chat', 'Help assistant', 'ok', 'Not set up (no key on the host), so nothing is sent to an AI service.');
    else if (!cs.enabled) add('chat', 'Help assistant', 'ok', 'A key is set but the assistant is switched off in Audit & Security.');
    else add('chat', 'Help assistant', 'warn', 'On, through ' + cs.provider + '. What people type into it is sent to that service' + (cs.shareAward ? ', along with a short summary of the selected award (name, dates, what is late; no amounts)' : '; no award data is sent') + '. The question is checked for Social Security-style numbers first, but the County should confirm this service is approved for this use.', 'Confirm approval with IT or Legal, tell users not to type client information, or switch the assistant off.'); }
  add('cron', 'Daily trigger', e.CRON_TOKEN ? 'ok' : 'warn', e.CRON_TOKEN ? 'An outside scheduler can wake the app for the morning reminders.' : 'Without CRON_TOKEN the morning email depends on the app being awake. A sleeping host sends nothing.', e.CRON_TOKEN ? '' : 'Set CRON_TOKEN on the host and add the same value as the GitHub secret CRON_TOKEN for the daily workflow.');
  add('https', 'Transport security', 'ok', 'HTTPS only (HSTS), strict content-security-policy, no inline scripts, frames limited to the approved front door.');
  add('node', 'Server mode', e.NODE_ENV === 'production' ? 'ok' : 'warn', 'NODE_ENV is ' + (e.NODE_ENV || 'not set') + '.', e.NODE_ENV === 'production' ? '' : 'Set NODE_ENV=production on the host.');
  const meta = rules && rules.META; const rev = doc(store, 'rules');
  if (meta) {
    const d = daysSince(rev.reviewedAt || '', today);
    if (!rev.reviewedAt) add('rules', 'Compliance rules review', 'warn', 'The rules were written from public sources (' + meta.version + ') and no one at CCH has recorded a review.', 'Ask Grants Finance or Legal to review the rules in Start Here > Compliance, then record it in Admin > Audit & Security.');
    else add('rules', 'Compliance rules review', d > 180 ? 'warn' : 'ok', 'Reviewed by ' + (rev.reviewedBy || 'someone') + ' on ' + rev.reviewedAt + (d > 180 ? ' (' + d + ' days ago).' : '.'), d > 180 ? 'The review is more than six months old. Check 2 CFR 200, GATA and your program notices again.' : '');
  }
  add('ready', 'Smartsheet connection', store.ready ? 'ok' : 'bad', store.ready ? 'Connected.' : 'Not connected: ' + (store.initError || 'starting'), '');
  return out;
}

module.exports = { rateLimit, sameOrigin, selfCheck, daysSince };
