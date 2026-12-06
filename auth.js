'use strict';
/**
 * Who is using the app?  (F12: named users, roles and an audit trail)
 *
 * AUTH_MODE decides how people are identified. The default is "open", which is how the app has run so far:
 * everyone who can reach the URL is the same "CCH user" and an editor. In open mode the app cannot prove WHO
 * approved something, so it asks for a name on every sign-off and shows a banner saying so.
 *
 *   open      (default) everyone is "CCH user". No sign-in.
 *   header    The app sits behind a sign-in layer that sets a trusted header with the person's email
 *             (for example Azure App Service "Easy Auth", an identity-aware proxy, or Cloudflare Access).
 *             The header names are in AUTH_EMAIL_HEADERS. Roles come from the "Users and Roles" sheet.
 *             Only use this when the app can be reached ONLY through that layer, because any client could forge the header.
 *   password  Built-in sign-in page. People and roles come from the APP_USERS environment variable, with
 *             scrypt password hashes (make them with: node scripts/hash-password.js). SESSION_SECRET is required.
 *
 * identify(req, store) returns { role: 'editor'|'viewer', name, uid, pr, mode } or null (answers 401).
 * pr is the policy role: Grants Admin, Program Lead, Fiscal Lead, Department Leadership, DBMS, Comptroller, OCFO, Grantee or Viewer.
 */
const crypto = require('crypto');

const ROLE_NAMES = ['Grants Admin', 'Program Lead', 'Fiscal Lead', 'Department Leadership', 'DBMS', 'Comptroller', 'OCFO', 'Grantee', 'Viewer'];
const mode = () => String(process.env.AUTH_MODE || 'open').toLowerCase();
const OPEN_USER = { role: 'editor', name: 'CCH user', uid: 'cch-user', pr: 'open', mode: 'open' };
const appRole = (pr) => (pr === 'Viewer' ? 'viewer' : 'editor');

function emailFromHeaders(req) {
  const names = String(process.env.AUTH_EMAIL_HEADERS || 'x-forwarded-email,x-ms-client-principal-name,cf-access-authenticated-user-email,x-forwarded-user').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  for (const n of names) { const v = req.get(n); if (v) return String(v).trim().toLowerCase(); }
  return '';
}

function lookupUser(store, email) {
  if (!store || !store.ready || !email) return null;
  const hit = store.list('users', 1000).find((d) => d.data.active !== false && String(d.data.email || '').trim().toLowerCase() === email);
  return hit ? hit.data : null;
}

// ---------- password mode ----------
function appUsers() { try { const a = JSON.parse(process.env.APP_USERS || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function hashPassword(password, saltHex) { const salt = saltHex || crypto.randomBytes(16).toString('hex'); const hash = crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 64).toString('hex'); return { salt, hash }; }
function verifyPassword(user, password) {
  if (!user || !user.salt || !user.hash) return false;
  const h = crypto.scryptSync(String(password), Buffer.from(user.salt, 'hex'), 64);
  const want = Buffer.from(user.hash, 'hex'); return want.length === h.length && crypto.timingSafeEqual(h, want);
}
const secret = () => { const s = process.env.SESSION_SECRET; if (!s || s.length < 16) throw new Error('SESSION_SECRET (16+ characters) is required when AUTH_MODE=password.'); return s; };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sign = (body) => crypto.createHmac('sha256', secret()).update(body).digest('base64url');
const SESSION_MS = 12 * 60 * 60 * 1000;
function makeCookie(user) { const body = b64({ e: user.email, exp: Date.now() + SESSION_MS }); return body + '.' + sign(body); }
function readCookie(req) {
  const raw = (req.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith('cch_sid=')); if (!raw) return null;
  const val = raw.slice(8); const [body, sig] = val.split('.'); if (!body || !sig) return null;
  const want = sign(body); if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try { const o = JSON.parse(Buffer.from(body, 'base64url').toString()); return o.exp > Date.now() ? o : null; } catch (e) { return null; }
}

function identify(req, store) {
  const m = mode();
  if (m === 'header') {
    const email = emailFromHeaders(req); if (!email) return null;
    const u = lookupUser(store, email);
    if (!u) return process.env.AUTH_ALLOW_UNLISTED === '1' ? { role: 'viewer', name: email, uid: email, pr: 'Viewer', mode: 'header' } : null;
    const pr = ROLE_NAMES.includes(u.role) ? u.role : 'Viewer';
    return { role: appRole(pr), name: u.name || email, uid: email, pr, mode: 'header' };
  }
  if (m === 'password') {
    const s = readCookie(req); if (!s) return null;
    const u = appUsers().find((x) => String(x.email).toLowerCase() === s.e); if (!u) return null;
    const pr = ROLE_NAMES.includes(u.role) ? u.role : 'Viewer';
    return { role: appRole(pr), name: u.name || u.email, uid: String(u.email).toLowerCase(), pr, mode: 'password' };
  }
  return OPEN_USER;
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loginPage = (err) => '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · CCH Grants Command Center</title><body style="font-family:Arial,sans-serif;background:#f7f5f0;color:#12203a;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0"><form method="post" action="/login" style="background:#fff;border:1px solid #d8d3c7;border-radius:14px;padding:28px 30px;width:340px;display:flex;flex-direction:column;gap:12px"><h1 style="font-size:22px;margin:0">Grants Command Center</h1><p style="margin:0;color:#5b6572;font-size:14px">Sign in with your CCH grants account.</p>' + (err ? '<p style="margin:0;color:#b3432b;font-size:14px">' + esc(err) + '</p>' : '') + '<label style="font-size:12px;color:#5b6572">Email<input name="email" type="email" required autocomplete="username" style="width:100%;padding:9px;border:1px solid #d8d3c7;border-radius:8px;font-size:15px"></label><label style="font-size:12px;color:#5b6572">Password<input name="password" type="password" required autocomplete="current-password" style="width:100%;padding:9px;border:1px solid #d8d3c7;border-radius:8px;font-size:15px"></label><button style="background:#12203a;color:#fff;border:0;border-radius:9px;padding:11px;font-size:15px;cursor:pointer">Sign in</button></form></body>';

// failed-attempt throttle (per IP+email, in memory)
const fails = new Map();
const throttled = (k) => { const f = fails.get(k); return f && f.n >= 8 && Date.now() - f.t < 15 * 60 * 1000; };
const noteFail = (k) => { const f = fails.get(k); if (!f || Date.now() - f.t > 15 * 60 * 1000) fails.set(k, { n: 1, t: Date.now() }); else { f.n++; f.t = Date.now(); } };

/** Adds /login and /logout when AUTH_MODE=password. */
function mount(app, express) {
  if (mode() !== 'password') return;
  secret(); // fail at start-up, not at first sign-in
  const secure = process.env.AUTH_COOKIE_SECURE !== '0';
  const sameSite = process.env.AUTH_COOKIE_SAMESITE === 'none' ? 'None' : 'Lax';
  const attrs = 'Path=/; HttpOnly; SameSite=' + sameSite + (secure || sameSite === 'None' ? '; Secure' : '');
  app.get('/login', (req, res) => res.set('Cache-Control', 'no-store').type('html').send(loginPage('')));
  app.post('/login', express.urlencoded({ extended: false, limit: '4kb' }), (req, res) => {
    const email = String((req.body && req.body.email) || '').trim().toLowerCase(); const pw = String((req.body && req.body.password) || '');
    const key = req.ip + '|' + email;
    if (throttled(key)) return res.status(429).type('html').send(loginPage('Too many attempts. Wait 15 minutes and try again.'));
    const u = appUsers().find((x) => String(x.email).toLowerCase() === email);
    if (!u || !verifyPassword(u, pw)) { noteFail(key); return res.status(401).type('html').send(loginPage('Email or password is not right.')); }
    fails.delete(key);
    res.set('Set-Cookie', 'cch_sid=' + makeCookie({ email }) + '; Max-Age=' + Math.floor(SESSION_MS / 1000) + '; ' + attrs);
    res.redirect(302, '/');
  });
  app.get('/logout', (req, res) => { res.set('Set-Cookie', 'cch_sid=; Max-Age=0; ' + attrs); res.redirect(302, '/login'); });
}

module.exports = { identify, mount, mode, hashPassword, verifyPassword, ROLE_NAMES, OPEN_USER };
