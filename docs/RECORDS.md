# Records and retention

**This page is a starting inventory, not a retention schedule.** Nobody at Cook County Health Records Management or Legal has approved it. The periods below are the federal floor in 2 CFR 200.334 (generally three years after the final financial report is submitted, longer in some cases such as audits or litigation). The County and State may require longer. **Confirm the period for each record type with Records Management and Legal, and do not delete award records on the strength of this page.**

A live copy of this inventory, with record counts, is in **Admin > Audit & Security > Data inventory** and can be printed.

| What | Where it lives | Contains people? | Suggested approach until confirmed |
|---|---|---|---|
| Awards, budget lines, invoices, drawdowns, reports | Smartsheet sheets "CCH Grants - ..." | Names of leads and vendors | Keep. Do not delete. Use **Remove Awards** only for test or duplicate awards, after a backup |
| Time and effort | `Time and Effort` | Initials and ID tail | Keep with the award. Certified entries are locked in the app |
| Audit log | `App Audit Log` | Work emails | Keep at least as long as the award records. Never edit it by hand |
| Reminder log | `Reminder Emails` | Work emails | Operational; short retention is reasonable once Records agrees |
| Feedback | `Help and Feedback` | Name of sender | Operational |
| App accounts | `App Users` | Names, emails, password hashes | Switch off (do not delete) when someone leaves, so history still names them |
| Finance import history | `Finance Imports` | File name and counts only, not file contents | Keep with the award |

**Legal hold.** If Legal tells you to preserve records, stop using Remove Awards and stop any manual deletion, download a Backup, and ask the Smartsheet owner to preserve the folder.

**Uploaded files are not stored.** The finance import reads a file in the browser session and keeps only the resulting figures and a fingerprint (to catch repeats). The original file stays wherever the person saved it, which may itself be a record.
