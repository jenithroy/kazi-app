# Outreach (Marketing › Outreach)

Personal email follow ups to brands the company wants to work with. They go out from team members' own Google Workspace mailboxes, so they sit in
Sent like any other email and replies arrive in the normal inbox. It lives at `/marketing/outreach`, in the Marketing menu.

It was built first for the website's admin and moved here so it shares the dashboard's logins and permissions. The outreach data is in its own
`outreach_*` tables (migration `0084_outreach.sql`); nothing else in the database is read or changed by it.

Everything day to day happens on **one page** (see "The one page and the autopilot"). These are the parts behind it, reached from the page's **Settings › More**:

- **Prospects**: the people to contact. Import a CSV or add them one at a time. Any extra column (for example an icebreaker line written for each person) can be used in emails.
- **Follow ups**: a first email and the follow-up emails that go out by themselves when nobody replies. Each follow-up waits a range of days after the email before it, and the exact day is picked once for each prospect (see below). Each follow-up replies in the same thread. Emails can be previewed for any prospect and sent to yourself as a test.
- **Mail**: every email that has gone out and every answer, in one Gmail-style screen (see below). The connected Google accounts, each with its sender name, signature, daily limit and warm-up, are managed from a panel on it, or from the one page's Settings.
- **Do not contact**: addresses and whole domains that are never emailed. Unsubscribes, bounces and "remove me" replies are added automatically.
- **Letters**: a short personal letter, written by the AI on your computer from facts on the prospect's own website, read and approved by you, then printed in a handwriting style with a QR code and posted (see Letters below).
- **Requests** (in Billing): replies that ask for prices or a sample. The team is told, decides, and sends the quotation or posts the sample. See "Quote and sample requests" below.

It uses no paid email service. Google Workspace sends the mail through the Gmail API, which is free. No opens or clicks are tracked: tracking
pixels and rewritten links make cold email look like marketing and push it toward spam. Replies are the measure that counts.

## Who can use it

Outreach is a tab inside Marketing, like Meta Ads. A person needs the **Marketing** section **and** the **Outreach** tab.

- **View** sees everything. **Edit** changes it: prospects, follow ups, connecting a mailbox, writing drafts with the AI, and what is done to mail (recording an outcome, pausing or stopping a follow up).
- Directors and system admins (tier 4) get both when the migration runs. Everyone else gets it by ticking the box in **Admin › Inside the Marketing page › Outreach**.
- A mailbox's settings can only be changed or disconnected by whoever connected it, or by a director or system admin. Only they can take someone off the do-not-contact list.
- The database enforces all of this (row level security), not only the page. The Google tokens are in a table nobody but the Worker can read, not even admins.

## The one page and the autopilot

`/marketing/outreach` shows one line that every brand moves along:

| Stage | Means |
| --- | --- |
| New | Imported, website not read yet |
| Researched | Website read, email not drafted yet |
| To approve | An email is drafted and waits for a person |
| Sending | Approved: waiting for its turn, or between follow-ups |
| Replied | They answered and nobody has said what came of it. Also an automatic reply (out of office), until the next follow-up goes out |
| Interested | Marked interested, meeting booked or customer |
| Stopped | No website, nothing found, skipped, not interested, bounced, opted out, or every email sent without an answer |

Click a stage for its brands and a brand for its panel: the facts found on its website, the email (edit, rewrite, approve, skip, take back), its follow-ups and replies, and what came of it.

**The autopilot** is the switch at the top. While it is on:

1. Every brand with a website gets a draft started. The computer that runs the AI researches and writes them one at a time while Outreach is open there (see "The AI that writes").
2. A person approves every email (Settings › Sending). This can't be switched off. The one-press **Approve** button in the list doesn't show the email, so open each one first.
3. Approved emails go out from the connected mailboxes, on weekdays from 9 to 5 UK time, with follow-ups 3 days after the first email and 4 days after the second. The follow-ups' words and hours are edited from Settings › Sending.
4. A reply, a bounce or an opt-out stops the rest. An automatic reply does not.

While it is off, nothing is drafted or sent by itself, but replies are still read. Follow ups that someone runs by hand are not affected by the switch.

**Each account has its own brands.** A brand belongs to one connected account from the moment it is added. The list next to the switch picks an account, and the stages and brands shown are then that account's. **All accounts** shows everything, and each row says whose it is.

- Imported brands go to the account picked on the import screen, or are shared out evenly.
- A brand's first email and follow-ups leave from its account only, and the draft is signed with that account's sender name.
- A brand can be moved to another account from its panel until its first email has gone. A draft moved to an account with another name takes that name, and if it was approved it waits to be approved again.
- Connecting or disconnecting an account deals the brands still in **New** out evenly over the connected ones (migration 0093). A brand with a draft or an email stays where it is, and so does one on a paused account.
- A follow up built by hand keeps the sender chosen on it.

**Sending limits.** A mailbox sends **20 emails in any 24 hours** by default, first emails and follow-ups counted together, and a new one warms up to that. With three emails a brand, one mailbox takes on about 7 new brands a day; to do more, connect more mailboxes instead of raising the limit. Five mailboxes fit in the free Workers plan's 50 outgoing requests a run: they take turns to go first, and one that doesn't fit in a busy minute is read in the next (`node scripts/rehearse-migration/0091.mailboxes.test.mjs` rehearses it, with that cap). With many more than that, move to the paid Workers plan and raise `OUTREACH_SUBREQUEST_LIMIT`.

**No postal address is needed** for an email. Printed letters are an extra, off by default (Settings › Sender and AI).

## The AI that writes

No AI service is used: no key, no bill, no daily limit. A small model (Qwen 3.5 4B, an uncensored build) runs on your own computer under llama.cpp's `llama-server`. The server reads a brand's website, builds the question and checks the answer. The open page only carries the text to your computer and back. The design is in `OUTREACH_LOCAL_AI.md`.

**On the laptop, when you want drafts:**

1. Start `scripts/local-ai/start-outreach-ai.bat` and leave its window open. It uses port 8081 and answers only `https://kazimfg.com.np` and a copy of the site run on this computer (`http://localhost:5173`).
2. Open Outreach on the laptop in Chrome or Edge. The first time only: **Settings › Sender and AI › This computer's AI › Connect and write here**, and allow the browser's question if it asks.
3. Keep the page open. With the autopilot on, it writes each new brand's draft in turn, and the line under the switch says what it is doing.

With the laptop off, new brands wait as "New". Sending, follow-ups, reading replies and approving carry on. The buttons that research or write (on a brand, and in Printed letters) work only on a computer where the AI is running.

**Read every draft.** The model is small. In tests it once misspelt a word, once wrote an email that never said who we are, and once slightly bent a fact. The house rules don't catch these.

A new computer needs llama.cpp (`winget install ggml.llamacpp`) and the model file in `%USERPROFILE%\AI\qwen-uncensored\model`. The launcher is set for the laptop's graphics card (`--device Vulkan1`).

**Applying it.** Apply `supabase/migrations/0091_outreach_autopilot.sql` (undo: `supabase/undo/0091_outreach_autopilot.undo.sql`) **before** deploying the code that goes with it: the page and the Worker read its columns. It starts switched off, points the QR code at the website's front page instead of the quiz, and brings mailbox limits above 20 down to 20. `node scripts/rehearse-migration/0091.test.mjs` rehearses all of it on a scratch database.

Then `0092_outreach_accounts.sql` (undo: `supabase/undo/0092_outreach_accounts.undo.sql`), also before deploying. It gives each brand its account: the ones already emailed stay with the account that wrote, and all the others stay together on the connected account of the sender name in Settings (the name their drafts are signed with). Other accounts start empty. `node scripts/rehearse-migration/0092.test.mjs` rehearses it.

Then `0093_outreach_share_and_replies.sql` (undo: `supabase/undo/0093_outreach_share_and_replies.undo.sql`): it shares the waiting brands between the connected accounts and shows automatic replies under Replied. `node scripts/rehearse-migration/0093.test.mjs` rehearses it.

## Follow ups: when the next email goes out

A follow up is a first email plus follow-up emails. Each follow-up email has a range of whole days, "send if there's no reply after *min* to *max* days", counted from when the email before it was sent. The exact day is picked **once for each prospect and email**, somewhere in the range, from a fixed function of the prospect's enrolment and the email's position: saving the follow up again, retrying or resuming never moves it, and different prospects land on different days. The range is 0 to 60 days; the first number can't be above the second; the same number twice (or no second number, as in follow ups written before migration 0087) means exactly that many days.

A new follow up starts with the first email and two follow-up emails: the first waits 3 to 5 days after the first email, the second 5 to 8 days after that. "Add a follow-up" adds one that waits 7 to 10 days. All of it can be edited. Most replies come from the first two or three follow-ups; more than that tends to annoy people, and the editor says so once a follow up has more than three.

The day only says when a follow-up email becomes **due**. It then goes out at the first moment after that inside the follow up's sending days and hours (in its time zone), when the mailbox is under its limit and past its pause, like every other email. A prospect who replies, bounces or opts out never gets the next follow-up email. The follow ups list and the prospect's page show how many follow-up emails are still to go and when the next is due ("next follow-up on Thu 8 Jan"), and until a day has been picked they say the range ("3 to 5 days").

## Mail

`/marketing/outreach/mail` is laid out like Gmail: folders and mailboxes on the left, the conversations in the middle (more load as you scroll, "50 of 312"), the open conversation on the right. Under 1100 px the folders become a row of chips and the list and the conversation are two views; on a phone it is one column. A **conversation** is one enrolment of one prospect: the first email, its follow-ups and any reply. A prospect who was in two follow ups over the months has two conversations. Test emails ("Send me a test") are not conversations, and neither is an enrolment that hasn't sent anything yet, unless it failed (see *Needs attention*).

The folders are labels, so a conversation can be in several:

| Folder | What's in it |
| --- | --- |
| **All sent** | every conversation with at least one email sent |
| **No reply yet** | sent, no reply, not bounced, opted out or on the do-not-contact list, and not stopped by hand (still being followed up, paused, failed after the first email, or all emails sent) |
| **Replied** | the prospect wrote back (the badge counts replies nobody has handled yet, the same number as on the *Mail* tab) |
| **Followed up** | at least one follow-up email (not the first) has been sent |
| **Needs attention** | the enrolment failed, usually a missing `{{variable}}` for that prospect (it can't be known earlier, so it appears when the Worker tries to send) |
| **Bounced and opted out** | bounced addresses, people who unsubscribed or asked us to stop, and anyone on the do-not-contact list |
| **Auto replies** | an out-of-office or other automatic reply came in (the follow up carries on) |

A reply nobody has handled is **bold**, like unread mail. A reply that matched no enrolment (the Worker keeps it with the prospect) is shown with the prospect's latest conversation; a reply from someone who was never in a follow up is a conversation of its own, in *Replied*. Mark a conversation as handled, or record Interested / Meeting booked / Not interested (the last also puts the address on the do-not-contact list), Pause, Resume or Stop its follow up, or add the address to the do-not-contact list, from the conversation, from a row (point at it) or for several at once (tick them). Stopping can't be undone: a stopped follow up isn't started again for the same person. **Open in Gmail** goes to the thread, in the right account, to read the whole reply and answer it there. A reply shows its full text when the Worker kept it (`outreach_messages.body`), and otherwise Gmail's short preview; it is always shown as plain text. Search looks in the name, company, address, subject and snippet; the filter next to it narrows by follow up, mailbox and date. Keys: `j` `k` or the arrows move, `Enter` opens, `x` ticks, `/` searches, `Esc` goes back.

**Addresses** (under `/marketing/outreach`): `follow-ups`, `follow-up?id=`, `mail` (`?folder=&mailbox=&followup=&q=&from=&to=&page=&c=`; `?mailboxes=open` opens the mailbox settings), `prospects`, `prospect?id=`, `do-not-contact` and `connect`, where Google sends a person back after they approve a mailbox. That one is registered with Google, so it must not move. The older `sequences` and `sequence?id=` go on to `follow-ups` and `follow-up?id=`, `replies` goes to `mail?folder=replied` and `mailboxes` to `mail?mailboxes=open`.

## What runs by itself

Every minute the Worker (`wrangler.jsonc` cron `* * * * *`, `worker/lib/outreach/`) does two things for each connected mailbox, and then a third:

1. **Reads the new mail.** It goes through what arrived since its last pass (Gmail's history, metadata and the opening snippet only) and matches it to prospects by thread or sender:
   - **Reply**: ends that prospect's follow up. With "Stop for the whole company" on, it also stops everyone else at the same domain. Gmail, Outlook and other free-mail addresses don't count as a company.
   - **Reply asking to stop** ("unsubscribe", "remove me", "not interested, please stop"): also adds the address to the do-not-contact list. The words are looked for in the whole reply, not only in Gmail's snippet.
   - **Reply Gmail did not vouch for** (Gmail's `Authentication-Results` shows no DKIM, SPF or DMARC pass, or shows DMARC failing; anyone can type any From address): saved and shown in Mail like any reply, and it ends the follow up, but it is **not read for what it asks**, so it cannot raise a request or say where a sample is posted. It can opt out only the address it came from.
   - **Out-of-office reply**: recorded, and the follow up carries on.
   - **Bounce**: ends the follow up and adds the address to the do-not-contact list, but only when it names that prospect's own address and the mailbox emailed that address in the last 30 days (anyone can send mail that looks like a bounce). Any other is kept in Mail and changes nothing.
2. **Sends the next email that's due**, at most one per mailbox per minute, and only when all of these hold: it's inside the follow up's sending days and hours (in its time zone) and the follow-up email's wait is over; the mailbox is under its limit for the last 24 hours (warm-up starts at 10 a day and adds 5 each day); the random pause since the mailbox's last email is over (4 to 10 minutes by default); the prospect hasn't replied, bounced or unsubscribed and isn't on the do-not-contact list; and, before a first email, the prospect's domain can receive mail at all. Follow-ups go before first emails.
3. **Sends the sample emails a person has asked for**, if the first two left enough room (see "Quote and sample requests"). A reply that asks for prices or a sample also raises a request, and tells the team.

Other automatic parts: adding an address to the do-not-contact list, by anyone or anything, stops its enrolments at once (database trigger); a mailbox that
Google stops accepting is marked "Reconnect needed"; Gmail's daily limit or a "slow down" pauses the mailbox for 6 hours or 15 minutes; a missing
`{{variable}}` puts that enrolment on "Needs attention" instead of sending a broken email; unsubscribe links work with no login.

Every 3 minutes the Worker also does the autopilot's bookkeeping: it starts drafts for new brands, queues approved emails and keeps approval on "every time". It calls no AI.

None of this uses AI. Reply handling is rules on headers and wording (`worker/lib/outreach/classify.js`); reading what a reply asks for is rules too, for now (see "Quote and sample requests"). The only AI in Outreach is the one on your own computer that researches brands and writes drafts (see "The AI that writes"), and a person reads every draft before anything goes out.

## Quote and sample requests

When a prospect answers an outreach email and really asks for something ("can you send prices?", "could we try a sample?"), the Worker raises a **request** and the
team is told. People decide what to do in **Billing › Requests**, a fourth tab beside VAT invoices, Challans and Quotations. Nothing is emailed to a prospect
except by a person's click: a quotation goes only when someone presses *Send the email*, and a sample's four short emails (below) go only after someone has pressed
*Accept*, *Decline* or *Mark as posted*.

**Where the team sees it.** The Requests tab shows how many are waiting. In the phone app each one is a notification ("Quote request: Northbound Apparel", "Sample request: …",
"Sample address received: …", "Needs a look: … (sample)"), and opening it shows the same pop-up as the web: what they asked for, what they wrote, the delivery address, what
has happened so far, and the buttons for the next step. `/billing?request=<id>` opens one from anywhere. The people told are everyone who can **edit** Billing.

### A quote request

New → Preparing → Sent, or Dismissed.

1. **Prepare quote** takes the request and opens the new-quotation card with the client's name, phone and place already in. Saving the quotation links it to the request.
   (Or **Link an existing quotation**: never a cancelled or rejected one.)
2. **Send the quote by email** shows the email in full: from the mailbox their reply came in on, to the address the request was raised for, subject "Re: <their subject>", a short
   text the person can change, and the quotation's PDF attached (the same PDF that Download PDF makes, made from a fresh read of the quotation, up to 400 KB). It goes in the same Gmail thread.
   The page says which quotation the PDF is of, and the Worker refuses to send it if the request has been linked to another one since (a plain sentence, nothing sent).
3. **I sent it myself** records a quotation that was emailed by hand. Nothing is sent.

Sending needs **Billing edit and Outreach edit**; the Worker checks both, with the caller's own session, before it touches Gmail. The address it goes to is never read from the page. A second press
(or a retry) cannot send twice: the request is marked as being sent, in one database update, before Gmail is asked. Only a clear refusal from Gmail (a 4xx answer) puts it back to being
prepared. If Gmail does not answer at all, or fails on its own side (a 5xx answer), the email may or may not have gone, so the request stays marked and says so; look in the mailbox's Sent folder, and after
two minutes a person can **Release** it.

### A sample request

Samples are **physical**, posted. New → Accepted → Waiting for their address → Address received → Posted. A new one can also be Declined; any open one can be Dismissed; one that needs a person is
**Needs a look**.

- **Accept** shows the exact email that asks where to post it, then queues it. The Worker sends it within a minute from the mailbox the reply came in on, in the same thread. If their first reply already
  holds an address, no email is needed and the request goes straight to *Address received*.
- **Decline** has a note for the team (never sent) and a tick box *Tell them*: a short polite no that offers a quote instead.
- When they answer, the reply is read. An address → *Address received*, and the team is told. A question or a no → *Needs a look*. Something it cannot read → it waits up to 15 minutes for the AI reading
  (when that is switched on), then *Needs a look*. Anything else ("thanks!") → we ask once more, an hour later, at most twice; then *Needs a look*. **Enter the address myself** is there whenever the address came another way.
- **Mark as posted** takes a tracking note and, ticked by default, sends *"Your sample is on its way"* with that note.

The four emails (`worker/lib/outreach/requestEmails.js`, shown word for word before a person accepts) are fixed templates: a greeting, one sentence, a sign-off and the mailbox's own signature. **No model writes to a prospect.**
They go out from the Worker's every-minute run, after the mail pass, and only when enough of its 45 outgoing requests are left (at most three emails a run; the numbers are in *Hardening*). A mailbox that needs reconnecting turns the request into *Needs a look* with that reason.
They go from an **active** mailbox: a paused one keeps them queued (nothing fails; they go when it is switched on), and asking for the address again also waits while the mailbox is at its daily limit. As with the quote, only a clear refusal from Gmail
(4xx) is tried again, in a few minutes, three times at most; if Gmail fails on its own side (5xx) or does not answer, the email may have gone, so it is held (never sent again by itself) and, half an hour later, the team is told to check the Sent folder (a request still waiting for its address is marked *Needs a look*).

### How a reply is read

A reply is read in two steps. The first is fixed rules, on every reply (`worker/lib/outreach/classify.js` `classifyIntent`, `analyse.js`): it decides *intent* (interested, not interested, question, unclear), what they want
(`quote`, `sample`), picks out simple specs ("200 hoodies", embroidery, a month, a budget) and spots an address. It is careful rather than clever: it prefers missing a request to raising a false one
(the ones it misses: see *Raising one by hand*). It cannot see past its phrases: "not at the moment, but do send prices" reads as unclear, "we already have a supplier" as a no, and it knows nothing about languages other than English.
A second step, an AI reading, can overwrite the first (`analysis_source` `'ai'` instead of `'rules'`); the database is ready for it, and it never overwrites in the other direction.

What is stored for each reply, in `outreach_messages`:

| Column | Holds |
| --- | --- |
| `body` | The reply's own words, up to 4,000 characters: quoted history, signatures and control characters cut. At most five replies are fetched in full per pass; the rest follow on the next ones. A reply that asks to stop in its snippet keeps only the snippet; opt-out words found further down the text put the address on the do-not-contact list too. |
| `intent` | `interested`, `not_interested`, `question` or `unclear` |
| `wants` | A list: `quote`, `sample` |
| `analysis` | The reading, below |
| `analysed_at`, `analysis_source` | When, and `rules` or `ai` |

`analysis` is untrusted text from a stranger's email, shown as plain text and never as HTML:

```json
{
  "summary": "Asked for prices: 200 hoodies, embroidery, by March",
  "intent": "interested",
  "wants": ["quote"],
  "specs": {
    "items": [{ "name": "hoodies", "quantity": 200, "colour": "black", "size": "S-XL", "notes": "" }],
    "logo_or_embroidery": "embroidery on the chest",
    "deadline": "March",
    "budget": "",
    "destination_country": "",
    "other": ""
  },
  "is_address": false,
  "address": null,
  "needs_human": false
}
```

`summary` is at most 200 characters. `address` (when `is_address` is true) is `{ name, line1, line2, city, region, postal_code, country, phone }`, with `raw` (the address as they wrote it) when it could not be split. The rules fill what they can
(items with a quantity, the embroidery or print words, a deadline, a budget, the address as written); the AI is meant to fill the rest. Every field is optional. The database keeps `intent` and `wants` to their allowed values and `analysis` to a JSON object of at most 20,000 characters; anything else is dropped rather than failing the reply.

### Raising one by hand

The rules miss some. `requestQuote` and `requestSamples` in `src/lib/outreach/requests.js` raise a request from a reply (they need Billing edit and
Outreach edit). The Mail screen has no *Request a quote* / *Request a sample* buttons for them yet. If one is already open for that person, it is added to rather than doubled.

### Rolling it out

Apply `supabase/migrations/0088_outreach_requests.sql` (undo: `supabase/undo/0088_outreach_requests.undo.sql`) after the phone build that opens `/requests/<id>` has shipped: an older phone build would not know that link. Either order of
migration and Worker deploy is safe: the Worker sends extra fields that the old database function ignores, and the new database functions work with the old Worker.

## Hardening (migration 0090)

A review found places where a stranger's email, or an ordinary mistake, could stop the Worker or do harm. `supabase/migrations/0090_outreach_hardening.sql` (undo: `supabase/undo/0090_outreach_hardening.undo.sql`)
and the Worker that goes with it change this:

- **A strange email cannot slow the Worker down.** What a stranger wrote is cut to a fixed size before any pattern reads it (a reply part 30,000 characters, at most three parts, HTML 60,000, a subject 300, an address header 320;
  a Gmail answer over 1 MB is not read), spaces and blank lines are collapsed first and HTML is read in one pass. Inputs that took 1 to 60 seconds now take milliseconds (`scripts/outreach-requests/hostile.test.mjs` holds each to 50 ms).
- **One bad message cannot hold up a mailbox.** One the database refuses because of its data is skipped (the run's summary shows `skipped` and a line in `errors`) and the cursor moves on. Trouble that is the pass's own (database or Gmail down,
  out of requests, a function missing) skips nothing and is tried again; so is a pass with more than five skips. Tries at reading a reply's text are counted in the database (`outreach_messages.body_attempts`, before each try): three, then it is left alone.
- **Forged mail changes nothing it should not.** A bounce only stops a prospect when it names their own address and this mailbox emailed it in the last 30 days (otherwise it is kept in Mail). A reply Gmail did not vouch for is kept and shown
  but raises no request, gives no delivery address and opts out only the address it came from. An address that would add a second recipient ("x>,<evil@example.com" is a valid prospect row) fails that one email (*Needs attention*) and the next goes out.
- **The do-not-contact list is kept by the sample emails.** One is never claimed for an address on it, one already queued is dropped and the request goes to *Needs a look*; a no, a question or a reply a person must read, before the
  first email has gone, now stops that email too.
- **Who can send.** Accepting a sample with no address yet, *Tell them* on a decline and *Email them* on posting each queue an email to a prospect, so they need **Outreach edit as well as Billing edit**
  ("Sending an email to the prospect needs Outreach edit access as well"). Without an email, Billing edit is still enough. The browser shows a generic sentence for that error.
- **Smaller.** Saving a follow up no longer moves an enrolment the Worker reserved in the last 30 minutes (that sent the same email twice). Specs or an address too big for their columns are left out instead of losing the request and its alert.
  Replies' text is read from 12 of a run's 45 outgoing requests left (it needed 36); the sample emails are looked at from 15 (`REQUEST_EMAILS_RUN_AT` in `index.js` and `REQUEST_EMAILS_NEED` in `requests.js`; both were 25).

Apply 0090 **before** deploying that Worker, which reads `body_attempts` (an old Worker works with the new database). To go back, roll the Worker back first, then run the undo.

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

Then apply `supabase/migrations/0087_outreach_followups.sql` (undo: `supabase/undo/0087_outreach_followups.undo.sql`), after 0084. It is additive and safe to run twice: a `wait_days_max` column on `outreach_steps` (steps that already exist keep waiting exactly their days), the function that picks a prospect's day inside a range, new versions of `outreach_record_send` and `outreach_save_sequence` (their bodies are the old ones with the picked days in place of the fixed wait, and `follow up` in the messages) and of `outreach_enroll` and `outreach_enrollment_status_change` (the old bodies, with `follow up` in one error message each), the view `outreach_conversations` with `outreach_mail_list()` and `outreach_mail_counts()` that the Mail screen reads, `outreach_followup_stats` for the follow ups list, and three indexes. They run as the signed-in person, so the row level security of 0084 decides what each person sees. Without 0087 the Mail screen says it needs the update and everything else keeps working.

Quote and sample requests are another migration, `0088_outreach_requests.sql` (undo: `supabase/undo/0088_outreach_requests.undo.sql`). It adds two tables, five columns to `outreach_messages` and the functions behind the
Requests tab, and replaces one function (`outreach_record_inbound`). Read "Rolling it out" under "Quote and sample requests" first.

Letters has two more, `0086_outreach_letters.sql` and `0089_outreach_letters_single_qr.sql` (see Setting up Letters, below). `0090_outreach_hardening.sql` (undo: `supabase/undo/0090_outreach_hardening.undo.sql`, see *Hardening*) replaces nine functions with edited copies and adds one column and one function; apply it **before** deploying the Worker. Apply the outreach migrations in number order: 0084, 0086, 0087, 0088, 0089, 0090, 0091, 0092.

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

Each person who'll send outreach goes to **Outreach › Mail**, presses the gear next to *Mailboxes* (or **Connect a mailbox**), then **Connect a Google account**, and signs in. Google asks for permission to send email and to read mail.
Outreach only reads metadata and the opening snippet of new messages, to spot replies, bounces and out-of-office messages from prospects. After connecting,
set the **sender name** and a plain-text **signature**. For prospects in the US, include the company's postal address in the signature.

### 7. Before the first send

- Add a section about prospecting to the privacy policy (suggested wording under Rules below).
- Write a follow up, preview it for a few real prospects, and use **Send me a test** on each email.
- Start small. Warm-up is on by default.

## Writing emails that get replies

- **Keep the first email short**: under about 125 words, one point, one question. Follow-ups: two or three sentences.
- **Personalise it** with `{{first_name}}` and `{{company}}`, and ideally a line written for each person, imported as a column such as `icebreaker`.
- **Plain text, at most one link**, no images or attachments. The editor's checks flag these.
- **Leave a follow-up email's subject empty**, so it replies in the same thread.
- **Say how to opt out**, e.g. "If this isn't relevant, just let me know and I won't follow up." Or switch on the follow up's unsubscribe link.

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

## Letters

A short personal letter to a prospect, posted on paper. Each one is made in five steps:

1. **Start.** **Start letters for new prospects** makes a letter for every prospect that has a website and none yet. It skips the do-not-contact list and anyone who is a customer, not interested, bounced or unsubscribed.
2. **Research.** The Worker reads up to four pages of the prospect's own website (home, about, contact). The AI picks one or two specific details, the founder's name and a postal address. A detail is kept only if its quote appears word for word on the page it cites. An address is kept only if the site prints a street, a town and a postcode that postcodes.io says is real. Anything that can't be proved is dropped, never guessed. If the prospect has a `company_number` custom field, the registered office and a sole director are also read from the public Companies House pages. Letters are for UK addresses.
3. **Write.** The AI writes an email draft from those details only, and a printed letter from the same details when one is wanted. House rules (broken ones show in red on the page): the letter is 40 to 110 words and the email 40 to 140; no long dashes, no exclamation marks, no links; signed by the sender; opens on a researched detail; names no product but hoodies. The greeting line is written by code: an email says "Hi Anna," only when the brand was imported with that first name, and "Hello," otherwise. A draft that breaks a rule is rewritten with the problems listed (3 tries in all for a letter, 4 for an email), then left for a person: a letter is marked **Needs an edit**, an email shows its problems.
4. **Review.** You read each letter next to the quotes and the address it rests on. Edit, rewrite, approve or reject. Only a letter with no problems can be approved, and the database enforces that. Editing an approved letter sends it back to review.
5. **Print and post.** The browser draws each approved letter in a handwriting style with a QR code. **Download print pack** gives one PDF with a page per letter, and optionally an envelope page per letter with the address in plain print (post office machines read print better than handwriting). Print, post, then select the letters and press **Mark posted**.

**The handwriting** is drawn by the browser from a handwriting font (SIL Open Font License, in `public/fonts/handwriting/`), with every letter's outline, slant, size and spacing varied a little and the same letter drawn the same way every time it is opened. It reads as a quick ballpoint hand at a glance, but it is software, not a pen: close up you can tell it is one style of handwriting throughout, with no crossings-out or ink skips. Don't describe it to a prospect as written by hand. Nothing is drawn by the Worker, so rendering costs nothing and works on the free plan.

**The QR code** is the same on every letter by default: one address from Settings (by default the website's front page, tagged `utm_source=letter` so the website can tell the visits came from a letter), straight to the landing page. Nothing is counted here. Settings can instead give each letter its own code: the QR code then holds `<scan address>/l/<code>`, and the Worker counts the scan and forwards the visitor to the landing page (the website's front page, tagged `utm_source=letter` and the letter's name). Those scans are counted once the letter is approved, and a scan says that someone scanned, not who. An unknown or not-yet-approved code goes to the landing site's front page, never to an error. Changing the QR code changes it on every letter drawn from then on; letters already posted keep the old address, so keep the old address working.

**Email drafts.** Each letter also gets a short email from the same facts. **Use in emails** copies a clean draft into the prospect's details as `ai_subject` and `ai_body`. A follow up email whose subject is `{{ai_subject}}` and whose message is `{{ai_body}}` then sends it (the mailbox signature is added as usual, so the draft ends with a first name only). A prospect without a draft just shows *Needs attention*, like any missing variable.

### Setting up Letters

1. **Apply the migration** `supabase/migrations/0086_outreach_letters.sql` (additive; undo is `supabase/undo/0086_outreach_letters.undo.sql`). It uses the same permissions as the rest of Outreach: view to see, edit to start, review and post, director or system admin to change Settings.
2. **Set up the AI** on the computer that will write (see "The AI that writes").
3. **Deploy** (`npm run deploy`). This adds the `/l/*` route and a fourth cron trigger (`*/3 * * * *`). The free plan allows only a few cron triggers per account: if Cloudflare refuses the fourth, remove one you don't use or move to the paid plan; everything except the autopilot works without it. `OUTREACH_SUBREQUEST_LIMIT` must be at least 40; the shipped 45 is fine.
4. **Open Letters, Settings.** Set the sender's name and company (needed before anything is written), and check the QR code address (the default sends everyone to the website's front page). If you choose a different QR code on each letter instead, check the scan address (`https://kazimfg.com.np`) and the landing page. The one-QR-code choice needs `supabase/migrations/0089_outreach_letters_single_qr.sql` (additive; undo is `supabase/undo/0089_outreach_letters_single_qr.undo.sql`).
5. **Try one.** Start letters, open a letter, then **Research**, **Write**, **Preview handwriting**.

On the Workers free plan a research step can come close to the 10 ms CPU limit. If research fails with *Worker exceeded CPU time limit* (error 1102), move to Workers Paid ($5 a month).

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
| Mailbox says *Reconnect needed* | The account's password changed, or access was removed in the Google account. Connect it again (Mail › the gear next to Mailboxes). Follow ups and history are kept. |
| "Gmail's daily sending limit … was reached" | Sending resumes by itself after a few hours. Lower the mailbox's daily limit. |
| Overview says the worker hasn't run | The cron trigger isn't deployed (`npm run deploy`), or a secret is missing (`npx wrangler secret list`). Cloudflare › Workers › kazi-app › Logs shows each run. |
| Google shows `redirect_uri_mismatch` | The redirect URI in step 3 must exactly match the address the dashboard is opened at, with no trailing slash. |
| Google shows `org_internal` or "access blocked" | You're signing in with an account outside the Workspace. Use your company account. |
| "Gmail isn't set up yet" or "Outreach isn't set up yet" | A Worker secret from step 4 is missing or `OUTREACH_SECRET` is shorter than 32 characters. |
| Outreach isn't in the Marketing menu | The person has no View on the Outreach tab (step 5). |
| An enrolment says *Needs attention* | The message says why: usually a missing `{{variable}}` for that prospect. Fill it in, or add a fallback, then press **Retry** (in Mail's *Needs attention* folder, or on the prospect's page). |
| Mail says it "needs the latest database update" | Apply `supabase/migrations/0087_outreach_followups.sql` (Setup, step 2). |
| Billing › Requests says the database has not been updated | Migration `0088_outreach_requests.sql` is not applied yet. |
| A sample request says *Needs a look* | Its pop-up says why (a question, a refusal, three asks with no address, or a mailbox that needs reconnecting). *Enter the address myself* carries on from there. |
| A quote request says *Sending…* for more than a couple of minutes | The Worker stopped before Gmail answered. Look in the mailbox's Sent folder; if the email is not there, press *Release it* and send again. |
| A reply asked for prices and no request appeared | Either the rules did not recognise it (`outreach_messages.intent` shows what it decided; the Worker's log says more), or Gmail did not vouch for the sender: then `intent` and `analysis` are empty and the run's summary counts it under `unverified`. Read it in Mail, and raise the request by hand if it is real (the browser's `requestQuote` / `requestSamples`; the Mail screen has no buttons for them yet). |
| A bounce is in Mail but the prospect was not stopped | It named an address this mailbox did not email in the last 30 days (or not the prospect's own), so it was kept and changed nothing. If it is real, add the address to the do-not-contact list yourself. |
| The last run's summary has `skipped` | Each is a message the database refused because of its data; it is not in Mail, the pass went on, and the line in `errors` says why. It is still in the Gmail inbox. |
| An enrolment says *Needs attention*: "… can't be used as an email address" | The prospect's address has a character that cannot go in a header (a comma, a bracket, a space…). Correct it on the prospect, then press **Retry**. |
| A reply's text stays as only its first words | Its text was tried three times and Gmail did not give it, or the whole message was over 1 MB, so the snippet is all there will be. |
| A sample request says *Needs a look*: "… is on the do-not-contact list" | Someone asked to stop (or it was bounced) after the sample was accepted, so no email went. Contact them another way if they still want it. |
| "Sending an email to the prospect needs Outreach edit access as well" | Accepting a sample with no address yet, declining with *Tell them* and posting with *Email them* send an email to the prospect. Ask for Outreach edit, or do it without the email (enter the address yourself, untick *Tell them*). |
| "No AI is running on this computer" | Start `scripts/local-ai/start-outreach-ai.bat` on the laptop and leave its window open. |
| "The AI is running but doesn't allow this website" | It was started another way. Use the launcher. |
| "The browser is blocking it" | Click the icon left of the address, allow access to apps on this device, and try again. |
| New brands stay "New" | Drafts are written only while the autopilot is on and Outreach is open on a computer whose AI is connected. |
| A letter stopped at *no postal address* | The site doesn't print a street, town and postcode. For a UK limited company add a `company_number` custom field to the prospect and research again, or leave it. |
| *The website couldn't be read* | The site blocked the Worker or was down. Try again later, or write to the prospect another way. |
| Scans stay at 0 | Scans are only counted when each letter has its own QR code (Settings, The QR code). The default is one QR code on every letter, which counts nothing here: look for visits tagged `utm_source=letter` on the website. With a code on each letter, scans count only once a letter is approved, and it must be printed with the QR code the page shows. Check the scan address in Settings is the live dashboard address. |

## What's stored

Prospects' details and tags; every email sent, including its text; for replies, auto-replies and bounces, the sender, subject and Gmail's short snippet (mail that isn't
about a prospect isn't stored); for letters, the quotes and facts used, the address, the letter and email text, the scan count (only when each letter has its own QR code), but not the website pages themselves; the do-not-contact list; Google refresh and access tokens, AES-GCM encrypted. Disconnecting a mailbox revokes Google access; its history stays.

For each reply, how many times the Worker tried to read its text (`body_attempts`). For quote and sample requests: the text of each interested reply (4,000 characters at most, quoted history and signatures cut), what the rules or the AI made of it, the request itself with its delivery address and tracking note,
who did what and when, and the emails sent for it (as outreach messages of kind `quote` and `sample`).

## Not moved here (still on the website)

The website's admin also has a cross-channel **Pipeline** view and the merch **quiz** with its daily self-improving optimizer. They need the website's quiz and quote tables, so they were left where they are. Outreach here does not depend on them. The website's Letters were rebuilt here without Scribeless: the handwriting is drawn in the browser, posting is by hand (or a print-and-post service chosen later), and the AI uses OpenRouter's free models.

## Where the code is

| What | Where |
| --- | --- |
| Page, routes | `src/pages/Outreach.jsx`, `src/components/outreach/` (the Mail screen is `MailScreen.jsx` with `MailSidebar`, `MailToolbar`, `MailList`, `MailThread`, `MailboxDrawer`; its plain functions are `mailModel.js`; the follow up editor is still in the `Sequence*` files) |
| Browser reads and writes | `src/lib/outreach/api.js` |
| Worker routes, cron, Gmail, encryption | `worker/lib/outreach/`, wired in `worker/index.js` |
| Tables, access rules | `supabase/migrations/0084_outreach.sql`; wait ranges and the Mail view and functions: `supabase/migrations/0087_outreach_followups.sql`; letters: `supabase/migrations/0086_outreach_letters.sql` and `0089_outreach_letters_single_qr.sql`; quote and sample requests: `supabase/migrations/0088_outreach_requests.sql` |
| Requests: tab, pop-up, cards | `src/components/billing/requests/`, wired in `src/pages/Billing.jsx` |
| Requests: reads, buttons, sending a quote | `src/lib/outreach/requests.js` (and `requestView.js`), `worker/lib/outreach/requests.js` |
| Reading replies, cutting quoted text, the fixed emails | `worker/lib/outreach/analyse.js`, `replyText.js`, `replyBodies.js`, `requestEmails.js` |
| Requests: tables, access rules, notifications | `supabase/migrations/0088_outreach_requests.sql` |
| Hardening | `supabase/migrations/0090_outreach_hardening.sql`; in the Worker `classify.js` (`senderAuthenticated`), `replyText.js`, `replyBodies.js`, `google.js` (the size limit), `mime.js` (`AddressError`), `worker.js` (skipping a message) |
| Accounts and their brands | `supabase/migrations/0092_outreach_accounts.sql`; the page's arithmetic `src/components/outreach/boardModel.js`; `signedFor` in `worker/lib/outreach/letters/service.js` |
| Tests | `scripts/outreach-requests/` (`hostile.test.mjs` holds the time limits), `scripts/rehearse-migration/0088*.test.mjs`, `0090.test.mjs` (the SQL, and its undo) and `0090.worker.test.mjs` (the Worker against it) |
| Letters screen | `src/components/outreach/LettersBoard.jsx`, `src/components/outreach/letters/`, `src/lib/outreach/lettersApi.js` |
| Letters handwriting, QR code, print PDF | `src/lib/outreach/letters/handwriting/`, fonts in `public/fonts/handwriting/` |
| Letters research, writing, QR scan route | `worker/lib/outreach/letters/`, wired in `worker/index.js` and `worker/lib/outreach/index.js` |
