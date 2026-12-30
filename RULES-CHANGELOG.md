# Compliance rules: change log

The rules in `app/compliance-rules.js` are written from public sources. They are a planning aid and **have not been reviewed by Cook County Health Grants Finance, Legal, DBMS or the State**. A Grants Admin records an in-house review in Admin > Audit & Security; the app shows the review and its age on the Compliance tab and asks for another after 180 days.

When you change a rule: edit the file, update `META.version` and `META.updated`, add a line here, run `npm test`, and ask the reviewer to look again.

## 2026.12.1 (2026-12-24)

* First version with a version number. Basis: 2 CFR 200 as revised effective October 1, 2024 (de minimis 15% MTDC for awards from that date, equipment threshold $10,000, single audit $1,000,000, FFATA $30,000, pass-through monitoring 200.332, record retention 200.334, cash management 200.305, cost principles 200.4xx); Illinois GATA (30 ILCS 708; 44 Ill. Adm. Code 7000); State SOR program pages; Cook County Financial Management and Monitoring Policy v1.0.
* Where a deadline depends on the award agreement, the app asks for the date instead of assuming one.
