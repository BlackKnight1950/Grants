# Grants Command Center: information for an IT security review

**Status: not reviewed.** This app has not been reviewed or approved by Cook County Health IT, the County Bureau of Technology, DBMS or Legal. This document exists so that a reviewer can do that review quickly. Nothing here is a claim of approval. Where a fact depends on how the app is hosted, the reviewer should confirm it on the host, not take it from this page. A Grants Admin can print the live version of the checks below from **Admin > Audit & Security**.

## 1. What it is

A small web application (Node.js, Express) used by program leads to track awards, deadlines, County forms and finance data. **Smartsheet is the database.** The app keeps a copy in memory and writes changes back to Smartsheet sheets in one folder. There is no other database.

| Piece | Where it runs |
|---|---|
| Web application | A single Render web service (one instance), HTTPS only |
| Data | Smartsheet sheets in one folder, owned by the Smartsheet account whose API token the app uses |
| Front door | A GitHub Pages page that redirects to the Render address |
| Code | A GitHub repository |
| Email (optional) | Not built in. Either a Power Automate HTTP flow (`MAIL_WEBHOOK_URL`) or an SMTP server the County provides (`SMTP_*`). Off until configured |

## 2. Data it holds

The app is designed to avoid the most sensitive categories. Confirm with Legal and Records Management before storing anything that is not listed here.

| Class | Examples | Where | Notes |
|---|---|---|---|
| Award and program data | Award names, amounts, dates, budget lines, deadlines | Smartsheet | The core purpose |
| Names and work emails of app users | Program leads, finance staff | `App Users` sheet | Passwords are stored only as a salted scrypt hash |
| Staff effort records | Initials plus the last four of an employee ID, award, pay period, percent | `Time and Effort` sheet | The import masks names by default. Salary, pay rate, SSN, date of birth and bank columns in an uploaded file are **never read** |
| Audit log | Who signed in, changed, downloaded, imported, or was refused | `App Audit Log` sheet | No passwords, no file contents |
| Reminder log | Who was emailed on which day, with a subject line | `Reminder Emails` sheet | Emails never contain dollar amounts, salaries or staff names |

Not stored by design: Social Security numbers, bank account numbers, health information, salaries, grantee client data. The app has no field for them, and the finance import ignores columns that look like them. If a person types them into a free-text note, the app cannot stop that; this is a training point.

## 3. How people sign in

`AUTH_MODE=accounts`: named accounts created by a Grants Admin. Roles: Grants Admin, Program Lead, Fiscal Lead, Department Leadership, DBMS, Comptroller, OCFO, Grantee, Viewer. A new person must change the initial password at first sign-in. Passwords need 10+ characters, a number or symbol, and may not be a common word (including look-alikes such as `P@ssw0rd`). Repeated failures lock the account for a period. Cookies are HttpOnly, Secure, SameSite. Sessions end after an hour without use (`SESSION_IDLE_MINUTES`) and after 12 hours in any case. **There is no single sign-on, no multi-factor authentication and no integration with County Active Directory.** That is a known gap (section 8).

## 4. Controls that exist in the code

* HTTPS only with HSTS; content security policy with no inline scripts; frames limited to the approved front door; `nosniff`, referrer, permissions and cross-origin opener policies.
* Same-origin check on sign-in and password forms; every data change requires a custom request header and JSON content type.
* Rate limits on all API calls and stricter limits on exports, imports and reminder runs.
* Role checks on the server for every write (not only in the screen). Grants Admin only: accounts, backup, import, remove awards, audit viewer, reminder settings.
* Audit log of sign-ins, record changes, form downloads, data imports, backups, audit exports, reminder runs, setting changes and **refused attempts** (`Access Denied`).
* Settings written by the app (reminders, rules review, security record, import history) cannot be changed through the generic record API.
* CSV and audit exports defuse spreadsheet formulas.
* Secrets are environment variables on the host, never in the repository. `.env`, `seed.json` and exports are excluded from the shipped package.
* Backups and the audit log never include password hashes or the reminder log.

## 5. Data flows

1. Browser to app: HTTPS. Browser holds a signed session cookie. No data is kept in the browser beyond the page.
2. App to Smartsheet: HTTPS with an API access token (held on the host).
3. App to email service: only when configured; one message per person per day with award names, task names and dates.
4. Calendar feed: a long link per person (`/cal/<token>.ics`) readable **without signing in** so Outlook can subscribe. It carries deadline titles and dates, no amounts. Anyone holding the link can read it; links are signed and cannot be guessed, and can be retired by changing `CAL_SECRET`.
5. Help assistant (optional, off without a key): a question typed in the chat window goes from the server to an AI provider (Anthropic by default, or any OpenAI-style service the host names). The key is a host variable and is never sent to the browser. Social Security-style numbers, card-length numbers and birth dates are removed before sending. By default no record data is sent; an administrator can allow a short summary of the selected award (name, dates, what is late; no amounts or staff names). The assistant has no tools and cannot read or change data. The audit log records that a question was asked, not its text. **The County must decide whether that provider is approved for this use.**
6. Optional morning trigger: `POST /cron/digest` with a bearer token, called by a GitHub Actions schedule.

## 6. Third parties

Render (hosting), Smartsheet (data, and the reminder automations if chosen), GitHub (code and scheduled trigger), the email provider, if any, and the AI provider, if the help assistant is switched on. The County should confirm whether each is approved for this class of data.

## 7. What a reviewer can verify quickly

* Run `npm test` (about 300 checks, offline). Run `npm run doctor` with a token to check the Smartsheet connection.
* Sign in as a Grants Admin, open **Admin > Audit & Security**: the self-check reads the real host settings and lists what is and is not locked down.
* `npm audit` for dependency findings (record the output and the date in the review).

## 8. Known gaps and open questions for IT

* No SSO, no MFA, no Active Directory sign-in. Would IT prefer Azure AD in front of the app (header mode is supported) or an approved platform instead of a standalone app?
* No independent penetration test or code review has been done.
* No formal disaster-recovery commitment. Data lives in Smartsheet (its own history and recovery apply). The app's **Backup** button downloads a copy; a Grants Admin should do this on a schedule.
* The calendar feed is reachable without sign-in by design (see section 5).
* The Smartsheet API token belongs to one person's account. A named service account would be better.
* Single instance, in-memory cache: one process, restart clears the cache and it reloads from Smartsheet.
* Data residency and the retention periods for each record type need Records Management and Legal (see `docs/RECORDS.md`).
* Hosting contract, business associate and data-processing questions are for the County, not for this app.
