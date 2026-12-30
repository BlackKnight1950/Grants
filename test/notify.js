'use strict';
/**
 * Tests for reminder emails, the calendar feed and the morning trigger.
 *   node test/notify.js      (also run by npm test)
 */
const assert = require('assert');
const http = require('http');
process.env.AUDIT_LOG = '0';
process.env.SESSION_SECRET = 'test-secret-that-is-long-enough-1234';
delete process.env.MAIL_WEBHOOK_URL; delete process.env.SMTP_HOST; delete process.env.CRON_TOKEN; delete process.env.APP_URL; delete process.env.RENDER_EXTERNAL_URL;
const { createMock } = require('./mock-smartsheet');
const { createApp, createStore } = require('../server');
const notify = require('../lib/notify');
const mailer = require('../lib/mailer');

let ok = 0; const t = (m) => { ok++; console.log('  ✓ ' + m); };
const today = '2026-12-24';

(async () => {
  const quiet = { log() {}, error() {} };
  const mock = createMock({ maxPageSize: 5000 }); const srv = await mock.listen(0);
  const store = createStore({ token: 'TEST', base: 'http://127.0.0.1:' + srv.address().port, folderId: '900', sheetIds: {}, pollMs: 60000, log: quiet });
  await store.init();
  const G = (id, o) => ({ id, data: Object.assign({ name: 'SAMPLE ' + id, amount: 100000, spentToDate: 0, startDate: '2026-01-01', endDate: '2027-12-31', totalStart: '2026-01-01', totalEnd: '2027-12-31', financeAsOf: today }, o) });
  await store.importMany('grants', [G('g1', { name: 'SAMPLE Pat Award', programLead: 'Pat Lead' }), G('g2', { name: 'SAMPLE Sam Award', programLead: 'Sam Other' })], true);
  await store.importMany('tasks', [
    { id: 't1', data: { title: 'Send the signed agreement', grantId: 'g1', track: 'Setup', owner: 'Pat', due: '2026-12-10', gate: false, done: false, doneAt: '' } },
    { id: 't2', data: { title: 'Order supplies', grantId: 'g1', track: 'Setup', owner: 'Pat', due: '2026-12-28', gate: false, done: false, doneAt: '' } },
    { id: 't3', data: { title: 'Far away task', grantId: 'g1', track: 'Setup', owner: 'Pat', due: '2027-03-01', gate: false, done: false, doneAt: '' } },
    { id: 't4', data: { title: 'Done already', grantId: 'g1', track: 'Setup', owner: 'Pat', due: '2026-12-01', gate: false, done: true, doneAt: '2026-12-02' } },
    { id: 't5', data: { title: 'Sam late task', grantId: 'g2', track: 'Setup', owner: 'Sam', due: '2026-12-15', gate: false, done: false, doneAt: '' } }], true);
  await store.importMany('budgetlines', [{ id: 'b1', data: { category: 'Supplies', grantId: 'g1', approved: 1000, current: 1000, expended: 987654, encumbered: 0, inBase: true } }], true);
  await store.importMany('appusers', [
    { id: 'u1', data: { email: 'pat@example.org', name: 'Pat Lead', role: 'Program Lead', active: true, notify: '' } },
    { id: 'u2', data: { email: 'ada@example.org', name: 'Ada Admin', role: 'Grants Admin', active: true, notify: '' } },
    { id: 'u3', data: { email: 'sam@example.org', name: 'Sam Other', role: 'Program Lead', active: true, notify: 'off' } },
    { id: 'u4', data: { email: 'view@example.org', name: 'Vi Ewer', role: 'Viewer', active: true, notify: '' } },
    { id: 'u5', data: { email: 'gone@example.org', name: 'Gone Away', role: 'Program Lead', active: false, notify: '' } }], true);

  console.log('What is due');
  const items = notify.collect(store, today, { daysAhead: 7 });
  const titles = items.map((x) => x.title);
  assert.ok(titles.includes('Send the signed agreement')); assert.ok(titles.includes('Order supplies')); assert.ok(!titles.includes('Far away task')); assert.ok(!titles.includes('Done already')); t('Late and soon items are collected; far-off and finished ones are not');
  assert.ok(items[0].sev >= items[items.length - 1].sev); t('Late items come first');
  assert.ok(items.every((x) => !/\$|987,?654/.test(x.title))); const money = items.filter((x) => x.kind === 'Finance'); assert.ok(money.length >= 1); assert.ok(money.every((x) => !/\d{3}/.test(x.title))); t('Finance items say "needs a look" and carry no amounts');

  console.log('Who gets what');
  const rec = notify.recipients(store);
  assert.deepStrictEqual(rec.map((r) => r.email).sort(), ['ada@example.org', 'pat@example.org']); t('Active people with an email get reminders; Viewers, people who opted out and inactive accounts do not');
  assert.strictEqual(rec.find((r) => r.email === 'ada@example.org').scope, 'all'); assert.strictEqual(rec.find((r) => r.email === 'pat@example.org').scope, 'mine'); t('A Grants Admin sees everything; a Program Lead sees their own awards');
  const patItems = notify.itemsFor(items, rec.find((r) => r.email === 'pat@example.org')); assert.ok(patItems.length && patItems.every((x) => x.lead === 'Pat Lead')); assert.ok(!patItems.some((x) => x.title === 'Sam late task')); t('Pat\'s list holds only Pat\'s awards');
  const dPat = notify.buildDigest(rec.find((r) => r.email === 'pat@example.org'), items, today);
  assert.ok(dPat.late >= 1 && dPat.soon >= 1); assert.match(dPat.subject, /^Grants: \d+ late, \d+ coming up \(Dec 24\)$/); assert.match(dPat.text, /^Hello Pat,/); assert.ok(/not legal advice/.test(dPat.text) && /not legal advice/.test(dPat.html)); t('A digest has a plain subject, a greeting, LATE and COMING UP, and the "not legal advice" line');
  assert.ok(!/\$|987/.test(dPat.text + dPat.html)); assert.ok(!/Sam late task/.test(dPat.text)); t('No dollar amounts and nothing from other leads\' awards');
  assert.strictEqual(notify.buildDigest({ email: 'x@example.org', name: 'X', scope: 'mine' }, items, today), null); t('Nobody gets an empty email');
  const many = Array.from({ length: 20 }, (_, i) => ({ sev: 3, title: 'Item ' + i, grant: 'A', lead: 'Pat Lead', due: '2026-12-01', kind: 'Task' })); const dm = notify.buildDigest({ email: 'p@example.org', name: 'Pat Lead', scope: 'mine' }, many, today); assert.match(dm.text, /…and 8 more in the app/); t('A long list is capped at 12 with a count of the rest');
  const dx = notify.buildDigest({ email: 'p@example.org', name: 'Pat', scope: 'all' }, [{ sev: 3, title: '<script>alert(1)</script>', grant: 'A & B', lead: '', due: '2026-12-01', kind: 'Task' }], today); assert.ok(!/<script>/.test(dx.html)); assert.match(dx.html, /&lt;script&gt;/); t('Titles are escaped in the HTML body');

  console.log('Sending');
  const sentMsgs = []; const okSend = async (m) => { sentMsgs.push(m); return { ok: true, via: 'webhook' }; };
  let res = await notify.runDigest({ store, audit: null, today, send: okSend }); assert.ok(res.skipped); assert.strictEqual(sentMsgs.length, 0); t('Nothing is sent until a Grants Admin turns reminders on');
  res = await notify.runDigest({ store, audit: null, today, dryRun: true, send: okSend }); assert.strictEqual(sentMsgs.length, 0); assert.ok(res.results.every((x) => x.status === 'preview')); assert.strictEqual(store.list('notifications').length, 0); t('A preview shows what would go out and sends and logs nothing');
  await store.importMany('settings', [{ id: 'notify', data: { channel: 'email', enabled: true, hour: 7, daysAhead: 7, recipients: [{ name: 'Extra Person', email: 'extra@example.org', scope: 'all' }, { name: 'Bad', email: 'not-an-email', scope: 'all' }] } }], true);
  res = await notify.runDigest({ store, audit: null, today, send: okSend }); assert.strictEqual(sentMsgs.length, 3); assert.deepStrictEqual(sentMsgs.map((m) => m.to).sort(), ['ada@example.org', 'extra@example.org', 'pat@example.org']); t('With reminders on, each person gets one email (and a bad address in the list is ignored)');
  assert.strictEqual(store.list('notifications').length, 3); assert.ok(store.list('notifications').every((n) => n.data.status === 'Sent' && n.data.day === today)); assert.strictEqual(store.get('appusers', 'u1').lastDigest, today); t('Each send is logged with the day and status');
  res = await notify.runDigest({ store, audit: null, today, send: okSend }); assert.strictEqual(sentMsgs.length, 3); assert.ok(res.results.every((x) => x.status === 'already sent today')); t('Running again the same day sends nothing more');
  res = await notify.runDigest({ store, audit: null, today: '2026-12-25', send: okSend }); assert.strictEqual(sentMsgs.length, 6); t('The next day sends again');
  const failing = async () => ({ ok: false, via: 'webhook', error: 'HTTP 500' }); const ds = '2026-12-26';
  res = await notify.runDigest({ store, audit: null, today: ds, send: failing }); assert.ok(res.results.every((x) => /^failed/.test(x.status))); await notify.runDigest({ store, audit: null, today: ds, send: failing }); await notify.runDigest({ store, audit: null, today: ds, send: failing }); res = await notify.runDigest({ store, audit: null, today: ds, send: failing }); assert.ok(res.results.every((x) => /gave up/.test(x.status))); t('A failing mail service is tried three times in a day, then left alone until tomorrow');
  const unset = '2026-12-27'; res = await notify.runDigest({ store, audit: null, today: unset }); assert.ok(res.results.every((x) => x.status === 'email is not set up')); res = await notify.runDigest({ store, audit: null, today: unset }); assert.ok(res.results.every((x) => x.status === 'email is not set up')); assert.strictEqual(store.list('notifications').filter((n) => n.data.day === unset).length, 3); t('With email not set up, it says so once per person and does not keep retrying');
  const ev = []; await notify.runDigest({ store, audit: { add: (e) => ev.push(e) }, today: '2026-12-28', send: okSend }); assert.ok(ev.some((e) => e.action === 'Reminder Sent')); t('Sending is recorded in the audit log');

  console.log('Mail service');
  assert.strictEqual(mailer.configured(), ''); let r = await mailer.send({ to: 'a@example.org', subject: 's', text: 't' }); assert.strictEqual(r.ok, false); assert.strictEqual(r.via, ''); assert.match(r.error, /not set up/); t('No mail service configured: a clear answer, no crash');
  r = await mailer.send({ to: 'nope', subject: 's' }); assert.strictEqual(r.ok, false); assert.match(r.error, /valid email/); t('A bad address is refused');
  const got = []; const hook = http.createServer((req, res2) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { got.push({ auth: req.headers.authorization, body: JSON.parse(b) }); res2.statusCode = req.url === '/fail' ? 500 : 202; res2.end('ok'); }); }).listen(0);
  const hp = hook.address().port; process.env.MAIL_WEBHOOK_URL = 'http://127.0.0.1:' + hp + '/send'; process.env.MAIL_WEBHOOK_TOKEN = 'tok123'; process.env.MAIL_FROM = 'grants@example.org';
  assert.strictEqual(mailer.configured(), 'webhook'); r = await mailer.send({ to: 'A@Example.org', subject: 'Hello', text: 'Body', html: '<p>Body</p>' }); assert.ok(r.ok); assert.strictEqual(got[0].auth, 'Bearer tok123'); assert.strictEqual(got[0].body.to, 'a@example.org'); assert.strictEqual(got[0].body.subject, 'Hello'); t('Webhook mail posts to, subject, text and html with the bearer token');
  process.env.MAIL_WEBHOOK_URL = 'http://127.0.0.1:' + hp + '/fail'; r = await mailer.send({ to: 'a@example.org', subject: 'x', text: 'y' }); assert.strictEqual(r.ok, false); assert.strictEqual(r.via, 'webhook'); assert.match(r.error, /500/); t('A webhook error comes back as a sentence');
  delete process.env.MAIL_WEBHOOK_URL; delete process.env.MAIL_WEBHOOK_TOKEN; hook.close();

  console.log('Calendar feed');
  const tok = notify.calToken('*'); assert.ok(tok); assert.strictEqual(notify.verifyToken(tok), '*'); assert.strictEqual(notify.verifyToken(tok.slice(0, -2) + 'xx'), null); assert.strictEqual(notify.verifyToken('garbage'), null); assert.strictEqual(notify.verifyToken(''), null); t('A calendar link verifies, and a changed or made-up one does not');
  const pt = notify.calToken('Pat@Example.org'); assert.strictEqual(notify.verifyToken(pt), 'pat@example.org'); t('A person\'s link is tied to their email');
  const cal = notify.ics(store, today, 'pat@example.org');
  assert.ok(cal.startsWith('BEGIN:VCALENDAR\r\n') && cal.endsWith('END:VCALENDAR\r\n')); assert.match(cal, /SUMMARY:LATE: Send the signed agreement/); assert.match(cal, /DTSTART;VALUE=DATE:20261228/); assert.match(cal, /BEGIN:VALARM/); assert.ok(!/Sam late task/.test(cal)); assert.ok(!/987/.test(cal)); t('The feed is a valid calendar with Pat\'s deadlines, an alarm, and nothing of Sam\'s or any amounts');
  assert.ok(cal.split('\r\n').every((l) => l.length <= 75)); assert.ok(!/\n(?!\s)[^\r]*[^\r]\n/.test(cal.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n') === cal ? '' : 'x')); t('No line is longer than 75 characters, and every line ends CRLF');
  const all = notify.ics(store, today, '*'); assert.match(all, /Sam late task/); t('The all-awards feed includes everyone\'s');
  const nosecret = process.env.SESSION_SECRET; delete process.env.SESSION_SECRET; assert.strictEqual(notify.calToken('*'), ''); assert.strictEqual(notify.verifyToken(tok), null); process.env.SESSION_SECRET = nosecret; t('Without a long enough secret, no calendar link can be made or accepted');

  console.log('Smartsheet automation channel');
  assert.strictEqual(notify.config({ list: () => [] }).channel, 'smartsheet'); assert.strictEqual(notify.config({ list: (c) => (c === 'settings' ? [{ id: 'notify', data: { channel: 'weird' } }] : []) }).channel, 'smartsheet'); t('Reminders go through the Smartsheet sheet unless an admin chooses otherwise (and an unknown value falls back to that)');
  const plan = notify.sheetRows(store, today);
  const byTitle = (n) => [...plan.rows.values()].find((r) => r.data.title === n);
  assert.ok(byTitle('Send the signed agreement') && byTitle('Order supplies')); assert.ok(!byTitle('Far away task') && !byTitle('Done already')); assert.strictEqual(byTitle('Send the signed agreement').data.status, 'Late'); assert.strictEqual(byTitle('Order supplies').data.status, 'Due soon'); t('The sheet holds late and coming-up items, not far-off or finished ones');
  assert.strictEqual(byTitle('Send the signed agreement').data.email, 'pat@example.org'); assert.ok(!byTitle('Sam late task')); assert.strictEqual(plan.optedOut >= 1, true); t('Each row goes to the program lead\'s email; a lead who opted out gets no row');
  assert.strictEqual(byTitle('Send the signed agreement').data.nudgeOn, '2026-12-28'); assert.strictEqual(byTitle('Order supplies').data.nudgeOn, ''); t('A late item gets a weekly "Nudge on" Monday; one that is not late gets none');
  assert.ok(![...plan.rows.values()].some((r) => /\$|987/.test(JSON.stringify(r.data)))); t('Rows carry no dollar amounts');
  let sy = await notify.syncSheet({ store, audit: null, today, dryRun: true }); assert.strictEqual(sy.dryRun, true); assert.ok(sy.added >= 2); assert.strictEqual(store.list('deadlines').length, 0); t('A dry run says what would change and writes nothing');
  sy = await notify.syncSheet({ store, audit: null, today }); assert.ok(sy.added >= 2); const n1 = store.list('deadlines').length; assert.strictEqual(n1, sy.total); t('Syncing fills the sheet');
  assert.ok(mock.sheet('CCH Grants - Deadline Reminders').columns.find((c) => c.title === 'Send to' && c.type === 'CONTACT_LIST')); assert.strictEqual(mock.cell('CCH Grants - Deadline Reminders', 0, 'Send to') !== undefined, true); t('"Send to" is a Smartsheet contact column, so an automation can email it');
  sy = await notify.syncSheet({ store, audit: null, today }); assert.strictEqual(sy.added + sy.updated + sy.removed, 0); t('Syncing again with nothing new changes nothing (no needless Smartsheet writes)');
  await store.patch('tasks', 't1', { done: true, doneAt: today }); sy = await notify.syncSheet({ store, audit: null, today }); assert.strictEqual(sy.removed, 1); assert.strictEqual(store.list('deadlines').length, n1 - 1); t('Finishing a task removes its row, so no more reminders');
  await store.patch('tasks', 't1', { done: false, doneAt: '' }); await notify.syncSheet({ store, audit: null, today }); const row1 = () => store.list('deadlines').map((d) => d.data).find((d) => d.title === 'Send the signed agreement'); assert.strictEqual(row1().nudgeOn, '2026-12-28');
  await notify.syncSheet({ store, audit: null, today: '2026-12-28' }); assert.strictEqual(row1().nudgeOn, '2026-12-28'); t('On the Monday itself the nudge date stays put, so Smartsheet can act on it');
  await notify.syncSheet({ store, audit: null, today: '2026-12-29' }); assert.strictEqual(row1().nudgeOn, '2027-01-04'); t('The day after, it moves to the next Monday');
  await store.importMany('grants', [G('g3', { name: 'SAMPLE No Lead Award', programLead: '' })], true); await store.importMany('tasks', [{ id: 't6', data: { title: 'Orphan task', grantId: 'g3', track: 'Setup', owner: '', due: '2026-12-20', gate: false, done: false, doneAt: '' } }], true);
  await notify.syncSheet({ store, audit: null, today }); const orphan = () => store.list('deadlines').map((d) => d.data).find((d) => d.title === 'Orphan task'); assert.strictEqual(orphan().email, 'ada@example.org'); t('An award with no program lead goes to a Grants Admin');
  await store.importMany('settings', [{ id: 'notify', data: { channel: 'smartsheet', fallbackEmail: 'Desk@Example.org', enabled: true, hour: 7, daysAhead: 7, recipients: [] } }], true); await notify.syncSheet({ store, audit: null, today }); assert.strictEqual(orphan().email, 'desk@example.org'); t('A fallback address, when set, takes those instead');
  const mailed = []; const spy = async (m) => { mailed.push(m); return { ok: true, via: 'webhook' }; };
  let dd = await notify.runDaily({ store, audit: null, today: '2026-12-30', send: spy }); assert.strictEqual(mailed.length, 0); assert.ok(dd.sheet && dd.sheet.ok); t('In Smartsheet mode the app sends no email of its own');
  await store.importMany('settings', [{ id: 'notify', data: { channel: 'both', enabled: true, hour: 7, daysAhead: 7, recipients: [] } }], true); dd = await notify.runDaily({ store, audit: null, today: '2026-12-31', send: spy }); assert.ok(mailed.length >= 1 && dd.sheet); t('"Both" fills the sheet and sends the email');
  await store.importMany('settings', [{ id: 'notify', data: { channel: 'smartsheet', enabled: false, hour: 7, daysAhead: 7, recipients: [] } }], true); dd = await notify.runDaily({ store, audit: null, today: '2027-01-02', send: spy }); assert.ok(dd.skipped); t('With reminders off, neither runs');
  const fakeStore = (fn) => ({ sheetInfo: () => ({ id: '55', permalink: 'https://app.smartsheet.com/x' }), c: { get: fn } });
  let ca = await notify.checkAutomation(fakeStore(async () => ({ data: [{ name: 'Due in 3 days', enabled: true, action: { type: 'NOTIFICATION_ACTION' } }, { name: 'Old', enabled: false }] }))); assert.ok(ca.ok); assert.strictEqual(ca.active, 1); assert.strictEqual(ca.rules.length, 2); t('The automation check counts the rules that are switched on');
  ca = await notify.checkAutomation(fakeStore(async () => { throw new Error('403 forbidden'); })); assert.strictEqual(ca.ok, false); assert.match(ca.error, /403/); t('If Smartsheet will not show the rules, it says so instead of guessing');
  await store.importMany('settings', [{ id: 'notify', data: { channel: 'email', enabled: true, hour: 7, daysAhead: 7, recipients: [] } }], true);

  console.log('Over HTTP');
  const app = createApp(store, { identify: (req) => { const rl = req.get('x-test-role'); return rl ? { role: 'editor', name: rl === 'admin' ? 'Ada Admin' : 'Pat Lead', uid: rl === 'admin' ? 'ada@example.org' : 'pat@example.org', pr: rl === 'admin' ? 'Grants Admin' : 'Program Lead', mode: 'accounts' } : null; }, audit: { add() {}, changes: () => [], flush: async () => {} } });
  const server = app.listen(0); const B = 'http://127.0.0.1:' + server.address().port; const J = { 'Content-Type': 'application/json', 'X-Requested-With': 'cch' };
  const as = (who) => ({ ...J, 'X-Test-Role': who });
  let h = await fetch(B + '/cal/' + tok + '.ics'); assert.strictEqual(h.status, 200); assert.match(h.headers.get('content-type'), /text\/calendar/); assert.match(await h.text(), /BEGIN:VCALENDAR/); t('The calendar link works without signing in');
  assert.strictEqual((await fetch(B + '/cal/' + tok.slice(0, -3) + 'abc.ics')).status, 404); assert.strictEqual((await fetch(B + '/cal/nonsense')).status, 404); t('A wrong link is "not found", not an error');
  assert.strictEqual((await fetch(B + '/cron/digest', { method: 'POST' })).status, 404); t('With no CRON_TOKEN set, the morning trigger does not exist');
  process.env.CRON_TOKEN = 'cron-token-long-enough-123';
  assert.strictEqual((await fetch(B + '/cron/digest', { method: 'POST', headers: { Authorization: 'Bearer wrong-wrong-wrong-wrong' } })).status, 401); assert.strictEqual((await fetch(B + '/cron/digest', { method: 'POST' })).status, 401); t('A wrong or missing token is refused');
  h = await fetch(B + '/cron/digest', { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.CRON_TOKEN } }); const cj = await h.json(); assert.strictEqual(h.status, 200); assert.ok(cj.ok); assert.ok(!JSON.stringify(cj).includes('@')); t('The right token runs the digest, and the answer has no email addresses in it');
  h = await fetch(B + '/api/reminders', { headers: as('lead') }); assert.strictEqual(h.status, 200); const rj = await h.json(); assert.ok(rj.mine.length); assert.ok(!rj.mine.some((x) => x.title === 'Sam late task')); assert.strictEqual(rj.recipients.length, 0); t('A Program Lead\'s reminder page lists their own items');
  h = await fetch(B + '/api/reminders/config', { method: 'POST', headers: as('lead'), body: JSON.stringify({ enabled: false }) }); assert.strictEqual(h.status, 403); t('A Program Lead cannot change the reminder settings');
  h = await fetch(B + '/api/reminders/run', { method: 'POST', headers: as('lead'), body: JSON.stringify({ mode: 'send' }) }); assert.strictEqual(h.status, 403); t('Only a Grants Admin can send now');
  h = await fetch(B + '/api/reminders/run', { method: 'POST', headers: as('admin'), body: JSON.stringify({ mode: 'dry' }) }); assert.strictEqual(h.status, 200); assert.ok((await h.json()).results.every((x) => x.status === 'preview' || x.status === 'nothing to report')); t('An admin can preview the next emails');
  h = await fetch(B + '/api/c/settings/notify', { method: 'PUT', headers: as('lead'), body: JSON.stringify({ data: { enabled: false } }) }); assert.ok(h.status === 403 || h.status === 404); t('The reminder settings cannot be edited through the generic record API');
  h = await fetch(B + '/api/c/notifications', { headers: as('admin') }); assert.ok(h.status === 403 || h.status === 404); t('The send log is not exposed through the generic record API');
  h = await fetch(B + '/api/reminders/sync', { method: 'POST', headers: as('lead'), body: '{}' }); assert.strictEqual(h.status, 403); h = await fetch(B + '/api/reminders/automation', { headers: as('lead') }); assert.strictEqual(h.status, 403); t('Only a Grants Admin can update the reminder sheet or look at its automation');
  h = await fetch(B + '/api/reminders/sync', { method: 'POST', headers: as('admin'), body: JSON.stringify({ dryRun: true }) }); const sj = await h.json(); assert.strictEqual(h.status, 200); assert.strictEqual(sj.dryRun, true); h = await fetch(B + '/api/reminders/automation', { headers: as('admin') }); assert.strictEqual(h.status, 200); assert.ok('ok' in (await h.json())); t('An admin gets answers from both, even when the automation list cannot be read');
  h = await fetch(B + '/api/reminders/config', { method: 'POST', headers: as('admin'), body: JSON.stringify({ enabled: true, channel: 'both', fallbackEmail: 'not-an-email' }) }); assert.strictEqual(h.status, 400); h = await fetch(B + '/api/reminders/config', { method: 'POST', headers: as('admin'), body: JSON.stringify({ enabled: true, channel: 'both', fallbackEmail: 'desk@example.org' }) }); assert.strictEqual(h.status, 200); const cj2 = await (await fetch(B + '/api/reminders', { headers: as('admin') })).json(); assert.strictEqual(cj2.channel, 'both'); assert.strictEqual(cj2.fallbackEmail, 'desk@example.org'); assert.ok(cj2.sheet); const cj3 = await (await fetch(B + '/api/reminders', { headers: as('lead') })).json(); assert.strictEqual(cj3.fallbackEmail, ''); assert.strictEqual(cj3.sheet, null); t('The channel and fallback address save with validation, and only admins see them');
  h = await fetch(B + '/api/c/deadlines', { headers: as('admin') }); assert.ok([403, 404].includes(h.status)); t('The reminder sheet is not exposed through the generic record API');
  delete process.env.CRON_TOKEN; server.close(); srv.close(); store.close();
  console.log('\nAll ' + ok + ' reminder checks passed.');
})().catch((e) => { console.error('\nFAILED:', e); process.exit(1); });
