'use strict';
/**
 * Tests for the security additions: headers, rate limits, cross-site posts, idle sign-out, the audit viewer,
 * the self-check, the rules review record and the guards on settings the app writes itself.
 *   node test/security.js      (also run by npm test)
 */
const assert = require('assert');
Object.assign(process.env, { AUTH_MODE: 'accounts', SESSION_SECRET: 'test-secret-test-secret-1234', AUTH_COOKIE_SECURE: '0', BOOTSTRAP_ADMIN_EMAIL: 'admin@example.org', BOOTSTRAP_ADMIN_PASSWORD: 'Temp-Pass-123', BOOTSTRAP_ADMIN_NAME: 'Ada Admin', SESSION_IDLE_MINUTES: '60' });
delete process.env.AUDIT_LOG; delete process.env.CRON_TOKEN; delete process.env.MAIL_WEBHOOK_URL; delete process.env.SMTP_HOST;
const { createMock } = require('./mock-smartsheet');
const { createApp, createStore } = require('../server');
const { createAudit } = require('../lib/audit');
const auth = require('../lib/auth');
const secure = require('../lib/secure');
const rules = require('../app/compliance-rules');
const records = require('../lib/records');
const { COLLECTIONS } = require('../lib/schema');

let ok = 0; const t = (m) => { ok++; console.log('  ✓ ' + m); };
const J = { 'Content-Type': 'application/json', 'X-Requested-With': 'cch' };
const quiet = { log() {}, error() {} };

(async () => {
  console.log('Small pieces');
  { const mw = secure.rateLimit({ max: 3, windowMs: 60000 }); let blocked = 0, passed = 0; const res = () => ({ set() { return this; }, status(c) { this.c = c; return this; }, json() { blocked++; } });
    for (let i = 0; i < 5; i++) mw({ ip: '1.1.1.1' }, res(), () => passed++); assert.strictEqual(passed, 3); assert.strictEqual(blocked, 2);
    mw({ ip: '2.2.2.2' }, res(), () => passed++); assert.strictEqual(passed, 4); t('The rate limit stops the fourth request in a minute from one place and leaves others alone'); }
  { const run = (h, method) => { let out = 'next'; secure.sameOrigin({ method: method || 'POST', get: (k) => h[String(k).toLowerCase()] }, { status(c) { out = c; return this; }, send() {} }, () => {}); return out; };
    const same = (h) => { let called = false; secure.sameOrigin({ method: 'POST', get: (k) => h[String(k).toLowerCase()] }, { status() { return this; }, send() {} }, () => { called = true; }); return called; };
    assert.ok(same({ host: 'app.example.org', origin: 'https://app.example.org' })); assert.ok(same({ host: 'app.example.org' })); assert.ok(!same({ host: 'app.example.org', origin: 'https://evil.example.com' })); assert.ok(!same({ host: 'app.example.org', 'sec-fetch-site': 'cross-site' })); assert.ok(!same({ host: 'app.example.org', origin: 'not a url' })); assert.ok(run({}, 'GET') === 'next');
    t('A form post from another website is refused; the same site and a plain post with no origin are accepted'); }
  for (const bad of ['password1234', 'Welcome12345', 'qwertyuiop12', 'Passw0rd!!!!', 'cookcounty123']) assert.ok(auth.passwordProblem(bad), 'should refuse ' + bad);
  assert.ok(!auth.passwordProblem('Zebra-Lantern-42x')); t('Common passwords are refused; a long unusual one is accepted');

  console.log('Self-check');
  const fake = (o) => Object.assign({ ready: true, list: () => [], initError: '' }, o || {});
  const chk = (ctx) => Object.fromEntries(secure.selfCheck(Object.assign({ store: fake(), audit: { pending: 0 }, today: '2026-12-24', auth: { mode: () => 'accounts' }, rules, env: { SESSION_SECRET: 'x'.repeat(40), NODE_ENV: 'production' } }, ctx)).map((c) => [c.id, c]));
  let c = chk({ auth: { mode: () => 'open' } }); assert.strictEqual(c.signin.status, 'bad'); assert.ok(!c.secret); t('Sign-in off is flagged as bad');
  c = chk({ env: { SESSION_SECRET: 'short', NODE_ENV: 'development', BOOTSTRAP_ADMIN_PASSWORD: 'x', AUDIT_LOG: '0', AUTH_COOKIE_SECURE: '0' } }); assert.strictEqual(c.secret.status, 'bad'); assert.strictEqual(c.bootstrap.status, 'warn'); assert.strictEqual(c.audit.status, 'bad'); assert.strictEqual(c.cookie.status, 'bad'); assert.strictEqual(c.node.status, 'warn'); t('A short secret, left-over first-admin values, audit off, insecure cookie and a non-production mode are each flagged');
  c = chk({}); assert.strictEqual(c.signin.status, 'ok'); assert.strictEqual(c.secret.status, 'ok'); assert.strictEqual(c.node.status, 'ok'); assert.strictEqual(c.rules.status, 'warn'); assert.strictEqual(c.mail.status, 'warn'); assert.strictEqual(c.token.status, 'warn'); assert.strictEqual(c.backup.status, 'warn'); t('A good setup is ok; things only the people can do (rules review, token date, backup, email) are warnings, not green');
  const users = [{ data: { active: true, role: 'Grants Admin', hash: 'h', lastLogin: '2026-12-20' } }, { data: { active: true, role: 'Program Lead', hash: 'h', lastLogin: '2026-06-01' } }];
  c = chk({ store: fake({ list: (coll) => (coll === 'appusers' ? users : []) }) }); assert.strictEqual(c.admins.status, 'warn'); assert.strictEqual(c.stale.status, 'warn'); t('A single administrator and an account unused for 90 days are flagged');
  const sets = [{ id: 'security', data: { tokenRotatedAt: '2026-11-01', lastBackupAt: '2026-12-20' } }, { id: 'rules', data: { reviewedBy: 'Legal, J. Doe', reviewedAt: '2026-10-01' } }];
  c = chk({ store: fake({ list: (coll) => (coll === 'settings' ? sets : []) }) }); assert.strictEqual(c.token.status, 'ok'); assert.strictEqual(c.backup.status, 'ok'); assert.strictEqual(c.rules.status, 'ok'); t('Recorded token date, backup and rules review turn their lines green');
  sets[1].data.reviewedAt = '2026-01-01'; c = chk({ store: fake({ list: (coll) => (coll === 'settings' ? sets : []) }) }); assert.strictEqual(c.rules.status, 'warn'); t('A rules review older than six months turns amber again');

  console.log('Records inventory');
  const inv = records.inventory(fake({ list: () => [], status: () => [{ collection: 'grants', rows: 4 }] }));
  assert.strictEqual(inv.length, Object.keys(COLLECTIONS).length); assert.ok(inv.every((r) => r.sheet && r.holds && r.keep), 'every collection has a description and a keep note'); assert.strictEqual(inv.find((r) => r.collection === 'grants').rows, 4);
  assert.ok(inv.some((r) => /200\.334|three|3 years/i.test(r.keep))); assert.ok(inv.every((r) => !/guarantee|legally required to|certified compliant/i.test(r.keep))); assert.ok(inv.find((r) => r.collection === 'auditlog').writeOnly && !inv.find((r) => r.collection === 'auditlog').inBackup && !inv.find((r) => r.collection === 'appusers').inBackup); t('The data inventory covers every collection, says what is in backups, and hedges on retention periods');

  console.log('Through the real server (accounts mode)');
  const mock = createMock({ maxPageSize: 500 }); const srv = await mock.listen(0);
  const store = createStore({ token: 'TEST', base: 'http://127.0.0.1:' + srv.address().port, folderId: '900', sheetIds: {}, pollMs: 60000, log: quiet });
  await store.init();
  const audit = createAudit(store, { manual: true, log: quiet });
  await auth.bootstrap(store, audit, quiet);
  const app = createApp(store, { identify: auth.identify, audit }); const s = app.listen(0); const base = 'http://127.0.0.1:' + s.address().port;
  const form = (o) => new URLSearchParams(o).toString();
  const go = (path, o) => fetch(base + path, Object.assign({ redirect: 'manual' }, o));
  const cookieOf = (r) => (r.headers.get('set-cookie') || '').split(';')[0];
  const api = async (method, path, body, ck) => { const r = await fetch(base + '/api' + path, { method, headers: Object.assign({}, J, ck ? { cookie: ck } : {}), body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})), headers: r.headers }; };
  const signIn = async (email, pw, newPw) => { let r = await go('/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ email, password: pw }) }); let ck = cookieOf(r); if (newPw) { r = await go('/password', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: ck }, body: form({ current: pw, next: newPw, again: newPw }) }); ck = cookieOf(r); } return ck; };

  let r = await go('/login'); for (const h of ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'permissions-policy', 'cross-origin-opener-policy', 'referrer-policy']) assert.ok(r.headers.get(h), h); assert.ok(!/unsafe-inline/.test((r.headers.get('content-security-policy').match(/script-src[^;]*/) || [''])[0])); t('Security headers are present and scripts may not run inline');
  r = await go('/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example.com' }, body: form({ email: 'admin@example.org', password: 'Temp-Pass-123' }) }); assert.strictEqual(r.status, 403); t('A sign-in posted from another website is refused');
  const adminCk = await signIn('admin@example.org', 'Temp-Pass-123', 'Admin-Own-Pass-42');
  await api('POST', '/admin/users', { email: 'pat@example.org', name: 'Pat Preparer', role: 'Program Lead', password: 'Initial-Pass-77' }, adminCk); const patCk = await signIn('pat@example.org', 'Initial-Pass-77', 'Pat-Own-Pass-55');

  console.log('Sessions that go idle');
  { const realNow = Date.now; let off = 0; Date.now = () => realNow() + off;
    const ck0 = await signIn('admin@example.org', 'Admin-Own-Pass-42'); assert.strictEqual((await api('GET', '/me', undefined, ck0)).status, 200);
    off = 40 * 60 * 1000; let g = await api('GET', '/c/grants', undefined, ck0); assert.strictEqual(g.status, 200); assert.ok(!g.headers.get('set-cookie')); t('Background reads do not extend a session');
    const ping = await api('POST', '/ping', {}, ck0); assert.strictEqual(ping.status, 200); const ck1 = (ping.headers.get('set-cookie') || '').split(';')[0]; assert.ok(ck1.startsWith('cch_sid=') && ck1 !== ck0); t('A click or keystroke ("still here" ping) hands back a fresh cookie');
    off = 80 * 60 * 1000; assert.strictEqual((await api('GET', '/me', undefined, ck0)).status, 401); assert.strictEqual((await api('GET', '/me', undefined, ck1)).status, 200); t('An hour without use ends the old cookie; the refreshed one is still good');
    off = 80 * 60 * 1000 + 61 * 60 * 1000; assert.strictEqual((await api('GET', '/me', undefined, ck1)).status, 401); t('After an hour of silence the refreshed one ends too');
    off = 13 * 3600 * 1000; let ck = ck1; Date.now = realNow; t('(clock restored)'); void ck; }

  console.log('Audit log viewer');
  await audit.flush();
  const seed = [
    { ts: '2026-12-20T10:00:00.000Z', user: 'pat@example.org', action: 'Record Edited', area: 'Grants', recordId: 'g1', field: 'Name', oldValue: 'A', newValue: '=HYPERLINK("http://x")' },
    { ts: '2026-12-21T10:00:00.000Z', user: 'ada@example.org', action: 'Data Imported', area: 'Finance import: Ledger', recordId: 'b1', field: 'Rows added / updated', oldValue: '', newValue: '3 / 4 from oracle.csv' },
    { ts: '2026-12-22T10:00:00.000Z', user: 'pat@example.org', action: 'Access Denied', area: 'Admin', recordId: 'POST /api/admin/users', field: 'Tried to manage accounts', oldValue: '', newValue: '' }];
  await store.importMany('auditlog', seed.map((d, i) => ({ id: 'au' + i, data: d })), false);
  let a = await api('GET', '/admin/audit', undefined, adminCk); assert.strictEqual(a.status, 200); assert.ok(a.body.loaded >= 3); assert.ok(a.body.rows.length >= 3); assert.ok(a.body.actions.includes('Access Denied')); t('A Grants Admin can read the audit log');
  a = await api('GET', '/admin/audit?user=pat@example.org&action=Access%20Denied', undefined, adminCk); assert.strictEqual(a.body.matched, 1); a = await api('GET', '/admin/audit?q=oracle', undefined, adminCk); assert.strictEqual(a.body.matched, 1); a = await api('GET', '/admin/audit?from=2026-12-21&to=2026-12-21', undefined, adminCk); assert.strictEqual(a.body.matched, 1); a = await api('GET', '/admin/audit?q=zzzz-nothing', undefined, adminCk); assert.strictEqual(a.body.matched, 0); t('Filters work: person, action, words, date range');
  assert.strictEqual((await api('GET', '/admin/audit', undefined, patCk)).status, 403); assert.strictEqual((await api('GET', '/admin/audit.csv', undefined, patCk)).status, 403); assert.strictEqual((await api('GET', '/admin/audit')).status, 401); t('Anyone else, and anyone not signed in, is refused');
  await audit.flush(); a = await api('GET', '/admin/audit?action=Access%20Denied', undefined, adminCk); assert.ok(a.body.rows.some((x) => x.user && /Tried to read the audit log/.test(x.field)), 'the refused attempt is itself recorded'); t('The refused attempt is itself written to the audit log');
  const csvRes = await fetch(base + '/api/admin/audit.csv?q=HYPERLINK', { headers: { cookie: adminCk } }); const csvText = await csvRes.text(); assert.strictEqual(csvRes.status, 200); assert.match(csvRes.headers.get('content-type'), /text\/csv/); assert.ok(/^When \(UTC\),User,Action/.test(csvText.replace(/^\uFEFF/, ''))); assert.ok(!/(^|,)"?=HYPERLINK/m.test(csvText)); assert.ok(/'=HYPERLINK/.test(csvText)); t('The CSV export opens with its headings and a formula in a cell cannot run in Excel');
  await audit.flush(); a = await api('GET', '/admin/audit?action=Audit%20Exported', undefined, adminCk); assert.ok(a.body.matched >= 1); t('Exporting the log is itself logged');

  console.log('Self-check, security record and rules review');
  let sc = await api('GET', '/admin/selfcheck', undefined, adminCk); assert.strictEqual(sc.status, 200); assert.ok(sc.body.checks.length >= 12); assert.ok(sc.body.checks.every((x) => ['ok', 'warn', 'bad'].includes(x.status))); assert.ok(sc.body.rules.meta.version); t('The self-check is served to a Grants Admin, from real settings');
  assert.strictEqual((await api('GET', '/admin/selfcheck', undefined, patCk)).status, 403); t('...and to no one else');
  assert.strictEqual((await api('POST', '/admin/security', { tokenRotatedAt: 'yesterday' }, adminCk)).status, 400); assert.strictEqual((await api('POST', '/admin/security', { tokenRotatedAt: '2999-01-01' }, adminCk)).status, 400); assert.strictEqual((await api('POST', '/admin/security', { tokenRotatedAt: '2026-12-01' }, patCk)).status, 403);
  assert.strictEqual((await api('POST', '/admin/security', { tokenRotatedAt: '2026-12-01' }, adminCk)).status, 200); sc = await api('GET', '/admin/selfcheck', undefined, adminCk); assert.strictEqual(sc.body.checks.find((x) => x.id === 'token').status, 'ok'); t('Recording the date the token was replaced validates the date and turns that line green');
  let rv = await api('GET', '/rules', undefined, patCk); assert.strictEqual(rv.status, 200); assert.ok(rv.body.meta.version); assert.strictEqual(rv.body.review.reviewedAt, ''); t('Anyone signed in can see the rules version and whether it has been reviewed');
  assert.strictEqual((await api('POST', '/admin/rules-review', { reviewedBy: '', reviewedAt: '2026-12-01' }, adminCk)).status, 400); assert.strictEqual((await api('POST', '/admin/rules-review', { reviewedBy: 'Legal', reviewedAt: '2999-01-01' }, adminCk)).status, 400); assert.strictEqual((await api('POST', '/admin/rules-review', { reviewedBy: 'Legal', reviewedAt: '2026-12-01' }, patCk)).status, 403);
  assert.strictEqual((await api('POST', '/admin/rules-review', { reviewedBy: 'Grants Finance, J. Doe', reviewedAt: '2026-12-01', note: 'Checked against the 2024 Uniform Guidance' }, adminCk)).status, 200); rv = await api('GET', '/rules', undefined, patCk); assert.strictEqual(rv.body.review.reviewedBy, 'Grants Finance, J. Doe'); assert.strictEqual(rv.body.review.version, undefined); t('A rules review needs a reviewer and a real date, is admin-only, and is then shown to everyone');
  await audit.flush(); a = await api('GET', '/admin/audit?q=Rules%20reviewed', undefined, adminCk); assert.ok(a.body.matched >= 1); t('Both records are written to the audit log');

  console.log('Guards on settings the app writes itself');
  for (const id of ['notify', 'rules', 'security']) { const p = await api('PUT', '/c/settings/' + id, { data: { reviewedBy: 'Me' } }, adminCk); assert.ok([403, 404].includes(p.status), id + ' ' + p.status); }
  assert.strictEqual((await api('POST', '/c/financeimports', { data: { fileName: 'x' } }, adminCk)).status, 403); t('Reminder settings, the rules review, the security record and the import history cannot be written through the generic record API, even by an admin');
  let fb = await api('POST', '/c/feedback', { data: { by: 'Pat Preparer', kind: 'Question', message: 'How do I add an award?', status: 'New', at: '2026-12-24' } }, patCk); assert.ok([200, 201].includes(fb.status), 'feedback create ' + fb.status);
  const fid = fb.body.id; assert.ok(fid); assert.strictEqual((await api('POST', '/c/feedback', { data: { by: 'Someone Else', kind: 'Question', message: 'forged', status: 'New' } }, patCk)).status, 403); t('A person can send feedback, but only under their own name');
  assert.strictEqual((await api('PATCH', '/c/feedback/' + fid, { patch: { status: 'Closed' } }, patCk)).status, 403); assert.strictEqual((await api('DELETE', '/c/feedback/' + fid, undefined, patCk)).status, 403); assert.strictEqual((await api('PATCH', '/c/feedback/' + fid, { patch: { status: 'Closed' } }, adminCk)).status, 200); t('Only a Grants Admin can answer, close or delete feedback');
  assert.strictEqual((await api('GET', '/c/notifications', undefined, adminCk)).status, 404); assert.strictEqual((await api('GET', '/c/auditlog', undefined, adminCk)).status, 404); assert.ok(!/notifications|App Audit Log/.test(JSON.stringify((await api('GET', '/export', undefined, adminCk)).body))); t('The send log and audit log are not in the browser data API or in backups');

  console.log('Limits');
  { const old = process.env.API_RATE_PER_MINUTE; process.env.API_RATE_PER_MINUTE = '5'; const app2 = createApp(store, { identify: auth.identify, audit }); const s2 = app2.listen(0); const b2 = 'http://127.0.0.1:' + s2.address().port; let n429 = 0; for (let i = 0; i < 12; i++) { const rr = await fetch(b2 + '/api/me', { headers: { cookie: adminCk } }); if (rr.status === 429) n429++; } assert.ok(n429 >= 5); const lim = await fetch(b2 + '/api/me', { headers: { cookie: adminCk } }); assert.ok(lim.headers.get('retry-after')); s2.close(); if (old === undefined) delete process.env.API_RATE_PER_MINUTE; else process.env.API_RATE_PER_MINUTE = old; t('Too many requests in a minute get a 429 with a Retry-After'); }

  s.close(); srv.close(); store.close();
  for (const k of ['AUTH_MODE', 'SESSION_SECRET', 'AUTH_COOKIE_SECURE', 'BOOTSTRAP_ADMIN_EMAIL', 'BOOTSTRAP_ADMIN_PASSWORD', 'BOOTSTRAP_ADMIN_NAME', 'SESSION_IDLE_MINUTES']) delete process.env[k];
  console.log('\nAll ' + ok + ' security checks passed.');
})().catch((e) => { console.error('\nFAILED:', e); process.exit(1); });
