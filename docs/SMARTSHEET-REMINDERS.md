# Reminders through Smartsheet automations

## Why use it

Smartsheet sends the email, from the County's own Smartsheet tenant. You do not need a mail server, a Power Automate flow or an SMTP password, and the email is already inside a service the County has approved for this data.

The app's part is to keep one sheet current: **CCH Grants - Deadline Reminders**. Each late or coming-up item is a row, with the program lead's email in the **Send to** column.

## What the app writes

| Column | Meaning |
|---|---|
| Item | What to do (for example "Time and effort certification, Nov 2026") |
| Award | The award's name |
| Kind | Compliance, Task, Report, Time and effort, Form or Finance |
| Due | The date |
| Status | `Late` or `Due soon` |
| Send to | The program lead's email (a Smartsheet contact column) |
| Program lead | The name on the award |
| Nudge on | For late items, the next Monday. The app moves it forward the day after it passes |
| Open in the app | The app's address (needs `APP_URL` set on the host) |
| Grant ID, Item key | For the app's own use. Do not edit |

Rows hold award names, tasks and dates. They never hold dollar amounts, salaries or staff names. Finance items say only "needs a look".

Rows appear when an item is due within 14 days or is late. A finished item's row is deleted at the next update (hourly while the app is awake, and each morning if the GitHub "Daily reminders" workflow is set up).

Who gets a row: the person whose name or email matches the **program lead** on the award, unless they switched their reminders off. Awards with no program lead go to the address in Start Here > Reminders > "Send awards with no program lead to", or if that is empty, to a Grants Admin.

## One-time setup (about ten minutes)

Smartsheet's API lets an app read, change and delete automation rules but **not create them**, so someone with Admin or Owner access to the sheet creates them once.

1. In the app: Start Here > Reminders. Set **How are reminders sent?** to "Smartsheet automation", tick "Send the morning emails", press **Save settings**, then **Update the sheet now**. The sheet is created in your Smartsheet folder if it is not there yet.
2. Open the sheet in Smartsheet (the link is on that page). Choose **Automation > Create a workflow**.
3. Make three workflows. Use "Remind someone" or "Alert someone", whichever your plan offers.

| Workflow | Trigger | Condition | Send to | Include |
|---|---|---|---|---|
| 3 days before | A date is reached: **Due**, 3 days before | Status is "Due soon" | The contacts in **Send to** | Item, Award, Due, Open in the app |
| On the day | A date is reached: **Due**, 0 days before | Status is "Due soon" | **Send to** | Item, Award, Due, Open in the app |
| Weekly while late | A date is reached: **Nudge on**, 0 days | Status is "Late" | **Send to** | Item, Award, Due, Open in the app |

4. Back in the app, press **Check that the automation exists**. It lists the rules Smartsheet reports as switched on.
5. Add yourself as a test: give a task on your own award a due date three days from now, press **Update the sheet now**, and see that the email arrives.

## Honest limits

* **The app cannot see whether the emails go out.** It can only list the rules. Smartsheet decides if and when it sends. Check the first week.
* **Timing is Smartsheet's.** Date triggers run on Smartsheet's schedule in the sheet owner's time zone, not at the hour chosen in the app. That setting applies only to emails the app sends itself.
* **The sheet is only as current as the last update.** If the host is asleep, new items do not reach the sheet until it wakes. Items already in the sheet still trigger, because the dates are in Smartsheet. Set up the GitHub "Daily reminders" workflow (see README) so the app is woken each weekday morning.
* **Weekly nudges are weekly.** A late item reminds on Mondays, not daily. Change the **Nudge on** logic in `lib/notify.js` if you want something else.
* **Smartsheet's email limits and plan features apply.** Which automation actions you have depends on your Smartsheet plan.
* **Editing the sheet by hand is overwritten.** The app rewrites rows to match its data. Add your own columns if you like; do not rename the ones above.
* **The sheet is derived data.** It is not in the app's backups and can be rebuilt with **Update the sheet now**.

## Using both

"Both" fills the sheet and also sends the app's own email digest (needs `MAIL_WEBHOOK_URL` or SMTP). That is useful while you check the Smartsheet automation, but people would get two emails, so switch to one after the check.
