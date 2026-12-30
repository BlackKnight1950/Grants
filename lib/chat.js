'use strict';
/**
 * The help assistant: a question box in the corner of every screen.
 *
 *   - The key lives only on the host (CHAT_API_KEY, or ANTHROPIC_API_KEY). It is never sent to the browser.
 *   - Providers: Anthropic (default), an OpenAI-style service (CHAT_PROVIDER=openai), or a Cody AI bot (CHAT_PROVIDER=cody
 *     with CHAT_BOT_ID). With Cody, the bot's own instructions and knowledge base answer; see docs/CODY-BOT-SETUP.md.
 *   - The assistant has no tools. It cannot read or change records. It is told what the app is and how to answer.
 *   - Questions are sent to the AI provider the key belongs to. What is typed leaves the County's systems.
 *     By default nothing about any award is sent. An administrator can allow a short summary of the award that is
 *     selected (name, dates, what is late); never amounts, never staff names.
 *   - The audit log records that a question was asked, not what it said.
 */
const kb = require('./chatkb');

const MAX_TURNS = 12; const MAX_CHARS = 2000;
const clean = (s) => String(s == null ? '' : s).replace(/\u0000/g, '').trim();

function settings(store) { const d = store.list('settings').find((x) => x.id === 'chat'); return d ? d.data : {}; }

function env(e) {
  const x = e || process.env;
  const key = clean(x.CHAT_API_KEY || x.ANTHROPIC_API_KEY || '');
  const provider = /^openai$/i.test(x.CHAT_PROVIDER || '') ? 'openai' : /^cody$/i.test(x.CHAT_PROVIDER || '') ? 'cody' : 'anthropic';
  const base = clean(x.CHAT_API_BASE || '').replace(/\/+$/, '') || (provider === 'openai' ? 'https://api.openai.com/v1' : provider === 'cody' ? 'https://getcody.ai/api/v1' : 'https://api.anthropic.com');
  const model = provider === 'cody' ? 'your Cody bot' : (clean(x.CHAT_MODEL || '') || (provider === 'openai' ? 'gpt-4o-mini' : 'claude-sonnet-5-5'));
  const botId = clean(x.CHAT_BOT_ID || x.CODY_BOT_ID || '');
  return { key, provider, base, model, botId, daily: Math.max(5, Math.min(500, parseInt(x.CHAT_DAILY_LIMIT, 10) || 50)) };
}

/** { configured, enabled, shareAward } for the page, plus provider details for administrators. */
function status(store, e) {
  const c = env(e); const s = settings(store);
  const configured = !!c.key && (c.provider !== 'cody' || !!c.botId);
  return { configured, enabled: configured && s.enabled !== false, shareAward: s.shareAward === true && c.provider !== 'cody', provider: c.provider, model: c.model, botMissing: c.provider === 'cody' && !!c.key && !c.botId };
}

/** Removes things that must never be sent on: SSN-shaped numbers, long digit runs (cards, accounts), dates of birth. */
function redact(text) {
  return String(text)
    .replace(/\b\d{3}[- ]\d{2}[- ]\d{4}\b/g, '[removed]')
    .replace(/\b(?:\d[ -]?){12,19}\b/g, '[removed]')
    .replace(/\b(?:dob|date of birth|born)\b[^.\n]{0,25}\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}/gi, '[removed]');
}

function validate(body) {
  const raw = Array.isArray(body && body.messages) ? body.messages : null;
  if (!raw || !raw.length) return { error: 'Type a question first.' };
  const msgs = raw.slice(-MAX_TURNS).map((m) => ({ role: m && m.role === 'assistant' ? 'assistant' : 'user', content: redact(clean(m && m.content)).slice(0, MAX_CHARS) })).filter((m) => m.content);
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  const merged = []; for (const m of msgs) { const l = merged[merged.length - 1]; if (l && l.role === m.role) l.content += '\n' + m.content; else merged.push(m); }
  if (!merged.length || merged[merged.length - 1].role !== 'user') return { error: 'Type a question first.' };
  return { messages: merged };
}

const TAB_NAMES = { guide: 'What To Do Next', allawards: 'All Awards', compliance: 'Compliance', forms: 'Forms', whoask: 'Who To Ask', reminders: 'Reminders', help: 'Help & Feedback', portfolio: 'Portfolio', budget: 'Budget', spend: 'Spend Plan', cash: 'Invoices & Drawdowns', effort: 'Time & Effort', finimport: 'Finance & Time Import', reports: 'Reports & Performance', subs: 'Subrecipients', amend: 'Amendments', closeout: 'Closeout', risks: 'Risks & Issues', intake: 'New Award', detail: 'Tracks & Tasks', audit: 'Audit & Security' };

/** A short, amount-free summary of one award, built on the server from the store (never from what the browser sends). */
function awardContext(store, notify, grantId, today) {
  const g = store.get('grants', grantId); if (!g) return '';
  const items = notify.collect(store, today, { daysAhead: 30 }).filter((x) => x.grantId === grantId);
  const late = items.filter((x) => x.sev >= 3); const soon = items.filter((x) => x.sev === 2);
  const line = (x) => '  - ' + String(x.title).slice(0, 120) + (x.due ? ' (' + x.due + ')' : '');
  return ['THIS AWARD (the one selected on screen; no dollar amounts are shared)',
    'Name: ' + String(g.name || '').slice(0, 120), 'Funder: ' + String(g.funder || '').slice(0, 80), g.programType ? 'Program type: ' + String(g.programType).slice(0, 60) : '',
    'Start: ' + (g.startDate || 'not entered') + '  End: ' + (g.endDate || 'not entered'), 'Today: ' + today,
    'Late items: ' + late.length, ...late.slice(0, 6).map(line), 'Due within 30 days: ' + soon.length, ...soon.slice(0, 6).map(line)].filter(Boolean).join('\n');
}

function systemPrompt(extra) {
  return 'You are the help assistant inside the Grants Command Center at Cook County Health. ' + kb.APP + kb.RULES_OF_ANSWERING + (extra ? '\n' + extra : '');
}

/** An error that keeps the provider's HTTP status and a short, key-free version of its message. */
function providerError(status, j) {
  const e = new Error('provider ' + status); e.status = status;
  const er = j && j.error; const m = er ? (typeof er === 'string' ? er : (er.message || er.type || '')) : ((j && j.message) || '');
  e.ptype = er && er.type ? String(er.type).slice(0, 40) : '';
  e.provider = clean(m).replace(/[A-Za-z0-9_\-]{24,}/g, '[key]').slice(0, 160);
  return e;
}

/** Plain-language cause and fix for a failed call. Shown to a Grants Admin only. Never contains the key. */
function diagnose(err, c) {
  const s = err && err.status; const pm = (err && err.provider) || '';
  const who = c.provider === 'openai' ? 'The OpenAI-style service' : c.provider === 'cody' ? 'Cody' : 'Anthropic';
  if (c.provider === 'cody') {
    if (s === 401 || s === 403) return 'Cody refused the key (HTTP ' + s + '). The key on the host is wrong or was deleted. Create or copy an API key in your Cody account (API settings), set it as CHAT_API_KEY on Render with CHAT_PROVIDER=cody, then save and redeploy.';
    if (s === 402) return 'Cody says the account cannot answer: out of message credits, or the plan does not include the API (HTTP 402). Check the plan and credits in your Cody account.';
    if (s === 404 || s === 422) return 'Cody did not accept the bot (HTTP ' + s + (pm ? ': ' + pm : '') + '). Check that CHAT_BOT_ID on Render is the ID of your bot in Cody, and that the API key belongs to the same account.';
    if (s === 429) return 'Cody is limiting requests (HTTP 429). Wait a minute and try again.';
    if (s >= 500) return 'Cody had a problem on its side (HTTP ' + s + '). Try again in a few minutes.';
  }
  if (s === 401 || s === 403) return who + ' refused the key (HTTP ' + s + (pm ? ': ' + pm : '') + '). The key on the host is wrong, was revoked, or belongs to a different service. '
    + (c.provider === 'openai' ? 'Check CHAT_API_KEY or ANTHROPIC_API_KEY on Render.' : 'An Anthropic key starts with "sk-ant-" and is created in the Anthropic Console under API keys. A claude.ai chat subscription is not an API key. If your key is from OpenAI, also set CHAT_PROVIDER=openai on Render. Then save and redeploy.');
  if (s === 404) return who + ' did not recognize the model "' + c.model + '" (HTTP 404). Set CHAT_MODEL on Render to a model your account can use.';
  if (s === 400 && /credit|balance|billing|quota/i.test(pm)) return who + ' says the account has no credit (' + pm + '). Add credit or a payment method in its console, then try again.';
  if (s === 400) return who + ' rejected the request (HTTP 400' + (pm ? ': ' + pm : '') + '). Check CHAT_MODEL and CHAT_API_BASE on Render.';
  if (s === 429) return who + ' is limiting requests (HTTP 429). Wait a minute, or check the account\'s usage limits.';
  if (s >= 500) return who + ' had a problem on its side (HTTP ' + s + '). Try again in a few minutes.';
  if (err && (err.name === 'AbortError' || /abort/i.test(String(err.message)))) return 'No answer from ' + who + ' within 30 seconds. Try again; if it keeps happening, check Render\'s outbound network.';
  return 'The app could not reach ' + who + ' (' + String(err && err.message || 'network error').replace(/[A-Za-z0-9_\-]{24,}/g, '[key]').slice(0, 80) + '). Check CHAT_API_BASE and Render\'s network.';
}

async function call(cfg, system, messages, fetchFn) {
  const f = fetchFn || fetch; const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 30000);
  try {
    let r, j;
    if (cfg.provider === 'openai') {
      r = await f(cfg.base + '/chat/completions', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key }, body: JSON.stringify({ model: cfg.model, max_tokens: 700, temperature: 0.2, messages: [{ role: 'system', content: system }].concat(messages) }) });
      j = await r.json().catch(() => ({})); if (!r.ok) throw providerError(r.status, j);
      return clean(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
    }
    r = await f(cfg.base + '/v1/messages', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: cfg.model, max_tokens: 700, temperature: 0.2, system, messages }) });
    j = await r.json().catch(() => ({})); if (!r.ok) throw providerError(r.status, j);
    return clean((j.content || []).filter((b) => b && b.type === 'text').map((b) => b.text).join('\n'));
  } finally { clearTimeout(timer); }
}

/**
 * Cody keeps the conversation and the bot's instructions and knowledge itself. The app sends only the question
 * (Cody allows 2000 characters) and keeps one Cody conversation per signed-in person for up to two hours.
 */
const codyConvs = new Map(); // person -> { id, at }
async function codyPost(cfg, path, body, fetchFn) {
  const f = fetchFn || fetch; const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await f(cfg.base + path, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', accept: 'application/json', authorization: 'Bearer ' + cfg.key }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw providerError(r.status, j);
    return j;
  } finally { clearTimeout(timer); }
}
async function codyAsk(cfg, text, who, fresh, fetchFn) {
  const now = Date.now(); for (const [k, v] of codyConvs) if (now - v.at > 2 * 3600 * 1000) codyConvs.delete(k); if (codyConvs.size > 500) codyConvs.clear();
  const open = async () => { const j = await codyPost(cfg, '/conversations', { name: 'Grants assistant', bot_id: cfg.botId }, fetchFn); const id = j && j.data && j.data.id; if (!id) throw providerError(502, { error: 'Cody sent no conversation id' }); codyConvs.set(who, { id, at: now }); return id; };
  let conv = !fresh && codyConvs.get(who); let id = conv ? conv.id : await open();
  let j; try { j = await codyPost(cfg, '/messages', { content: text.slice(0, 2000), conversation_id: id }, fetchFn); }
  catch (e) { if (conv && (e.status === 404 || e.status === 422)) { id = await open(); j = await codyPost(cfg, '/messages', { content: text.slice(0, 2000), conversation_id: id }, fetchFn); } else throw e; }
  const m = j && j.data; if (!m || m.failed_responding) throw providerError(502, { error: 'Cody could not respond' });
  codyConvs.get(who).at = Date.now();
  return clean(m.content);
}

const used = new Map(); // "user|day" -> count
function underLimit(user, day, max) { const k = user + '|' + day; for (const key of used.keys()) if (!key.endsWith('|' + day)) used.delete(key); const n = (used.get(k) || 0) + 1; if (n > max) return false; used.set(k, n); return true; }

/** Returns { status, body }. Never throws; never puts the key or the provider's error text in the body. */
async function answer(ctx) {
  const { store, notify, body, session, today, fetchFn, log } = ctx; const e = ctx.env || process.env;
  const c = env(e); const st = status(store, e);
  if (!st.configured) return { status: 503, body: { error: 'The assistant is not set up yet. A Grants Admin adds the key on the host.', enabled: false } };
  if (!st.enabled) return { status: 503, body: { error: 'The assistant is switched off.', enabled: false } };
  const v = validate(body); if (v.error) return { status: 400, body: { error: v.error } };
  if (!underLimit(session.id || session.u || 'x', today, c.daily)) return { status: 429, body: { error: 'That is the daily limit of questions for one person (' + c.daily + '). Try again tomorrow, or use Who To Ask.' } };
  let extra = '';
  const tab = TAB_NAMES[String(body.tab || '')]; if (tab) extra += 'The person is looking at the "' + tab + '" screen.';
  if (st.shareAward && body.grantId && /^[\w-]{1,80}$/.test(String(body.grantId))) { const a = awardContext(store, notify, String(body.grantId), today); if (a) extra += '\n' + a; }
  try {
    let reply;
    if (c.provider === 'cody') {
      const last = v.messages[v.messages.length - 1].content; const lead = tab ? '(The person is on the "' + tab + '" screen.) ' : '';
      reply = await codyAsk(c, lead + last.slice(0, 2000 - lead.length), String(session.id || session.u || 'x'), v.messages.length === 1, fetchFn);
    } else reply = await call(c, systemPrompt(extra), v.messages, fetchFn);
    if (!reply) return { status: 502, body: { error: 'The assistant did not answer. Try again, or ask the people on Who To Ask.' } };
    return { status: 200, body: { reply: reply.slice(0, 4000) } };
  } catch (err) {
    if (log) log('assistant call failed: ' + String(err && err.message || err).replace(/[A-Za-z0-9_\-]{24,}/g, '[key]').slice(0, 120) + (err && err.provider ? ' | ' + err.provider : ''));
    const out = { error: 'The assistant is not available right now. Try again in a minute, or use Who To Ask.' };
    if (ctx.admin === true) out.detail = diagnose(err, c);
    return { status: 502, body: out };
  }
}

/** Grants Admin only: one tiny call to see whether the key, provider and model work. Never returns the key. */
async function test(ctx) {
  const e = ctx.env || process.env; const c = env(e);
  if (!c.key) return { status: 200, body: { ok: false, detail: 'No key is set on the host. Add CHAT_API_KEY (or ANTHROPIC_API_KEY) on Render > Environment, save, and redeploy.' } };
  if (c.provider === 'cody' && !c.botId) return { status: 200, body: { ok: false, detail: 'No bot is set. Add CHAT_BOT_ID (the ID of your bot in Cody) on Render > Environment, save, and redeploy.' } };
  if (c.provider === 'cody') {
    try { const j = await codyPost(c, '/conversations', { name: 'Connection test', bot_id: c.botId }, ctx.fetchFn); return { status: 200, body: { ok: !!(j && j.data && j.data.id), detail: j && j.data && j.data.id ? 'Connected. Cody accepted the key and found your bot. (The test sends no question, so it uses no message credits.)' : 'Cody answered but did not return a conversation. Check CHAT_BOT_ID.' } }; }
    catch (err) { if (ctx.log) ctx.log('assistant test failed: ' + String(err && err.message || err).slice(0, 60) + (err && err.provider ? ' | ' + err.provider : '')); return { status: 200, body: { ok: false, detail: diagnose(err, c) } }; }
  }
  try {
    const reply = await call(c, 'Reply with the single word OK.', [{ role: 'user', content: 'Say OK.' }], ctx.fetchFn);
    return { status: 200, body: { ok: !!reply, detail: reply ? 'Connected. ' + (c.provider === 'openai' ? 'The OpenAI-style service' : 'Anthropic') + ' answered using model ' + c.model + '.' : 'The service answered with nothing. Check CHAT_MODEL.' } };
  } catch (err) {
    if (ctx.log) ctx.log('assistant test failed: ' + String(err && err.message || err).slice(0, 60) + (err && err.provider ? ' | ' + err.provider : ''));
    return { status: 200, body: { ok: false, detail: diagnose(err, c) } };
  }
}

module.exports = { codyConvs, env, status, redact, validate, systemPrompt, awardContext, answer, test, diagnose, settings, MAX_TURNS, MAX_CHARS };
