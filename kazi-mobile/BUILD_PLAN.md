# Kazi Mobile — build plan and parity with the website

The website (`../kazi-app/src`, React + Vite) and this app share one Supabase database. This app began as a port of the website and has not
always kept pace with it: it is a snapshot of the site as it stood in mid-October 2026, with the attendance, overtime, Leaderboard and pay
changes of early November brought across since. **It is not fully at parity.** This file says where it stands, in the order things should be
done. Read it before starting work here, and keep it up to date as things ship.

Last compared against the website on 2026-11-03.

## The date that cannot slip: 4 November 2026

The management memo's attendance rules start on 2026-11-04 (`NEW_RULES_FROM`; the website moved it from 2026-12-01 on 2026-11-03): a
10-minute grace and lateness counted in minutes with no pay cut, and every 7 unapproved absences in a month costing a day of salary. Before
it, the old rule: 15+ minutes late flags a quarter-day cut. THE DAY decides which rule judged it, never the app that wrote it or the month
it falls in, so nothing recorded is judged again, a cut flag on a day from the switch is ignored, and an absence before it never counts toward
the 7. A month that holds the switch day (November 2026) is "mixed": the old cuts of the days before it, the absences of the days from it.

This app writes the day's attendance record when someone clocks in, so **a build made before the change grades arrivals by the old rule**
(the website and payroll ignore the cut flag it writes, but the day's "Late" status and minutes are the app's). **This app has no over-the-air
update** (no `expo-updates`), so a new build has to be in people's hands to change what a phone does.

- The rules are `src/data/attendance/work-rules.ts`, a copy of the website's `src/lib/workRules.js`. Change either and run
  `npm run check:work-rules` (Node 23.6+; it looks for the website in `../kazi-app`, or `KAZI_WEB`), which compares the two on the constants, which
  rules a day and a month follow, and every minute of a working day either side of the start date.
- Ported: arrival grading by day; no cut from the start date on, in the roll-call editor, the month views and the team card; a past day with a
  clock-in and no clock-out reads as Absent; a monthly summary that counts the absences that count, "N of 7", and prices both rules in a mixed month.
- **Overtime** (`src/data/attendance/overtime.ts`, `overtime-hooks.ts`, `src/screens/attendance/overtime-sheet.tsx`): the website's Overtime
  dialog on a phone. A person asks (day, from, until, why) before they clock in; an approver (tier 2 or above with Attendance, as the database
  says) sees what is waiting, approves or declines, or approves anyone for a day. Only the time after the person's own shift ends, inside the
  approved window, counts; the sheet shows the normal day the database counts (`work_shift`). Migrations 0064 (approvals) and 0065 (requests)
  are applied. The clock card says where today's overtime stands.
- **Leaderboard** (`src/screens/leaderboard`, `src/data/leaderboard`): hours worked this month, ranked by the database
  (`work_hours_leaderboard`, 0064), with "not switched on" for a database without it.
- **Pay**: `src/data/employees-hr/payroll-math.ts` is the website's `src/lib/payrollMath.js`; `npm run check:payroll-math` compares them on
  ~20,000 made-up months to the paisa. Employees → Payroll now shows the record the accountant filed for the month (what the slip prints,
  read from `fs_finance_payroll`) and, only for the current month, a labelled **Estimate** worked out from the attendance so far. The
  invented SSF / "employer contribution" lines are gone: the sheets have TDS (1% of basic and bonus), advance, "other", and one attendance
  deduction line. Pay is a day = basic / 30; an hour = a day over the person's own shift hours; overtime only when approved first (x1.5, which
  the accountant has not confirmed).
- Not ported: **running payroll** (typing bonus, advance, receivable due, leave days and saving the month's records). That stays on the website
  (Finance → Payroll → Run payroll); the phone shows what is filed. Leave days are typed there because the attendance of October could not
  reproduce the accountant's slips.

## What was fixed on 2026-11-02

Writes that put wrong data into the shared database:

| Where | Was | Now |
|---|---|---|
| Orders | a blank delivery date was sent as `""` to a `date` column, which the database rejects; the first history row stored a stage id with no author; notes were signed "You" | blank is `null`; history rows carry the stage name, the day and who; notes carry the person's name |
| Stock | quantities were read as whole numbers, and `2.5` as `25` (the point was stripped); the movement was valued at 0 and the reference was dropped | decimals kept to the three places the ledger holds; valued at the item's unit cost; the reference is kept in the note; the day is the local one |
| Tech packs | saving a pack made on the website's technical sheet overwrote its per-size measurements | those measurements are shown read-only and never written (`sheetFormat` 2) |
| Purchases | numbered by counting what the phone had; deleting one found its VAT bills and stock-in by the "EXP001" text, which since 0046 names one purchase in each fiscal year | numbered by `next_purchase_number` for the purchase's own fiscal year; the stock-in is filed linked to the purchase; delete finds linked rows by the purchase's id, before it deletes |
| Billing | a payment added to the invoice's paid total, with no `payments` row, which the database trigger sums (migration 0030) and so undid at the next payment; a pound invoice's paid amount was read as rupees and divided by 200, and written multiplied by 200 | each payment is a row, in the invoice's own currency, dated, with its method and reference; the status is set; the payment history is read from those rows |
| Undo | many toasts offered Undo for a `restore*` writer that does nothing in the database | `mockUndo` (`src/lib/supabase/undo.ts`) offers it only in the mock |

New: **Roles & Duties** (`src/screens/roles`, `src/data/roles`), the website's page, open to everyone signed in.

## Quote and sample requests (outreach)

When a prospect answers an outreach email wanting a quote or a sample, the backend writes an `outreach_requests` row and a notification
(`event_type` `request.*`, `deep_link` `/requests/<uuid>`) for everyone who can edit Billing. The phone lists those notifications with a badge
and an Open button, and opens the request in a sheet where the team acts on it.

- Data, `src/data/requests/`: `normalise` (cleans the prospect's untrusted text), `link` (`/requests/<uuid>` opens the sheet, a malformed one opens
Notifications, anything else is followed as before), `actions` (which buttons, from kind, status and `useAuth().can('billing')`), `rpc` (the five
`outreach_request_*` functions and their argument names), `supabase` / `mock-api` / `api`, `hooks`.
- UI: `src/components/requests/` (`request-sheet.tsx` is mounted once at the root and opened by `openRequest(id)`), and
`src/screens/notifications/request-notification-row.tsx`. A push tap goes `use-push-response-listener.ts` > `openNotificationLink` > `openRequest`.
- No backend (no `.env`): `data/requests/mock.ts` has a request in every status and a notification for each, plus one whose request is gone and
one whose read fails twice, so every state of the sheet can be opened. (In a full-window browser the `(app)` screens came up blank when this was
tried: react-navigation draws the stack in its "page" mode there. Use a phone or Expo Go.)
- Pure helpers have tests: `node --test scripts/requests/*.test.mjs` (Node 23.6+, nothing to install).

## Still to do, in order

**1. Finish the write mismatches** (small each, high cost if left)
- Finance: the audit found expenses written without the paid-from and payment type, journal entries without party and region (0048),
  and bank transactions without some of their fields. That list was not re-checked line by line: compare
  `src/data/finance/supabase-write.ts` with `../kazi-app/src/lib/financeWrites.js` first.
- Undo that is still a list rewind: the invoice-adjacent quotation and challan writers are covered; check customers, employees, bug
  reports and marketing, whose `restore*` writers may or may not be real inverses (tasks, orders and stock are real).
- Orders keep the customer as typed text; the website links `customer_id`, which is what the customer ledger reads by.
- Only NPR and GBP are supported: the phone prices a euro invoice at the pound's rate and reads any other currency as rupees, where the website
  handles any (`../kazi-app/src/utils/currency.js`). Recording a payment on one is refused rather than guessed.

**2. Pages the website has that this app does not**
- Meta Ads (`../kazi-app/src/pages/MetaAds.jsx`, migrations 0050 to 0053).
- The payroll run (see above), if the accountant wants it on a phone.

**3. Across the app**
- The shared Filters panel, the colleague profile card, "send to Chat", the UK / Nepal region switch and the region tag on records,
  profile pictures (0056), any-currency money, the Chat and Marketing permission tabs in Admin, the marketing calendar on the real
  `content_calendar` model, task points and the pause rule (0057, 0062), the tasks board (0058), holidays (0059) on the calendar,
  the tech pack sheet viewer (0063), Production's filters and materials-used, the Samples and stock ledger.

## How things work here (read before adding anything)

- One module: route `src/app/(app)/<name>.tsx` → `src/screens/<module>` → `src/data/<module>/{types,keys,api,hooks,supabase,supabase-write,mock}.ts`.
  `api.ts` picks live or mock; a module is listed in `MORE_MODULES` (`src/constants.ts`) and shown by `canView(id)`.
- Reads go through the `fs_<collection>` views, camelCase. Writes go through `src/lib/supabase/write.ts`: `toRow` maps names to columns
  and does **not** coerce types (a `date` column takes `null`, never `""`); a collection needs an entry in `SPECS` there or it throws.
  A newer table (overtime, the leaderboard function) is asked directly through `getSupabase()`, as the website does.
- `liveWrite` runs the live write first and throws if it fails, then runs the mock. A `restore*` snapshot undo cannot reach the database.
- Amounts on an invoice, quotation or challan are in **the document's own currency** (`total_npr`, `amount_paid` included); everything
  else is NPR.
- A "day" is the Kathmandu day (`nepalToday()` in `src/data/attendance/live-shared.ts`) or the phone's local one (`isoDay`), never
  `toISOString().slice(0, 10)`, which is the previous day for the first hours of a Nepal morning.
- Check a change with `npx tsc --noEmit` and `npx eslint <files>`; see it with `npx expo start --web` (no `.env` runs the mock, and the
  session is a mock login: `admin@`, `staff@` or `director@kazi.com.np`). Expo SDK 57: read the versioned docs first.
- Money and rules are shared with the website, so they are checked against it: `npm run check:work-rules`, `npm run check:payroll-math`.
