'use strict';
/**
 * Finance and time data import.
 *
 * The program lead gets spending, invoice, payroll-effort and drawdown exports from Finance (Oracle or whatever the
 * County uses). Typing them in by hand is where the numbers go wrong, so this module reads the CSV the person already
 * has, matches each row to an award, shows exactly what would change, and only then writes it.
 *
 * Four kinds of file:
 *   ledger     spending by budget category           -> Budget Lines "Expended" and the award's "Spent to date"
 *   invoices   invoices or payments to vendors/subs  -> Invoices
 *   payroll    staff effort (percent, or hours)      -> Time and Effort
 *   drawdowns  cash drawn from the funder            -> Drawdowns
 *
 * Rules this module keeps:
 *   - Nothing is written without a preview first. plan() builds the changes; apply() writes the same plan again.
 *   - The same file cannot be imported twice by accident (file fingerprint), and rows already in the app are skipped.
 *   - Salary, pay rate, SSN, birth date and bank columns are never read, even if they are in the file.
 *   - Staff names can be stored as initials plus the last four of the employee ID (default on).
 *   - A Program Lead can only import for awards where they are the program lead (or none is named).
 *
 * This is a bridge, not an interface to Oracle: someone still has to export the file. It removes the retyping and the
 * transcription errors, and it shows where the app and Finance disagree.
 */
const crypto = require('crypto');
const csv = require('./csv');
const { newId } = require('./store');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SENSITIVE = /salary|wage|pay ?rate|rate of pay|hourly rate|gross|net pay|take ?home|ssn|social ?sec|birth|dob|bank|routing|account ?num|home ?addr|ethnic|race|gender/i;
const IMPORT_ROLES = ['Grants Admin', 'Fiscal Lead', 'Program Lead'];

const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const key = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, '');
const flat = (list) => list.map((d) => Object.assign({ id: d.id }, d.data));
const sha = (s) => crypto.createHash('sha1').update(Array.isArray(s) ? s.join('|') : String(s)).digest('hex');
const round2 = (n) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------- what each kind of file holds
const KINDS = {
  ledger: {
    label: 'Spending ledger', help: 'Expenses by budget category from your general ledger (Oracle). Updates "Expended" on each Budget Line and the award\'s "Spent to date".',
    fields: [
      { key: 'grant', label: 'Award, project or program #', syn: ['grant', 'award', 'project', 'program number', 'program no', 'program', 'fund', 'agreement', 'csfa', 'fain', 'contract'] },
      { key: 'category', label: 'Budget category or account', req: true, syn: ['budget category', 'category', 'account description', 'account name', 'object description', 'object', 'expense type', 'natural account', 'line item', 'account'] },
      { key: 'amount', label: 'Amount spent', req: true, syn: ['amount', 'net amount', 'expense amount', 'actuals', 'actual', 'expenditure', 'debit', 'total'] },
      { key: 'date', label: 'Posting date', syn: ['posting date', 'post date', 'transaction date', 'gl date', 'accounting date', 'period end', 'date'] },
      { key: 'desc', label: 'Description', syn: ['description', 'memo', 'payee', 'vendor', 'note'] }
    ]
  },
  invoices: {
    label: 'Invoices and vendor payments', help: 'Invoices received from vendors or subrecipients, or the payments made against them.',
    fields: [
      { key: 'grant', label: 'Award, project or program #', syn: ['grant', 'award', 'project', 'program number', 'program no', 'program', 'fund', 'agreement', 'csfa', 'fain', 'contract'] },
      { key: 'party', label: 'Vendor or subrecipient', req: true, syn: ['vendor name', 'vendor', 'payee', 'supplier', 'subrecipient', 'sub recipient', 'party', 'name'] },
      { key: 'invoiceNo', label: 'Invoice #', syn: ['invoice number', 'invoice no', 'invoice', 'inv no', 'inv', 'reference'] },
      { key: 'amount', label: 'Amount', req: true, syn: ['invoice amount', 'amount', 'gross amount', 'total'] },
      { key: 'invDate', label: 'Invoice date', syn: ['invoice date', 'inv date', 'date'] },
      { key: 'receivedDate', label: 'Date received', syn: ['date received', 'received date', 'received'] },
      { key: 'status', label: 'Status', syn: ['payment status', 'status'] },
      { key: 'note', label: 'Note', syn: ['note', 'description', 'memo'] }
    ]
  },
  payroll: {
    label: 'Staff effort (payroll)', help: 'How much of each person\'s time was charged to the award, as a percent or as hours. Pay amounts are never read.',
    fields: [
      { key: 'grant', label: 'Award, project or program #', syn: ['grant', 'award', 'project', 'program number', 'program no', 'program', 'fund', 'agreement', 'csfa', 'fain', 'contract'] },
      { key: 'staff', label: 'Employee', req: true, syn: ['employee name', 'employee', 'staff', 'worker', 'name'] },
      { key: 'staffId', label: 'Employee ID (optional)', syn: ['employee id', 'employee number', 'emp id', 'emp no', 'position number', 'id'] },
      { key: 'role', label: 'Position or title', syn: ['position title', 'job title', 'position', 'title', 'role'] },
      { key: 'period', label: 'Pay period or month', req: true, syn: ['certification period', 'pay period end', 'pay period', 'work period', 'period end', 'period', 'month'] },
      { key: 'pct', label: 'Percent of effort on this award', syn: ['percent effort', '% effort', 'percent', 'effort', 'allocation', 'pct', '%', 'fte'] },
      { key: 'totalHours', label: 'Total hours in the period', syn: ['total hours', 'hours total', 'paid hours', 'hours worked', 'full period hours'] },
      { key: 'hours', label: 'Hours charged to this award', syn: ['grant hours', 'hours on grant', 'project hours', 'hours', 'hrs'] }
    ]
  },
  drawdowns: {
    label: 'Drawdowns (cash received)', help: 'Cash drawn or reimbursed by the funder, from your cash-receipts report.',
    fields: [
      { key: 'grant', label: 'Award, project or program #', syn: ['grant', 'award', 'project', 'program number', 'program no', 'program', 'fund', 'agreement', 'csfa', 'fain', 'contract'] },
      { key: 'date', label: 'Draw or receipt date', req: true, syn: ['draw date', 'drawdown date', 'receipt date', 'payment date', 'request date', 'date'] },
      { key: 'amount', label: 'Amount', req: true, syn: ['amount', 'drawdown amount', 'receipt amount', 'total'] },
      { key: 'method', label: 'Method', syn: ['payment method', 'method', 'type'] },
      { key: 'status', label: 'Status', syn: ['status'] },
      { key: 'note', label: 'Note', syn: ['note', 'description', 'memo', 'reference'] }
    ]
  }
};

/** Best-guess column for each field. Exact header match beats "contains"; a column is used once. */
function guessMapping(kind, headers) {
  const used = new Set(); const out = {};
  const hn = headers.map(norm);
  for (const f of KINDS[kind].fields) {
    let pick = -1;
    for (const s of f.syn) { const i = hn.findIndex((h, ix) => !used.has(ix) && h === norm(s)); if (i >= 0) { pick = i; break; } }
    if (pick < 0) for (const s of f.syn) { const i = hn.findIndex((h, ix) => !used.has(ix) && !SENSITIVE.test(headers[ix]) && s.length > 2 && (' ' + h + ' ').includes(' ' + norm(s) + ' ')); if (i >= 0) { pick = i; break; } }
    if (pick >= 0) { used.add(pick); out[f.key] = headers[pick]; } else out[f.key] = '';
  }
  return out;
}

// ---------------------------------------------------------------- reading cells
function money(v) {
  const s0 = String(v == null ? '' : v).trim(); if (!s0) return null;
  const neg = /^\(.*\)$/.test(s0) || /^-/.test(s0) || /-\s*$/.test(s0) || /\bcr\b/i.test(s0);
  const s = s0.replace(/\b(cr|dr)\b/gi, '').replace(/[$,\s()]/g, '').replace(/^-|-$/g, '');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  const n = parseFloat(s); return neg ? -n : n;
}
const validYmd = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
const ymd = (y, m, d) => (validYmd(y, m, d) ? y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') : null);
/** Returns 'YYYY-MM-DD', '' for blank, or null when the text is not a date. */
function date(v) {
  const s = String(v == null ? '' : v).trim(); if (!s) return '';
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s))) return ymd(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s))) return ymd(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s.*)?$/.exec(s))) { let y = +m[3]; if (y < 100) y += 2000; return ymd(y, +m[1], +m[2]); }
  if ((m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s))) { const mi = MONTHS.findIndex((x) => x.toLowerCase() === m[1].slice(0, 3).toLowerCase()); return mi >= 0 ? ymd(+m[3], mi + 1, +m[2]) : null; }
  if ((m = /^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/.exec(s))) { const mi = MONTHS.findIndex((x) => x.toLowerCase() === m[2].toLowerCase()); let y = +m[3]; if (y < 100) y += 2000; return mi >= 0 ? ymd(y, mi + 1, +m[1]) : null; }
  if (/^\d{5}$/.test(s) && +s > 36000 && +s < 70000) { const t = new Date(Date.UTC(1899, 11, 30) + (+s) * 86400000); return t.toISOString().slice(0, 10); } // Excel serial date
  return null;
}
/** "Nov 2026" from a date, from 2026-11, from "November 2026", or the text as typed. */
function period(v) {
  const s = String(v == null ? '' : v).trim(); if (!s) return '';
  let m;
  if ((m = /^(\d{4})-(\d{1,2})$/.exec(s)) && +m[2] >= 1 && +m[2] <= 12) return MONTHS[+m[2] - 1] + ' ' + m[1];
  if ((m = /^(\d{1,2})\/(\d{4})$/.exec(s)) && +m[1] >= 1 && +m[1] <= 12) return MONTHS[+m[1] - 1] + ' ' + m[2];
  if ((m = /^([A-Za-z]{3,9})\.?\s+(\d{4})$/.exec(s))) { const mi = MONTHS.findIndex((x) => x.toLowerCase() === m[1].slice(0, 3).toLowerCase()); if (mi >= 0) return MONTHS[mi] + ' ' + m[2]; }
  const d = date(s); if (d) return MONTHS[+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4);
  return s.slice(0, 40);
}
const INV_STATUS = [[/paid|cleared|disburs/i, 'Paid'], [/post/i, 'Posted'], [/approv/i, 'Approved'], [/receiv|open|pending|new|entered/i, 'Received']];
const DD_STATUS = [[/reconcil/i, 'Reconciled'], [/paid|received|deposit|settled|complete/i, 'Paid'], [/submit/i, 'Submitted'], [/prepar|draft|pending|open/i, 'Prepared']];
const pickStatus = (table, v, dflt) => { const s = String(v || ''); for (const [re, to] of table) if (re.test(s)) return to; return dflt; };

// ---------------------------------------------------------------- awards
function grantIndex(grants) {
  const idx = [];
  for (const g of grants) {
    const keys = [g.name, g.awardRef, g.programNo, g.fain, g.csfaNo].map(key).filter((k) => k.length >= 2);
    idx.push({ g, keys });
  }
  return (value) => {
    const k = key(value); if (!k) return null;
    const exact = idx.filter((e) => e.keys.includes(k)); if (exact.length === 1) return exact[0].g; if (exact.length > 1) return { ambiguous: true };
    if (k.length >= 5) { const part = idx.filter((e) => e.keys.some((x) => x.length >= 5 && (x.includes(k) || k.includes(x)))); if (part.length === 1) return part[0].g; if (part.length > 1) return { ambiguous: true }; }
    return null;
  };
}
const sameName = (a, b) => key(a) && key(a) === key(b);
function leadMatches(grant, session) {
  const pl = String(grant.programLead || '').trim(); if (!pl) return true;
  return [session.u, session.id].filter(Boolean).some((x) => sameName(pl, x));
}
function canImport(session) { return !!session && session.r === 'editor' && (session.mode === 'open' || IMPORT_ROLES.includes(session.pr)); }
function canTouch(session, grant) {
  if (!canImport(session)) return false;
  if (session.mode === 'open' || session.pr !== 'Program Lead') return true;
  return leadMatches(grant, session);
}

function maskStaff(name, id) {
  const initials = String(name || '').split(/[\s,.-]+/).filter(Boolean).map((p) => p[0].toUpperCase()).slice(0, 4).join('. ');
  const tail = String(id || '').replace(/[^A-Za-z0-9]/g, '').slice(-4);
  return (initials ? initials + '.' : 'Staff') + (tail ? ' (ID …' + tail + ')' : '');
}

// ---------------------------------------------------------------- the plan
/**
 * input: { kind, text, mapping?, grantId?, mode: 'replace'|'add', createLines, maskStaff, fullPeriodHours, pctIsFraction, asOf, fileName }
 * Returns { ok:false, error } or { ok:true, ... , rows, summary, writes }.
 */
function plan(store, input, today, session) {
  const kind = String(input && input.kind || ''); if (!KINDS[kind]) return { ok: false, error: 'Choose what kind of file this is.' };
  if (!canImport(session)) return { ok: false, status: 403, error: 'Your role cannot import finance data. Ask a Grants Admin, Fiscal Lead or Program Lead.' };
  let parsed; try { parsed = csv.parse(input.text); } catch (e) { return { ok: false, status: e.status || 400, error: e.message }; }
  const spec = KINDS[kind]; const headers = parsed.headers;
  const fileHash = sha(String(input.text).replace(/\r\n/g, '\n')).slice(0, 16);
  const mapping = Object.assign(guessMapping(kind, headers), (input.mapping && typeof input.mapping === 'object') ? Object.fromEntries(Object.entries(input.mapping).filter(([k, v]) => spec.fields.some((f) => f.key === k) && (v === '' || headers.includes(v)))) : {});
  const ignored = headers.filter((h) => SENSITIVE.test(h));
  for (const f of spec.fields) if (mapping[f.key] && SENSITIVE.test(mapping[f.key])) mapping[f.key] = ''; // never read pay or ID columns
  const problems = [];
  const missing = spec.fields.filter((f) => f.req && !mapping[f.key]).map((f) => f.label);
  const grants = flat(store.list('grants')); const findGrant = grantIndex(grants);
  const chosen = input.grantId ? grants.find((g) => g.id === input.grantId) : null;
  if (input.grantId && !chosen) return { ok: false, error: 'That award was not found.' };
  if (!chosen && !mapping.grant) missing.push('Award, project or program # (or choose one award for the whole file)');
  if (kind === 'payroll' && !mapping.pct && !mapping.hours) missing.push('Percent of effort or hours charged');
  if (missing.length) return { ok: true, needsMapping: true, kind, headers, mapping, ignored, fields: spec.fields, missing, fileHash, rowsInFile: parsed.rows.length, sample: parsed.rows.slice(0, 3), writes: [], rows: [], summary: {} };

  const col = {}; for (const f of spec.fields) col[f.key] = mapping[f.key] ? headers.indexOf(mapping[f.key]) : -1;
  const get = (r, k) => (col[k] >= 0 ? String(r[col[k]] == null ? '' : r[col[k]]).trim() : '');
  const rows = []; const err = (n, msg, extra) => { rows.push(Object.assign({ n, status: 'error', msg }, extra || {})); };
  const resolve = (r, n) => {
    if (chosen) return chosen;
    const v = get(r, 'grant'); if (!v) { err(n, 'No award on this row.'); return null; }
    const g = findGrant(v);
    if (!g) { err(n, 'No award matches "' + v.slice(0, 60) + '". Check the award name, agreement # or program # on the award.'); return null; }
    if (g.ambiguous) { err(n, '"' + v.slice(0, 60) + '" matches more than one award. Choose one award for the whole file, or make the names more specific.'); return null; }
    return g;
  };
  const touch = (g, n) => { if (canTouch(session, g)) return true; err(n, 'You are not the program lead on "' + g.name + '".', { grant: g.name }); return false; };

  const writes = []; const gp = {}; // grant patches
  const gpatch = (id, o) => { gp[id] = Object.assign(gp[id] || {}, o); };
  const summary = { kind, rowsInFile: parsed.rows.length, new: 0, updated: 0, skipped: 0, errors: 0, total: 0, byGrant: {} };
  const bg = (g) => (summary.byGrant[g.id] = summary.byGrant[g.id] || { id: g.id, name: g.name, rows: 0, total: 0 });
  const warnings = [];
  const dates = [];

  if (kind === 'ledger') {
    const mode = input.mode === 'add' ? 'add' : 'replace'; const createLines = input.createLines !== false;
    const agg = new Map(); // grantId|catKey -> { g, category, sum, rows }
    parsed.rows.forEach((r, i) => {
      const n = i + 2; const g = resolve(r, n); if (!g || !touch(g, n)) return;
      const cat = get(r, 'category'); if (!cat) return err(n, 'No budget category on this row.', { grant: g.name });
      const amt = money(get(r, 'amount')); if (amt === null) return err(n, 'No amount on this row.', { grant: g.name }); if (Number.isNaN(amt) || Math.abs(amt) > 1e10) return err(n, 'The amount "' + get(r, 'amount').slice(0, 30) + '" is not a number.', { grant: g.name });
      const dt = get(r, 'date'); const d = dt ? date(dt) : ''; if (d) dates.push(d);
      const k = g.id + '|' + key(cat); const a = agg.get(k) || { g, category: cat, sum: 0, rows: 0 }; a.sum = round2(a.sum + amt); a.rows++; agg.set(k, a);
      bg(g).rows++; bg(g).total = round2(bg(g).total + amt); summary.total = round2(summary.total + amt);
    });
    const lines = flat(store.list('budgetlines'));
    const touched = {};
    for (const a of agg.values()) {
      const mine = lines.filter((l) => l.grantId === a.g.id); const ck = key(a.category);
      let line = mine.find((l) => key(l.category) === ck);
      if (!line) { const part = mine.filter((l) => key(l.category).length >= 4 && (key(l.category).includes(ck) || ck.includes(key(l.category)))); if (part.length === 1) line = part[0]; }
      touched[a.g.id] = true;
      if (line) {
        const next = mode === 'add' ? round2((+line.expended || 0) + a.sum) : a.sum;
        if (Math.abs(next - (+line.expended || 0)) < 0.005) { rows.push({ n: 0, status: 'skip', msg: 'No change', grant: a.g.name, what: line.category, was: +line.expended || 0, now: next }); summary.skipped++; continue; }
        writes.push({ coll: 'budgetlines', op: 'patch', id: line.id, data: { expended: next } });
        rows.push({ n: 0, status: 'update', grant: a.g.name, what: line.category, was: +line.expended || 0, now: next, msg: (a.rows > 1 ? a.rows + ' rows added up' : '') }); summary.updated++;
      } else if (createLines) {
        writes.push({ coll: 'budgetlines', op: 'add', data: { category: a.category.slice(0, 120), grantId: a.g.id, approved: 0, current: 0, expended: a.sum, encumbered: 0, inBase: true, note: 'Added by finance import. No approved budget for this category yet.', narrative: '' } });
        rows.push({ n: 0, status: 'new', grant: a.g.name, what: a.category, was: 0, now: a.sum, msg: 'Not in your budget lines. It will be added with $0 approved so the overspend shows.' }); summary.new++;
      } else {
        rows.push({ n: 0, status: 'skip', grant: a.g.name, what: a.category, now: a.sum, msg: 'Not in your budget lines (left out)' }); summary.skipped++;
      }
    }
    const asOf = /^\d{4}-\d{2}-\d{2}$/.test(input.asOf || '') ? input.asOf : (dates.sort().slice(-1)[0] || today);
    summary.asOf = asOf; summary.mode = mode;
    for (const gid of Object.keys(touched)) {
      const g = grants.find((x) => x.id === gid); const tot = summary.byGrant[gid].total;
      const nextSpent = mode === 'add' ? round2((+g.spentToDate || 0) + tot) : round2(tot);
      gpatch(gid, { spentToDate: nextSpent, financeAsOf: asOf });
      summary.byGrant[gid].spentWas = +g.spentToDate || 0; summary.byGrant[gid].spentNow = nextSpent;
      if (mode === 'replace' && g.spentToDate > 0 && nextSpent < g.spentToDate * 0.8) warnings.push('"' + g.name + '": this file adds up to less than what the app already shows as spent. If it covers only one period, choose "Add to what is already there".');
    }
  }

  if (kind === 'invoices') {
    const have = flat(store.list('invoices')); const seen = new Set();
    parsed.rows.forEach((r, i) => {
      const n = i + 2; const g = resolve(r, n); if (!g || !touch(g, n)) return;
      const party = get(r, 'party'); if (!party) return err(n, 'No vendor or subrecipient on this row.', { grant: g.name });
      const amt = money(get(r, 'amount')); if (amt === null || Number.isNaN(amt) || Math.abs(amt) > 1e10) return err(n, 'The amount "' + get(r, 'amount').slice(0, 30) + '" is not a number.', { grant: g.name });
      const invDate = date(get(r, 'invDate')); if (invDate === null) return err(n, 'Cannot read the invoice date "' + get(r, 'invDate').slice(0, 20) + '". Use MM/DD/YYYY or YYYY-MM-DD.', { grant: g.name });
      const recv = date(get(r, 'receivedDate')); if (recv === null) return err(n, 'Cannot read the received date "' + get(r, 'receivedDate').slice(0, 20) + '".', { grant: g.name });
      const no = get(r, 'invoiceNo'); const importKey = sha(['inv', g.id, key(party), key(no), amt, invDate].join('|')).slice(0, 16);
      const dupe = seen.has(importKey) || have.some((x) => x.importKey === importKey || (x.grantId === g.id && key(x.party) === key(party) && key(x.invoiceNo) === key(no) && no && Math.abs((+x.amount || 0) - amt) < 0.005));
      seen.add(importKey);
      if (dupe) { rows.push({ n, status: 'skip', grant: g.name, what: party + (no ? ' #' + no : ''), now: amt, msg: 'Already in the app' }); summary.skipped++; return; }
      writes.push({ coll: 'invoices', op: 'add', data: { party: party.slice(0, 160), grantId: g.id, invoiceNo: no.slice(0, 60), amount: amt, invDate: invDate || '', receivedDate: recv || invDate || '', status: pickStatus(INV_STATUS, get(r, 'status'), 'Received'), note: (get(r, 'note') || 'Imported').slice(0, 200), importKey } });
      rows.push({ n, status: 'new', grant: g.name, what: party + (no ? ' #' + no : ''), now: amt }); summary.new++; summary.total = round2(summary.total + amt); bg(g).rows++; bg(g).total = round2(bg(g).total + amt);
    });
  }

  if (kind === 'drawdowns') {
    const have = flat(store.list('drawdowns')); const seen = new Set();
    parsed.rows.forEach((r, i) => {
      const n = i + 2; const g = resolve(r, n); if (!g || !touch(g, n)) return;
      const d = date(get(r, 'date')); if (!d) return err(n, 'Cannot read the date "' + get(r, 'date').slice(0, 20) + '". Use MM/DD/YYYY or YYYY-MM-DD.', { grant: g.name });
      const amt = money(get(r, 'amount')); if (amt === null || Number.isNaN(amt) || Math.abs(amt) > 1e10) return err(n, 'The amount "' + get(r, 'amount').slice(0, 30) + '" is not a number.', { grant: g.name });
      const method = get(r, 'method'); const importKey = sha(['dd', g.id, d, amt, key(method)].join('|')).slice(0, 16);
      const dupe = seen.has(importKey) || have.some((x) => x.importKey === importKey || (x.grantId === g.id && x.date === d && Math.abs((+x.amount || 0) - amt) < 0.005));
      seen.add(importKey);
      if (dupe) { rows.push({ n, status: 'skip', grant: g.name, what: d, now: amt, msg: 'Already in the app' }); summary.skipped++; return; }
      writes.push({ coll: 'drawdowns', op: 'add', data: { date: d, grantId: g.id, amount: amt, method: method.slice(0, 60), status: pickStatus(DD_STATUS, get(r, 'status'), 'Paid'), note: (get(r, 'note') || 'Imported').slice(0, 200), importKey } });
      rows.push({ n, status: 'new', grant: g.name, what: d, now: amt }); summary.new++; summary.total = round2(summary.total + amt); bg(g).rows++; bg(g).total = round2(bg(g).total + amt);
    });
  }

  if (kind === 'payroll') {
    const mask = input.maskStaff !== false; const full = +input.fullPeriodHours > 0 ? +input.fullPeriodHours : 0; const frac = !!input.pctIsFraction;
    const grouped = new Map();
    parsed.rows.forEach((r, i) => {
      const n = i + 2; const g = resolve(r, n); if (!g || !touch(g, n)) return;
      const name = get(r, 'staff'); if (!name) return err(n, 'No employee on this row.', { grant: g.name });
      const per = period(get(r, 'period')); if (!per) return err(n, 'No pay period or month on this row.', { grant: g.name });
      let pct = null;
      if (col.pct >= 0 && get(r, 'pct') !== '') {
        const raw = get(r, 'pct'); const v = money(raw.replace('%', '')); if (v === null || Number.isNaN(v)) return err(n, 'The percent "' + raw.slice(0, 20) + '" is not a number.', { grant: g.name });
        pct = frac || (/fte/i.test(mapping.pct || '') && !/%/.test(raw)) ? v * 100 : v;
      } else if (col.hours >= 0 && get(r, 'hours') !== '') {
        const hrs = money(get(r, 'hours')); if (hrs === null || Number.isNaN(hrs)) return err(n, 'The hours "' + get(r, 'hours').slice(0, 20) + '" are not a number.', { grant: g.name });
        const tot = col.totalHours >= 0 && get(r, 'totalHours') !== '' ? money(get(r, 'totalHours')) : (full || null);
        if (!tot || Number.isNaN(tot) || tot <= 0) return err(n, 'Hours need a total to compare with. Map "Total hours in the period" or fill in "Hours in a full period".', { grant: g.name });
        pct = (hrs / tot) * 100;
      } else return err(n, 'No percent or hours on this row.', { grant: g.name });
      if (pct < 0 || pct > 100.0001) return err(n, 'Effort of ' + Math.round(pct * 10) / 10 + '% is outside 0 to 100.' + (pct <= 1.0001 && pct > 0 ? ' If the file uses fractions (0.5 for 50%), tick "Values are fractions".' : ''), { grant: g.name });
      const sid = get(r, 'staffId'); const sk = key(sid || name);
      const k = g.id + '|' + sk + '|' + key(per); const a = grouped.get(k) || { g, name, sid, role: get(r, 'role'), per, pct: 0, rows: 0, n };
      a.pct += pct; a.rows++; grouped.set(k, a);
    });
    const have = flat(store.list('timeeffort'));
    for (const [k, a] of grouped) {
      const pct = Math.round(a.pct * 10) / 10; const display = (mask ? maskStaff(a.name, a.sid) : a.name).slice(0, 120);
      if (pct > 100) { rows.push({ n: a.n, status: 'error', grant: a.g.name, what: display + ', ' + a.per, msg: 'Adds up to ' + pct + '% on this award for one period.' }); continue; }
      const importKey = sha(['te', k]).slice(0, 16);
      const ex = have.find((x) => x.importKey === importKey) || have.find((x) => x.grantId === a.g.id && key(x.staff) === key(display) && key(x.period) === key(a.per));
      bg(a.g).rows++;
      if (ex) {
        if (ex.status === 'Certified') { rows.push({ n: a.n, status: 'skip', grant: a.g.name, what: display + ', ' + a.per, now: pct, msg: 'Already certified. Not changed.' }); summary.skipped++; continue; }
        if (Math.abs((+ex.pct || 0) - pct) < 0.05) { rows.push({ n: a.n, status: 'skip', grant: a.g.name, what: display + ', ' + a.per, now: pct, msg: 'Already in the app' }); summary.skipped++; continue; }
        writes.push({ coll: 'timeeffort', op: 'patch', id: ex.id, data: { pct, importKey } });
        rows.push({ n: a.n, status: 'update', grant: a.g.name, what: display + ', ' + a.per, was: +ex.pct || 0, now: pct }); summary.updated++; continue;
      }
      writes.push({ coll: 'timeeffort', op: 'add', data: { staff: display, grantId: a.g.id, role: String(a.role || '').slice(0, 80), pct, period: a.per, due: '', status: 'Not sent', certifiedAt: '', importKey } });
      rows.push({ n: a.n, status: 'new', grant: a.g.name, what: display + ', ' + a.per, now: pct, msg: a.rows > 1 ? a.rows + ' rows added up' : '' }); summary.new++;
    }
    summary.masked = mask;
  }

  for (const [gid, p] of Object.entries(gp)) writes.push({ coll: 'grants', op: 'patch', id: gid, data: p });
  summary.errors = rows.filter((r) => r.status === 'error').length;
  summary.byGrant = Object.values(summary.byGrant);
  const order = { error: 0, update: 1, new: 2, skip: 3 };
  rows.sort((a, b) => order[a.status] - order[b.status] || (a.n || 0) - (b.n || 0));
  return { ok: true, kind, headers, mapping, ignored, fields: spec.fields, fileHash, rowsInFile: parsed.rows.length, rows: rows.slice(0, 400), moreRows: Math.max(0, rows.length - 400), summary, warnings, writes, problems };
}

/** Writes a plan. Returns the counts and the batch record. */
async function apply(store, audit, input, today, session) {
  const p = plan(store, input, today, session);
  if (!p.ok) return p;
  if (p.needsMapping) return { ok: false, status: 400, error: 'Choose the columns first: ' + p.missing.join('; ') + '.' };
  const prior = store.list('financeimports').find((d) => d.data.fileHash === p.fileHash && d.data.kind === p.kind && d.data.status === 'Applied');
  if (prior && !input.allowDuplicate) return { ok: false, status: 409, error: 'This exact file was already imported on ' + String(prior.data.at || '').slice(0, 10) + ' by ' + (prior.data.by || 'someone') + '. If you really need to run it again, tick "Import again anyway".', duplicate: true };
  // A patch that would write the values already stored is not a change.
  p.writes = p.writes.filter((w) => { if (w.op !== 'patch') return true; const cur = store.get(w.coll, w.id); if (!cur) return true; return Object.keys(w.data).some((k) => String(cur[k] === undefined || cur[k] === null ? '' : cur[k]) !== String(w.data[k] === undefined || w.data[k] === null ? '' : w.data[k])); });
  if (!p.writes.length) return { ok: false, status: 422, error: 'Nothing to change. Every row was already in the app, or had a problem.' };
  if (p.summary.errors && !input.skipErrors) return { ok: false, status: 422, error: p.summary.errors + ' row' + (p.summary.errors > 1 ? 's have' : ' has') + ' a problem. Fix the file, or tick "Skip the rows with problems" and import the rest.', hasErrors: true };
  const adds = {}; for (const w of p.writes.filter((x) => x.op === 'add')) (adds[w.coll] = adds[w.coll] || []).push({ id: newId(), data: w.data });
  let added = 0, patched = 0;
  for (const [coll, items] of Object.entries(adds)) { const r = await store.importMany(coll, items, false); added += r.added; }
  for (const w of p.writes.filter((x) => x.op === 'patch')) { const r = await store.patch(w.coll, w.id, w.data); if (r !== null) patched++; }
  const batch = { kind: p.kind, fileName: String(input.fileName || '').slice(0, 120), fileHash: p.fileHash, rows: p.rowsInFile, added, updated: patched, skipped: p.summary.skipped, errors: p.summary.errors, total: p.summary.total, asOf: p.summary.asOf || today, by: session.id || session.u || '', at: new Date().toISOString(), mode: p.summary.mode || '', status: 'Applied', awards: p.summary.byGrant.map((g) => g.name).join('; ').slice(0, 300) };
  const batchId = await store.add('financeimports', batch);
  if (audit) audit.add({ user: session.id || session.u, action: 'Data Imported', area: 'Finance import: ' + KINDS[p.kind].label, recordId: batchId, field: 'Rows added / updated', newValue: added + ' / ' + patched + (batch.fileName ? ' from ' + batch.fileName : '') });
  return { ok: true, added, updated: patched, skipped: p.summary.skipped, errors: p.summary.errors, batchId, summary: p.summary };
}

// ---------------------------------------------------------------- do the numbers agree?
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
/**
 * One line of findings per award: where the app and the money disagree, and what that usually means.
 * Severity 3 = fix now, 2 = look at it, 1 = for your information.
 */
function reconcile(store, today) {
  const out = [];
  const lines = flat(store.list('budgetlines')); const inv = flat(store.list('invoices')); const dd = flat(store.list('drawdowns'));
  for (const g of flat(store.list('grants'))) {
    const L = lines.filter((l) => l.grantId === g.id); const I = inv.filter((x) => x.grantId === g.id); const D = dd.filter((x) => x.grantId === g.id);
    const approved = L.reduce((s, l) => s + (+l.approved || 0), 0) || +g.amount || 0;
    const expended = L.reduce((s, l) => s + (+l.expended || 0), 0);
    const spent = +g.spentToDate || 0;
    const drawn = D.filter((x) => x.status !== 'Prepared').reduce((s, x) => s + (+x.amount || 0), 0);
    const unposted = I.filter((x) => !['Posted', 'Paid'].includes(x.status)).reduce((s, x) => s + (+x.amount || 0), 0);
    const flags = []; const add = (sev, text, tab) => flags.push({ sev, text, tab });
    const money0 = (n) => '$' + Math.round(n).toLocaleString('en-US');
    if (approved > 0 && Math.max(spent, expended) > approved) add(3, 'Spending (' + money0(Math.max(spent, expended)) + ') is more than the award or approved budget (' + money0(approved) + '). Stop charging and ask your grants contact before the next invoice.', 'budget');
    for (const l of L) { const lim = (+l.approved || 0) * (1 + (+g.rebudgetPct || 10) / 100); if ((+l.expended || 0) > 0 && (+l.expended || 0) > lim) add(2, '"' + l.category + '" is at ' + money0(+l.expended) + ' against ' + money0(+l.approved || 0) + ' approved. That is over the ' + (+g.rebudgetPct || 10) + '% rebudget limit, so a budget change may need approval.', 'budget'); }
    if (spent > 0 && expended > 0 && Math.abs(spent - expended) / Math.max(spent, expended) > 0.02) add(2, 'Spent to date (' + money0(spent) + ') and the budget lines (' + money0(expended) + ') do not agree. Import the ledger again or fix one of them.', 'budget');
    if (drawn > 0 && spent > 0 && drawn > spent * 1.05) add(2, 'Cash drawn (' + money0(drawn) + ') is more than spent (' + money0(spent) + '). Federal rules expect you to draw close to when you pay (2 CFR 200.305), and the County advance rules may apply.', 'cash');
    if (unposted > 0 && I.some((x) => !['Posted', 'Paid'].includes(x.status) && x.receivedDate && daysBetween(x.receivedDate, today) > 30)) add(2, 'Invoices have waited 30 days or more to be posted, so true spending is higher than the ledger shows.', 'cash');
    const end = g.totalEnd || g.endDate; const start = g.totalStart || g.startDate;
    if (start && end && approved > 0 && spent >= 0) {
      const span = daysBetween(start, end), done = daysBetween(start, today);
      if (span > 60 && done > 0 && done < span) { const time = done / span, money = spent / approved; if (money - time > 0.2) add(2, 'You have spent ' + Math.round(money * 100) + '% of the money with ' + Math.round(time * 100) + '% of the time gone. At this pace the money runs out early.', 'spend'); if (time - money > 0.3 && time > 0.4) add(2, 'You have spent ' + Math.round(money * 100) + '% of the money with ' + Math.round(time * 100) + '% of the time gone. Unspent funds may be returned, so plan the rest.', 'spend'); }
    }
    const asOf = g.financeAsOf || ''; const hasData = spent > 0 || expended > 0 || I.length > 0;
    if (hasData && (!asOf || daysBetween(asOf, today) > 35) && (!end || end >= today)) add(1, asOf ? 'Finance numbers were last imported on ' + asOf + '. They are more than 35 days old.' : 'Finance numbers have never been imported for this award, so they were typed by hand.', 'finimport');
    out.push({ grantId: g.id, grant: g.name, lead: g.programLead || '', approved, spent, expended, drawn, flags: flags.sort((a, b) => b.sev - a.sev) });
  }
  return out;
}

// ---------------------------------------------------------------- blank files people can fill in
const SAMPLE_AWARD = 'SAMPLE Award Name';
function template(kind) {
  const spec = KINDS[kind]; if (!spec) return null;
  const heads = spec.fields.map((f) => f.label.replace(/ \(optional\)/, ''));
  const rows = {
    ledger: [[SAMPLE_AWARD, 'Personnel', '12500.00', '2026-11-30', 'November payroll charged'], [SAMPLE_AWARD, 'Supplies', '830.25', '2026-11-18', 'Office supplies']],
    invoices: [[SAMPLE_AWARD, 'Example Vendor LLC', 'INV-1042', '4200.00', '2026-11-05', '2026-11-09', 'Received', 'Training services']],
    payroll: [[SAMPLE_AWARD, 'Jane Q. Example', 'E-100234', 'Peer Recovery Specialist', 'Nov 2026', '50', '', ''], [SAMPLE_AWARD, 'Sam R. Sample', 'E-100877', 'Program Coordinator', 'Nov 2026', '', '160', '80']],
    drawdowns: [[SAMPLE_AWARD, '2026-11-15', '25000.00', 'Reimbursement request', 'Paid', 'Quarter 1']]
  }[kind];
  return csv.stringify(heads, rows);
}

module.exports = { KINDS, plan, apply, reconcile, template, guessMapping, canImport, canTouch, money, date, period, maskStaff, IMPORT_ROLES };
