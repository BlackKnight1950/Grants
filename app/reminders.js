/* Start Here > Reminders, and Start Here > Help & Feedback.
 *
 * Reminders: the morning email, the calendar link and what would reach you. Talks to /api/reminders/* (lib/notify.js).
 * Help & Feedback: a five-minute start, who supports the app, a feedback box that goes to the Grants Admin, and an honest
 * list of what the app does not do.
 */
(function () {
  'use strict';
  let A = null; let ME = null;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (s == null ? '' : String(s)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = (m, u, b) => window.CCHApi(m, u, b);
  const pill = (c, t) => '<span class="pill ' + c + '">' + esc(t) + '</span>';
  const fd = (d) => (d && A && A.fd ? A.fd(d) : (d || ''));
  const R = { auto: null, dirty: false, d: null, log: [], link: null, dry: null, busy: '', msg: '', bad: false, recips: null };
  const H = { fb: [], support: {}, kind: 'Question', busy: false, msg: '' };
  const isAdmin = () => !!ME && ME.role === 'editor' && (ME.mode === 'open' || ME.pr === 'Grants Admin');
  const go = (tab, label) => '<a href="#" data-rgo="' + esc(tab) + '">' + esc(label) + '</a>';
  const toast = (m, bad) => { try { const t = document.getElementById('toast'); if (t) { t.textContent = m; t.className = 'toast show' + (bad ? ' bad' : ''); setTimeout(() => { t.className = 'toast'; }, 3500); return; } } catch (e) { /* fall through */ } };

  // ---------------------------------------------------------------- Reminders
  function load() { return api('GET', '/api/reminders').then((r) => { if (r.ok) { R.d = r.data; if (!R.recips) R.recips = (r.data.recipients || []).map((x) => Object.assign({}, x)); } }); }
  function loadLog() { if (!isAdmin()) return Promise.resolve(); return api('GET', '/api/reminders/log').then((r) => { if (r.ok) R.log = r.data.rows || []; }); }
  const SEVP = (s) => (s >= 3 ? pill('red', 'Late') : (s === 2 ? pill('yellow', 'Coming up') : pill('grey', 'Needs you')));
  function viaText(v) { return v === 'webhook' ? 'your mail webhook (for example Power Automate)' : (v === 'smtp' ? 'an SMTP mail service' : ''); }

  function renderReminders() {
    const el = $('remindersBody'); if (!el) return;
    if (!R.d) { el.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>'; return; }
    const d = R.d; const adm = isAdmin();
    let h = '<div class="stack">';
    h += '<div class="card"><h2 style="margin-bottom:6px;">What needs you</h2><p style="margin:0 0 8px;">What is late, or due in the next ' + d.daysAhead + ' days, for ' + (d.myEmail || adm ? 'your awards' + (adm ? ' (you are an administrator, so this is every award)' : '') : 'everyone, because sign-in is off') + '. The same list comes by email each morning when reminders are on.</p>'
      + (d.mine.length ? d.mine.map((x) => '<div style="display:flex; gap:10px; align-items:flex-start; padding:8px 0; border-top:1px solid var(--border);">' + SEVP(x.sev) + '<div style="flex:1;"><b>' + esc(x.title) + '</b><div class="small muted">' + esc(x.grant) + (x.due ? ' · ' + esc(fd(x.due)) : '') + '</div></div>' + (x.tab ? go(x.tab, 'Open') : '') + '</div>').join('') + (d.total > d.mine.length ? '<p class="small muted">…and ' + (d.total - d.mine.length) + ' more in What To Do Next.</p>' : '') : '<p class="empty">Nothing is late or coming up.</p>') + '</div>';

    // email
    h += '<div class="card"><h2 style="margin-bottom:6px;">Email reminders</h2><div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:8px;">' + (d.enabled ? pill('green', 'On') : pill('grey', 'Off')) + ' ' + (d.via ? pill('green', 'Sends through ' + (d.via === 'webhook' ? 'a webhook' : 'SMTP')) : pill('yellow', 'Email service not set up')) + '</div>'
      + '<p style="margin:0 0 8px;">One short email each morning, only when something is late or due soon. It names the award, the thing to do and the date. It never shows dollar amounts, salaries or staff names.</p>';
    if (d.myEmail) h += '<label class="check"><input type="checkbox" data-rpref ' + (d.myPref === 'off' ? '' : 'checked') + '> Send me the morning email (' + esc(d.myEmail) + ')</label>';
    else h += '<p class="small muted">Personal settings need a signed-in account. Ask a Grants Admin to add recipients below.</p>';
    if (!d.via && d.channel !== 'smartsheet') h += '<div class="banner warn" style="margin-top:10px;">' + (adm ? 'Reminder email cannot leave the app yet. Follow "How to turn email on" below, or use the calendar link, which needs no email service.' : 'Email is not turned on for this app yet. The calendar link below works now.') + '</div>';
    if (d.channel !== 'email') h += '<div class="banner ' + (d.enabled ? 'good' : 'warn') + '" style="margin-top:10px;">Reminder emails come from <b>Smartsheet</b> (an automation on the "Deadline Reminders" sheet), not from this app.' + (d.enabled ? '' : ' Reminders are off, so the sheet is not being filled.') + '</div>';
    h += '</div>';

    if (adm) {
      const rc = R.recips || [];
      h += '<div class="card"><h2 style="margin-bottom:6px;">Reminder settings (Grants Admin)</h2>'
        + '<div style="display:flex; gap:16px; flex-wrap:wrap; align-items:flex-end;"><label class="check"><input type="checkbox" id="rm-en" ' + (d.enabled ? 'checked' : '') + '> Send the morning emails</label>'
        + '<div class="field"><label>Send at (' + esc(d.tz) + ')</label><select id="rm-hr">' + [5, 6, 7, 8, 9, 10].map((x) => '<option value="' + x + '"' + (d.hour === x ? ' selected' : '') + '>' + (x > 12 ? x - 12 : x) + ':00 ' + (x >= 12 ? 'PM' : 'AM') + '</option>').join('') + '</select></div>'
        + '<div class="field"><label>Warn me about things due within</label><select id="rm-ahead">' + [3, 7, 14, 30].map((x) => '<option value="' + x + '"' + (d.daysAhead === x ? ' selected' : '') + '>' + x + ' days</option>').join('') + '</select></div></div>'
        + '<div style="display:flex; gap:16px; flex-wrap:wrap; margin-top:10px;"><div class="field"><label>How are reminders sent?</label><select id="rm-ch">' + [['smartsheet', 'Smartsheet automation (recommended)'], ['email', 'This app sends the email'], ['both', 'Both']].map((x) => '<option value="' + x[0] + '"' + (d.channel === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></div><div class="field"><label>Send awards with no program lead to</label><input id="rm-fb" type="email" value="' + esc(d.fallbackEmail || '') + '" placeholder="a Grants Admin\'s email"></div></div>'
        + '<p class="small muted" style="margin:10px 0 4px;">People with a sign-in account get their own awards automatically (matched on the program lead name on the award). Administrators get everything. Add anyone else here, for example a lead who does not have an account:</p>'
        + '<div id="rm-rows">' + (rc.length ? rc.map((r, i) => '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:6px;"><input data-rrow="name|' + i + '" value="' + esc(r.name) + '" placeholder="Name as on the award" style="flex:1; min-width:160px;"><input data-rrow="email|' + i + '" value="' + esc(r.email) + '" placeholder="email@cookcountyhealth.org" style="flex:1.4; min-width:200px;"><select data-rrow="scope|' + i + '"><option value="mine"' + (r.scope !== 'all' ? ' selected' : '') + '>Their awards only</option><option value="all"' + (r.scope === 'all' ? ' selected' : '') + '>Everything</option></select><button class="ghost" type="button" data-ract="del|' + i + '">Remove</button></div>').join('') : '<p class="small muted">No extra recipients.</p>') + '</div>'
        + '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;"><button class="ghost" type="button" data-ract="add">Add a person</button><button class="primary" type="button" data-ract="save">Save settings</button></div>'
        + (d.accountRecipients.length ? '<p class="small muted" style="margin-top:10px;">From accounts: ' + d.accountRecipients.map((r) => esc(r.name) + (r.scope === 'all' ? ' (all)' : '')).join(', ') + '.</p>' : '')
        + '<hr style="border:0; border-top:1px solid var(--border); margin:14px 0;">'
        + '<div style="display:flex; gap:8px; flex-wrap:wrap;"><button class="ghost" type="button" data-ract="dry" ' + (R.busy ? 'disabled' : '') + '>Preview today\'s emails</button><button class="ghost" type="button" data-ract="test" ' + (R.busy ? 'disabled' : '') + '>Send myself a test</button><button class="ghost" type="button" data-ract="send" ' + (R.busy ? 'disabled' : '') + '>Send today\'s emails now</button></div>'
        + (R.msg ? '<div class="banner ' + (R.bad ? 'bad' : 'good') + '" style="margin-top:10px;">' + esc(R.msg) + '</div>' : '')
        + (R.dry ? '<div style="margin-top:10px;">' + (R.dry.length ? R.dry.map((x) => '<details style="margin-top:6px;"><summary><b>' + esc(x.to) + '</b> <span class="small muted">' + esc(x.status === 'preview' ? x.subject : x.status) + '</span></summary>' + (x.text ? '<pre style="white-space:pre-wrap; font-size:13px; background:var(--panel-2); padding:10px; border-radius:8px;">' + esc(x.text) + '</pre>' : '') + '</details>').join('') : '<p class="small muted">Nobody would receive an email right now.</p>') + '</div>' : '')
        + '<details style="margin-top:14px;"><summary style="cursor:pointer;"><b>How to turn email on</b></summary><div class="small" style="margin-top:8px; line-height:1.55;">'
        + '<p><b>Easiest inside a Microsoft 365 tenant:</b> make a Power Automate flow that starts with "When an HTTP request is received" and then "Send an email (V2)", mapping <code>to</code>, <code>subject</code> and <code>html</code> from the request. Copy the flow\'s URL into the host setting <code>MAIL_WEBHOOK_URL</code>. IT approves the mailbox once.</p>'
        + '<p><b>Or any SMTP service</b> (SendGrid, Postmark, Amazon SES, an approved relay): set <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code> and <code>MAIL_FROM</code>.</p>'
        + '<p><b>So the morning email goes out even if the host is asleep:</b> set <code>CRON_TOKEN</code> on the host (a long random value) and add the same value as a GitHub secret named <code>CRON_TOKEN</code>, plus <code>APP_URL</code> as a GitHub variable. The workflow <code>.github/workflows/daily-reminders.yml</code> then calls the app each morning.</p>'
        + '<p>Then press "Send myself a test". The full steps are in the README.</p></div></details></div>';
    }

    if (adm && d.channel !== 'email') {
      const au = R.auto; const sh = d.sheet;
      h += '<div class="card"><h2 style="margin-bottom:6px;">Smartsheet automation</h2><p style="margin:0 0 8px;">The app keeps one sheet current, <b>Deadline Reminders</b>: a row for each late or coming-up item, with the program lead\'s email. A Smartsheet automation on that sheet sends the emails, so no mail server is needed and nothing is sent from this app. Rows show award names, tasks and dates, never amounts.</p>'
        + '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' + (sh ? pill('green', sh.rows + ' row' + (sh.rows === 1 ? '' : 's') + ' in the sheet') : pill('grey', 'Sheet not created yet')) + (sh && sh.permalink ? '<a href="' + esc(sh.permalink) + '" target="_blank" rel="noopener">Open the sheet in Smartsheet</a>' : '') + '</div>'
        + '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;"><button class="primary" type="button" data-ract="sync" ' + (R.busy ? 'disabled' : '') + '>Update the sheet now</button><button class="ghost" type="button" data-ract="auto" ' + (R.busy ? 'disabled' : '') + '>Check that the automation exists</button></div>'
        + (au ? (au.ok ? '<div class="banner ' + (au.active ? 'good' : 'warn') + '" style="margin-top:10px;">' + (au.active ? au.active + ' automation rule' + (au.active === 1 ? ' is' : 's are') + ' switched on for the sheet: ' + au.rules.map((x) => esc(x.name) + (x.enabled ? '' : ' (off)')).join('; ') + '.' : 'No automation rule is switched on for the sheet yet. Follow the steps below.') + '</div>' : '<div class="banner warn" style="margin-top:10px;">Could not look at the automation rules: ' + esc(au.error) + '. Check in Smartsheet instead.</div>') : '')
        + '<details style="margin-top:12px;"><summary style="cursor:pointer;"><b>Set up the automation (once, in Smartsheet)</b></summary><div class="small" style="margin-top:8px; line-height:1.55;">'
        + '<p>Smartsheet\'s API cannot create automation rules, so someone with Admin or Owner access to the sheet does this once. Open the <b>Deadline Reminders</b> sheet, then <b>Automation &gt; Create a workflow</b>, and make these:</p>'
        + '<ol><li><b>3 days before</b> <i>Due</i>: Trigger "When a date is reached", 3 days before the date in <i>Due</i>. Condition: <i>Status</i> is "Due soon". Action: Send a reminder to the contacts in <i>Send to</i>. Include the <i>Item</i>, <i>Award</i>, <i>Due</i> and <i>Open in the app</i> columns.</li>'
        + '<li><b>On the due date</b>: same, 0 days before.</li>'
        + '<li><b>Weekly while late</b>: Trigger "When a date is reached" on <i>Nudge on</i> (0 days). Condition: <i>Status</i> is "Late". Action: send a reminder to <i>Send to</i>. The app moves <i>Nudge on</i> to the next Monday after each one, so a late item reminds every Monday until it is done, and then its row disappears.</li></ol>'
        + '<p>Keep the sheet\'s time zone and the owner\'s notification settings in mind: Smartsheet sends these, not this app. Press "Check that the automation exists" when you are done. If the program lead has no account here, the row goes to the address in "Send awards with no program lead to".</p></div></details></div>';
    }

    // calendar
    h += '<div class="card"><h2 style="margin-bottom:6px;">Put deadlines on your calendar</h2><p style="margin:0 0 8px;">A calendar link adds every deadline for your awards to Outlook or Google Calendar, with a reminder 9 AM the day before. It needs no email service and updates itself every few hours.</p>'
      + (R.link ? (R.link.enabled ? '<div class="field"><label>Your private link (' + esc(R.link.scope) + ')</label><input id="rm-link" readonly value="' + esc(R.link.url) + '"></div><div style="display:flex; gap:8px; margin-top:8px;"><button class="ghost" type="button" data-ract="copy">Copy link</button></div>'
        + '<p class="small muted" style="margin-top:8px;">Outlook: Calendar &gt; Add calendar &gt; Subscribe from web, paste the link. Google Calendar: Other calendars &gt; From URL. <b>Anyone who has this link can see deadline titles and award names</b>, so do not post it. A Grants Admin can cancel every link by changing <code>CAL_SECRET</code>.</p>' : '<div class="banner warn">' + esc(R.link.why || 'The calendar link is not available.') + '</div>')
        : '<button class="primary" type="button" data-ract="link">Get my calendar link</button>') + '</div>';

    if (adm) {
      h += '<div class="card"><h2 style="margin-bottom:6px;">Recent emails</h2>' + (R.log.length ? '<div class="scroll"><table><tr><th>When</th><th>To</th><th>Subject</th><th>Status</th></tr>' + R.log.slice(0, 40).map((x) => '<tr><td>' + esc(String(x.at || '').slice(0, 16).replace('T', ' ')) + '</td><td>' + esc(x.to) + '</td><td>' + esc(x.subject) + '</td><td>' + (x.status === 'Sent' ? pill('green', 'Sent') : pill(/^Not sent/.test(x.status) ? 'grey' : 'red', x.status)) + (x.error ? '<div class="small muted">' + esc(x.error) + '</div>' : '') + '</td></tr>').join('') + '</table></div>' : '<p class="empty">No emails have been sent or tried yet.</p>') + '</div>';
    }
    h += '</div>';
    el.innerHTML = h;
  }

  function saveConfig() {
    const rows = (R.recips || []).filter((r) => r.email);
    return api('POST', '/api/reminders/config', { channel: ($('rm-ch') || {}).value || 'smartsheet', fallbackEmail: (($('rm-fb') || {}).value || '').trim(), enabled: !!($('rm-en') || {}).checked, hour: parseInt(($('rm-hr') || {}).value, 10), daysAhead: parseInt(($('rm-ahead') || {}).value, 10), recipients: rows }).then((r) => {
      if (!r.ok) throw new Error((r.data && r.data.error) || 'Could not save.'); toast('Reminder settings saved.'); R.recips = null; return load().then(renderReminders);
    });
  }
  function act(a, arg) {
    if (a === 'add') { R.recips = (R.recips || []).concat([{ name: '', email: '', scope: 'mine' }]); renderReminders(); return; }
    if (a === 'del') { R.recips.splice(+arg, 1); renderReminders(); return; }
    if (a === 'save') { R.dirty = false; saveConfig().catch((e) => { R.msg = e.message; R.bad = true; renderReminders(); }); return; }
    if (a === 'link') { api('GET', '/api/reminders/calendar-link').then((r) => { R.link = r.ok ? r.data : { enabled: false, why: (r.data && r.data.error) || 'Not available.' }; renderReminders(); }); return; }
    if (a === 'copy') { const i = $('rm-link'); if (!i) return; i.select(); try { navigator.clipboard.writeText(i.value).then(() => toast('Link copied.')); } catch (e) { document.execCommand('copy'); toast('Link copied.'); } return; }
    if (a === 'sync') { R.busy = 'sync'; renderReminders(); api('POST', '/api/reminders/sync', {}).then((r) => { R.busy = ''; R.bad = !r.ok; R.msg = r.ok ? 'Sheet updated: ' + r.data.added + ' added, ' + r.data.updated + ' changed, ' + r.data.removed + ' removed (' + r.data.total + ' rows).' + (r.data.noContact ? ' ' + r.data.noContact + ' row' + (r.data.noContact === 1 ? ' has' : 's have') + ' no email address; add a fallback address above.' : '') : ((r.data && r.data.error) || 'Could not update the sheet.'); return load().then(renderReminders); }).catch(() => { R.busy = ''; R.msg = 'Network problem.'; R.bad = true; renderReminders(); }); return; }
    if (a === 'auto') { R.busy = 'auto'; renderReminders(); api('GET', '/api/reminders/automation').then((r) => { R.busy = ''; R.auto = r.ok ? r.data : { ok: false, error: (r.data && r.data.error) || 'Not available.' }; renderReminders(); }); return; }
    if (a === 'dry' || a === 'send' || a === 'test') {
      if (a === 'send' && !window.confirm('Send today\'s reminder emails to everyone who has something late or due now?')) return;
      let to = ''; if (a === 'test' && !(R.d && R.d.myEmail)) { to = window.prompt('Send the test to which email address?', ''); if (!to) return; }
      R.busy = a; R.msg = ''; R.dry = null; renderReminders();
      api('POST', '/api/reminders/run', { mode: a === 'dry' ? 'dry' : a, to }).then((r) => {
        R.busy = ''; R.bad = !r.ok || (a === 'test' && r.data && r.data.ok === false);
        if (!r.ok) R.msg = (r.data && r.data.error) || 'That did not work.';
        else if (a === 'dry') R.dry = r.data.results || [];
        else if (a === 'test') R.msg = r.data.ok ? 'Test sent through ' + (r.data.via === 'webhook' ? 'the mail webhook' : 'SMTP') + '. Check the inbox.' : 'The test did not send: ' + (r.data.error || 'unknown reason');
        else { const sent = (r.data.results || []).filter((x) => x.status === 'sent').length; R.msg = sent + ' email' + (sent === 1 ? '' : 's') + ' sent. ' + (r.data.results || []).filter((x) => x.status !== 'sent').map((x) => x.to + ': ' + x.status).slice(0, 4).join('; '); R.bad = false; }
        loadLog().then(renderReminders);
      }).catch(() => { R.busy = ''; R.msg = 'Network problem.'; R.bad = true; renderReminders(); });
    }
  }

  // ---------------------------------------------------------------- Help & Feedback
  const STEPS = [
    ['Open What To Do Next', 'Start Here > What To Do Next lists everything late or due soon across your awards, most urgent first. Start there every morning.', 'guide'],
    ['Check each award\'s rules', 'Compliance shows what federal, State and County money each require. Mark an item done when you have done it. Open Award Profile if the app asks a question.', 'compliance'],
    ['Fill and send the County forms', 'Forms prefills the County\'s own templates from your award. Download, check, sign, send.', 'forms'],
    ['Bring in the numbers', 'Finance & Time Import reads the exports from Finance so you do not retype them, and tells you if spending and the budget disagree.', 'finimport'],
    ['Know who to ask', 'Who To Ask lists the office for each question: DBMS, Legal, HR, Procurement, the funder.', 'whoask']
  ];
  const LIMITS = [
    'It is not connected to Oracle or any County finance system. Numbers come in by file or by typing, so they are only as current as the file.',
    'It cannot read your award agreement. The rules are written from public sources (2 CFR 200, Illinois GATA, County policy). Your agreement controls, and a program officer\'s answer outranks this app.',
    'It is a planning aid, not legal advice, and has not been approved by DBMS, the County or CCH IT unless someone has recorded that in the app.',
    'It does not file anything with the funder or any State or federal portal. It prepares and reminds.',
    'Email reminders work only once someone turns on an email service. Until then, use What To Do Next and the calendar link.'
  ];
  function loadHelp() {
    try { A.db.collection('feedback').onSnapshot((s) => { H.fb = s.docs.map((d) => Object.assign({ id: d.id }, d.data())).sort((a, b) => String(b.at).localeCompare(String(a.at))); renderHelp(); }, () => {}); } catch (e) { /* ignore */ }
    try { A.db.collection('settings').onSnapshot((s) => { const d = s.docs.find((x) => x.id === 'support'); H.support = d ? d.data() : {}; renderHelp(); }, () => {}); } catch (e) { /* ignore */ }
  }
  function renderHelp() {
    const el = $('helpBody'); if (!el) return; const ae = document.activeElement; if (ae && el.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && el.__last) return;
    const adm = isAdmin(); const s = H.support || {}; const dis = adm && A && A.canWrite ? '' : 'disabled';
    const mineName = ME ? ME.name : ''; const list = adm ? H.fb : H.fb.filter((f) => f.by === mineName);
    let h = '<div class="stack">';
    h += '<div class="card"><h2 style="margin-bottom:6px;">Your first five minutes</h2><ol style="margin:0; padding-left:20px; line-height:1.6;">' + STEPS.map((x) => '<li><b>' + esc(x[0]) + '.</b> ' + esc(x[1]) + ' ' + go(x[2], 'Go') + '</li>').join('') + '</ol></div>';
    h += '<div class="card"><h2 style="margin-bottom:6px;">Who supports this app</h2><p class="small muted" style="margin:0 0 8px;">When something breaks or looks wrong, contact these people. ' + (adm ? 'Fill this in so no one has to guess.' : '') + '</p>'
      + '<div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:10px;">'
      + [['owner', 'App owner (name)'], ['ownerContact', 'Owner email or phone'], ['backup', 'Backup person (name)'], ['backupContact', 'Backup email or phone'], ['hours', 'When to reach them'], ['itContact', 'CCH IT help desk']].map((f) => '<div class="field"><label>' + esc(f[1]) + '</label><input data-hsup="' + f[0] + '" value="' + esc(s[f[0]] || '') + '" ' + dis + '></div>').join('') + '</div>'
      + (!s.owner && !adm ? '<p class="small muted" style="margin-top:8px;">No support contact has been entered yet. Use the feedback box below and a Grants Admin will see it.</p>' : '') + '</div>';
    h += '<div class="card"><h2 style="margin-bottom:6px;">Send feedback</h2><p class="small muted" style="margin:0 0 8px;">Something confusing, wrong or missing? This goes to the Grants Admin. Please do not put personal or health information in it.</p>'
      + '<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end;"><div class="field"><label>Kind</label><select id="hf-kind">' + ['Question', 'Problem', 'Idea', 'Praise'].map((k) => '<option' + (H.kind === k ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></div></div>'
      + '<div class="field" style="margin-top:8px;"><label>What happened, or what would help?</label><textarea id="hf-msg" rows="3" maxlength="1500" style="width:100%;"></textarea></div>'
      + '<div style="margin-top:8px;"><button class="primary" type="button" data-hact="send" ' + (A && A.canWrite ? '' : 'disabled') + '>Send</button> ' + (H.msg ? '<span class="small ' + (/^Sent/.test(H.msg) ? 'muted' : 'flag-bad') + '">' + esc(H.msg) + '</span>' : '') + '</div></div>';
    if (list.length) h += '<div class="card"><h2 style="margin-bottom:6px;">' + (adm ? 'Feedback received' : 'Your feedback') + '</h2>' + list.slice(0, 40).map((f) => '<div style="padding:10px 0; border-top:1px solid var(--border);"><div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' + pill(f.status === 'Done' ? 'green' : (f.status === 'Seen' ? 'yellow' : 'grey'), f.status || 'New') + '<b>' + esc(f.kind) + '</b><span class="small muted">' + esc(f.by) + ' · ' + esc(String(f.at || '').slice(0, 10)) + '</span></div><div style="margin-top:4px;">' + esc(f.message) + '</div>'
      + (adm ? '<div style="display:flex; gap:8px; margin-top:6px; flex-wrap:wrap;"><select data-hfs="' + esc(f.id) + '">' + ['New', 'Seen', 'Done'].map((x) => '<option' + ((f.status || 'New') === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select><input data-hfr="' + esc(f.id) + '" value="' + esc(f.reply || '') + '" placeholder="Reply" style="flex:1; min-width:200px;"></div>' : (f.reply ? '<div class="small" style="margin-top:4px;"><b>Reply:</b> ' + esc(f.reply) + '</div>' : '')) + '</div>').join('') + '</div>';
    h += '<div class="card"><h2 style="margin-bottom:6px;">What this app does not do</h2><ul style="margin:0; padding-left:20px; line-height:1.6;">' + LIMITS.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div></div>';
    el.__last = h; el.innerHTML = h;
  }

  // ---------------------------------------------------------------- events
  document.addEventListener('click', (e) => {
    if (!A) return; const t = e.target;
    if (t.id === 'rm-link') { t.select(); return; }
    const g = t.closest && t.closest('[data-rgo]'); if (g) { e.preventDefault(); A.setTab(g.dataset.rgo); return; }
    const b = t.closest && t.closest('[data-ract]'); if (b && b.closest('#remindersBody')) { const [a, arg] = b.dataset.ract.split('|'); act(a, arg); return; }
    const h = t.closest && t.closest('[data-hact]'); if (h && h.closest('#helpBody')) {
      const m = ($('hf-msg') || {}).value || ''; if (m.trim().length < 5) { H.msg = 'Write a sentence or two first.'; renderHelp(); return; }
      H.kind = ($('hf-kind') || {}).value || 'Question';
      A.db.collection('feedback').add({ message: m.trim().slice(0, 1500), kind: H.kind, page: (location.hash || '').slice(1), by: ME ? ME.name : '', at: new Date().toISOString(), status: 'New', reply: '' }).then(() => { H.msg = 'Sent. Thank you.'; const x = $('hf-msg'); if (x) x.value = ''; renderHelp(); }).catch((x) => { H.msg = x.message || 'Could not send.'; renderHelp(); });
    }
  });
  document.addEventListener('change', (e) => {
    if (!A) return; const t = e.target; if (!t.closest) return;
    if (t.matches('[data-rpref]') && t.closest('#remindersBody')) { api('POST', '/api/reminders/prefs', { notify: t.checked ? 'daily' : 'off' }).then((r) => { toast(r.ok ? (t.checked ? 'You will get the morning email.' : 'You will not get the morning email.') : ((r.data && r.data.error) || 'Could not save.'), !r.ok); load().then(renderReminders); }); return; }
    if (/^rm-/.test(t.id || '')) R.dirty = true;
    if (t.dataset && t.dataset.rrow && t.closest('#remindersBody')) { R.dirty = true; const [k, i] = t.dataset.rrow.split('|'); if (R.recips && R.recips[+i]) R.recips[+i][k] = t.value.trim(); return; }
    if (t.dataset && t.dataset.hsup && t.closest('#helpBody')) { const cur = Object.assign({}, H.support || {}, { [t.dataset.hsup]: t.value.trim() }); H.support = cur; A.db.collection('settings').doc('support').set(cur).catch((x) => toast(x.message, true)); return; }
    if (t.dataset && t.dataset.hfs) { A.db.collection('feedback').doc(t.dataset.hfs).update({ status: t.value }).catch((x) => toast(x.message, true)); return; }
    if (t.dataset && t.dataset.hfr) { A.db.collection('feedback').doc(t.dataset.hfr).update({ reply: t.value.trim().slice(0, 500) }).catch((x) => toast(x.message, true)); }
  });
  document.addEventListener('input', (e) => { const t = e.target; if (t && t.dataset && t.dataset.rrow && R.recips) { const [k, i] = t.dataset.rrow.split('|'); if (R.recips[+i]) R.recips[+i][k] = t.value.trim(); } });

  function activePanel() { const p = document.querySelector('.panel.active'); return p ? p.id.replace('panel-', '') : ''; }
  function tick() { const p = activePanel(); if (p === 'reminders') load().then(() => { if (!R.dirty && (!document.activeElement || !/INPUT|SELECT/.test(document.activeElement.tagName))) renderReminders(); }); if (p === 'help') renderHelp(); }
  function start() {
    api('GET', '/api/me').then((r) => { ME = r.data; return Promise.all([load(), loadLog()]); }).then(() => { renderReminders(); renderHelp(); });
    loadHelp();
    window.addEventListener('hashchange', () => setTimeout(tick, 0));
    document.getElementById('tabNav').addEventListener('click', () => setTimeout(tick, 0));
    document.getElementById('phaseNav').addEventListener('click', () => setTimeout(tick, 0));
    setInterval(() => { if (!document.hidden) tick(); }, 60000);
  }
  let tries = 0; const wait = setInterval(() => { if (window.CCHApp && window.CCHApp.db && window.CCHApi) { clearInterval(wait); A = window.CCHApp; start(); } else if (++tries > 300) clearInterval(wait); }, 120);
})();
