# Kazi Manufacturing — Operations ERP

The operations system for Kazi Manufacturing Pvt. Ltd., used by the Nepal and UK teams. It has three parts that share one database:

- the **website** (`src/`), the ERP in a browser (kazimfg.com.np)
- the **phone app** (`kazi-mobile/`), the same ERP on Android and iOS, built with Expo
- the **API worker** (`worker/`), a Cloudflare Worker for the routes the website and the app call

All three read and write the same Supabase Postgres database, whose schema lives in `supabase/`.

---

## Modules

Dashboard, Production (order management), Inventory and the fabric/tech-pack library, Billing (VAT invoices, challans, quotations), Finance (expenses, purchases, ledger, payroll, fiscal-year transactions), Sales, Customers, Employees and HR, Attendance, Tasks, Budget and requirements, Marketing (calendar, Meta Ads, Reddit leads, contact finder), Leads inbox, Embroidery digitizer, Leaderboard, Usage and activity, Admin panel, Roles and duties, Changelog, Bug report.

---

## What is in this repository

| Folder or file | What it is |
|---|---|
| `src/` | The website: React 18 and Vite 7. One page per module in `src/pages/`, shared code in `src/components/`, `src/lib/`, `src/hooks/`. |
| `worker/` | The Cloudflare Worker (`worker/index.js`): API routes for Meta Ads and lead forms, Reddit leads, the email and website finders, tenders, bank alerts, and the Kazi assistant. Its entry point is set in `wrangler.jsonc`. |
| `supabase/` | The database. `migrations/` holds the numbered schema changes (apply them in order); `undo/` holds the reverse script for each one that has one. |
| `kazi-mobile/` | The phone app: Expo SDK 57, React Native, Expo Router, React Query. Its own README covers running it and releasing it. |
| `android/`, `ios/`, `capacitor.config.ts` | Capacitor shells that wrap the website as a native app (app id `com.kazimfg.app`). The team's phone app is `kazi-mobile/`, not these. |
| `functions/`, `firebase.json`, `firestore.rules`, `firestore.indexes.json`, `storage.rules`, `.firebaserc` | Firebase files left over from before the move to Supabase. The website still imports Firebase in a few places, so check before deleting any of them. |
| `scripts/` | One-off and admin scripts, plus migration rehearsal tests (`scripts/rehearse-migration/`). |
| `public/`, `index.html` | Static assets and the website's HTML shell. |
| `.github/` | Issue and pull-request templates. |
| `PRODUCT.md`, `PRODUCT_BRIEF.md`, `DESIGN.md`, `REDESIGN.md`, `NEPAL_COMPLIANCE_PLAN.md`, `TECHPACK_STOCK_PLAN.md` | Product, design and compliance notes. `PERMISSIONS.md` describes the older Firestore roles; access today is set by position in the database (see below). |

---

## Running the website

Prerequisites: Node.js 18 or newer, and access to the Supabase project.

```bash
npm install
cp .env.example .env     # then fill in the values (never commit .env)
npm run dev              # Vite dev server
```

| Command | What it does |
|---|---|
| `npm run dev` | Local development server. |
| `npm run build` | Production build into `dist/`. |
| `npm run preview` | Builds, then runs the Worker locally with `wrangler dev`. |
| `npm run deploy` | Builds, then `wrangler deploy`. **This goes live straight away** (the production domain is in `wrangler.jsonc`). |
| `npm run cap:sync`, `cap:android`, `cap:ios` | Builds the website into the Capacitor shells. |
| `npm run dedupe-purchases` | One-off clean-up script for purchase records. |

Environment variables the website reads: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the database), `VITE_PUBLIC_SITE_URL` (needed for the Capacitor builds and for emailed links), plus the older Firebase, Telegram and Messenger variables listed in `.env.example`.

---

## Running the phone app

```bash
cd "kazi-mobile"
npm install
npx expo start
```

It needs `kazi-mobile/.env`, which is git-ignored. It holds `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_API_URL` (the Worker), and the work-site location used by clock-in. Ask the owner for the values. Without them the app runs on mock data.

The release steps (builds for the team, over-the-air updates, TestFlight) are in [`kazi-mobile/README.md`](kazi-mobile/README.md).

---

## Database

- Schema changes are the numbered files in `supabase/migrations/`. Each one that can be undone has a matching script in `supabase/undo/`.
- Apply a migration to the live database by hand, in order, starting with a dry run inside a transaction. `scripts/migrate.cjs` is not safe to run: its record of applied migrations is out of date.
  `node scripts/live-db.cjs sql <file>` does exactly that (a dry run that is rolled back; `--apply` commits; `query "select ..."` is read-only). The connection string is in `mentions/supabase.txt`, which is gitignored.
- Access is by position (introduced in migrations `0003`, `0007` and `0008`), enforced by Postgres row-level security. The website and the phone app both rely on those rules, so the rules are the real permission system.

---

## Contributing and licence

See [CONTRIBUTING.md](CONTRIBUTING.md) for the commit and pull-request conventions.

Private — Kazi Manufacturing Pvt. Ltd. All rights reserved.
