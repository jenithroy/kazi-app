# Automating the accountant's job — Kazi Manufacturing

_Drafted 2026-12-06 · PLAN ONLY, nothing built from this file yet._

The goal: the business owner runs the money side on his own, with the system doing the typing, matching, chasing,
calculating and preparing. People are kept for work that needs hands or taste (stitching, creative work).

**How sure is this file?** Three kinds of statement are mixed in it, and each is marked:

- **[SEEN]** read in the app's code or the live database today.
- **[INFERRED]** what an accountant normally does in a Nepali manufacturing company. I have not watched Deepa work.
- **[CHECK]** a Nepal tax or legal rule from my general knowledge. It must be confirmed with the company's auditor
  before anything is built on it (rates, deadlines and forms change every budget year).

The biggest gap in this file is section 2. The app shows what Deepa types into the website. It does not show what she
does on paper, in the bank, at the tax office or with the auditor. Section 9 is a list of questions for a day sitting
next to her.

---

## 1. The idea in one picture

An accountant's day is five jobs, and only the last is really "judgement":

```
  PAPER / BANK / CUSTOMERS            THE SYSTEM                         THE OWNER
  ------------------------            ----------                         ---------
  supplier bills, receipts   ---> 1. CAPTURE   (read it, fill the form)       |
  bank alerts, statements    ---> 2. MATCH     (this payment = that bill)     |
  attendance, orders         ---> 3. CALCULATE (pay, VAT, tax, profit)        |
                                  4. PREPARE   (registers, returns, slips)    |
                                  5. CHASE     (overdue invoices, missing     |
                                               bills, deadlines)              |
                                         |                                    |
                                         +---> "Money Desk": ONE short list --+--> approves / decides
                                               of only what needs a human
```

Today Deepa does 1 to 5 by hand and the website is her notebook. The plan is to move 1 to 5 into the system and leave
the owner with the **exception list**: the 5 to 15 things a day the system could not settle by itself.

**Four levels of automation, used through this file:**

| Level | Meaning | Example |
|---|---|---|
| L0 | A person types it | Today: an expense typed from a paper bill |
| L1 | The system fills it in, a person checks it | Photo of a bill becomes a filled purchase form |
| L2 | The system does it, the owner approves with one tap | Payroll run for the month, ready to approve |
| L3 | The system does it alone, and only exceptions reach a person | Bank credit matched to its invoice and the payment recorded |

Nothing should start at L3. Each duty climbs L0 to L1 to L2 to L3 only after it has been right for a month or two.

---

## 2. What the accountant does today

### 2.1 What the app says she does [SEEN]

The Roles & Duties page (`src/lib/roles.js`) lists four duties for the Accountant position:

| Duty | How often | Where on the site |
|---|---|---|
| Enter expenses and attach the VAT bill | Daily | Finance, Expenses and VAT bills |
| Raise invoices and record payments as they land | Per order, same day money arrives | Billing |
| Post journal entries for anything that is not a plain expense | As they arise | Finance, Journal |
| Run payroll and issue salary slips | Monthly | Employees, Payroll |

Her dashboard (`AccountantDash`) shows money in, money out, what is owed and the budget requests waiting.

### 2.2 What the site already has [SEEN]

| Area | Page | What it does today |
|---|---|---|
| Selling | Sales, Customers | Orders, who owes what, who is late |
| Documents | Billing | VAT invoices, challans, quotations, A4 print, numbers per fiscal year, record payment, a "sales return" field (record only) |
| Buying | Purchases | Supplier bills, VAT flag, items; the VAT tab lists purchases that still need a filed bill |
| Spending | Finance, Expenses | Expenses with payment method, "Mark paid" |
| Books | Finance, Journal, Ledger, Day book, Balance sheet, Profit and loss, Order P&L | Built from the records above, nothing typed twice. Ledger follows the accountant's notebook layout |
| Bank | Finance, Bank | Bank alerts arrive by email into the database by themselves (money in and out). A bank line can start an expense |
| People money | Payroll | Monthly run, salary slips, TDS rate per person, bonuses, overtime, late rules from 2026-12-01 |
| Approvals | Budget | Requests to the directors; invoice numbers for budget requests (new this week) |
| Dates | everywhere | A.D. and B.S. dates, Nepali fiscal year |
| History | change log | Who changed what, on the finance tables (migration 0076, live) |
| Ask | Kazi (chat helper) | Answers questions from the data. Its lookups are read-only and cover orders, stock, money owed, attendance and tasks, not the books |

### 2.3 What is not there yet [SEEN: searched the code, nothing found]

| Missing | Why it matters |
|---|---|
| VAT return / IRD registers (sales register, purchase register) | The monthly filing is typed from the books by hand |
| Credit notes and locked invoices | An issued invoice can still be edited; the July 2026 compliance plan flagged this as the largest legal gap |
| Reading a bill from a photo | Every bill is typed |
| Matching a bank credit to the invoice it pays | Deepa does it by eye, and the bank feed has already shown gaps (see 2.4) |
| Reminders to customers who are late | Customers page shows who is late; nobody is told |
| Period close / lock | Last month's figures can still change |
| Trial balance, depreciation, accruals | The books are cash-style records plus a journal, not a closing routine |
| Anything that talks to the IRD portal (CBMS) | Not needed until the turnover threshold [CHECK] |

NEPAL_COMPLIANCE_PLAN.md (July 2026) covers invoice locking, credit notes, registers and CBMS in detail. It was written
for the old Firestore version of the app, so its phase numbers are stale but its rules are still the reference. This
file does not repeat it; it says **where those pieces fit in the owner's workflow**.

### 2.4 A live example of why matching matters [SEEN, 2 Dec 2026]

The bank feed missed about Rs 85,945 of money coming in, between 29 Nov and 1 Dec, plus two small debits. The alert
emails either never arrived or went to Spam. The balance printed on the next alert is what exposed it. An accountant
catches this by comparing the bank statement with the books at month end. The system can catch it the same day by
checking that each alert's balance continues from the last. That one check is the model for most of this plan:
**let the system compare two sources and raise its hand when they disagree.**

### 2.5 What she probably does that the site cannot see [INFERRED, all to confirm]

- Receives paper: supplier bills, VAT bills, receipts, cheques, bank statements, challans signed by customers.
- Files and keeps those papers (Nepal expects bills to be kept for years [CHECK how many]).
- Pays suppliers and staff (cash, cheque, bank transfer, eSewa, which `payment method` hints at).
- Files the monthly VAT return and deposits TDS on the IRD portal, and the annual income tax return [CHECK dates].
- Deals with SSF / provident fund and the labour office if the company is enrolled.
- Prepares the books for the statutory auditor and answers the auditor's questions at year end.
- Company registrar annual return and licence renewals [CHECK, may be someone else's].
- Phones customers who have not paid, and suppliers about what the company owes.

---

## 3. The target: the Owner's Money Desk

One page the owner opens each morning. It does not list everything, it lists **what needs him**.

```
 MONEY DESK                                           Mangsir 21, 2083
 ---------------------------------------------------------------------
 TODAY, NEEDS YOU (6)
   [approve]  Payroll for Mangsir: 12 people, Rs 4,12,000   (L2)
   [approve]  Pay Himal Fabrics Rs 38,000, due in 2 days    (L2)
   [look]     Bank: Rs 85,945 came in, no invoice matches   (L1)
   [look]     Bill photo unclear: "Lakhe Trims" amount?     (L1)
   [call]     3 invoices over 30 days late, reminder sent   (L3 + you)
   [file]     VAT return for Kartik due in 4 days, ready    (L2)

 DONE BY ITSELF TODAY (11)
   9 bills read and entered, 2 invoices matched to payments
   Attendance closed, overtime approved by managers

 THE NUMBERS
   Cash + bank          In this month       Out this month      Owed to us
   Rs 3,10,000          Rs 9,40,000         Rs 6,10,000         Rs 4,20,000
   We owe (bills)       VAT to pay          Profit so far       Next 30 days
   Rs 2,30,000          Rs 61,000           Rs 1,90,000         -Rs 40,000 (!)
```

Everything in the top block comes from rules the system already can compute or is easy to add:
late invoices (Customers page), purchases without a VAT bill (VAT tab), bank lines without a record (Bank tab),
payroll due (Payroll), deadlines (new, a small calendar).

---

## 4. Duty by duty: what to automate and what stays human

Order inside each row is the order I would build in.

### 4.1 Capture (typing)

| Task | Today | Plan | Level reached |
|---|---|---|---|
| Supplier bill into Purchases | Typed | Owner or staff photographs the bill (phone, WhatsApp-style share); an AI model reads supplier, PAN, date, items, VAT, total and fills the form; a person taps Confirm. Supplier names and past categories are remembered, so the next bill from the same shop is filled with its usual category | L1, then L2 for known suppliers under a limit |
| Expense into Expenses | Typed | Same photo flow; receipts without VAT skip the VAT step | L1 |
| VAT bill filing | Attach button per purchase | The photo that created the purchase IS the filed bill, attached automatically | L3 |
| Bank money in / out | Emailed alerts, already automatic | Add the "missing alert" check from 2.4 and a monthly statement upload to catch what email missed | L3 plus alarm |
| Invoices | Typed per order | Draft invoice created from the order when it is marked delivered; owner approves | L2 |

Honest limit: reading bills in Nepali, handwritten bills and faded thermal receipts will fail some of the time. The
design must make a wrong reading **cheap to fix** (the form is shown beside the photo) and must never save silently
for a new supplier or a large amount. Measure on 50 of the company's real bills before trusting any percentage.

### 4.2 Matching (the thinking part that is mostly arithmetic)

| Task | Plan |
|---|---|
| Bank credit to invoice | Match by amount, customer name or reference in the bank remark, and open invoices. One clear match: Record Payment is done by itself (L3). Two or more candidates, or part payment: shows on the Money Desk |
| Bank debit to bill or expense | Same, in the other direction. Debit with no record: asks "what was this for?" once, with the category list the other tabs use (the owner asked in Nov 2026 for categories, not free-text reasons) |
| Supplier bill to payment | Marks the purchase paid when the matching debit appears |
| Order to its costs | The Order P&L already does this by hand; later fill labour and materials from attendance and stock movements |

Rule: matching only **proposes** until it has been right many times in a row. Every automatic match is written to the
change log so it can be undone.

### 4.3 Billing and collecting

| Task | Plan |
|---|---|
| Customer reminders | Day 1, 7, 15, 30 after due: a polite message through the channel the customer uses (WhatsApp is planned but not built; email works today). Text is a draft the owner approves the first month, then automatic |
| Who is a bad payer | The Customers page already computes it; add a "stop shipping" flag on the order screen |
| Quotation to invoice | One tap when the customer accepts (exists in parts) |
| Credit notes / corrections | Needed for legal reasons (see 4.5); fixes the "sales return is only a note" problem |

### 4.4 Payroll

Payroll is the best first win because the rules are decided (memo of 2026-11-01) and mostly coded. [SEEN]

```
 1st of month  ->  system builds the run from attendance, overtime, leave, bonus rules
               ->  checks: anyone with no hours? anyone paid twice? TDS rate missing?
               ->  Money Desk: "Payroll for Mangsir, Rs X, [approve]"
 owner approves ->  slips created and sent to each person in the app
               ->  one bank sheet for the transfers
```

Still needs Deepa's input (from the notes saved in Nov): the formula for pay lost to missed time, what "Due receivable"
meant in her sheet, whether the divisor really is 30 and overtime 1.5x. And the SSF / provident fund treatment
[CHECK with auditor] which the app does not model today.

### 4.5 Tax and compliance (where mistakes cost money)

| Task | Plan | Stays human |
|---|---|---|
| Monthly VAT return | System produces the sales register, purchase register and the return figures in the IRD layout, and a reminder before the deadline [CHECK: normally within 25 days after the Nepali month ends] | Whoever holds the IRD portal login submits it. No official way to push it automatically is known to me; ask the auditor |
| TDS | Already computed per person on payroll. Add a monthly TDS statement and a deposit reminder [CHECK deadline] | Deposit and portal filing |
| Annual income tax return | Profit and loss and balance sheet already exist. Add the schedule the return needs | The auditor signs the statutory audit; the return is filed by a registered person |
| Invoice rules | Lock an invoice once issued, correct only with a credit note, numbers without gaps per fiscal year (numbering is done, locking and credit notes are not) | none |
| Period close | After the VAT return is filed, the month is locked; changes need a director's approval and are logged | director |
| CBMS (real-time invoice reporting to the IRD) | Only when the company crosses the turnover threshold or the IRD asks [CHECK threshold]. Plan exists in NEPAL_COMPLIANCE_PLAN.md | |

### 4.6 Reporting and the year end

| Task | Plan |
|---|---|
| Monthly pack for the directors | One generated page + PDF: profit and loss, cash position, who owes what, who we owe, payroll, VAT. Sent on the 3rd |
| Year end for the auditor | A "give the auditor everything" export: ledger, journal, registers, bank statements, bill photos by month. The auditor stops asking for papers one at a time |
| Ask in words | Kazi gets read-only finance lookups (profit this month, VAT due, biggest suppliers, who is late). The owner types a question instead of opening four tabs |

### 4.7 Documents: the paper

Paper is where "fully automatic" ends. The system can photograph, read, file and find a bill in seconds, but:

- The **legal original** (VAT bill, signed challan) may need to be kept in paper for years [CHECK]. Plan: every paper
  gets a scan in the system and a box number written on it, so finding the original is a lookup, not a search.
- Cheques, cash handling and signing at the bank need a person with authority.
- Anything the IRD, the registrar or the bank sends on paper is scanned the day it arrives.

So the owner's job becomes: **photograph it, put it in the box, tap approve.** A part-time person (an office assistant,
or an outside accountant for a few hours a month) is still sensible for the paper and the portal logins.

---

## 5. Build order

Ranked by (value to the owner) divided by (work), using what already exists.

```
 PHASE 1  (about 2 weeks)   Money Desk + checks that only READ
          - the exception list (late invoices, bills without VAT bill, bank lines without a record,
            missing-bank-alert check, payroll due, deadlines calendar)
          - Kazi finance lookups
          Risk: none, nothing is written.  Win: owner sees the whole money picture on one screen.

 PHASE 2  (about 3 weeks)   Capture from a photo
          - bill/receipt photo -> filled purchase or expense, Confirm button
          - supplier memory (name, PAN, usual category)
          Risk: wrong readings. Fix: Confirm is always required at first.

 PHASE 3  (about 3 weeks)   Matching
          - bank credit -> invoice, bank debit -> bill, with change-log undo
          - customer reminders (drafts first)

 PHASE 4  (about 2 weeks)   Payroll on autopilot
          - monthly draft run, owner approve, slips sent, bank sheet
          Needs Deepa's four open answers first.

 PHASE 5  (about 4 weeks)   Compliance
          - invoice lock + credit notes, VAT registers and return figures, TDS statement,
            period close, auditor export
          Needs the auditor to confirm layouts and dates BEFORE building.

 PHASE 6  later             CBMS, WhatsApp client chat, camera-and-sensor inputs (see the other plans)
```

Weeks are rough engineering guesses for one person with Claude's help, not promises.

Phases 1 and 2 can start without anyone's permission because they change no existing record. Phase 3 writes payment
records, so it needs a dry-run month where it only suggests. Phase 5 changes how invoices behave (locked after issue),
so it needs a live database migration and a fresh yes from the owner, as with every earlier migration.

---

## 6. What this does NOT remove

I would not promise the owner "no accountant". I would promise "no data entry and no chasing". Specifically:

1. **A registered auditor** signs the annual audit [CHECK]; software cannot.
2. **Someone with the IRD portal login** submits returns, unless the auditor confirms an official automatic route.
3. **Someone physical** handles cash, cheques, bank visits and the paper originals.
4. **A second pair of eyes.** If one person (the owner) can create a bill, approve it and pay it, nothing stops a
   mistake or a fraud. Keep a rule: the owner approves, a second director or the auditor reviews the monthly pack, and
   the change log stays on. Deepa's role today is partly this check.
5. **Judgement calls**: whether to write off a bad debt, how to treat an unusual receipt, a dispute with a supplier.

Also decide early what happens to Deepa's job. This file is about the work, not the person: the same system lets her
do the part that needs judgement (tax, the auditor, supplier relations) instead of typing, or lets the company run
without that role. That is the owner's decision and a human one, and she should hear about it from him, not from a
new screen.

---

## 7. Risks

| Risk | What to do |
|---|---|
| AI misreads a bill and the wrong amount is booked | Confirm step, amount limits, show the photo beside the form, every write in the change log, weekly sample check |
| Bank matching pays or marks the wrong invoice | Propose-only for a month, undo from the change log |
| Tax rules or deadlines change | Rates and dates live in one settings table that the auditor confirms each budget year, never hard-coded in screens |
| Bills and bank data are sensitive | Keep them in the private storage the app already uses; never send customer or staff names to outside services that are not needed for reading the bill |
| One person controls everything | Section 6, point 4 |
| The owner stops looking because "the system does it" | The Money Desk must show an "unreviewed" count, and a monthly pack must be signed off by a director |
| Live database access | Every new table or rule is a migration applied only with a fresh yes. No database link is saved for me: the owner pastes one per task, and a read-only login was proposed on 2 Dec and is still open |

---

## 8. Cost, in broad terms

- **Software:** the plan reuses what is already paid for (Supabase, Cloudflare Workers, the existing AI helper).
  Reading a bill with an AI model costs a small amount per bill; I have not measured it. Measure on 50 real bills
  and multiply by the monthly volume before deciding.
- **People:** an outside accountant or the auditor for a few hours a month is still advisable for Section 6 items.
- **Time:** the biggest cost is Deepa's and the auditor's time to answer questions, not the programming.

---

## 9. Questions to ask, in this order

Best done as one half-day sitting beside Deepa, then one hour with the auditor.

**Deepa, on a normal month:**

1. Walk through one supplier bill from arrival to being filed. Where does the paper go, and who else touches it?
2. How do you decide which bills have VAT, and what do you do when the supplier gives none?
3. How do you know a customer has paid: the bank, the customer telling you, cash in hand?
4. What do you do on the 1st to the 5th of the month? On the 25th? At year end?
5. Which parts of your day are typing, which are phoning, which are waiting at the bank or tax office?
6. What errors do you catch that nobody else would? (This is the "second pair of eyes" to preserve.)
7. The four open payroll questions: the formula for time actually missed, what "Due receivable" means, whether the
   divisor is 30 and overtime 1.5x, and whether SSF or provident fund applies.
8. What do you keep on paper, and for how long, and where?
9. Which tasks does nobody else know how to do?

**The auditor:**

10. Exact deadlines and forms for VAT, TDS and the annual return this fiscal year.
11. Is any part of the IRD portal filing automatable, and who may hold the login?
12. How many years must bills be kept on paper? Is a scan enough for any of them?
13. Does the company need CBMS now (turnover) or soon?
14. What would you need from the system to finish the audit in half the time?

**The owner:**

15. How many bills and invoices a month? (Sets cost and size.)
16. Which of "approve payroll", "approve payments to suppliers" and "approve customer reminders" does he want to
    approve himself, and which should run alone below some amount?
17. Does Deepa's role change, and who tells her?

---

## 10. What I would do first

Start Phase 1 and ask the questions in section 9 in parallel. Phase 1 changes nothing that exists, shows the owner the
Money Desk within two weeks, and the answers from Deepa and the auditor decide the exact shape of Phases 2 to 5.

Related notes already in the repo: NEPAL_COMPLIANCE_PLAN.md (invoice and VAT rules), COMMS_AI_PLAN.md (chat and
approvals), TECHPACK_STOCK_PLAN.md (stock). Code paths in this file refer to the kazi-app repository.
