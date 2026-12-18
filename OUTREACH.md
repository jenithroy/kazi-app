# Outreach (Marketing › Outreach)

Personal email sequences to brands the company wants to work with. They go out from team members' own Google Workspace mailboxes, so they sit in
Sent like any other email and replies arrive in the normal inbox. It lives at `/marketing/outreach`, in the Marketing menu.

It was built first for the website's admin and moved here so it shares the dashboard's logins and permissions. The outreach data is in its own
`outreach_*` tables (migration `0084_outreach.sql`); nothing else in the database is read or changed by it.

- **Prospects**: the people to contact. Import a CSV or add them one at a time. Any extra column (for example an icebreaker line written for each person) can be used in emails.
- **Sequences**: a first email and a few follow-ups, sent days apart. Each follow-up replies in the same thread. Emails can be previewed for any prospect and sent to yourself as a test.
- **Replies**: everything prospects send back, with buttons to record the outcome (interested, meeting booked, not interested).
- **Mailboxes**: the connected Google accounts, each with its sender name, signature, daily limit and warm-up.
- **Do not contact**: addresses and whole domains that are never emailed. Unsubscribes, bounces and "remove me" replies are added automatically.

It uses no paid email service. Google Workspace sends the mail through the Gmail API, which is free. No opens or clicks are tracked: tracking
pixels and rewritten links make cold email look like marketing and push it toward spam. Replies are the measure that counts.

## Who can use it

Outreach is a tab inside Marketing, like Meta Ads. A person needs the **Marketing** section **and** the **Outreach** tab.

- **View** sees everything. **Edit** changes it: prospects, sequences, connecting a mailbox, "Run now".
- Directors and system admins (tier 4) get both when the migration runs. Everyone else gets it by ticking the box in **Admin › Inside the Marketing page › Outreach**.
- A mailbox's settings can only be changed or disconnected by whoever connected it, or by a director or system admin. Only they can take someone off the do-not-contact list.
- The database enforces all of this (row level security), not only the page. The Google tokens are in a table nobody but the Worker can read, not even admins.

## What runs by itself

Every minute the Worker (`wrangler.jsonc` cron `* * * * *`, `worker/lib/outreach/`) does two things for each connected mailbox:

1. **Reads the new mail.** It goes through what arrived since its last pass (Gmail's history, metadata and the opening snippet only) and matches it to prospects by thread or sender:
   - **Reply**: ends that prospect's sequence. With "Stop for the whole company" on, it also stops everyone else at the same domain. Gmail, Outlook and other free-mail addresses don't count as a company.
   - **Reply asking to stop** ("unsubscribe", "remove me", "not interested, please stop"): also adds the address to the do-not-contact list.
   - **Out-of-office reply**: recorded, and the sequence carries on.
   - **Bounce**: ends the sequence and adds the address to the do-not-contact list.
2. **Sends the next email that's due**, at most one per mailbox per minute, and only when all of these hold: it's inside the sequence's sending days and hours (in its time zone); the mailbox is under its limit for the last 24 hours (warm-up starts at 10 a day and adds 5 each day); the random pause since the mailbox's last email is over (4 to 10 minutes by default); the prospect hasn't replied, bounced or unsubscribed and isn't on the do-not-contact list; and, before a first email, the prospect's domain can receive mail at all. Follow-ups go before first emails.

Other automatic parts: adding an address to the do-not-contact list, by anyone or anything, stops its enrolments at once (database trigger); a mailbox that
Google stops accepting is marked "Reconnect needed"; Gmail's daily limit or a "slow down" pauses the mailbox for 6 hours or 15 minutes; a missing
`{{variable}}` puts that enrolment on "Needs attention" instead of sending a broken email; unsubscribe links work with no login.

None of this uses AI. Reply handling is rules on headers and wording (`worker/lib/outreach/classify.js`).

## Setup

### 1. Fix the domain's email authentication first

Matters for every email the company sends from Google Workspace, not just outreach. On 2 October 2026, kazimanufacturing.com's DNS had an SPF record that
didn't include Google (mail from Google Workspace **failed SPF**), no DMARC record, and DKIM present. In Cloudflare, **DNS › Records**:

1. SPF (`TXT` on the domain) should read `v=spf1 include:_spf.google.com ~all` (add the `include:` of anything else that sends as the domain; there must only ever be one SPF record).
2. Add a `TXT` record named `_dmarc` with `v=DMARC1; p=none; rua=mailto:<a mailbox someone reads>`. After a few weeks of clean reports change `p=none` to `p=quarantine`.
3. In the Google Admin console (**Apps › Google Workspace › Gmail › Authenticate email**), check the domain says **Authenticating email with DKIM**; if not, press **Start authentication**.

To check: send an email to a Gmail address, **⋮ › Show original**. SPF, DKIM and DMARC should all read `PASS`.

### 2. Apply the database migration

`supabase/migrations/0084_outreach.sql` (undo: `supabase/undo/0084_outreach.undo.sql`). It only adds new objects: the `outreach_*` tables, views and functions, and one `marketing_tabs` row (`outreach`).
Apply it the way every migration here is applied (`node scripts/migrate.cjs`). Safe to run twice.

### 3. Create the Google OAuth client

Signed in with a Kazi Google Workspace account, so the project belongs to the Workspace organisation.

1. In [Google Cloud console](https://console.cloud.google.com/), create a project, e.g. "Kazi Outreach".
2. [Enable the Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com).
3. [OAuth consent screen](https://console.cloud.google.com/auth/overview) (called Google Auth Platform in newer consoles): choose **Internal** as the user type, so only accounts in your Workspace can connect and Google doesn't need to review the app. App name "Kazi Outreach"; your own email for both contact addresses.
4. [Credentials](https://console.cloud.google.com/apis/credentials) › **Create credentials › OAuth client ID**, type **Web application**. Authorized redirect URIs:
   - `https://kazimfg.com.np/marketing/outreach/connect` (no trailing slash)
   - for local development, `http://localhost:5173/marketing/outreach/connect` (use the port `npm run dev` prints)
   Copy the **client ID** and **client secret**.

### 4. Give the Worker its secrets and deploy

From the repo root:

```sh
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put OUTREACH_SECRET     # any random string of 32+ characters, e.g. the output of: openssl rand -base64 48
npm run deploy
```

`OUTREACH_SECRET` encrypts the stored Google tokens and signs the unsubscribe links. If you ever change it, every mailbox has to be reconnected and links in emails already sent stop working.
`SUPABASE_SERVICE_KEY` (already set for the other routes) is also used. Optional: `OUTREACH_PUBLIC_URL`, the address unsubscribe links point at, if the dashboard isn't reached at `https://kazimfg.com.np`.

The new cron trigger (`* * * * *`) is created by the same deploy. Each pass makes several calls to Supabase and Gmail per mailbox, so keep an eye on Cloudflare's per-run
subrequest limit (50 on the free plan, 1000 on the paid one): a couple of mailboxes fit on free, more need the paid plan.

### 5. Give people access

**Admin › Inside the Marketing page › Outreach**: tick View (and Edit) for each position that should use it.

### 6. Connect mailboxes

Each person who'll send outreach goes to **Outreach › Mailboxes › Connect a Google account** and signs in. Google asks for permission to send email and to read mail.
Outreach only reads metadata and the opening snippet of new messages, to spot replies, bounces and out-of-office messages from prospects. After connecting,
set the **sender name** and a plain-text **signature**. For prospects in the US, include the company's postal address in the signature.

### 7. Before the first send

- Add a section about prospecting to the privacy policy (suggested wording under Rules below).
- Write a sequence, preview it for a few real prospects, and use **Send me a test** on each email.
- Start small. Warm-up is on by default.

## Writing emails that get replies

- **Keep the first email short**: under about 125 words, one point, one question. Follow-ups: two or three sentences.
- **Personalise it** with `{{first_name}}` and `{{company}}`, and ideally a line written for each person, imported as a column such as `icebreaker`.
- **Plain text, at most one link**, no images or attachments. The editor's checks flag these.
- **Leave follow-ups' subject empty**, so they reply in the same thread.
- **Say how to opt out**, e.g. "If this isn't relevant, just let me know and I won't follow up." Or switch on the sequence's unsubscribe link.

| Write | Becomes |
| --- | --- |
| `{{first_name}}` | Anna. If it's empty the email isn't sent, and the enrolment shows *Needs attention*. |
| `{{first_name\|there}}` | Anna, or "there" when there's no first name |
| `{{company}}`, `{{title}}`, `{{website}}`, `{{city}}`, `{{country}}`, `{{last_name}}` | The prospect's details |
| `{{icebreaker}}` | Any imported column, by its name in lower case with underscores |
| `{{sender_first_name}}`, `{{sender_name}}` | From the mailbox's sender name |
| `{{random: Hi\|Hello\|Hey}}` | One option picked per prospect, so emails aren't identical |

## Keeping mailboxes healthy

- **Volume.** Workspace allows around 2,000 emails a day per account, but cold outreach should stay at 30 to 50 per mailbox. For more volume, add mailboxes rather than raising limits.
- **Bounce rate.** Keep it under 3%. The overview warns when it isn't. Check old or scraped lists with an email verifier before importing.
- **Watch Gmail's spam signals** in [Google Postmaster Tools](https://postmaster.google.com/) once volume grows.
- **Optional: a separate sending domain**, so a reputation problem can't touch the main domain's customer email. It needs its own SPF, DKIM and DMARC.

## Rules

A summary, not legal advice. Check with an adviser before emailing new countries.

- **UK:** emailing people at companies (limited companies, LLPs, public bodies) doesn't need their prior consent under PECR. Every email must say who it's from and give a working way to opt out. Sole traders and most partnerships count as individuals and do need consent. UK GDPR still applies to their names and work addresses: rely on legitimate interests, keep only what's needed, tell people (privacy policy wording below), and stop when anyone objects (the do-not-contact list does this automatically).
- **EU:** varies. Germany and several others require consent even for B2B email, so leave them out unless an adviser says otherwise.
- **US (CAN-SPAM):** honour opt-outs, no misleading subjects (never start a first email with "Re:"; the editor flags it), and include a postal address (put it in the signature).
- **Canada and Australia:** these need consent. A business address published with the person's role can count as implied consent in some cases. Check before emailing.

Suggested addition to the privacy policy:

> **Business prospecting.** We sometimes email people at businesses that might need clothing manufacturing, using business contact details that are publicly available or that were shared with us (for example on a company website or LinkedIn). We rely on our legitimate interest in finding new customers. We keep only what we need: your name, role, company, work email, and a record of the emails we've exchanged. You can ask us to stop at any time by replying "unsubscribe", using the link in our email, or writing to hello@kazimanufacturing.com. We'll keep your address on a do-not-contact list so you aren't contacted again.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| Mailbox says *Reconnect needed* | The account's password changed, or access was removed in the Google account. Connect it again. Sequences and history are kept. |
| "Gmail's daily sending limit … was reached" | Sending resumes by itself after a few hours. Lower the mailbox's daily limit. |
| Overview says the worker hasn't run | The cron trigger isn't deployed (`npm run deploy`), or a secret is missing (`npx wrangler secret list`). Cloudflare › Workers › kazi-app › Logs shows each run. |
| Google shows `redirect_uri_mismatch` | The redirect URI in step 3 must exactly match the address the dashboard is opened at, with no trailing slash. |
| Google shows `org_internal` or "access blocked" | You're signing in with an account outside the Workspace. Use your company account. |
| "Gmail isn't set up yet" or "Outreach isn't set up yet" | A Worker secret from step 4 is missing or `OUTREACH_SECRET` is shorter than 32 characters. |
| Outreach isn't in the Marketing menu | The person has no View on the Outreach tab (step 5). |
| An enrolment says *Needs attention* | The message says why: usually a missing `{{variable}}` for that prospect. Fill it in, or add a fallback, then press **Retry**. |

## What's stored

Prospects' details and tags; every email sent, including its text; for replies, auto-replies and bounces, the sender, subject and Gmail's short snippet (mail that isn't
about a prospect isn't stored); the do-not-contact list; Google refresh and access tokens, AES-GCM encrypted. Disconnecting a mailbox revokes Google access; its history stays.

## Not moved here (still on the website)

The website's admin also has **Letters** (AI-researched, handwritten-style posted letters through Scribeless), a cross-channel **Pipeline** view, and the merch **quiz** with its daily
self-improving optimizer. They need the website's quiz and quote tables and their own keys (OpenRouter, Scribeless), so they were left where they are. Outreach here does not depend on them.

## Where the code is

| What | Where |
| --- | --- |
| Page, routes | `src/pages/Outreach.jsx`, `src/components/outreach/` |
| Browser reads and writes | `src/lib/outreach/api.js` |
| Worker routes, cron, Gmail, encryption | `worker/lib/outreach/`, wired in `worker/index.js` |
| Tables, access rules | `supabase/migrations/0084_outreach.sql` |
