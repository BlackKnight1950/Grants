'use strict';
/**
 * Who is using the app?  (F12: named users, roles and an audit trail)
 *
 * AUTH_MODE decides how people are identified. The default is "open", which is how the app has run so far:
 * everyone who can reach the URL is the same "CCH user" and an editor. In open mode the app cannot prove WHO
 * approved something, so it asks for a name on every sign-off and shows a banner saying so.
 *
 *   open      (default) everyone is "CCH user". No sign-in.
 *   accounts  Built-in sign-in with accounts kept in the "App Users" sheet in Smartsheet, set up the same way as the
 *             CCH Legal app. The administrator (role "Grants Admin") adds each person and sets an initial password; the
 *             person is made to choose their own password at first sign-in. Every sign-in, password change and
 *             record change goes to the "App Audit Log" sheet. Needs SESSION_SECRET. The very first administrator is
 *             created from BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD (only used while no administrator exists).
 *   header    The app sits behind a sign-in layer that sets a trusted header with the person's email
 *             (for example Azure App Service "Easy Auth", an identity-aware proxy, or Cloudflare Access).
 *             The header names are in AUTH_EMAIL_HEADERS. Roles come from the "App Users" sheet (Email, Name, Role, Active).
 *             Only use this when the app can be reached ONLY through that layer, because any client could forge the header.
 *   password  Built-in sign-in page. People and roles come from the APP_USERS environment variable, with
 *             scrypt password hashes (make them with: node scripts/hash-password.js). SESSION_SECRET is required.
 *
 * identify(req, store) returns { role: 'editor'|'viewer', name, uid, pr, mode, mustChange } or null (answers 401).
 * pr is the policy role: Grants Admin, Program Lead, Fiscal Lead, Department Leadership, DBMS, Comptroller, OCFO, Grantee or Viewer.
 */
const crypto = require('crypto');
const { sameOrigin } = require('./secure');

const ROLE_NAMES = ['Grants Admin', 'Program Lead', 'Fiscal Lead', 'Department Leadership', 'DBMS', 'Comptroller', 'OCFO', 'Grantee', 'Viewer'];
const mode = () => { const m = String(process.env.AUTH_MODE || 'open').toLowerCase(); return m === 'sheet' ? 'accounts' : m; };
const OPEN_USER = { role: 'editor', name: 'CCH user', uid: 'cch-user', pr: 'open', mode: 'open' };
const appRole = (pr) => (pr === 'Viewer' ? 'viewer' : 'editor');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const lc = (s) => String(s == null ? '' : s).trim().toLowerCase();

function emailFromHeaders(req) {
  const names = String(process.env.AUTH_EMAIL_HEADERS || 'x-forwarded-email,x-ms-client-principal-name,cf-access-authenticated-user-email,x-forwarded-user').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  for (const n of names) { const v = req.get(n); if (v) return String(v).trim().toLowerCase(); }
  return '';
}

function lookupUser(store, email) {
  if (!store || !store.ready || !email) return null;
  const hit = store.list('appusers', 5000).find((d) => d.data.active !== false && String(d.data.email || '').trim().toLowerCase() === email);
  return hit ? hit.data : null;
}

// ---------- password hashing ----------
function appUsers() { try { const a = JSON.parse(process.env.APP_USERS || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function hashPassword(password, saltHex) { const salt = saltHex || crypto.randomBytes(16).toString('hex'); const hash = crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 64).toString('hex'); return { salt, hash }; }
function verifyPassword(user, password) {
  if (!user || !user.salt || !user.hash) return false;
  const h = crypto.scryptSync(String(password), Buffer.from(user.salt, 'hex'), 64);
  const want = Buffer.from(user.hash, 'hex'); return want.length === h.length && crypto.timingSafeEqual(h, want);
}
/** The text kept in the "Password Hash" column: scrypt$salt$hash. */
const encodeHash = (password) => { const h = hashPassword(password); return 'scrypt$' + h.salt + '$' + h.hash; };
function checkStored(stored, password) {
  const m = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/.exec(String(stored || ''));
  return m ? verifyPassword({ salt: m[1], hash: m[2] }, password) : false;
}
const DUMMY_HASH = encodeHash('not-a-real-password'); // verified when the email is unknown, so timing does not reveal who has an account
/** Returns a sentence to show the person, or '' when the password is acceptable. */
function passwordProblem(pw, email) {
  const p = String(pw == null ? '' : pw);
  if (p.length < 10) return 'Use at least 10 characters.';
  if (p.length > 200) return 'That password is too long (200 characters at most).';
  if (/^(.)\1+$/.test(p)) return 'Use more than one repeated character.';
  const e = lc(email); if (e && (lc(p) === e || lc(p) === e.split('@')[0])) return 'The password cannot be your email address.';
  if (!/[A-Za-z]/.test(p) || !/[0-9\W_]/.test(p)) return 'Use letters plus at least one number or symbol.';
  const leet = lc(p).replace(/0/g, 'o').replace(/@/g, 'a').replace(/\$/g, 's').replace(/3/g, 'e').replace(/[1!|]/g, 'i'); // P@ssw0rd is still password
  const bares = [lc(p).replace(/[^a-z]/g, ''), leet.replace(/[^a-z]/g, '')];
  if (COMMON.some((w) => bares.some((bare) => bare === w || (w.length >= 6 && bare.includes(w) && bare.length <= w.length + 6)))) return 'That password is too easy to guess. Avoid common words such as "password" or "welcome".';
  if (/(?:0123|1234|2345|3456|4567|5678|6789|abcd|qwer)/i.test(p) && p.length < 14) return 'Avoid simple runs such as 1234 or abcd.';
  return '';
}
const COMMON = ['password', 'welcome', 'letmein', 'qwerty', 'abc123', 'admin', 'iloveyou', 'changeme', 'cookcounty', 'cchgrants', 'grants', 'summer', 'winter', 'spring', 'autumn', 'chicago', 'health'];
const stamp = (stored) => crypto.createHash('sha256').update(String(stored || '')).digest('hex').slice(0, 12);

const secret = () => { const s = process.env.SESSION_SECRET; if (!s || s.length < 16) throw new Error('SESSION_SECRET (16+ characters) is required when AUTH_MODE is password or accounts.'); return s; };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sign = (body) => crypto.createHmac('sha256', secret()).update(body).digest('base64url');
const SESSION_MS = 12 * 60 * 60 * 1000; // hard limit: sign in again after 12 hours
const idleMs = () => Math.max(5, Math.min(480, parseInt(process.env.SESSION_IDLE_MINUTES, 10) || 60)) * 60 * 1000; // sign in again after this long without use
function makeCookie(user, prev) { const now = Date.now(); const body = b64({ e: user.email, v: user.v, iat: prev ? prev.iat || now : now, exp: prev ? prev.exp : now + SESSION_MS, la: now }); return body + '.' + sign(body); }
function readCookie(req) {
  const raw = (req.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith('cch_sid=')); if (!raw) return null;
  const val = raw.slice(8); const [body, sig] = val.split('.'); if (!body || !sig) return null;
  const want = sign(body); if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try {
    const o = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!(o.exp > Date.now())) return null;
    if (o.la && Date.now() - o.la > idleMs()) return null; // idle too long
    req._sid = o; return o;
  } catch (e) { return null; }
}
/**
 * Keeps a working session alive. Called for page loads, saves and the app's "still here" ping, not for background
 * refreshes, so a tab left open and untouched does end its session after SESSION_IDLE_MINUTES.
 */
function refresh(req, res) {
  const o = req._sid; if (!o || !req.session) return; const m = mode(); if (m !== 'password' && m !== 'accounts') return;
  if (o.la && Date.now() - o.la < 60 * 1000) return;
  res.append('Set-Cookie', 'cch_sid=' + makeCookie({ email: o.e, v: o.v }, o) + '; Max-Age=' + Math.max(1, Math.floor((o.exp - Date.now()) / 1000)) + '; ' + cookieAttrs());
}

// ---------- accounts mode: people live in the "App Users" sheet ----------
function findAccount(store, email) {
  if (!store || !store.ready || !email) return null;
  const e = lc(email);
  const hit = store.list('appusers', 5000).find((d) => lc(d.data.email) === e);
  return hit ? { id: hit.id, data: hit.data } : null;
}
const publicUser = (d) => ({ email: d.email, name: d.name, role: d.role, active: d.active === true, lastLogin: d.lastLogin || '', passwordChanged: d.passwordChanged || '', forceReset: d.forceReset === true, hasPassword: !!d.hash });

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
  if (m === 'accounts') {
    const s = readCookie(req); if (!s) return null;
    const a = findAccount(store, s.e); if (!a || a.data.active !== true || !a.data.hash || s.v !== stamp(a.data.hash)) return null;
    const pr = ROLE_NAMES.includes(a.data.role) ? a.data.role : 'Viewer';
    return { role: appRole(pr), name: a.data.name || a.data.email, uid: lc(a.data.email), pr, mode: 'accounts', mustChange: a.data.forceReset === true };
  }
  return OPEN_USER;
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FIELD = 'width:100%;padding:9px;border:1px solid #d8d3c7;border-radius:8px;font-size:15px;box-sizing:border-box';
const shell = (title, inner, action) => '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + ' · CCH Grants Command Center</title><body style="font-family:Arial,sans-serif;background:#f7f5f0;color:#12203a;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0"><form method="post" action="' + action + '" style="background:#fff;border:1px solid #d8d3c7;border-radius:14px;padding:28px 30px;width:340px;display:flex;flex-direction:column;gap:12px">' + inner + '</form></body>';
const msg = (t, color) => (t ? '<p style="margin:0;color:' + (color || '#b3432b') + ';font-size:14px">' + esc(t) + '</p>' : '');
const lbl = (text, input) => '<label style="font-size:12px;color:#5b6572">' + text + input + '</label>';
const BTN = '<button style="background:#12203a;color:#fff;border:0;border-radius:9px;padding:11px;font-size:15px;cursor:pointer">';
const loginPage = (err, note) => shell('Sign in',
  '<h1 style="font-size:22px;margin:0">Grants Command Center</h1><p style="margin:0;color:#5b6572;font-size:14px">Sign in with your CCH grants account.</p>' + msg(err) + msg(note, '#5b6572')
  + lbl('Email<input name="email" type="email" required autocomplete="username" style="' + FIELD + '">', '') + lbl('Password<input name="password" type="password" required autocomplete="current-password" style="' + FIELD + '">', '') + BTN + 'Sign in</button>', '/login');
const passwordPage = (err, forced, name) => shell('Choose a password',
  '<h1 style="font-size:22px;margin:0">' + (forced ? 'Choose your own password' : 'Change password') + '</h1><p style="margin:0;color:#5b6572;font-size:14px">' + (forced ? 'Hello ' + esc(name) + '. The password you were given is temporary. Choose one only you know.' : 'Signed in as ' + esc(name) + '.') + ' At least 10 characters, with letters and a number or symbol.</p>' + msg(err)
  + lbl('Current password<input name="current" type="password" required autocomplete="current-password" style="' + FIELD + '">', '') + lbl('New password<input name="next" type="password" required minlength="10" autocomplete="new-password" style="' + FIELD + '">', '') + lbl('Type the new password again<input name="again" type="password" required minlength="10" autocomplete="new-password" style="' + FIELD + '">', '')
  + BTN + 'Save password</button>' + (forced ? '' : '<a href="/" style="text-align:center;font-size:13px;color:#5c4518">Cancel</a>'), '/password');

// failed-attempt throttle (per IP+email, in memory)
const fails = new Map();
const throttled = (k) => { const f = fails.get(k); return f && f.n >= 8 && Date.now() - f.t < 15 * 60 * 1000; };
const noteFail = (k) => { const f = fails.get(k); if (!f || Date.now() - f.t > 15 * 60 * 1000) fails.set(k, { n: 1, t: Date.now() }); else { f.n++; f.t = Date.now(); } };
const cookieAttrs = () => {
  const secure = process.env.AUTH_COOKIE_SECURE !== '0';
  const sameSite = process.env.AUTH_COOKIE_SAMESITE === 'none' ? 'None' : 'Lax';
  return 'Path=/; HttpOnly; SameSite=' + sameSite + (secure || sameSite === 'None' ? '; Secure' : '');
};

/**
 * Adds /login and /logout (password and accounts modes) and /password (accounts mode).
 * ctx (accounts mode): { store, audit, today() }.
 */
function mount(app, express, ctx) {
  const m = mode();
  if (m !== 'password' && m !== 'accounts') return;
  secret(); // fail at start-up, not at first sign-in
  app.use(['/login', '/password'], sameOrigin); // a form on another website cannot post here
  const attrs = cookieAttrs();
  const setCookie = (res, email, hashStored) => res.set('Set-Cookie', 'cch_sid=' + makeCookie({ email, v: hashStored ? stamp(hashStored) : undefined }) + '; Max-Age=' + Math.floor(SESSION_MS / 1000) + '; ' + attrs);
  const form = express.urlencoded({ extended: false, limit: '4kb' });

  if (m === 'password') {
    app.get('/login', (req, res) => res.set('Cache-Control', 'no-store').type('html').send(loginPage('')));
    app.post('/login', form, (req, res) => {
      const email = String((req.body && req.body.email) || '').trim().toLowerCase(); const pw = String((req.body && req.body.password) || '');
      const key = req.ip + '|' + email;
      if (throttled(key)) return res.status(429).type('html').send(loginPage('Too many attempts. Wait 15 minutes and try again.'));
      const u = appUsers().find((x) => String(x.email).toLowerCase() === email);
      if (!u || !verifyPassword(u, pw)) { noteFail(key); return res.status(401).type('html').send(loginPage('Email or password is not right.')); }
      fails.delete(key); setCookie(res, email); res.redirect(302, '/');
    });
    app.get('/logout', (req, res) => { res.set('Set-Cookie', 'cch_sid=; Max-Age=0; ' + attrs); res.redirect(302, '/login'); });
    return;
  }

  // ----- accounts mode -----
  const { store, audit } = ctx; const today = ctx.today || (() => new Date().toISOString().slice(0, 10));
  const note = (e) => { try { audit.add(e); } catch (x) { /* never block sign-in */ } };
  app.get('/login', (req, res) => {
    const me = identify(req, store);
    if (me) return res.redirect(302, me.mustChange ? '/password' : '/');
    res.set('Cache-Control', 'no-store').type('html').send(loginPage(''));
  });
  app.post('/login', form, async (req, res, next) => {
    try {
      const email = lc(req.body && req.body.email); const pw = String((req.body && req.body.password) || '');
      if (!store.ready) return res.status(503).type('html').send(loginPage('', 'The app is still connecting to Smartsheet. Try again in a few seconds.'));
      const key = req.ip + '|' + email;
      if (throttled(key)) return res.status(429).type('html').send(loginPage('Too many attempts. Wait 15 minutes and try again.'));
      const a = findAccount(store, email);
      const ok = checkStored(a && a.data.hash ? a.data.hash : DUMMY_HASH, pw) && !!a && a.data.active === true && !!a.data.hash;
      if (!ok) {
        noteFail(key);
        note({ user: email || '(blank)', action: 'Login Failed', area: 'Sign-in', newValue: a ? (a.data.active === true ? 'wrong password' : 'account inactive') : 'unknown email' });
        return res.status(401).type('html').send(loginPage('Email or password is not right.'));
      }
      fails.delete(key);
      setCookie(res, email, a.data.hash);
      note({ user: email, action: 'Login', area: 'Sign-in' });
      store.patch('appusers', a.id, { lastLogin: today() }).catch(() => {});
      res.redirect(302, a.data.forceReset === true ? '/password' : '/');
    } catch (e) { next(e); }
  });
  app.get('/logout', (req, res) => {
    const me = identify(req, store); if (me) note({ user: me.uid, action: 'Logout', area: 'Sign-in' });
    res.set('Set-Cookie', 'cch_sid=; Max-Age=0; ' + attrs); res.redirect(302, '/login');
  });
  app.get('/password', (req, res) => {
    const me = identify(req, store); if (!me) return res.redirect(302, '/login');
    res.set('Cache-Control', 'no-store').type('html').send(passwordPage('', me.mustChange, me.name));
  });
  app.post('/password', form, async (req, res, next) => {
    try {
      const me = identify(req, store); if (!me) return res.redirect(302, '/login');
      const page = (err, code) => res.status(code || 400).type('html').send(passwordPage(err, me.mustChange, me.name));
      const cur = String((req.body && req.body.current) || ''); const nw = String((req.body && req.body.next) || ''); const again = String((req.body && req.body.again) || '');
      const key = 'pw|' + req.ip + '|' + me.uid;
      if (throttled(key)) return page('Too many attempts. Wait 15 minutes and try again.', 429);
      const a = findAccount(store, me.uid); if (!a) return res.redirect(302, '/login');
      if (!checkStored(a.data.hash, cur)) { noteFail(key); return page('The current password is not right.', 401); }
      if (nw !== again) return page('The two new passwords do not match.');
      if (nw === cur) return page('Choose a password different from the current one.');
      const bad = passwordProblem(nw, me.uid); if (bad) return page(bad);
      fails.delete(key);
      const hash = encodeHash(nw);
      await store.patch('appusers', a.id, { hash, passwordChanged: today(), forceReset: false });
      note({ user: me.uid, action: 'Password Changed', area: 'App Users', recordId: me.uid });
      setCookie(res, me.uid, hash);
      res.redirect(302, '/');
    } catch (e) { next(e); }
  });
}

/**
 * Administrator tools for accounts mode, added to the /api router: list people, add a person with an initial
 * password, change role or active status, and reset a password. Only a "Grants Admin" may call them.
 */
function mountAdmin(api, ctx) {
  const { store, audit, needAjax } = ctx; const today = ctx.today || (() => new Date().toISOString().slice(0, 10));
  const needAdmin = (req, res, next) => (mode() === 'accounts' && req.session && req.session.pr === 'Grants Admin' ? next() : res.status(403).json({ error: 'Only a Grants Admin can manage accounts.' }));
  const ready = (req, res, next) => (store.ready ? next() : res.status(503).json({ error: 'Starting up. Try again in a moment.' }));
  const actor = (req) => req.session.id || req.session.u;
  const activeAdmins = (except) => store.list('appusers', 5000).filter((d) => d.data.active === true && d.data.role === 'Grants Admin' && !!d.data.hash && lc(d.data.email) !== lc(except));

  api.get('/admin/users', needAdmin, ready, (req, res) => {
    res.json({ users: store.list('appusers', 5000).map((d) => publicUser(d.data)).sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email))) });
  });
  api.post('/admin/users', needAdmin, needAjax, ready, async (req, res, next) => {
    try {
      const b = req.body || {}; const email = lc(b.email); const name = String(b.name || '').trim().slice(0, 120); const role = String(b.role || '');
      if (!EMAIL_RE.test(email) || email.length > 120) return res.status(400).json({ error: 'Enter a valid email address.' });
      if (!name) return res.status(400).json({ error: 'Enter the person\'s name.' });
      if (!ROLE_NAMES.includes(role)) return res.status(400).json({ error: 'Choose a role.' });
      const bad = passwordProblem(b.password, email); if (bad) return res.status(400).json({ error: 'Initial password: ' + bad });
      if (findAccount(store, email)) return res.status(409).json({ error: 'That email already has an account.' });
      await store.add('appusers', { email, name, hash: encodeHash(b.password), role, active: true, lastLogin: '', passwordChanged: '', forceReset: true });
      audit.add({ user: actor(req), action: 'User Created', area: 'App Users', recordId: email, field: 'Role', newValue: role });
      res.status(201).json({ ok: true });
    } catch (e) { next(e); }
  });
  api.post('/admin/users/update', needAdmin, needAjax, ready, async (req, res, next) => {
    try {
      const b = req.body || {}; const a = findAccount(store, b.email); if (!a) return res.status(404).json({ error: 'No such account.' });
      const patch = {};
      if (b.role !== undefined) { if (!ROLE_NAMES.includes(b.role)) return res.status(400).json({ error: 'Choose a role.' }); patch.role = b.role; }
      if (b.active !== undefined) patch.active = b.active === true;
      if (b.name !== undefined) { const n = String(b.name).trim().slice(0, 120); if (!n) return res.status(400).json({ error: 'Name cannot be blank.' }); patch.name = n; }
      const losesAdmin = (patch.active === false && a.data.role === 'Grants Admin') || (patch.role && patch.role !== 'Grants Admin' && a.data.role === 'Grants Admin');
      if (losesAdmin && lc(a.data.email) === lc(actor(req))) return res.status(400).json({ error: 'You cannot remove your own administrator access. Ask another administrator.' });
      if (losesAdmin && a.data.active === true && !activeAdmins(a.data.email).length) return res.status(400).json({ error: 'There must always be at least one active Grants Admin.' });
      for (const k of Object.keys(patch)) {
        if (patch[k] === a.data[k]) continue;
        audit.add({ user: actor(req), action: 'User Updated', area: 'App Users', recordId: lc(a.data.email), field: k, oldValue: a.data[k], newValue: patch[k] });
      }
      await store.patch('appusers', a.id, patch);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
  api.post('/admin/users/reset', needAdmin, needAjax, ready, async (req, res, next) => {
    try {
      const b = req.body || {}; const a = findAccount(store, b.email); if (!a) return res.status(404).json({ error: 'No such account.' });
      if (lc(a.data.email) === lc(actor(req))) return res.status(400).json({ error: 'To change your own password, use Change password.' });
      const bad = passwordProblem(b.password, a.data.email); if (bad) return res.status(400).json({ error: 'New password: ' + bad });
      await store.patch('appusers', a.id, { hash: encodeHash(b.password), forceReset: true, passwordChanged: '' });
      audit.add({ user: actor(req), action: 'Password Reset by Admin', area: 'App Users', recordId: lc(a.data.email) });
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
}

/**
 * Creates the first administrator. Runs at start-up in accounts mode, and does nothing once an active
 * Grants Admin with a password exists. The person is made to change this password at first sign-in.
 * Lost the only administrator password? Delete that person's row in the "App Users" sheet and restart the app.
 */
async function bootstrap(store, audit, log) {
  if (mode() !== 'accounts') return null;
  const lg = log || console;
  if (store.list('appusers', 5000).some((d) => d.data.active === true && d.data.role === 'Grants Admin' && !!d.data.hash)) return null;
  const email = lc(process.env.BOOTSTRAP_ADMIN_EMAIL); const pw = process.env.BOOTSTRAP_ADMIN_PASSWORD || '';
  if (!email || !pw) { lg.error('Accounts mode: no active Grants Admin exists. Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD on the host and restart.'); return null; }
  if (!EMAIL_RE.test(email)) { lg.error('Accounts mode: BOOTSTRAP_ADMIN_EMAIL is not a valid email address.'); return null; }
  const bad = passwordProblem(pw, email); if (bad) { lg.error('Accounts mode: BOOTSTRAP_ADMIN_PASSWORD is not acceptable. ' + bad); return null; }
  const rec = { email, name: String(process.env.BOOTSTRAP_ADMIN_NAME || email).slice(0, 120), hash: encodeHash(pw), role: 'Grants Admin', active: true, lastLogin: '', passwordChanged: '', forceReset: true };
  const ex = findAccount(store, email);
  if (ex) await store.patch('appusers', ex.id, rec); else await store.add('appusers', rec);
  audit.add({ user: 'system', action: 'User Created', area: 'App Users', recordId: email, field: 'Role', newValue: 'Grants Admin (first administrator)' });
  lg.log('Accounts mode: created the first administrator ' + email + '. They must choose a new password at first sign-in.');
  return email;
}

module.exports = { identify, refresh, mount, mountAdmin, bootstrap, mode, hashPassword, verifyPassword, encodeHash, checkStored, passwordProblem, ROLE_NAMES, OPEN_USER, publicUser };
