# Leads and website orders

Sales > Leads holds everybody who has asked for something and not bought yet. Sales holds what has been bought, or agreed.

## Where things go

| Sent through | Lands in |
|---|---|
| Quote forms, "Create by design", `/pricing` (Kazi website) | Leads |
| Popup, merch form, merch quiz (Kazi website) | Leads |
| Popup and embroidery requests (Blanks by Pinkk) | Leads |
| Meta lead forms | Leads (read from `meta_leads`; Meta Ads still shows them too) |
| Orders paid in the Blanks shop | Sales, under "New from the website" |

A lead that is won: **Create order** puts an order on the Sales page. An order from a website waits there until **Send to production**; Production does not list it before that.

## Pieces

- Database: `supabase/migrations/0094_leads.sql` (undo: `supabase/undo/0094_leads.undo.sql`).
- Intake: `worker/lib/websiteOrders.js`. `POST /api/website-orders` takes quote requests and paid orders; `POST /api/website-orders/lead` takes an e-mail address with a little context.
- Pages: `src/pages/Leads.jsx`, `src/components/leads/`, `src/components/sales/WebOrdersWaiting.jsx`.
- Limits: 10 an hour from one address, 5 for one e-mail, 120 in all. The Blanks shop's Worker names its visitor in `x-visitor-ip`, so the address limit is per visitor there too.
- Tests: `npm run test:0094` and `npm run test:0094:worker` in `scripts/rehearse-migration/`.

## Before the migration is applied

The Worker stores requests as orders, as before. Leads shows Meta's leads only and says so. Production lists website orders with the others. `/api/website-orders/lead` answers 503.

## Contact Finder

The page was removed. Its server routes (`/api/email-finder/*`), the finder program (`scripts/email-finder`) and everything it saved are still there.
