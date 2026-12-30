'use strict';
/**
 * Data inventory for the IT security review and records management.
 *
 * For every sheet the app keeps: what is in it, whether it holds names or email addresses, and what drives how long it
 * must be kept. This describes what the app is built to hold. It is not a records schedule: the retention periods that
 * apply to Cook County Health records come from Records Management and Legal, who must confirm them.
 *
 * Nothing in the app is designed to hold protected health information, Social Security numbers, bank account numbers,
 * salaries or dates of birth. The finance import skips columns that look like those.
 */
const { COLLECTIONS } = require('./schema');

const FIN = 'Financial and program records for a federal, State or County award. Federal minimum: 3 years from the final expenditure report (2 CFR 200.334). State and County rules may be longer.';
const WORK = 'Working planning data. Keep while the award is open and for the same period as the award records it supports.';
const INFO = {
  grants: { holds: 'One row per award: name, funder, dates, amounts, program lead (a name), agreement numbers.', people: 'names', keep: FIN },
  tasks: { holds: 'To-do items for an award with an owner name and due date.', people: 'names', keep: WORK },
  boardmeetings: { holds: 'Board meeting dates and submission cut-offs.', people: 'none', keep: 'Calendar reference. Keep current year plus the prior year.' },
  positions: { holds: 'Positions to hire, by title, FTE and dates. No employee names or salaries are kept for SOR budgets.', people: 'none', keep: WORK },
  requests: { holds: 'Staffing and legal requests and their status.', people: 'names', keep: WORK },
  risks: { holds: 'Risks and issues with an owner name.', people: 'names', keep: WORK },
  obligations: { holds: 'Which compliance items were marked done, by whom, and when.', people: 'emails', keep: FIN },
  settings: { holds: 'Organization settings: UEI, SAM.gov expiry, office contacts, reminder settings, rules review record.', people: 'names', keep: 'Keep the current version. Changes are in the audit log.' },
  budgetlines: { holds: 'Approved and spent amounts by budget category.', people: 'none', keep: FIN },
  invoices: { holds: 'Vendor and subrecipient invoices: party, invoice number, amount, dates.', people: 'none', keep: FIN },
  drawdowns: { holds: 'Cash drawn from the funder: date, amount, method.', people: 'none', keep: FIN },
  timeeffort: { holds: 'Percent of time each person charged to an award, by period. Imports can store initials and the last four of the employee ID instead of names.', people: 'names', keep: FIN },
  reports: { holds: 'Reports due to funders and their status.', people: 'names', keep: FIN },
  measures: { holds: 'Performance measures, targets and actuals (aggregate counts only).', people: 'none', keep: FIN },
  amendments: { holds: 'Award amendments and approvals.', people: 'names', keep: FIN },
  subs: { holds: 'Subrecipient organizations, risk assessments and monitoring dates.', people: 'names', keep: FIN },
  monitoring: { holds: 'Monitoring visit records.', people: 'names', keep: 'At least 3 years from the date (policy sec. VIII). The app refuses to delete earlier.' },
  opps: { holds: 'Funding opportunities being considered.', people: 'none', keep: 'Working data.' },
  templates: { holds: 'Task templates by award type.', people: 'none', keep: 'Working data.' },
  epackages: { holds: 'County expense packages with reviewers and approvers.', people: 'names', keep: 'Approved packages are locked by the app. ' + FIN },
  advelig: { holds: 'Advance eligibility decisions.', people: 'names', keep: FIN },
  advances: { holds: 'Advance requests, decisions and reconciliations.', people: 'names', keep: FIN },
  recoup: { holds: 'Recoupment cases.', people: 'names', keep: FIN },
  meetings: { holds: 'Meeting and monitoring notes.', people: 'names', keep: 'At least 3 years (policy sec. VIII). The app refuses to delete earlier.' },
  insurance: { holds: 'Insurance certificates and waivers.', people: 'none', keep: FIN },
  closeoutrec: { holds: 'Closeout checklists and approvals.', people: 'names', keep: FIN },
  indirectcalc: { holds: 'Indirect cost (MTDC) calculations.', people: 'none', keep: FIN },
  activity: { holds: 'Short activity notes shown in the app ("who changed what").', people: 'names', keep: 'Convenience view. The audit log is the record.' },
  financeimports: { holds: 'One row per finance file imported: who, when, how many rows, totals. The file itself is not kept.', people: 'emails', keep: FIN },
  feedback: { holds: 'Questions, problems and ideas sent through Help & Feedback.', people: 'names', keep: 'Keep until answered, then 1 year.' },
  notifications: { holds: 'Reminder emails sent: subject, recipient address, status. No message body.', people: 'emails', keep: 'Keep 1 year, then delete.' },
  deadlines: { holds: 'Rows the app rebuilds so a Smartsheet automation can send reminders: item, award, due date, status, the program lead\'s email.', people: 'emails', keep: 'Derived data, not a record. Rows disappear when an item is done. Safe to clear; the app rebuilds it.' },
  appusers: { holds: 'Sign-in accounts: email, name, role, password hash (never the password).', people: 'emails', keep: 'Keep while the person has access. Switch off, do not delete, when someone leaves so the audit log still makes sense.' },
  auditlog: { holds: 'Who signed in, changed, downloaded, imported or deleted what, and when. Never passwords.', people: 'emails', keep: 'Keep at least as long as the award records it describes (3 years minimum). Do not edit or delete rows.' }
};

function inventory(store) {
  const rows = store.status();
  const byColl = Object.fromEntries(rows.map((r) => [r.collection, r]));
  return Object.entries(COLLECTIONS).map(([coll, def]) => {
    const i = INFO[coll] || { holds: '', people: 'none', keep: '' };
    return { collection: coll, sheet: def.sheet, rows: byColl[coll] ? byColl[coll].rows : null, holds: i.holds, people: i.people, keep: i.keep, inBackup: !def.hidden, writeOnly: !!def.noCache };
  });
}

module.exports = { inventory, INFO };
