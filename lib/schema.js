'use strict';
/**
 * One Smartsheet sheet per collection. Every field the app uses gets a real column,
 * so people can also read, filter and report on the data inside Smartsheet.
 *
 * Field kinds
 *   text   -> TEXT_NUMBER, always read back as a string
 *   number -> TEXT_NUMBER, read back as a number (blank = null)
 *   date   -> DATE (YYYY-MM-DD, blank = '')
 *   check  -> CHECKBOX (true/false)
 *   json   -> TEXT_NUMBER holding JSON (nested data such as the monthly spend plan)
 *   contact-> CONTACT_LIST (an email address Smartsheet automations can send to; read back as the email text)
 *
 * Two extra columns are added to every sheet:
 *   "_id"    the record id the app uses (do not edit)
 *   "_extra" JSON for any field the app adds in the future (do not edit)
 *
 * The first field of each collection becomes the sheet's primary column.
 * Column titles are the link between the app and the sheet: do not rename or delete them.
 * Adding your own columns, reordering, hiding, filtering, formatting and sharing are all safe.
 */
const f = (key, kind, title, extra) => Object.assign({ key, kind, title }, extra || {});
const T = (key, title) => f(key, 'text', title);
const N = (key, title) => f(key, 'number', title);
const D = (key, title) => f(key, 'date', title);
const C = (key, title) => f(key, 'check', title);
const J = (key, title, dflt) => f(key, 'json', title, { dflt });
const E = (key, title) => f(key, 'contact', title);

const COLLECTIONS = {
  grants: { sheet: 'Grants', primaryTitle: 'Grant', fields: [
    T('name', 'Grant'), T('funder', 'Funder'), T('tier', 'Tier'), T('sponsor', 'Sponsor'), T('manager', 'Project manager'),
    N('amount', 'Award amount'), N('spentToDate', 'Spent to date'),
    D('startDate', 'Period start'), D('endDate', 'Period end'), D('totalStart', 'Award start'), D('totalEnd', 'Award end'), D('noaDate', 'NOA date'),
    C('hiring', 'Needs hiring'), C('existing', 'Existing staff'), C('subs', 'Subrecipients'), C('subs150', 'Contracts over $150k'),
    T('mode', 'Planning mode'), D('nextReport', 'Next report due'), T('nextReportType', 'Next report type'),
    T('boardNote', 'Board note'), T('continuity', 'Continuity plan'), T('notes', 'Notes'),
    N('periodBudget', 'Period budget'), N('rebudgetPct', 'Rebudget threshold %'), N('indirectRate', 'Indirect rate %'), N('personnelBudget', 'Personnel budget'),
    T('createdAt', 'Created'), J('dependsOn', 'Depends on (JSON)', []), J('spend', 'Monthly spend plan (JSON)', {}),
    // County Financial Management & Monitoring Policy profile
    T('fundSource', 'Fund source'), T('agreementType', 'Agreement type'), D('agreementEffective', 'Agreement effective'), T('policyApplies', 'Policy applies (Auto/Yes/No)'),
    C('countyBoard', 'Also needs Cook County Board'), N('riskScore', 'Self-assessment score'), T('awardRef', 'NOFO / CSFA / agreement #'), T('indirectOption', 'Indirect cost option'), C('indirectApproved', 'Indirect approval on file'), N('fringeFlat', 'Fringe flat $ per FTE'), N('fringePct', 'Fringe % of salary'),
    T('cchRole', 'CCH role under policy'), T('payMethod', 'Payment method'), T('programNo', 'County GL program #'), T('granteeName', 'Grantee on County forms'), T('granteeUei', 'Grantee UEI'), T('supplierId', 'Grantee supplier ID'), T('finalRisk', 'Final risk level (Comptroller)'), D('finalRiskDate', 'Final risk set'),
    // Federal, State (GATA) and program profile
    D('financeAsOf', 'Finance data as of'),
    T('programLead', 'Program lead'), T('programType', 'Program type'), T('federalFlow', 'Federal money involved'), T('fedAgency', 'Federal agency'), T('aln', 'Assistance Listing (ALN)'), T('fain', 'Federal award ID (FAIN)'), T('passThrough', 'Pass-through entity'), T('csfaNo', 'State CSFA number')
  ] },
  tasks: { sheet: 'Tasks', primaryTitle: 'Task', fields: [
    T('title', 'Task'), T('grantId', 'Grant ID'), T('track', 'Track'), T('owner', 'Owner'), D('due', 'Due'), C('gate', 'Decision gate'), C('done', 'Done'), D('doneAt', 'Done on')
  ] },
  boardmeetings: { sheet: 'Board Meetings', primaryTitle: 'Meeting date', fields: [
    T('date', 'Meeting date'), D('submitBy', 'Submission cutoff'), T('note', 'Note'),
    T('body', 'Body'), D('budgetOccCutoff', 'Budget & OCC review'), D('ocpoCutoff', 'OCPO review'), D('commissionerCutoff', 'Commissioner main agenda'), D('agendaDate', 'Agenda distributed'), D('lastItems', 'Last new items'), D('committeeDate', 'Committee date')
  ] },
  positions: { sheet: 'Positions', primaryTitle: 'Position', fields: [
    T('title', 'Position'), T('grantId', 'Grant ID'), N('fte', 'FTE'), N('salary', 'Salary'), N('fringe', 'Fringe %'), N('fringeFlat', 'Fringe flat $/FTE'), D('needBy', 'Need by'), D('start', 'Expected start'), T('status', 'Status')
  ] },
  requests: { sheet: 'Requests', primaryTitle: 'Request', fields: [
    T('summary', 'Request'), T('grantId', 'Grant ID'), T('type', 'Type'), D('neededBy', 'Needed by'), D('submittedAt', 'Submitted'), T('ref', 'Reference #'), T('status', 'Status'), N('estCost', 'Estimated cost')
  ] },
  risks: { sheet: 'Risks', primaryTitle: 'Risk or issue', fields: [
    T('title', 'Risk or issue'), T('grantName', 'Grant or project'), T('type', 'Type'), T('statement', 'Statement'), T('prob', 'Probability'), T('impact', 'Impact'),
    T('owner', 'Owner'), T('response', 'Response'), T('plan', 'Action plan'), D('trigger', 'Trigger date'), T('status', 'Status'), D('lastReviewed', 'Last reviewed'), D('logged', 'Logged')
  ] },
  obligations: { sheet: 'Obligations', primaryTitle: 'Obligation', fields: [
    T('title', 'Obligation'), T('grantId', 'Grant ID'), T('key', 'Rule key'), T('period', 'Period'), D('doneAt', 'Done on'), T('by', 'Recorded by'), T('note', 'Note'), C('na', 'Not applicable')
  ] },
  settings: { sheet: 'Settings', primaryTitle: 'Setting', fields: [] }, // whole document lives in _extra; primary = id
  budgetlines: { sheet: 'Budget Lines', primaryTitle: 'Category', fields: [
    T('category', 'Category'), T('grantId', 'Grant ID'), N('approved', 'Approved'), N('current', 'Current plan'), N('expended', 'Expended'), N('encumbered', 'Encumbered'), C('inBase', 'In indirect base'), T('note', 'Allowable-use note'), T('narrative', 'Budget narrative')
  ] },
  invoices: { sheet: 'Invoices', primaryTitle: 'Vendor or subrecipient', fields: [
    T('party', 'Vendor or subrecipient'), T('grantId', 'Grant ID'), T('invoiceNo', 'Invoice #'), N('amount', 'Amount'), D('invDate', 'Invoice date'), D('receivedDate', 'Received'), T('status', 'Status'), T('note', 'Note'), T('importKey', 'Import key')
  ] },
  drawdowns: { sheet: 'Drawdowns', primaryTitle: 'Date', fields: [
    T('date', 'Date'), T('grantId', 'Grant ID'), N('amount', 'Amount'), T('method', 'Method'), T('status', 'Status'), T('note', 'Note'), T('importKey', 'Import key')
  ] },
  timeeffort: { sheet: 'Time and Effort', primaryTitle: 'Staff member', fields: [
    T('staff', 'Staff member'), T('grantId', 'Grant ID'), T('role', 'Role'), N('pct', '% on grant'), T('period', 'Certification period'), D('due', 'Due'), T('status', 'Status'), D('certifiedAt', 'Certified on'), T('importKey', 'Import key')
  ] },
  reports: { sheet: 'Reports', primaryTitle: 'Report', fields: [
    T('name', 'Report'), T('grantId', 'Grant ID'), T('freq', 'Frequency'), D('due', 'Due'), T('owner', 'Owner'), T('status', 'Status'), D('submittedAt', 'Submitted')
  ] },
  measures: { sheet: 'Performance Measures', primaryTitle: 'Measure', fields: [
    T('name', 'Measure'), T('grantId', 'Grant ID'), T('unit', 'Unit'), N('target', 'Target'), N('actual', 'Actual'), T('period', 'Period'), T('note', 'Note')
  ] },
  amendments: { sheet: 'Amendments', primaryTitle: 'Request', fields: [
    T('description', 'Request'), T('grantId', 'Grant ID'), T('type', 'Type'), D('neededBy', 'Decision needed by'), N('leadDays', 'Funder lead (days)'), D('submittedAt', 'Submitted'), T('status', 'Status'), D('approvedAt', 'Decision date')
  ] },
  subs: { sheet: 'Subrecipients', primaryTitle: 'Subrecipient', fields: [
    T('name', 'Subrecipient'), T('grantId', 'Grant ID'), T('uei', 'UEI'), N('amount', 'Subaward amount'), D('start', 'Start'), D('end', 'End'), T('risk', 'Risk'), D('riskDate', 'Risk assessed'),
    N('monitorFreq', 'Monitor every (months)'), D('lastMonitored', 'Last monitored'), T('agreementStatus', 'Agreement status'), T('notes', 'Notes'),
    D('samCheck', 'Exclusion check (SAM.gov)'), T('auditStatus', 'Single audit status'), D('auditReviewed', 'Audit reviewed'), D('ffataReported', 'FFATA reported')
  ] },
  monitoring: { sheet: 'Monitoring', primaryTitle: 'Review date', fields: [
    T('date', 'Review date'), T('grantId', 'Grant ID'), T('subId', 'Subrecipient ID'), T('type', 'Type'), T('findings', 'Findings'), D('followUpDue', 'Follow-up due'), T('status', 'Status')
  ] },
  opps: { sheet: 'Opportunities', primaryTitle: 'Opportunity', fields: [
    T('name', 'Opportunity'), T('funder', 'Funder'), T('nofo', 'NOFO or ALN'), D('deadline', 'Application due'), D('estAward', 'Est. award date'), N('amount', 'Request'), N('prob', 'Win %'),
    T('status', 'Stage'), T('lead', 'Lead'), N('termMonths', 'Term (months)'), C('hiring', 'Needs hiring'), C('existing', 'Existing staff'), C('subs', 'Subrecipients'), C('subs150', 'Contracts over $150k'),
    N('match', 'Match required %'), N('orate', 'Indirect rate %'), J('approvals', 'Sign-offs (JSON)', {}), J('obudget', 'Budget builder (JSON)', {})
  ] },
  templates: { sheet: 'Templates', primaryTitle: 'Template', fields: [
    T('name', 'Template'), T('funder', 'Funder'), T('tier', 'Tier'), N('termMonths', 'Term (months)'), C('hiring', 'Needs hiring'), C('existing', 'Existing staff'), C('subs', 'Subrecipients'), C('subs150', 'Contracts over $150k'),
    T('reportsText', 'Reports'), T('splitText', 'Budget split')
  ] },
  // ---- County Financial Management & Monitoring Policy (v1.0) ----
  epackages: { sheet: 'Expense Packages', primaryTitle: 'Package', fields: [
    T('title', 'Package'), T('grantId', 'Grant ID'), T('period', 'Reporting month'), T('status', 'Status'), C('zeroActivity', 'Zero-activity month'),
    T('preparedBy', 'Prepared by'), D('submittedAt', 'Submitted'), T('cfoName', 'Grantee CFO'), C('cfoCertified', 'CFO certified'),
    T('programReviewer', 'Program Lead reviewer'), D('programReviewedAt', 'Program Lead reviewed'), T('fiscalApprover', 'Fiscal Lead approver'), D('fiscalApprovedAt', 'Fiscal Lead decision'),
    T('returnedBy', 'Returned by'), D('returnedAt', 'Returned'), T('returnReason', 'Return reason'), D('resubmittedAt', 'Resubmitted'),
    N('amount', 'Total reported'), N('indirectClaimed', 'Indirect claimed'), J('chk', 'Contents checklist (JSON)', {}), J('rev', 'Review checklist (JSON)', {}), T('note', 'Note')
  ] },
  advelig: { sheet: 'Advance Eligibility', primaryTitle: 'Eligibility', fields: [
    T('title', 'Eligibility'), T('grantId', 'Grant ID'), N('fy', 'Fiscal year'), T('method', 'Method'), N('eligibleBase', 'Eligible budgeted costs'), N('fyBudget', 'Total fiscal-year budget'), C('nonprofitOver500k', 'Nonprofit over $500k revenue'),
    D('formSubmittedAt', 'Form submitted'), T('refNo', 'DBMS reference / form ID'), T('status', 'Status'), D('decidedAt', 'Decided'), T('decidedBy', 'Decided by'), T('note', 'Note')
  ] },
  advances: { sheet: 'Advances', primaryTitle: 'Advance', fields: [
    T('title', 'Advance'), T('grantId', 'Grant ID'), N('fy', 'Fiscal year'), T('method', 'Method'), D('requestedAt', 'Requested'), N('amount', 'Amount'), T('purpose', 'Purpose'), D('plannedIssue', 'Planned issue date'),
    D('programLeadReviewAt', 'Program Lead reviewed'), T('programLeadBy', 'Program Lead'), D('fiscalLeadReviewAt', 'Fiscal Lead reviewed'), T('fiscalLeadBy', 'Fiscal Lead'),
    T('dbmsDecision', 'DBMS decision'), D('dbmsDecidedAt', 'DBMS decided'), T('dbmsBy', 'DBMS approver'), D('comptrollerNotifiedAt', 'Comptroller notified'),
    D('issuedAt', 'Issued'), N('liquidated', 'Reconciled to expenses'), N('returned', 'Returned'), D('reconciledAt', 'Reconciled'), T('lateApproval', 'DBMS approval for a request in the last 9 months'), T('note', 'Note')
  ] },
  recoup: { sheet: 'Recoupment', primaryTitle: 'Recoupment', fields: [
    T('title', 'Recoupment'), T('grantId', 'Grant ID'), T('advanceId', 'Advance ID'), T('explanation', 'Basis explanation'), T('paymentRef', 'Payment dates and identifiers'), T('acctRef', 'Accounting reference'), T('repayMethod', 'Repayment method'), T('type', 'Type'), N('fy', 'Fiscal year'), D('determinedAt', 'Determined'), N('amount', 'Amount'),
    D('initiatedAt', 'Repayment request issued'), N('receivedAmount', 'Received'), D('receivedAt', 'Received on'),
    C('noticeComptroller', 'Comptroller notified'), C('noticeDbms', 'DBMS notified'), C('noticeLegal', 'Dept Legal notified'), C('noticeOcfo', 'OCFO notified'), T('status', 'Status'), T('note', 'Note')
  ] },
  meetings: { sheet: 'Monitoring Meetings', primaryTitle: 'Meeting', fields: [
    T('title', 'Meeting'), T('grantId', 'Grant ID'), T('subId', 'Subrecipient ID'), D('date', 'Date'), T('type', 'Type'), T('attendees', 'Attendees'), T('notes', 'Notes'), T('followUps', 'Follow-ups'), D('followUpDue', 'Follow-up due'), T('status', 'Status')
  ] },
  insurance: { sheet: 'Insurance', primaryTitle: 'Party', fields: [
    T('party', 'Party'), T('grantId', 'Grant ID'), T('coverage', 'Coverage'), T('carrier', 'Carrier'), T('policyNo', 'Policy #'), D('executedAt', 'Agreement executed'), D('certReceivedAt', 'Certificate received'), D('effective', 'Effective'), D('expires', 'Expires'),
    T('status', 'Status'), T('waiverReason', 'Waiver justification'), D('riskMgmtAt', 'Risk Management consulted'), D('legalAt', 'Department Legal consulted'), D('fiscalAgentOcfoAt', 'OCFO approved fiscal agent'), D('fiscalAgentDocAt', 'Fiscal agent arrangement documented'), D('waiverRequestedAt', 'Waiver requested'), T('waiverDecision', 'Waiver decision'), T('waiverApprover', 'Waiver approver'), T('fiscalAgent', 'Fiscal agent'), D('lapseReportedAt', 'Lapse reported'), T('note', 'Note')
  ] },
  closeoutrec: { sheet: 'Closeout Records', primaryTitle: 'Closeout', fields: [
    T('title', 'Closeout'), T('grantId', 'Grant ID'), T('trigger', 'Trigger'), D('periodEnd', 'Period of performance end'), J('steps', 'Steps (JSON)', {}), T('granteeName', 'Grantee'), T('fileName', 'SharePoint file name'), D('uploadedAt', 'Uploaded'), T('deviation', 'Approved deviation (DBMS)'), T('outcomesMet', 'Outcomes achieved'), T('outcomesNote', 'Outcome explanation'), T('issuesNote', 'Noncompliance and resolution'), T('note', 'Note')
  ] },
  indirectcalc: { sheet: 'Indirect Calculations', primaryTitle: 'Calculation', fields: [
    T('title', 'Calculation'), T('grantId', 'Grant ID'), T('period', 'Reporting month'),
    N('personnel', 'Salaries and wages'), N('fringe', 'Fringe benefits'), N('supplies', 'Materials and supplies'), N('travel', 'Travel'), N('training', 'Training'), N('contracts', 'Contracts and services'), N('consultants', 'Consultants'), N('otherDirect', 'Other direct'), N('marketing', 'Marketing and outreach'),
    N('equipment', 'Equipment'), N('capital', 'Capital'), N('rent', 'Rent'), N('participant', 'Participant support'), N('patient', 'Patient-care charges'), N('tuition', 'Tuition and fellowships'), N('utilities', 'Utilities, phone and internet'), N('technology', 'Technology and equipment'), N('unspecAdmin', 'Unspecified administrative costs'),
    J('subawards', 'Subaward spend by subrecipient (JSON)', {}), N('claimed', 'Indirect claimed'), N('creditApplied', 'Credit applied'), T('creditPeriod', 'Credit applied on report'), T('note', 'Note')
  ] },
  activity: { sheet: 'Activity Log', primaryTitle: 'What happened', fields: [
    T('text', 'What happened'), T('ts', 'Timestamp'), T('user', 'User'), T('grantId', 'Grant ID')
  ] },
  // ---- Sign-in (AUTH_MODE=accounts). Same shape as the CCH Legal app's "Legal App Users" and "Legal App Audit Log".
  // "hidden" = never sent to the browser or included in exports/imports. "noCache" = write-only (rows are not held in memory).
  financeimports: { sheet: 'Finance Imports', primaryTitle: 'File', fields: [
    T('fileName', 'File'), T('kind', 'Kind'), T('at', 'Imported at'), T('by', 'Imported by'), N('rows', 'Rows in file'), N('added', 'Added'), N('updated', 'Updated'), N('skipped', 'Skipped'), N('errors', 'Problems'),
    N('total', 'Total amount'), D('asOf', 'Data as of'), T('mode', 'Mode'), T('status', 'Status'), T('awards', 'Awards'), T('fileHash', 'File fingerprint')
  ] },
  notifications: { sheet: 'Reminder Emails', primaryTitle: 'Subject', hidden: true, fields: [
    T('subject', 'Subject'), T('to', 'To'), T('at', 'When'), D('day', 'Day'), T('status', 'Status'), T('via', 'Sent through'), N('items', 'Items'), N('late', 'Late'), T('error', 'Error'), T('kind', 'Kind')
  ] },
  // Rows the app keeps current so a Smartsheet automation can send the reminder emails. Derived data: safe to rebuild, not in backups.
  deadlines: { sheet: 'Deadline Reminders', primaryTitle: 'Item', hidden: true, fields: [
    T('title', 'Item'), T('award', 'Award'), T('kind', 'Kind'), D('due', 'Due'), T('status', 'Status'), E('email', 'Send to'), T('person', 'Program lead'), D('nudgeOn', 'Nudge on'), T('link', 'Open in the app'), T('grantId', 'Grant ID'), T('key', 'Item key')
  ] },
  feedback: { sheet: 'Help and Feedback', primaryTitle: 'Message', fields: [
    T('message', 'Message'), T('kind', 'Kind'), T('page', 'Page'), T('by', 'From'), T('at', 'Sent'), T('status', 'Status'), T('reply', 'Reply')
  ] },
  appusers: { sheet: 'App Users', primaryTitle: 'Email', hidden: true, fields: [
    T('email', 'Email'), T('name', 'Name'), T('hash', 'Password Hash'), T('role', 'Role'), C('active', 'Active'),
    D('lastLogin', 'Last Login'), D('passwordChanged', 'Password Changed'), C('forceReset', 'Force Password Reset'), T('notify', 'Email reminders'), D('lastDigest', 'Last reminder email')
  ] },
  auditlog: { sheet: 'App Audit Log', primaryTitle: 'Timestamp', hidden: true, noCache: true, fields: [
    T('ts', 'Timestamp'), T('user', 'User Email'), T('action', 'Action'), T('area', 'Area'), T('recordId', 'Record ID'), T('field', 'Field'), T('oldValue', 'Old Value'), T('newValue', 'New Value')
  ] }
};

const ID_COL = '_id';
const EXTRA_COL = '_extra';
const MAX_CELL = 4000;
const ZWSP = '​'; // guards against text that Smartsheet would read as a formula

function colType(kind) { return kind === 'date' ? 'DATE' : kind === 'check' ? 'CHECKBOX' : kind === 'contact' ? 'CONTACT_LIST' : 'TEXT_NUMBER'; }

/** Columns for a brand-new sheet, primary first. */
function newSheetColumns(spec) {
  const cols = [{ title: spec.primaryTitle, type: 'TEXT_NUMBER', primary: true, width: 220 }];
  for (const fd of spec.fields) {
    if (fd.title === spec.primaryTitle) continue;
    cols.push({ title: fd.title, type: colType(fd.kind), width: fd.kind === 'check' ? 90 : 150 });
  }
  cols.push({ title: ID_COL, type: 'TEXT_NUMBER', width: 130 });
  cols.push({ title: EXTRA_COL, type: 'TEXT_NUMBER', width: 160 });
  return cols;
}

class LimitError extends Error {}

function encode(fd, v) {
  // returns {clear:true} or {value}
  if (fd.kind === 'check') return { value: v === true || v === 'true' };
  if (v === undefined || v === null || v === '') return { clear: true };
  if (fd.kind === 'number') { const n = Number(v); return Number.isFinite(n) ? { value: n } : { clear: true }; }
  if (fd.kind === 'date') { const s = String(v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? { value: s } : { clear: true }; }
  if (fd.kind === 'json') { const s = JSON.stringify(v); return guard(fd.title, s); }
  return guard(fd.title, String(v));
}
function guard(title, s) {
  if (s.length > MAX_CELL - 1) throw new LimitError('"' + title + '" is too long for a Smartsheet cell (' + s.length + ' of ' + MAX_CELL + ' characters).');
  return { value: /^[=]/.test(s) ? ZWSP + s : s };
}
function decode(fd, raw) {
  if (fd.kind === 'check') return raw === true;
  if (raw === undefined || raw === null || raw === '') {
    if (fd.kind === 'number') return null;
    if (fd.kind === 'json') return clone(fd.dflt);
    return '';
  }
  if (fd.kind === 'number') { const n = Number(raw); return Number.isFinite(n) ? n : null; }
  if (fd.kind === 'date') return String(raw).slice(0, 10);
  let s = String(raw); if (s.charCodeAt(0) === 0x200b) s = s.slice(1);
  if (fd.kind === 'json') { try { return JSON.parse(s); } catch (e) { return clone(fd.dflt); } }
  return s;
}
const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));

module.exports = { COLLECTIONS, ID_COL, EXTRA_COL, MAX_CELL, ZWSP, newSheetColumns, encode, decode, colType, LimitError, clone };
