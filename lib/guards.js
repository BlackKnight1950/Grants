'use strict';
/**
 * Server-side guards for the County Financial Management & Monitoring Policy.
 *
 * The browser checks the same rules (app/policy-rules.js) before it saves. These guards make the server
 * refuse a write that would break a control, so the controls hold even if someone edits through the API.
 *
 *   - separate preparation, review and approval (three different people on a package)
 *   - month N+1 cannot be approved before month N
 *   - an advance cannot be approved without eligibility, the cap, the quarterly window, no delinquency, and two reviews
 *   - approved packages, issued advances, approved closeouts and monitoring notes inside the retention period are locked
 *   - when sign-in is on: only the right role may record each decision, and the decider's name is the signed-in user
 *
 * check() returns null (allowed) or { status, error }.
 */
const P = require('../app/policy-rules');
const { addDays } = P.util;

const flat = (list) => list.map((d) => Object.assign({ id: d.id }, d.data));
const same = P.util.same;

function context(store, today) {
  const settingsDoc = store.list('settings').find((d) => d.id === 'policy');
  return {
    today, settings: { policy: settingsDoc ? settingsDoc.data : {} },
    grants: flat(store.list('grants')), pkgs: flat(store.list('epackages')), elig: flat(store.list('advelig')), advs: flat(store.list('advances')),
    recoup: flat(store.list('recoup')), insurance: flat(store.list('insurance')), meetings: flat(store.list('meetings'))
  };
}
const changed = (a, b, k) => JSON.stringify((a || {})[k] === undefined ? '' : (a || {})[k]) !== JSON.stringify((b || {})[k] === undefined ? '' : (b || {})[k]);
const deny = (error, status) => ({ status: status || 422, error });

/** session: { r, u, pr, mode }. pr is the policy role; mode 'open' means nobody is signed in. */
function check(coll, op, id, next, prev, session, store, today) {
  const authed = session && session.mode && session.mode !== 'open';
  const role = authed ? session.pr : 'open';
  const who = authed ? session.u : '';
  const roleOk = (action) => P.can(role, action);
  const mustBeMe = (field, label) => { if (authed && next[field] && changed(prev, next, field) && !same(next[field], who)) return deny(label + ' must be the signed-in user (' + who + ').', 403); return null; };
  const needRole = (action, what) => (roleOk(action) ? null : deny('Your role (' + role + ') cannot ' + what + '.', 403));

  // Logs and settings that the app writes itself cannot be edited through the generic record API.
  if (coll === 'financeimports') return deny('The finance import history is written by the app only.', 403);
  if (coll === 'settings' && ['notify', 'rules', 'security', 'chat'].includes(id)) return deny('This setting is changed from its own screen (Reminders, Audit & Security, Assistant).', 403);
  if (coll === 'feedback') {
    const isAdm = !authed || role === 'Grants Admin';
    if ((op === 'update' || op === 'delete') && !isAdm) return deny('Only a Grants Admin can answer or close feedback.', 403);
    if (op === 'create') { const r = mustBeMe('by', 'The sender'); if (r) return r; }
    if (op === 'delete') return null;
    return null;
  }

  if (op === 'delete') {
    if (!prev) return null;
    if (coll === 'epackages' && prev.status === 'Approved') return deny('An approved package is part of the record and cannot be deleted.', 409);
    if (coll === 'advances' && (prev.issuedAt || prev.dbmsDecision === 'Approved')) return deny('An approved or issued advance cannot be deleted. Record a return or a recoupment instead.', 409);
    if (coll === 'recoup' && (+prev.receivedAmount > 0 || prev.initiatedAt)) return deny('A recoupment that has been started cannot be deleted. Close it instead.', 409);
    if (coll === 'meetings' && !P.canDeleteRecord(prev.date, today)) return deny('Monitoring notes must be kept for at least 3 years (policy sec. VIII, 2 CFR 200.334). Retain until ' + P.retainUntil(prev.date) + '.', 409);
    if (coll === 'monitoring' && !P.canDeleteRecord(prev.date, today)) return deny('Monitoring records must be kept for at least 3 years (policy sec. VIII). Retain until ' + P.retainUntil(prev.date) + '.', 409);
    if (coll === 'closeoutrec' && prev.steps && prev.steps.approve && prev.steps.approve.done) return deny('An approved closeout record cannot be deleted.', 409);
    return null;
  }

  if (coll === 'grants' && prev && changed(prev, next, 'finalRisk')) { const r = needRole('risk.set', 'record the Comptroller\'s final risk level'); if (r) return r; }

  if (coll === 'epackages') {
    const conflicts = P.sodConflicts(next);
    if (conflicts.length && ['Reviewed', 'Approved'].includes(next.status)) return deny(conflicts[0] + ' Preparation, review and approval must be done by different people (policy sec. III, V.1).');
    if (prev && prev.status === 'Approved') {
      const keys = new Set(Object.keys(prev).concat(Object.keys(next)));
      for (const k of keys) if (k !== 'note' && k !== 'id' && changed(prev, next, k)) return deny('This package is approved and locked. Only the note can change.', 409);
      return null;
    }
    if (next.status === 'Reviewed' && changed(prev, next, 'status')) { const r = needRole('package.review', 'record a Program Lead review'); if (r) return r; if (!next.programReviewer || !next.programReviewedAt) return deny('Record who reviewed the package and when.'); }
    for (const [f, l] of [['programReviewer', 'The reviewer'], ['fiscalApprover', 'The approver']]) { const r = mustBeMe(f, l); if (r) return r; }
    if (next.status === 'Approved' && changed(prev, next, 'status')) {
      const r = needRole('package.approve', 'approve a package'); if (r) return r;
      if (!prev || prev.status !== 'Reviewed') return deny('A package must be reviewed by the Program Lead before the Fiscal Lead can approve it.');
      const pkgs = context(store, today).pkgs.filter((p) => p.id !== id);
      const res = P.canApprovePackage(Object.assign({}, next, { id: id || '__new__', status: 'Reviewed' }), pkgs, {});
      if (!res.ok) return deny('This package cannot be approved yet. ' + res.reasons.join(' '));
      if (!next.fiscalApprovedAt) return deny('Record the date of the Fiscal Lead decision.');
    }
    return null;
  }

  if (coll === 'advances') {
    if (prev && prev.issuedAt) { const locked = ['amount', 'method', 'fy', 'dbmsDecision', 'issuedAt']; for (const k of locked) if (changed(prev, next, k)) return deny('This advance has been issued. Amount and decision are locked. Record reconciliation and returns instead.', 409); }
    if (changed(prev, next, 'programLeadReviewAt') && next.programLeadReviewAt) { const r = needRole('advance.programReview', 'record a Program Lead review') || mustBeMe('programLeadBy', 'The Program Lead'); if (r) return r; }
    if (changed(prev, next, 'fiscalLeadReviewAt') && next.fiscalLeadReviewAt) { const r = needRole('advance.fiscalReview', 'record a Fiscal Lead review') || mustBeMe('fiscalLeadBy', 'The Fiscal Lead'); if (r) return r; }
    if (changed(prev, next, 'dbmsDecision') && ['Approved', 'Denied'].includes(next.dbmsDecision)) {
      const r = needRole('advance.dbms', 'record a DBMS decision'); if (r) return r;
      // DBMS decides outside the app and the program lead records the answer. The app still refuses to record an approval that
      // leaves its own prerequisites unmet (reviews, eligibility, limits), so the record cannot drift from the policy.
      if (next.dbmsDecision === 'Approved') {
        const ctx = context(store, today);
        ctx.advs = ctx.advs.filter((a) => a.id !== id);
        ctx.grantDelinquency = P.delinquency(next.grantId, ctx);
        const res = P.canDecideAdvance(Object.assign({}, next, { id: id || '__new__' }), ctx);
        if (!res.ok) return deny('This advance cannot be recorded as approved yet. ' + res.reasons.join(' '));
      }
    }
    if (next.issuedAt && changed(prev, next, 'issuedAt') && next.dbmsDecision !== 'Approved') return deny('An advance can only be issued after DBMS approves it. Eligibility approval alone does not authorize payment (policy sec. V.2.1).');
    return null;
  }

  if (coll === 'advelig') {
    if (changed(prev, next, 'status') && ['Approved', 'Denied'].includes(next.status)) { const r = needRole('advance.dbms', 'record an eligibility decision'); if (r) return r; }
    return null;
  }

  if (coll === 'recoup') {
    if (next.initiatedAt && changed(prev, next, 'initiatedAt')) { const r = needRole('recoup.initiate', 'start a recoupment'); if (r) return r; }
    return null;
  }

  if (coll === 'insurance') {
    if (next.waiverDecision && changed(prev, next, 'waiverDecision')) { const r = needRole('insurance.waiver', 'decide an insurance waiver'); if (r) return r; }
    return null;
  }

  if (coll === 'closeoutrec') {
    const ns = next.steps || {}; const ps = (prev && prev.steps) || {};
    if (prev && ps.approve && ps.approve.done) { const keys = new Set(Object.keys(ps).concat(Object.keys(ns))); for (const k of keys) if (JSON.stringify(ps[k] || null) !== JSON.stringify(ns[k] || null)) return deny('Closeout is approved. The steps are locked.', 409); }
    if (ns.approve && ns.approve.done && !(ps.approve && ps.approve.done)) {
      const r = needRole('closeout.approve', 'approve closeout'); if (r) return r;
      const res = P.canApproveCloseout(next); if (!res.ok) return deny('Closeout cannot be approved yet. ' + res.reasons.join(' '));
    }
    return null;
  }
  return null;
}

module.exports = { check, context };
