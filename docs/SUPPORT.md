# Who supports this app

**Fill this in before real use.** The app has no vendor. Support is whoever the County names. A Grants Admin enters the same names in the app (Start Here > Help & Feedback > Who supports this app), which is where users see them; keep this table as the written copy.

| Role | Name and contact | Hours |
|---|---|---|
| Business owner (decides what the app should do) | | |
| App administrator (accounts, backups, reminders) | | |
| Technical contact (hosting, GitHub, Smartsheet token) | | |
| Backup administrator (covers absences) | | |
| Escalation (if the above cannot be reached) | | |

## Everyday runbook

| Symptom | First thing to try | Then |
|---|---|---|
| "Starting up" or a spinner after a quiet period | Wait a minute and refresh. A sleeping host takes time to wake | Check the host status page |
| "Sign-in required" or sent back to sign in | Sign in again. Sessions end after an hour without use | An admin can reset the password in Admin > Users |
| Locked out after wrong passwords | Wait 15 minutes | Admin resets the password |
| Numbers look stale | The app reads Smartsheet every 20 seconds; refresh | Check the Smartsheet sheet directly |
| Smartsheet errors or "rate limit" | Wait a minute | Check the Smartsheet token is current (Admin > Audit & Security shows its age) |
| Reminders not arriving | Start Here > Reminders: is email set up, are reminders on, did it say "Not sent"? | Check spam; check the mail flow; check the GitHub "Daily reminders" run |
| Someone left the team | Admin > Users: switch the account off | Reassign their awards (program lead field) |
| Suspected misuse | Admin > Audit & Security: search the log for the person | Download the log (CSV), tell the County security contact |

## Monthly routine for the app administrator

1. Download a **Backup** and store it with the grant files.
2. Open **Admin > Audit & Security**: clear every red line, read every amber one.
3. Look at Access Denied entries in the audit log.
4. Check that each award has a program lead.
5. Every 6 months: replace the Smartsheet token (record the date), and ask Grants Finance or Legal to review the rules (record the review).

## When something is wrong with the rules

The compliance rules are written from public sources and are a planning aid. If a reviewer finds an error, change `app/compliance-rules.js`, add a line to `RULES-CHANGELOG.md`, bump `META.version`, and run `npm test`.
