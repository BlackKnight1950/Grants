/* The help assistant: a round button in the lower right corner that opens a small chat window. It can be minimized.
 *
 * Talks to /api/chat (lib/chat.js). The key never reaches this page. The assistant cannot read or change records.
 * Everything typed here is escaped before it is shown.
 */
(function () {
  'use strict';
  const SS = { get(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } } };
  const S = { st: null, open: SS.get('cchChatOpen') === '1', msgs: [], busy: false, settings: false, err: '', draft: '' };
  const esc = (s) => (s == null ? '' : String(s)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = (m, u, b) => window.CCHApi(m, u, b);
  let root = null;

  const CSS = '#cchChat{position:fixed;right:20px;bottom:20px;z-index:9000;font:14px/1.45 Arial,Helvetica,sans-serif;color:#12203a}'
    + '#cchChat .bub{width:58px;height:58px;border-radius:50%;border:0;background:#12203a;color:#fff;cursor:pointer;box-shadow:0 6px 18px rgba(18,32,58,.35);display:flex;align-items:center;justify-content:center;position:relative}'
    + '#cchChat .bub:hover{background:#1c3158}#cchChat .bub:focus-visible,#cchChat button:focus-visible,#cchChat textarea:focus-visible{outline:3px solid #c9973f;outline-offset:2px}'
    + '#cchChat .bub svg{width:28px;height:28px}'
    + '#cchChat .tip{position:absolute;right:68px;bottom:12px;background:#12203a;color:#fff;padding:7px 11px;border-radius:10px;white-space:nowrap;font-size:13px;box-shadow:0 4px 12px rgba(0,0,0,.2)}'
    + '#cchChat .win{width:370px;max-width:calc(100vw - 24px);height:540px;max-height:calc(100vh - 40px);background:#fff;border:1px solid #d8d3c7;border-radius:16px;box-shadow:0 14px 40px rgba(18,32,58,.3);display:flex;flex-direction:column;overflow:hidden}'
    + '#cchChat .hd{background:#12203a;color:#fff;padding:11px 12px 11px 16px;display:flex;align-items:center;gap:6px}'
    + '#cchChat .hd b{flex:1;font-size:15px}#cchChat .hd small{display:block;font-weight:400;opacity:.8;font-size:12px}'
    + '#cchChat .hd button{background:transparent;border:0;color:#fff;cursor:pointer;width:32px;height:32px;border-radius:8px;font-size:18px;line-height:1}#cchChat .hd button:hover{background:rgba(255,255,255,.15)}'
    + '#cchChat .ms{flex:1;overflow:auto;padding:12px 14px;background:#fbf9f4}'
    + '#cchChat .m{margin:0 0 10px;display:flex}#cchChat .m.u{justify-content:flex-end}'
    + '#cchChat .m div{max-width:86%;padding:8px 12px;border-radius:14px;word-wrap:break-word;overflow-wrap:anywhere}'
    + '#cchChat .m.u div{background:#12203a;color:#fff;border-bottom-right-radius:4px}#cchChat .m.a div{background:#fff;border:1px solid #d8d3c7;border-bottom-left-radius:4px}'
    + '#cchChat .m.a div p{margin:0 0 6px}#cchChat .m.a div p:last-child{margin:0}#cchChat .m.a div ul{margin:4px 0 6px 18px;padding:0}'
    + '#cchChat .chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}#cchChat .chip{background:#fff;border:1px solid #c9973f;color:#5c4518;border-radius:16px;padding:6px 11px;cursor:pointer;font-size:13px;text-align:left}#cchChat .chip:hover{background:#f6e8c6}'
    + '#cchChat .er{background:#f5dcd4;color:#7a2a18;border-radius:10px;padding:8px 10px;margin:6px 0;font-size:13px}'
    + '#cchChat .ft{border-top:1px solid #d8d3c7;background:#fff;padding:8px 10px 6px}'
    + '#cchChat .row{display:flex;gap:8px;align-items:flex-end}#cchChat textarea{flex:1;resize:none;border:1px solid #d8d3c7;border-radius:10px;padding:8px 10px;font:inherit;max-height:96px;min-height:38px;color:#12203a;background:#fff}'
    + '#cchChat .send{background:#c9973f;color:#2b1f08;border:0;border-radius:10px;padding:9px 14px;font-weight:bold;cursor:pointer}#cchChat .send[disabled]{opacity:.5;cursor:default}'
    + '#cchChat .note{font-size:11.5px;color:#5b6572;margin:6px 2px 0}'
    + '#cchChat .set{padding:14px;overflow:auto;flex:1;background:#fbf9f4;font-size:13.5px}#cchChat .set label{display:flex;gap:8px;align-items:flex-start;margin:8px 0}'
    + '#cchChat .dots span{display:inline-block;width:6px;height:6px;border-radius:50%;background:#5b6572;margin-right:3px;animation:cchd 1s infinite}#cchChat .dots span:nth-child(2){animation-delay:.15s}#cchChat .dots span:nth-child(3){animation-delay:.3s}@keyframes cchd{0%,80%,100%{opacity:.25}40%{opacity:1}}'
    + '@media (prefers-reduced-motion:reduce){#cchChat .dots span{animation:none}}'
    + '@media print{#cchChat{display:none}}';
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.6A8 8 0 1 1 21 12z"/><path d="M9 10h6M9 13.5h4"/></svg>';
  const CHIPS = ['What is due next on this award?', 'Which County forms do I need right now?', 'What does "Look at this" mean?', 'Who do I ask about hiring or a contract?', 'How do I import numbers from Oracle?'];

  // A little formatting: **bold**, "- " bullets, paragraphs. Everything is escaped first.
  function fmt(text) {
    const lines = esc(text).split(/\r?\n/); let out = ''; let list = false;
    const inline = (t) => t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    for (const raw of lines) {
      const li = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(raw);
      if (li) { if (!list) { out += '<ul>'; list = true; } out += '<li>' + inline(li[1]) + '</li>'; continue; }
      if (list) { out += '</ul>'; list = false; }
      if (raw.trim()) out += '<p>' + inline(raw) + '</p>';
    }
    return out + (list ? '</ul>' : '');
  }

  function currentTab() { const p = document.querySelector('.panel.active'); return p && /^panel-/.test(p.id) ? p.id.slice(6) : ''; }
  function currentGrant() { try { return (window.CCHApp && window.CCHApp.sel) || ''; } catch (e) { return ''; } }

  function draw() {
    if (!root) return;
    const st = S.st; const adm = !!(st && st.admin);
    if (!st || (!st.enabled && !adm)) { root.innerHTML = ''; return; }
    if (!S.open) { root.innerHTML = '<button type="button" class="bub" data-c="open" aria-label="Open the help assistant" aria-expanded="false">' + ICON + '</button>' + (S.tip ? '<span class="tip">Ask a question</span>' : ''); return; }
    let body;
    if (S.settings && adm) {
      body = '<div class="set"><p style="margin-top:0"><b>Assistant settings</b> (Grants Admin)</p>'
        + (st.configured ? '<p>A key is set on the host (' + esc(st.provider) + ', model ' + esc(st.model) + ').</p>' : '<div class="er" style="background:#f6e8c6;color:#5c4518">No key is set yet. On the host (Render > Environment) add <b>ANTHROPIC_API_KEY</b> (or <b>CHAT_API_KEY</b>), then redeploy. For an OpenAI-style service also set <b>CHAT_PROVIDER=openai</b>. Do not paste the key into this app or into the repository.</div>')
        + '<label><input type="checkbox" id="chOn" ' + (st.enabled || !st.configured ? 'checked' : '') + (st.configured ? '' : ' disabled') + '> The assistant is on for everyone</label>'
        + '<label><input type="checkbox" id="chShare" ' + (st.shareAward ? 'checked' : '') + '> Let it see a short summary of the award that is selected (name, dates, what is late). Never amounts or staff names.</label>'
        + '<p style="color:#5b6572">What people type is sent to the AI service. The app removes Social Security-style numbers first, but confirm with IT or Legal that this service is approved for County use.</p>'
        + '<button type="button" class="send" data-c="save">Save</button> <button type="button" class="chip" data-c="back">Back</button></div>';
    } else {
      let m = ''; if (!S.msgs.length) m = '<div class="m a"><div><p>Hi. I can explain what is on each screen, what the County forms are for, and what to do next. I cannot change anything in the app.</p></div></div>' + (st.enabled ? '<div class="chips">' + CHIPS.map((c) => '<button type="button" class="chip" data-chip="' + esc(c) + '">' + esc(c) + '</button>').join('') + '</div>' : '');
      if (!st.enabled) m += '<div class="er" style="background:#f6e8c6;color:#5c4518">The assistant is not switched on yet. ' + (st.configured ? 'Open the settings (gear) to switch it on.' : 'Open the settings (gear) to see how to add the key.') + '</div>';
      m += S.msgs.map((x) => '<div class="m ' + (x.role === 'user' ? 'u' : 'a') + '"><div>' + (x.role === 'user' ? esc(x.content).replace(/\n/g, '<br>') : fmt(x.content)) + '</div></div>').join('');
      if (S.busy) m += '<div class="m a"><div><span class="dots" role="status" aria-label="Thinking"><span></span><span></span><span></span></span></div></div>';
      if (S.err) m += '<div class="er" role="alert">' + esc(S.err) + '</div>';
      body = '<div class="ms" id="chMs" aria-live="polite">' + m + '</div>'
        + '<div class="ft"><div class="row"><textarea id="chIn" rows="1" maxlength="2000" placeholder="Ask about this app or your award" aria-label="Your question"' + (st.enabled ? '' : ' disabled') + '>' + esc(S.draft) + '</textarea><button type="button" class="send" data-c="send" ' + (S.busy || !st.enabled ? 'disabled' : '') + '>Send</button></div>'
        + '<div class="note">An AI assistant, so it can be wrong. Not legal advice; your award agreement and the County offices decide. Do not type client names, Social Security numbers or health details.</div></div>';
    }
    root.innerHTML = '<div class="win" role="dialog" aria-label="Help assistant"><div class="hd"><b>Grants assistant<small>Ask how the app works</small></b>'
      + (S.msgs.length ? '<button type="button" data-c="clear" title="Start over" aria-label="Start a new conversation">&#8635;</button>' : '')
      + (adm ? '<button type="button" data-c="gear" title="Settings" aria-label="Assistant settings">&#9881;</button>' : '')
      + '<button type="button" data-c="min" title="Minimize" aria-label="Minimize the assistant">&#8211;</button></div>' + body + '</div>';
    const ms = document.getElementById('chMs'); if (ms) ms.scrollTop = ms.scrollHeight;
  }

  function open(v) { S.open = v; SS.set('cchChatOpen', v ? '1' : '0'); S.tip = false; draw(); if (v) setTimeout(() => { const i = document.getElementById('chIn'); if (i) i.focus(); }, 30); else setTimeout(() => { const b = root.querySelector('.bub'); if (b) b.focus(); }, 30); }

  function send(text) {
    text = String(text || '').trim(); if (!text || S.busy || !S.st || !S.st.enabled) return;
    S.msgs.push({ role: 'user', content: text.slice(0, 2000) }); S.draft = ''; S.err = ''; S.busy = true; draw();
    api('POST', '/api/chat', { messages: S.msgs.slice(-12), tab: currentTab(), grantId: currentGrant() }).then((r) => {
      S.busy = false;
      if (r.ok && r.data && r.data.reply) S.msgs.push({ role: 'assistant', content: r.data.reply });
      else { S.err = (r.data && r.data.error) || 'The assistant could not answer. Try again.'; if (r.status === 503) load(); }
      draw(); const i = document.getElementById('chIn'); if (i) i.focus();
    }).catch(() => { S.busy = false; S.err = 'Network problem. Try again.'; draw(); });
  }

  function onClick(e) {
    const t = e.target.closest && e.target.closest('[data-c],[data-chip]'); if (!t || !root.contains(t)) return;
    if (t.dataset.chip) { send(t.dataset.chip); return; }
    const c = t.dataset.c;
    if (c === 'open') open(true); else if (c === 'min') open(false);
    else if (c === 'send') { const i = document.getElementById('chIn'); send(i ? i.value : ''); }
    else if (c === 'clear') { S.msgs = []; S.err = ''; draw(); }
    else if (c === 'gear') { S.settings = true; draw(); } else if (c === 'back') { S.settings = false; draw(); }
    else if (c === 'save') {
      const on = document.getElementById('chOn'); const sh = document.getElementById('chShare');
      api('POST', '/api/admin/chat', { enabled: !!(on && on.checked), shareAward: !!(sh && sh.checked) }).then((r) => { if (r.ok) { S.settings = false; load(); } else { S.err = (r.data && r.data.error) || 'Could not save.'; S.settings = false; draw(); } });
    }
  }
  function onKey(e) {
    const t = e.target; if (!t || t.id !== 'chIn') return;
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(t.value); }
    if (e.key === 'Escape') { S.draft = t.value; open(false); }
  }
  function onInput(e) { const t = e.target; if (t && t.id === 'chIn') { S.draft = t.value; t.style.height = 'auto'; t.style.height = Math.min(96, t.scrollHeight) + 'px'; } }

  function load() { return api('GET', '/api/chat/status').then((r) => { if (r.ok) { S.st = r.data; draw(); } }); }

  function start() {
    if (document.getElementById('cchChat')) return;
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    root = document.createElement('div'); root.id = 'cchChat'; document.body.appendChild(root);
    root.addEventListener('click', onClick); root.addEventListener('keydown', onKey); root.addEventListener('input', onInput);
    load().then(() => { if (S.st && S.st.enabled && !S.open && SS.get('cchChatSeen') !== '1') { SS.set('cchChatSeen', '1'); S.tip = true; draw(); setTimeout(() => { S.tip = false; if (!S.open) draw(); }, 6000); } });
  }
  (function wait(n) { if (window.CCHApi) start(); else if (n < 100) setTimeout(() => wait(n + 1), 100); })(0);
})();
