'use strict';
/**
 * Audit trail: the "App Audit Log" sheet in Smartsheet (same idea as the CCH Legal app's "Legal App Audit Log").
 *
 * What gets written: sign-ins and failed sign-ins, sign-outs, password changes and resets, people added or changed,
 * and every record added, edited (one line per changed field, old value and new value) or deleted.
 * Passwords and password hashes are never written here.
 *
 * Rows are collected and written to Smartsheet in one request every few seconds, so a busy hour does not use up
 * the API budget. A write that fails is logged on the server and dropped: the audit trail never blocks anyone's work.
 * Set AUDIT_LOG=0 to turn it off.
 */
const { newId } = require('./store');

const ACTIONS = ['Login', 'Login Failed', 'Logout', 'Password Changed', 'Password Reset by Admin', 'User Created', 'User Updated', 'Record Added', 'Record Edited', 'Record Deleted',
  'Form Downloaded', 'Data Imported', 'Backup Downloaded', 'Audit Exported', 'Reminder Sent', 'Access Denied', 'Setting Changed', 'Calendar Link Created', 'Reminder Sheet Updated', 'Assistant Used'];
const MAX_QUEUE = 2000;
const clip = (v, n) => { let s = v == null ? '' : (typeof v === 'string' ? v : JSON.stringify(v)); s = s.replace(/[\r\n]+/g, ' '); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function createAudit(store, opts) {
  const o = opts || {};
  const enabled = o.enabled !== undefined ? o.enabled : process.env.AUDIT_LOG !== '0';
  const everyMs = o.everyMs || 4000;
  const log = o.log || console;
  let queue = []; let timer = null; let flushing = null; let dropped = 0;

  function entry(e) {
    return { id: newId(), data: {
      ts: new Date().toISOString(), user: clip(e.user, 120), action: ACTIONS.includes(e.action) ? e.action : 'Record Edited',
      area: clip(e.area, 80), recordId: clip(e.recordId, 80), field: clip(e.field, 120), oldValue: clip(e.oldValue, 300), newValue: clip(e.newValue, 300)
    } };
  }
  function schedule() { if (!timer && !o.manual) { timer = setTimeout(() => { timer = null; flush().catch(() => {}); }, everyMs); if (timer.unref) timer.unref(); } }
  function add(e) {
    if (!enabled) return;
    if (queue.length >= MAX_QUEUE) { dropped++; return; }
    queue.push(entry(e)); schedule();
  }
  async function flush() {
    if (flushing) { await flushing.catch(() => {}); }
    if (!queue.length || !store.ready) { if (queue.length && !store.ready) schedule(); return; }
    const batch = queue; queue = [];
    flushing = (async () => {
      try { await store.importMany('auditlog', batch, false); }
      catch (e) { log.error('audit log write failed (' + batch.length + ' entries dropped): ' + e.message); }
    })();
    try { await flushing; } finally { flushing = null; }
    if (dropped) { log.error('audit log queue was full: ' + dropped + ' entries dropped'); dropped = 0; }
  }
  /** One line per changed field. prev and next are plain records; keys limits the comparison (PATCH). */
  function changes(prev, next, keys, titleOf) {
    const out = []; const ks = keys || Array.from(new Set(Object.keys(prev || {}).concat(Object.keys(next || {}))));
    for (const k of ks) {
      const a = prev ? prev[k] : undefined; const b = next ? next[k] : undefined;
      if (JSON.stringify(a == null ? '' : a) === JSON.stringify(b == null ? '' : b)) continue;
      const nested = (x) => x && typeof x === 'object';
      out.push({ field: titleOf ? titleOf(k) : k, oldValue: nested(a) ? '(details changed)' : a, newValue: nested(b) ? '(details changed)' : b });
    }
    return out;
  }
  return { add, flush, changes, ACTIONS, get pending() { return queue.length; }, get enabled() { return enabled; } };
}

module.exports = { createAudit, ACTIONS };
