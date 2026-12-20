# Piece-rate workers

Cutters, stitchers and finishers are paid per piece, at a price that is set for each order, not a monthly salary. They do not sign in, so
they are not rows of `people`. This feature gives them a list of their own, lets an order's three making steps be handed to them, counts
the pieces they have done, and keeps a record of who changed what.

Database: `supabase/migrations/0085_piece_workers.sql` (undo: `supabase/undo/0085_piece_workers.undo.sql`).

## What people see

**Employees page.** Under the team there is a **Workers** pane: search, a Filters button (Active | Inactive | All, and the step they work
at), a table, and **Add worker**. A worker opens in a card: name, phone, status, the steps they usually do, notes, and (for anyone who can
read Production or Orders) the work they have been handed with what it comes to at the price set on each order. A worker who has been handed
work cannot be deleted; they are made Inactive, which keeps the record and takes them out of the lists to choose from.

**Production, order card.** Cutting, Stitching and Finishing & Pressing are the only steps with piece work. Press one of those stage dots
(or open an order that is at one) and the card shows a **Piece work** section: who has the step, the price per piece, the pieces done out
of the order's quantity, what that has cost so far, and **Who changed what** (the log). Each worker has **Update** (pieces done and price;
**Take off** removes them) and there is **Another worker** for a step shared between people. Their pieces add up against the order's
quantity, and the database refuses a total above it.

**Moving an order into one of the three steps stops first**, from the list's Next button or the card's Advance: pick the worker (or add a
new one there), the price per piece for this order, and the pieces already done. The order does not move until it is saved, and if the move
itself fails the hand-over is taken off again. A step that already has someone on it (an order stepped back and moved on again) is not
asked twice. Moving back, and moving into any other stage, work as before.

## Who may do what

| | Look | Add / change |
| --- | --- | --- |
| Workers | Employees, Production or Orders | edit Employees, Production or Orders |
| Piece work | Production or Orders | edit Production or Orders |
| Piece-work log | Production or Orders | nobody (only the database writes it) |

There is no new page to grant in the Admin Panel. The rules are in the migration (`workers_can_view/edit`, `piece_work_can_view/edit`); the
buttons the pages hide are only a courtesy.

## What is recorded

1. **On the row.** Every worker and every piece of work carries who added it and who last changed it, with the time. The database stamps
   this from the caller's token; whatever the app sends is overwritten.
2. **`order_piece_log`.** Written by triggers, never by the app: work handed over, pieces changed (from, to), price changed (from, to),
   worker taken off, each with the person and the time. Append-only (the app has no write grant, and a trigger refuses update, delete and
   truncate). It has no foreign keys, so it outlives a deleted order, worker or person. The order card shows it as **Who changed what**.
3. **Change history** (`change_log`, migration 0076, top tier on Usage & Activity): `workers` and `order_piece_work` are attached, so
   every value before and after is kept.
4. **Usage & Activity** (`activity_events`): saves to `workers` ("Worker", under Employees) and `order_piece_work` ("Piece work", under
   Production) are counted like every other write (`WRITE_TARGETS` in `src/lib/activity.js`).

## Applying it

**Applied to the live database on 2026-12-20**, by hand with `node scripts/live-db.cjs` (see the root `README.md` and `CLAUDE.md`): a dry run
first, then the real run. Before that it was rehearsed on a scratch Postgres (`npm run test:0085` in `scripts/rehearse-migration`, 97 checks), and
a smoke test ran on the live database inside a transaction that was rolled back: as a real director (a worker and a piece of work added, pieces
and price changed, each change in the log under the director's name, the order's quantity refusing extra pieces, the log refusing a write from
the app, the change history recording it, the views reading in the app's shape) and as a token that matches nobody (refused everywhere).

To undo it: `supabase/undo/0085_piece_workers.undo.sql` (deletes every worker and all piece work).

A database without the update (a copy, an older environment) still works: the Workers pane says it is not switched on, the order card says the
same on a step that would have piece work, and moving an order is not stopped.

The three collections' entries in `src/lib/schemaMap.js` match what the generator's own parser derives from the live database (checked
2026-12-20). Ten other collections in that file were already behind the live database before this feature (`bank_transactions`,
`budget_requests`, `finance_expenses`, `finance_purchases`, `orders`, `stock_movements`, `vat_bills`, `meta_campaign_insights`, `meta_sync_runs`,
`reddit_lead_settings`); regenerating the whole file would change them, so that is a separate decision.

## Not covered

- **The mobile app** has its own way to move an order on and does not ask for a worker. The rule is in the web page, not in the database,
  because a database rule would make the phone's Advance fail with an error it does not understand. Add the same stop there when it is wanted.
- **Payroll and order profit** do not use piece work yet. The order card shows what the piece work has cost; "Labour" in the profit and
  loss still comes from payroll. A worker's pay for a period is not worked out anywhere: the log has the pieces and the times, the
  worker's card lists their work at the prices set on each order.
- **Prices are per row.** Changing a price later changes what the pieces already done are worth (the log records the change).

## Where the code is

| | |
| --- | --- |
| `src/lib/pieceWork.js` | the rules and sums: steps, pay, checks of what was typed, who to offer, the log in words |
| `src/lib/pieceWorkWrites.js` | reads and writes, each write read back (a refused update is silent under row-level security) |
| `src/hooks/useWorkersData.js`, `usePieceWork.js` | the Employees list; one order's piece work and log, kept fresh |
| `src/components/employees/WorkersSection.jsx`, `WorkerCard.jsx` | the Workers pane and its card |
| `src/components/production/PieceWorkSection.jsx`, `PieceWorkDialog.jsx`, `piecework.css` | the order card's section and the hand-over / update card |
| `src/pages/Production.jsx` | `advance()` makes the stop; `submitPieceWork` writes the worker, the work, then the move |
| `scripts/rehearse-migration/0085.test.mjs` | rehearsal of the migration and its undo |
