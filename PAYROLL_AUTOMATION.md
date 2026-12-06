# Payroll automation

Decided 2026-12-06. Written down here so the date and the rules are not lost.

## The decision

**This month's payroll (December 2026) is the last one run the old way. Every payroll after it is automated, starting with the January 2027 salary.**

| Salary month | Absences cost | Judged by |
|---|---|---|
| November 2026 and December 2026 | 1 day of salary for every **7** unapproved absences (the management memo) | the memo's rules |
| **January 2027 onward** | **1 day of salary for each absence** | hours worked |

The switch is one constant: `PAY_PER_ABSENCE_FROM` in `src/lib/workRules.js` (`"2027-01-01"`). It has to be the first day of a month.

## What "automated" means

From the January 2027 salary the payroll run works the deduction out from the attendance, with nobody typing counts:

- A day's pay is the monthly basic divided by **30**, in every month whatever its length.
- A day marked **Absent** costs that day's pay (basic / 30).
- There is no Present or Late. A day someone came is **hours complete** (clocked in for their whole shift) or **hours short** (they were not). Short hours cost nothing by themselves.
- The schedule only sets how long a shift is, and when someone may clock in and out.

The attendance side of this started earlier, on **2026-12-01** (`HOURS_RULES_FROM`), so December's days are already shown as hours complete / short / absent even though December is still paid by the memo.

## What is still typed by a person

Automation covers the attendance deduction and overtime. These stay typed on the payroll card or run, as before: bonus (and what it is for), leave amount, receivable due, advance repaid, PF or other deduction, and the TDS rate.

## Clock times

People who can edit attendance can change a person's **clock-in** and **clock-out separately**, each with a **required note** (at least 3 letters). The note is added to the day's note, and the database's change history keeps who changed it and when. This is how a forgotten clock-in or clock-out is fixed before payroll.

## Before the first automated run (January 2027 salary)

1. **No-shows are not counted by themselves.** A working day with no clock-in and nothing marked is not an absence until somebody marks it Absent on the Attendance page. The payroll card, the run and the report warn about these days ("no attendance record at all"). Decide whether they should count automatically.
2. **A clock-in with no clock-out on a past day counts as Absent** (the existing rule). Under the January rule that costs a whole day, so fix such days with the clock editor first. The payroll warning already points to them.
3. **The phone app still has the old rules** (`kazi-mobile/`): it still marks Late at clock-in. The website reads that as an ordinary day from 1 December, so pay is right, but the phone shows Late until it is updated.
4. Short hours are only flagged. If management wants them to cost something, that is a new rule to decide and build.

## Where it lives

| What | Where |
|---|---|
| Dates, hours rules, `absencesPerCut` | `src/lib/workRules.js` |
| The deduction maths | `src/lib/payrollMath.js` (`attendanceDeduction`, `payLine`) |
| The monthly run and the single card | `src/lib/payrollRun.js`, `src/components/finance/cards/PayrollRunCard.jsx`, `PayrollCard.jsx` |
| Day states, hours complete / short, clock edits | `src/lib/attendance.js`, `src/pages/Attendance.jsx`, `src/components/attendance/ClockEditor.jsx` |

The older memo rules this sits on top of are in the comments at the top of `src/lib/workRules.js`.
