/* The help assistant: a small chat window in the lower right corner, open when the page loads so people know it is there.
 * People can minimize it to a round button (and it stays minimized for the rest of that visit).
 *
 * Talks to /api/chat (lib/chat.js). The key never reaches this page. The assistant cannot read or change records.
 * Everything typed here is escaped before it is shown.
 */
(function () {
  'use strict';
  const SS = { get(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } } };
  const S = { st: null, open: SS.get('cchChatOpen') === '0' ? false : (window.innerWidth >= 700), msgs: [], busy: false, settings: false, err: '', detail: '', draft: '', testing: false, testMsg: '', testOk: null };
  const esc = (s) => (s == null ? '' : String(s)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = (m, u, b) => window.CCHApi(m, u, b);
  let root = null;

  const CSS = '#cchChat{position:fixed;right:20px;bottom:20px;z-index:9000;font:14px/1.45 "Segoe UI",Arial,Helvetica,sans-serif;color:#e8eaf6}'
    + '#cchChat .bub{width:60px;height:60px;border-radius:50%;border:1px solid #343a63;background:#171a2a;color:#fff;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;position:relative}'
    + '#cchChat .bub:hover{background:#20243b}#cchChat .bub svg{width:28px;height:28px}'
    + '#cchChat .bub .on{position:absolute;right:5px;top:5px;width:12px;height:12px;border-radius:50%;background:#34c759;border:2px solid #171a2a}'
    + '#cchChat .bub:focus-visible,#cchChat button:focus-visible,#cchChat textarea:focus-visible{outline:3px solid #9b86ff;outline-offset:2px}'
    + '#cchChat .tip{position:absolute;right:70px;bottom:14px;background:#262b45;color:#fff;padding:7px 12px;border-radius:10px;white-space:nowrap;font-size:13px;box-shadow:0 4px 14px rgba(0,0,0,.35)}'
    + '#cchChat .win{width:340px;max-width:calc(100vw - 24px);max-height:calc(100vh - 40px);background:#171a2a;border:1px solid #2b3050;border-radius:16px;box-shadow:0 18px 48px rgba(0,0,0,.5);display:flex;flex-direction:column;overflow:hidden}'
    + '#cchChat .hd{padding:12px 12px 11px 14px;display:flex;align-items:center;gap:10px;border-bottom:1px solid #23284a}'
    + '#cchChat .hd .tt{flex:1;min-width:0}#cchChat .hd b{display:block;font-size:15.5px;color:#fff;line-height:1.2}'
    + '#cchChat .hd small{display:flex;align-items:center;gap:4px;color:#9aa3c7;font-size:12px;margin-top:1px}'
    + '#cchChat .dot{width:8px;height:8px;border-radius:50%;background:#34c759;display:inline-block}#cchChat .dot.off{background:#e0a23a}'
    + '#cchChat .av{flex:none;width:34px;height:34px;border-radius:50%;background:#4a58d8;color:#fff;display:flex;align-items:center;justify-content:center}#cchChat .av svg{width:20px;height:20px}'
    + '#cchChat .m .av{width:24px;height:24px;margin-top:3px}#cchChat .m .av svg{width:14px;height:14px}'
    + '#cchChat .hd button{background:transparent;border:1px solid #3a4066;color:#cfd4f2;cursor:pointer;width:30px;height:30px;border-radius:8px;font-size:16px;line-height:1}#cchChat .hd button:hover{background:#262b45}'
    + '#cchChat .ms{flex:1 1 auto;overflow:auto;padding:14px 12px 8px;background:#171a2a;min-height:104px;max-height:min(420px,calc(100vh - 220px))}'
    + '#cchChat .m{margin:0 0 10px;display:flex;gap:8px;align-items:flex-start}#cchChat .m.u{justify-content:flex-end}'
    + '#cchChat .m div{max-width:84%;padding:10px 14px;border-radius:13px;word-wrap:break-word;overflow-wrap:anywhere}'
    + '#cchChat .m.u div{background:#7a5af8;color:#fff;border-bottom-right-radius:4px}#cchChat .m.a div{background:#262b45;color:#eef0ff;border-bottom-left-radius:4px}'
    + '#cchChat .m.a div p{margin:0 0 6px}#cchChat .m.a div p:last-child{margin:0}#cchChat .m.a div ul{margin:4px 0 6px 18px;padding:0}#cchChat code{background:#171a2a;padding:1px 4px;border-radius:4px}'
    + '#cchChat .chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 4px 34px}#cchChat .chip{background:transparent;border:1px solid #3a4066;color:#cfd4f2;border-radius:16px;padding:6px 11px;cursor:pointer;font-size:13px;text-align:left}#cchChat .chip:hover{background:#262b45}'
    + '#cchChat .er{background:#3a2230;color:#ffc2b8;border-radius:10px;padding:8px 10px;margin:6px 0;font-size:13px}'
    + '#cchChat .er.wn{background:#3b3220;color:#f4d9a0}#cchChat .er small{display:block;margin-top:6px;opacity:.9;font-size:12px}'
    + '#cchChat .ft{border-top:1px solid #23284a;background:#171a2a;padding:10px 12px 12px}'
    + '#cchChat .row{display:flex;gap:8px;align-items:flex-end}#cchChat textarea{flex:1;resize:none;border:1px solid #2f3558;border-radius:10px;padding:9px 11px;font:inherit;font-size:13.5px;max-height:96px;min-height:40px;color:#fff;background:#20243b}'
    + '#cchChat textarea::placeholder{color:#7f88b0}#cchChat textarea:disabled{opacity:.6}'
    + '#cchChat .send{background:#7a5af8;color:#fff;border:0;border-radius:10px;width:40px;height:40px;display:flex;align-items:center;justify-content:center;cursor:pointer;flex:none}#cchChat .send:hover{background:#8a6dfa}#cchChat .send[disabled]{opacity:.45;cursor:default}#cchChat .send svg{width:20px;height:20px}'
    + '#cchChat .btn{background:#7a5af8;color:#fff;border:0;border-radius:10px;padding:8px 14px;font-weight:bold;cursor:pointer}#cchChat .btn[disabled]{opacity:.5;cursor:default}'
    + '#cchChat .note{font-size:11px;color:#8189b0;margin:7px 2px 0}'
    + '#cchChat .set{padding:14px;overflow:auto;flex:1;background:#171a2a;font-size:13.5px;color:#e8eaf6}#cchChat .set label{display:flex;gap:8px;align-items:flex-start;margin:8px 0}'
    + '#cchChat .dots span{display:inline-block;width:6px;height:6px;border-radius:50%;background:#9aa3c7;margin-right:3px;animation:cchd 1s infinite}#cchChat .dots span:nth-child(2){animation-delay:.15s}#cchChat .dots span:nth-child(3){animation-delay:.3s}@keyframes cchd{0%,80%,100%{opacity:.25}40%{opacity:1}}'
    + '@media (prefers-reduced-motion:reduce){#cchChat .dots span{animation:none}}'
    + '@media print{#cchChat{display:none}}';
  const AVATAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="8" width="16" height="11" rx="3.5"/><path d="M12 4v4M9 13.2h.01M15 13.2h.01M9.5 16h5"/><circle cx="12" cy="3.4" r="1"/></svg>';
  const PLANE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.4 3.3 2.9 10.6c-.9.35-.87 1.65.04 1.95l4.7 1.55 1.8 5.5c.28.87 1.43 1.03 1.93.27l2.4-3.55 4.1 3.15c.65.5 1.6.15 1.78-.65l2.7-14.8c.2-1.04-.8-1.87-1.95-1.45zM9.2 13.4l8.9-5.7-6.9 7.1-.3 2.9-1.7-4.3z"/></svg>';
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
    if (!S.open) { root.innerHTML = '<button type="button" class="bub" data-c="open" aria-label="Open the Grants assistant" aria-expanded="false">' + AVATAR + (st.enabled ? '<span class="on" aria-hidden="true"></span>' : '') + '</button>' + (S.tip ? '<span class="tip">Ask me a question</span>' : ''); return; }
    let body;
    if (S.settings && adm) {
      body = '<div class="set"><p style="margin-top:0"><b>Assistant settings</b> (Grants Admin)</p>'
        + (st.configured ? '<p>A key is set on the host (' + (st.provider === 'cody' ? 'Cody AI, answering from your Cody bot' : esc(st.provider) + ', model ' + esc(st.model)) + ').</p>' : '<div class="er" style="background:#f6e8c6;color:#5c4518">' + (st.botMissing ? 'The Cody key is set but the bot is not. On the host (Render > Environment) add <b>CHAT_BOT_ID</b>, the ID of your bot in Cody, then redeploy.' : 'No key is set yet. On the host (Render > Environment) add <b>CHAT_API_KEY</b> and, for Cody AI, <b>CHAT_PROVIDER=cody</b> and <b>CHAT_BOT_ID</b> (the ID of your Cody bot). For an OpenAI-style service set <b>CHAT_PROVIDER=openai</b>. Then redeploy. Do not paste the key into this app or into the repository.') + '</div>')
        + '<label><input type="checkbox" id="chOn" ' + (st.enabled || !st.configured ? 'checked' : '') + (st.configured ? '' : ' disabled') + '> The assistant is on for everyone</label>'
        + (st.provider === 'cody' ? '<p style="color:#aab2d5">With Cody, only the question is sent. No award data is ever shared. The bot answers from the instructions and documents you loaded in Cody.</p>' : '<label><input type="checkbox" id="chShare" ' + (st.shareAward ? 'checked' : '') + '> Let it see a short summary of the award that is selected (name, dates, what is late). Never amounts or staff names.</label>')
        + '<p style="color:#aab2d5">What people type is sent to the AI service. The app removes Social Security-style numbers first, but confirm with IT or Legal that this service is approved for County use.</p>'
        + (st.configured ? '<p><button type="button" class="btn" data-c="test"' + (S.testing ? ' disabled' : '') + '>' + (S.testing ? 'Testing...' : 'Test the connection') + '</button></p>' : '')
        + (S.testMsg ? '<div class="er ' + (S.testOk ? 'wn' : '') + '" role="status" style="' + (S.testOk ? 'background:#1f3a2a;color:#b9efc9' : '') + '">' + esc(S.testMsg) + '</div>' : '')
        + '<button type="button" class="btn" data-c="save">Save</button> <button type="button" class="chip" data-c="back">Back</button></div>';
    } else {
      const BOT = '<span class="av" aria-hidden="true">' + AVATAR + '</span>';
      let m = ''; if (!S.msgs.length) m = '<div class="m a">' + BOT + '<div><p>Hi! I\'m Cody, PMOE\'s Assistant.<br>How may I assist you today?</p></div></div>';
      if (!st.enabled) m += '<div class="er wn">The assistant is not switched on yet. ' + (st.configured ? 'Open the settings (gear) to switch it on.' : 'Open the settings (gear) to see how to add the key.') + '</div>';
      m += S.msgs.map((x) => '<div class="m ' + (x.role === 'user' ? 'u' : 'a') + '">' + (x.role === 'user' ? '' : BOT) + '<div>' + (x.role === 'user' ? esc(x.content).replace(/\n/g, '<br>') : fmt(x.content)) + '</div></div>').join('');
      if (S.busy) m += '<div class="m a">' + BOT + '<div><span class="dots" role="status" aria-label="Thinking"><span></span><span></span><span></span></span></div></div>';
      if (S.err) m += '<div class="er" role="alert">' + esc(S.err) + (S.detail ? '<small><b>For the Grants Admin:</b> ' + esc(S.detail) + '</small>' : '') + '</div>';
      body = '<div class="ms" id="chMs" aria-live="polite">' + m + '</div>'
        + '<div class="ft"><div class="row"><textarea id="chIn" rows="1" maxlength="2000" placeholder="Ask about grants..." aria-label="Your question" title="An AI assistant, so it can be wrong. Not legal advice. Do not type Social Security numbers or health details."' + (st.enabled ? '' : ' disabled') + '>' + esc(S.draft) + '</textarea><button type="button" class="send" data-c="send" aria-label="Send" title="Send" ' + (S.busy || !st.enabled ? 'disabled' : '') + '>' + PLANE + '</button></div>'
        + '</div>';
    }
    root.innerHTML = '<div class="win" role="dialog" aria-label="Grants assistant"><div class="hd"><span class="av" aria-hidden="true">' + AVATAR + '</span><div class="tt"><b>Ask Cody</b><small><span class="dot' + (st.enabled ? '' : ' off') + '"></span>PMOE\'s Bot &middot; ' + (st.enabled ? 'Online' : 'Not switched on') + '</small></div>'
      + ''
      + (adm ? '<button type="button" data-c="gear" title="Settings" aria-label="Assistant settings">&#9881;</button>' : '')
      + '<button type="button" data-c="min" title="Minimize" aria-label="Minimize the assistant">&#8211;</button></div>' + body + '</div>';
    const ms = document.getElementById('chMs'); if (ms) ms.scrollTop = ms.scrollHeight;
  }

  function open(v) { S.open = v; SS.set('cchChatOpen', v ? '1' : '0'); S.tip = false; draw(); if (v) setTimeout(() => { const i = document.getElementById('chIn'); if (i) i.focus(); }, 30); else setTimeout(() => { const b = root.querySelector('.bub'); if (b) b.focus(); }, 30); }

  function send(text) {
    text = String(text || '').trim(); if (!text || S.busy || !S.st || !S.st.enabled) return;
    S.msgs.push({ role: 'user', content: text.slice(0, 2000) }); S.draft = ''; S.err = ''; S.detail = ''; S.busy = true; draw();
    api('POST', '/api/chat', { messages: S.msgs.slice(-12), tab: currentTab(), grantId: currentGrant() }).then((r) => {
      S.busy = false;
      if (r.ok && r.data && r.data.reply) S.msgs.push({ role: 'assistant', content: r.data.reply });
      else { S.err = (r.data && r.data.error) || 'The assistant could not answer. Try again.'; S.detail = (r.data && r.data.detail) || ''; if (r.status === 503) load(); }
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
    else if (c === 'gear') { S.settings = true; S.testMsg = ''; draw(); }
    else if (c === 'test') { S.testing = true; S.testMsg = ''; draw(); api('POST', '/api/admin/chat/test', {}).then((r) => { S.testing = false; S.testOk = !!(r.data && r.data.ok); S.testMsg = (r.data && r.data.detail) || (r.data && r.data.error) || 'The test could not run.'; draw(); }).catch(() => { S.testing = false; S.testOk = false; S.testMsg = 'Network problem. Try again.'; draw(); }); } else if (c === 'back') { S.settings = false; draw(); }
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
    load().then(() => { if (S.st && S.st.enabled && !S.open && SS.get('cchChatSeen') !== '1' && SS.get('cchChatOpen') !== '0') { SS.set('cchChatSeen', '1'); S.tip = true; draw(); setTimeout(() => { S.tip = false; if (!S.open) draw(); }, 6000); } });
  }
  (function wait(n) { if (window.CCHApi) start(); else if (n < 100) setTimeout(() => wait(n + 1), 100); })(0);
})();
