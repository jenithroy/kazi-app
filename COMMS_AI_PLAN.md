# Kazi Communications and AI Plan

Prepared for the directors · 9 November 2026 · Draft for discussion

We propose to put every work conversation and call into the ERP as searchable text. An AI assistant then answers questions and suggests changes that a person approves. About three to four months of building covers the first stages (our estimate); the decisions we need from the directors come first.

Reading this without our code or earlier conversations? Section 17 gives the background: what exists today, what was decided, what was only assumed and what was checked.

---

## 1. Decisions we need

We ask the directors to decide the eight items below; each has our recommendation.

| # | Decision | Our recommendation | Why it matters |
| --- | --- | --- | --- |
| 1 | Approve the plan and its order: foundation, WhatsApp chat, transcription, assistant, calls; training and cameras later | Approve | Each stage builds on the one before it |
| 2 | Name the company or director who will own the Meta business account and supply company documents | A company-owned account, never one person's personal login | Verification takes time and gates WhatsApp calls; the owner controls our numbers, billing and access keys |
| 3 | Agree on new dedicated WhatsApp numbers (clients, sourcing) that staff use only through the ERP | Approve; tell clients and suppliers to use them | A number on the ERP cannot also be used in the WhatsApp phone app, and only chats on these numbers can be captured |
| 4 | Approve consent papers and a legal review before any recording starts | Approve | Meta requires clear notice and Nepal's recording rules still need confirming; staff papers do not cover clients or visitors |
| 5 | Approve the hosting approach: paid cloud plan now, the office PC for AI work, a camera recorder later, no office data centre now | Approve | The data is small and the cloud keeps the system online (see section 7) |
| 6 | Confirm scope: work conversations only; private staff chats stay out of the AI | Confirm | Lowers privacy risk and misunderstanding |
| 7 | Set a ceiling for monthly running costs and ask for quotes on hardware | About US$95 a month before AI usage (see section 8) | Keeps spending visible while AI usage is measured |
| 8 | Treat selling the AI to other manufacturers as a separate, later decision | Agree | Meta's rules limit how WhatsApp data can feed anything we sell; we keep records tagged so the option stays open |

---

## 2. What we are building

The ERP becomes the one place where every work conversation and call is stored as searchable text, and an assistant uses it to answer questions and propose changes.

1. **One record.** Every work message, call recording and transcript is stored with who, when and which channel. The original audio is kept, so transcripts can be redone as speech recognition improves.
2. **Channels that feed it.** Team chat and Instagram leads exist today. WhatsApp chats with clients and suppliers, team calls and WhatsApp calls are new. Camera events come last.
3. **An assistant.** It reads the record and live ERP data. It answers questions such as "how many people were present today?" with figures taken from the database, and drafts suggestions such as "create a task from this call".
4. **Approval.** The assistant never changes a record by itself. A person approves, edits or rejects each suggestion; an approved one passes the same checks as a manual change, and every decision is logged. Those decisions are also the best material for training our own models later.

Principles that hold throughout: work conversations only; no call is recorded without an announcement; the AI never changes a record without approval; original audio is kept; every record carries a tag saying where it came from. The tools are listed in section 13, and technical notes for the build team are in section 16.

How the parts fit together:

```
  Team chat (built) · Instagram leads (built) · WhatsApp chats (new)
  Team calls (new) · WhatsApp calls (new) · Cameras (last, text events only)
                                 │
                                 ▼
        ┌────────────────────────────────────────────────┐
        │ ONE RECORD (cloud database and audio storage)  │◄── OFFICE AI WORKSTATION
        │ every message, call and transcript, tagged     │    speech-to-text and training;
        │ with who, when, channel and source             │    copies data down and
        └────────────────────────────────────────────────┘    writes results back
                                 │
                                 ▼
        ┌────────────────────────────────────────────────┐
        │ ASSISTANT: reads the record and live ERP data  │
        │ answers questions and drafts suggestions       │
        └────────────────────────────────────────────────┘
                                 │
                                 ▼
        ┌────────────────────────────────────────────────┐
        │ A PERSON approves, edits or rejects            │
        └────────────────────────────────────────────────┘
                                 │
                                 ▼
              ERP records change; every decision is logged
```

---

## 3. Where we are today

Team chat and Instagram leads exist; WhatsApp chat, calls and the AI assistant do not, and conversations are spread across several places.

| Area | Status | Note |
| --- | --- | --- |
| Team chat | Built (website and mobile app), includes voice notes | Little used, because staff go back to WhatsApp for clients and suppliers |
| Instagram and Messenger leads | Built, run by a separate bot service | As last checked on 4 Nov 2026, the bot's replies had not reached customers since late September because its Instagram access token expired; a new token is needed |
| WhatsApp client and supplier chat | Not built | Needs a Meta business account and new numbers |
| Calls | Not built | Team calls and WhatsApp calls are separate pieces of work (see section 5) |
| AI assistant | Not built | The ERP already holds attendance, orders, stock and money data for it to read |
| Central record of conversations | Started (10 Nov 2026) | A protected table now holds the Instagram lead chats as text: 526 messages copied from the bot, and each new one as it arrives. Copying team chat is built but off until the staff papers are signed. A read-only page for the top tier is built, not yet on the live website |
| Storage | Free cloud plan | 500 MB database and 1 GB of files (the database is about 32 MB today); new audio and files will exceed this |

---

## 4. Phases and timing

Phases 1 to 5 take about three to four months if nothing blocks; phase 0 runs alongside and decides how soon WhatsApp calls can start. All times are our estimates. Status on 10 Nov 2026: phase 1 is partly done. The central record is live in the database and already holds the 526 Instagram lead messages, copied from the bot, and each new one is copied as it arrives. Copying team chat is built but switched off until every member of staff has signed the papers. A read-only page for the top tier to read the record is built but not yet on the live website. Still to do in phase 1: the log of AI suggestions, the transcription queue, the training log and audio storage; they are held back on purpose until the first code needs them, because their shape is only a guess before then. The phase 3 speech test kit is ready to run on our recordings.

| Phase | What the directors will see | Needs | Time |
| --- | --- | --- | --- |
| 0. Paperwork (start now) | Meta verification submitted, new numbers, a privacy policy, signed staff papers, the lawyer's answers | Company documents; a director as account owner | Weeks of waiting, little build effort |
| 1. Foundation | One place holding every message, call and transcript with source tags; a log of AI suggestions and decisions; audio storage; team chat and Instagram copied in | Paid cloud plan | About 1 week |
| 2. WhatsApp chat | Staff answer clients and suppliers inside the ERP (website and phone app), tested first on Meta's free test number. A short test also runs here: can a WhatsApp call be connected to our own call rooms? Doing it now means phase 5 holds no surprise | A new number to go live | 2 to 3 weeks |
| 3. Transcription | Voice notes become text; local Nepali speech models tested on about 30 real recordings | The office PC; real recordings | 1 to 2 weeks, overlapping phase 2 |
| 4. Ask the business | Typing "how many were present today?" returns a figure from live data; then suggestions with an approve button | Phases 1 and 2 | 2 to 3 weeks |
| 5. Calls | Team calls and meetings first, then WhatsApp calls (their connection test already ran in phase 2); phone lines last | WhatsApp calls need a verified Meta account | 3 to 4 weeks, then 2 to 3 |
| 6. Training | Speech model tuned on our corrected transcripts; later a model that picks the right ERP action from approvals | Months of data; the office PC | After phase 4 has run for some months |
| 7. Cameras | A narrow pilot: entry and exit times, head counts, "is this station staffed" | Legal check, quotes, a local recorder | Last |

The same plan month by month, with the gates that can hold it up:

| Track | Month 1 | Month 2 | Month 3 | Month 4 | After |
| --- | --- | --- | --- | --- | --- |
| Build | Foundation; WhatsApp chat, with the call-connection test on the test number; transcription test | Ask the business (read-only, then suggestions) | Team calls and meetings | WhatsApp calls, if the account is verified | Training; cameras pilot |
| Paperwork and checks | Verification submitted; numbers; privacy policy; staff papers; lawyer briefed | Waiting on Meta; lawyer's answers | **Gate:** lawyer sign-off before any recording starts | **Gate:** verified Meta account before WhatsApp calls | Camera and recording rules confirmed |
| Hardware | Office PC upgrades | | | | Camera and recorder quotes, then pilot |

---

## 5. Calls

Calls split into three lanes because each follows different rules, and we build team calls first.

| Lane | Who | How | Recording | Depends on | Cost |
| --- | --- | --- | --- | --- | --- |
| A. Team and UK directors | Staff, including people in the UK | Calls and meetings in our own rooms inside the app, not on WhatsApp | Off by default; a banner shows when it is on; transcript afterwards | Nothing from Meta, so it can start first; it also builds the call, recording and transcription machinery that lane B reuses | About US$50 a month at our size (our estimate; vendor's paid tier) |
| B. Nepal clients and suppliers | Mostly Nepal to Nepal | WhatsApp calls placed and answered inside the ERP | Meta plays a spoken announcement to both people and either can hang up; recording is free for now and we must save each file within 7 days | A Meta account at the 2,000-recipient messaging level, usually reached through business verification; a number registered for the ERP | A client calling us is free. Us calling a Nepal number is [US$0.0114 a minute](https://developers.facebook.com/docs/whatsapp/cloud-api/calling/pricing) (about Rs 1.6); 20 hours a month is about US$14 |
| C. Ordinary phone calls | Anyone on a SIM | Not captured. After a call the staff member leaves a 30-second voice note, which the app transcribes | Only our own staff member's summary is recorded | Nepal's rules for software-based calling to ordinary numbers are unclear and need a telecom lawyer | None now |

Four points shape this:

- A call is captured only if the client or supplier uses the business number. Put it on cards, invoices and the Facebook page, and call back from the ERP.
- WhatsApp calls are voice only today (Meta lists video as planned) and one-to-one.
- The messaging level is Meta's daily limit on how many different people a number may start a conversation with. New accounts start at 250; replying to people who write to us does not count. Calling cannot be switched on below 2,000.
- Meta has not documented how to connect its calls to our own call rooms, so lane B starts with a short technical test, and it runs early (phase 2): on Meta's free test number, which is exempt from the 2,000 limit, with LiveKit's free tier, so it costs nothing and settles the question before any of lane B is scheduled. If the connection cannot be built, lane B stays on the staff's phones and, like lane C, keeps only the after-call voice note.

---

## 6. The AI

The assistant comes first because it gives correct figures and produces the approvals that our own models later learn from.

**The assistant (phase 4).** It reads the central record and live ERP data. It answers "how many were present today?" from attendance records, not from memory, and drafts suggestions such as "move this order to dispatch" or "create a task from this call". It starts read-only; suggestions with an approve button follow, beginning with low-risk actions. Whether it runs on a hosted model or on the office PC is decided in phase 4 after a pilot; text from WhatsApp stays on our own machine where possible.

**Why every change needs approval.** A wrong change to an order, stock level or payment is costly. Each suggestion shows the messages it came from; a named person approves, edits or rejects it; money, stock and payroll changes always need approval; every decision is logged.

**What we train ourselves (phase 6).**

- Speech recognition tuned to our Nepali and English mix, using corrected transcripts of our own recordings.
- A model that reads a conversation and proposes the right ERP action, learned from approved and rejected suggestions.
- Optionally, a model that drafts replies in our team's style.

Training runs on the office PC (graphics card with 12 GB of memory). For a rare larger run we would rent cloud graphics cards by the hour rather than buy one.

**Why not train first.** A trained model learns how to do a task; it does not reliably remember figures. Asked "how many were present today?", it would give a believable guess, while the assistant looks the number up. The assistant's approved and rejected suggestions become the training material, so both are in the plan and the assistant comes first.

**Our data first.** Everything is stored in our own database before any training. Each record carries a source tag (WhatsApp, Instagram, team chat, call, camera) so we always know what may be used where (see section 10).

---

## 7. Where the data lives

We recommend keeping the live system in the cloud, using the office PC for AI work and a local recorder for cameras, and not building an office data centre now.

**Why the cloud stays**

- **The data is small.** We estimate about 115 GB a year (table below). A paid cloud plan holds that for a few dollars a month.
- **The free plan is the limit, not the cloud.** [Supabase's free plan](https://supabase.com/pricing) gives 500 MB of database and 1 GB of files, and pauses projects after a week of inactivity. The paid plan costs US$25 a month and includes an 8 GB database, 100 GB of files and daily backups kept for 7 days.
- **It must stay online.** The apps, WhatsApp messages and calls, and any future customers need a server that is always reachable. An office typically has one internet line, occasional power cuts, theft and fire risk, and no one whose job is running servers.
- **Moving the live system is its own project.** [Self-hosting Supabase](https://supabase.com/docs/guides/self-hosting/docker) means running about a dozen services, plus secure web access, email, secrets and backups ourselves. That risks daily operations for no storage benefit.

| Data | Assumption | Per year |
| --- | --- | --- |
| Text messages | 5,000 a day at about 1 KB each | about 2 GB |
| Call audio | 10 hours a day, compressed to about 11 MB an hour | about 40 GB |
| Client images and files | 100 a day at about 2 MB each | about 70 GB |
| Transcripts and AI notes | The text of all calls and notes | under 1 GB |
| **Total** | | **about 115 GB** |

These are our assumptions, not measurements; please correct them.

**Where each part lives**

| Part | Where | Why |
| --- | --- | --- |
| Live ERP database, chats, central record | Cloud (Supabase paid plan) | Always on, backed up, reachable by the apps and by Meta |
| Call audio and WhatsApp files | Cloud storage now; a cheaper archive later, such as [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/) at US$0.015 per GB-month with no download fees | Small volumes; keeps the access rules we already have |
| AI workstation: speech-to-text, training | The office PC with the graphics card | The card is there; it copies training-eligible data from the cloud and writes results back |
| Backups | A nightly encrypted copy to an office disk and to a second cloud location | Gives us our own copy in the office without making the office a single point of failure |
| Camera video | An office recorder with local disks, kept 14 to 30 days | Video is far too large to upload; only text events and flagged clips leave the recorder |

**When an office server would make sense.** Revisit it if hot data reaches several terabytes, if rules require data to stay in Nepal, or if yearly cloud costs clearly exceed the cost of running our own. Selling the AI would need professional hosting anyway.

**Hardware: what to buy and when**

| Stage | What to buy | Notes |
| --- | --- | --- |
| A. Now | For the office PC: RAM from 16 GB to 32–64 GB, a 2 TB SSD for datasets, a UPS (battery backup), a 4–8 TB disk for backups | Prices need local quotes |
| B. When cameras start | Wired PoE cameras, a PoE switch, a recorder (a hardware recorder or a small always-on server with surveillance-grade disks), a UPS, a separate camera network, a second internet line | Start with a pilot of 1–2 cameras |
| C. Only if needed | An always-on office server with mirrored SSDs and a disk array | Revisit when the triggers above appear |
| Not now | GPU servers, racks, large storage arrays | Rent graphics cards by the hour for rare large training runs |

**How the cameras connect.** Cameras are wired with network cable that also powers them (PoE) to a switch, then to a recorder that keeps the video for 14 to 30 days. Analysis software on the office PC or a small server turns the video into short text events such as "09:12, two people at cutting table 2". Only those events, and links to flagged clips, go into the database; the video itself never does.

```
  Cameras ──(network cable, PoE)──► Switch ──► Recorder (office disks, 14–30 days of video)
                                                  │
                                                  ▼
                                    Analysis software (office PC or small server)
                                    video ──► short text events
                                                  │
                                                  ▼
                          Cloud database: text events + links to flagged clips only
```

[Frigate](https://docs.frigate.video/configuration/genai/genai_config/) is an open-source example. It detects people and objects and can add AI-written descriptions of events using a language model that runs locally. Its [hardware guide](https://docs.frigate.video/frigate/hardware/) recommends Dahua or Hikvision cameras, advises against Wi-Fi cameras and suggests a separate camera network.

**Camera storage.** A 1080p camera records about 10 to 20 GB a day (at 1 to 2 Mbps; our arithmetic). Eight cameras kept for 30 days need about 2.5 to 5 TB. Actual use depends on camera settings and the scene.

---

## 8. Costs

Software running costs are about US$95 a month (about Rs 13,000 at an assumed Rs 140 per dollar) before AI usage; hardware, legal fees and AI usage are still open.

| Item | What it covers | Cost | Status |
| --- | --- | --- | --- |
| [Cloud database and files (Supabase paid plan)](https://supabase.com/pricing) | Live ERP data, chats, audio and files | US$25 a month; extra files US$0.0213 per GB beyond 100 GB | Price checked 9 Nov 2026 |
| [Team call rooms (LiveKit)](https://livekit.io/pricing) | Calls and meetings inside the app | From US$50 a month | The vendor's Ship tier includes 150,000 call minutes a month, counted per person in a call (our example: 20 calls a day of 30 minutes with 3 people is about 54,000 a month), and 600 minutes of recording. Extra recording costs US$0.001 to US$0.005 a minute, so recording every call in that example would add roughly US$55 to US$90 a month. Read on the vendor's page on 10 Nov 2026; our arithmetic, not a quote |
| [WhatsApp usage (Meta)](https://developers.facebook.com/docs/whatsapp/pricing) | Our calls to Nepal numbers, replies, template messages | Calls out US$0.0114 a minute; replies US$0.0034 each after 1,000 free per number each month; marketing messages US$0.0732 each; a client calling us is free | Meta rate cards effective 1 Oct 2026. An example month (20 hours of outgoing calls and 3,000 replies from one number) is about US$20 |
| AI assistant usage | Answers and suggestions | Not yet known | Measured in a pilot; we set a monthly spending cap |
| Office PC upgrades | RAM, SSD, UPS, backup disk | Quote needed | Hardware stage A |
| Cameras and recorder | A pilot of 1 to 2 cameras, then more | Quote needed | After we know the camera count |
| Legal | Privacy policy, recording consent wording, cameras, selling | Quote needed | From a lawyer |
| New numbers | One or two SIMs for WhatsApp | Operator tariff | Before phase 2 goes live |
| Development time | Building the phases | Not priced here | Assumes the current team |

---

## 9. Legal and consent

Meta's rules below are checked against its own pages; Nepali rules are not yet confirmed and need a lawyer before any recording starts.

- **WhatsApp data and AI.** [Meta's terms](https://www.facebook.com/legal/Meta-Terms-for-WhatsApp-Business-Platform) (last modified 23 Sep 2026) bar using WhatsApp data to train or improve AI models, with one exception: fine-tuning a model for our exclusive use that does not improve any other model. Sharing the data with outside vendors is restricted unless the vendor acts as our service provider. Meta's separate ban on general-purpose AI chatbots targets vendors whose main product is AI; an assistant used by our own staff does not appear to be caught by it. This is our reading, not legal advice.
- **Instagram and Messenger.** [Meta's platform terms](https://developers.facebook.com/terms/) (updated 3 Feb 2026) contain no AI-training ban that we found. They do require a privacy policy saying what we store and why, and deletion when a person asks. Whether Instagram messages fall under the messaging exemption is unclear.
- **Notices.** Meta's [messaging policy](https://whatsappbusiness.com/policy/) makes us responsible for the notices and consents needed to store and use people's messages, including a published privacy policy. On calls, Meta's spoken announcement tells both people the purpose of the recording, and either can hang up.
- **Staff.** All staff sign papers before any recording or analysis starts. The scope is work conversations only. People based in the UK should have the papers checked against UK rules.
- **Recording in Nepal.** We have not confirmed Nepal's rules. Commentary we found says recording a private conversation may need the other person's consent. A Nepali lawyer must confirm before recording is switched on.
- **Cameras.** Staff papers do not cover visitors and delivery people. We have not researched Nepal's rules on workplace cameras, so the pilot stays narrow and signs are posted.
- **Phone lines.** Nepal Telecom's business SIP service is reportedly for organisations with 100 or more numbers, and we found no clear ruling on software calling ordinary Nepali numbers. A telecom lawyer should confirm.

---

## 10. Selling this later

We can sell the software and an assistant that learns from each customer's own data; we cannot sell a model that has learned from our WhatsApp data.

- **The rule.** Meta's terms allow fine-tuning on WhatsApp data only for a model for our own exclusive use. A model offered to other businesses is not exclusive.
- **What we do now.** Every record carries a source tag, and the tag follows anything derived from it: transcripts, summaries and AI suggestions made from WhatsApp content.
- **Two training sets.** An internal one (everything) and a sellable one (nothing with a WhatsApp tag), built by one routine that records which data went into which model.
- **No shortcuts.** The internal model never labels or teaches the one we would sell, and real WhatsApp messages are never used as examples inside a product we sell.
- **What a customer would get.** The ERP plus an assistant that learns only from that customer's own data in their own account. That needs the ERP to support several companies, which it does not yet; it is a separate project and decision.
- **Our clients.** Their conversations must never travel inside a product sold to other manufacturers, and a lawyer reviews all of this before any sale.

---

## 11. Risks

The largest risks are people and paperwork rather than technology.

| Risk | Effect | How we handle it |
| --- | --- | --- |
| Staff, clients or suppliers keep using personal WhatsApp and SIM calls | Records are incomplete and the AI sees a partial picture | Publish the business numbers; staff call back from the ERP; we measure each month what share of conversations is captured |
| Meta verification is slow or refused, or the account sits with one person | WhatsApp calls are delayed; numbers could be lost | A company-owned account; start the paperwork now; build and test on Meta's test number meanwhile |
| Meta's pages contradict each other and change often | Plans may shift | Re-check before each phase; keep the WhatsApp code separate from the rest |
| The AI suggests something wrong | A wrong change to orders, stock or money | Nothing changes without approval; money, stock and payroll always need a named approver; every decision is logged |
| Nepali speech recognition is less accurate than hoped, especially on phone audio and mixed Nepali and English | Poor transcripts | Test on about 30 real recordings first; keep the original audio so transcripts can be redone; correct and tune |
| A privacy complaint or breach of consent rules | Legal and reputation damage | Signed papers, announcements, a privacy policy, lawyer review before recording, work conversations only |
| Data loss or leak | Business and client data exposed | Paid cloud plan with daily backups; a nightly encrypted copy in the office and a second cloud location; access by role; cameras on a separate network |
| Scope grows faster than the team can build | Delays | Strict order; cameras and training only after the assistant is in daily use |
| Rules for ordinary phone-line calls stay unclear | Phone calls are not captured | Use WhatsApp calls and after-call voice notes meanwhile |

---

## 12. Open questions

These facts would let us firm up the estimates.

- **Cameras.** How many do we want, and in which areas? Is there already a recorder, of which brand, and are the cameras wired or Wi-Fi?
- **Volumes.** How many client and supplier chats and calls a day, and how many people answer them? Our data and cost estimates assume 5,000 messages and 10 hours of calls a day.
- **Meta account.** Which company or director owns it, and which company documents exist? Meta's document list for verification is not confirmed.
- **Numbers.** One for clients and one for sourcing? Which existing numbers should move over later?
- **Staff papers.** Do they cover people in the UK, and who reviews them?
- **Assistant hosting.** A hosted model under a no-training contract, or local only? Decided in phase 4.
- **Office basics.** What power backup and how many internet lines do we have today?
- **Selling.** Which customers, when, and who would host?

---

## 13. Tools and technology

Most tools are ones we already use; the new ones are Meta's WhatsApp platform, a call-room service, open speech models on the office PC and camera software.

| Purpose | Tool | Where it runs | Cost or status |
| --- | --- | --- | --- |
| Website and phone app | React website (built with Vite) and an Expo phone app | Cloudflare (website), staff phones | Existing |
| Staff sign-in | Firebase sign-in on the website, linked to Supabase; the phone app signs in with Supabase directly | Cloud | Existing |
| Database, live updates, file storage | Supabase (Postgres) | Cloud | Existing; move to the US$25 paid plan |
| Receiving WhatsApp events and sending replies | A Cloudflare Worker, the same kind that already receives Meta Ads events | Cloudflare | Existing service; new routes |
| WhatsApp chats and calls | Meta's WhatsApp Business Platform (Cloud API), used directly with no middleman company | Meta's cloud | Per message and per minute (section 8) |
| Instagram and Messenger leads | The existing bot service (Python) | Render | Existing; its Instagram token needs renewing |
| Team calls and meetings | LiveKit, a call-room service that is open source, so it could be self-hosted later | LiveKit's cloud | From US$50 a month |
| Speech to text | Open models run on the office PC. Candidates: Whisper large-v3-turbo, IndicWav2Vec and community Nepali tunings; a paid service such as ElevenLabs Scribe as a comparison | Office PC | No fee to run the open models; the winner is chosen after the 30-recording test |
| The assistant's language model | A hosted model under a no-training contract, or a local model run through Ollama; decided in phase 4 | Cloud or office PC | Measured in the pilot |
| Training our own models | Open-source tuning tools on the office PC (today: RTX 5070 with 12 GB, Ryzen 7 7700, 16 GB RAM) | Office PC | Electricity; rented cloud graphics cards for rare large runs |
| Camera recording and analysis | Frigate (open source) or the recorder maker's own software; Dahua or Hikvision cameras | Office recorder | Quotes needed |
| Backups | Supabase daily backups, plus a nightly encrypted copy to an office disk and a second cloud location | Cloud and office | Small; Cloudflare R2 is a candidate for the second location |
| Long-term audio archive | Cloudflare R2, later | Cloud | US$0.015 per GB-month |

Check each model's licence before it is used in anything we sell. The speech models named here came from search results and have not yet been tested on our recordings.

---

## 14. Who does what, and how we will know it works

| Who | Responsible for |
| --- | --- |
| Directors | Approve the plan, the budget and the consent policy; name the Meta account owner; decide on selling |
| Project owner | Coordinate; supply company documents (with the directors), numbers, camera details and real recordings; roll out the staff papers |
| Development team | Build phases 1 to 6, demonstrate at the end of each phase, report costs |
| Lawyer | Recording consent in Nepal, the privacy policy, cameras, phone lines and selling |
| Staff | Use the business numbers and the ERP inbox; a Nepali speaker corrects about 30 transcripts for the speech test and more later, so speech recognition can be tuned |

We will track six measures from the first pilot:

- **Capture rate.** The share of client and supplier chats and calls that go through the business numbers.
- **Transcript accuracy.** Word errors against corrected transcripts of about 30 real recordings, measured again after tuning.
- **Answer accuracy.** A fixed list of questions with known answers, such as today's headcount, checked weekly.
- **Suggestion outcomes.** How many suggestions are approved unchanged, edited or rejected.
- **Staff use.** How many staff use the inbox each day.
- **Running cost.** Actual monthly cost against the ceiling the directors set.

Targets are set with the directors after the first pilot, not guessed now.

---

## 15. Terms in plain words

- **WhatsApp Cloud API.** Meta's official way for software, here our ERP, to send and receive WhatsApp messages and calls on a business number instead of a phone app. Staff answer inside the ERP; clients still see a normal WhatsApp chat.
- **Coexistence.** A Meta mode that lets one number work in the WhatsApp Business phone app and with software at the same time. It can only be set up through an approved partner company, group chats do not sync, and it is unclear whether calls work. We are not using it.
- **Business verification.** Meta's check of the company's identity, done with company documents. It is the usual way to reach the 2,000-recipient messaging level that calling needs.
- **Messaging level.** Meta's daily limit on how many different people a number may start a conversation with. New accounts start at 250.
- **Training (fine-tuning).** Teaching an existing AI model new habits from our own examples. It improves how the model does a task; it does not make it a reliable store of facts.
- **Speech recognition (transcription).** Turning audio into text.
- **Recorder (NVR).** A box with disks that records camera video.
- **PoE.** A network cable that also powers the camera.
- **UPS.** A battery backup that keeps equipment running through short power cuts.
- **Source tag.** A label on every record saying where it came from, such as WhatsApp or a team call.

---

## 16. Technical notes for the build team

**Starting point today.** A React 18 website (Vite 7) served from a Cloudflare Worker, an Expo 57 / React Native 0.86 phone app, Supabase for Postgres, live updates and files, Firebase sign-in on the website linked to Supabase (the phone app signs in with Supabase directly), and a Cloudflare Worker (`worker/index.js`) with webhooks and scheduled jobs. The Instagram lead bot is a separate Python (FastAPI) service on Render with its own `ig_bot_*` tables. Team chat lives in `chat_threads`, `chat_members`, `chat_messages` and `chat_reactions`; their SQL sits in the phone app's migrations 0105 to 0120, not in the website's migrations.

**Proposed new tables**

| Table | Holds | Key fields |
| --- | --- | --- |
| `comm_events` | The central record: one row per message, call, transcript segment or camera event; append-only | Channel, direction, time, staff person, counterparty (customer, supplier, lead or phone), kind, text, media path, language, parent event (for transcripts), source tag, inherited source tags, consent state, work flag, optional company id, id in the channel's own table |
| `ai_suggestions` | Every suggestion and what happened to it | Action type, arguments, evidence (event ids), confidence, status (proposed, approved, edited, rejected, executed, failed), decided by and when, edit difference, outcome, inherited source tags |
| `transcription_jobs` | The work queue for the office PC | Event id, audio path, engine, status, result |
| `training_exports` | Which data went into which model | Policy (internal or sellable), filter used, row count, model version, date |

**Status, 10 Nov 2026.** `comm_events` is built and live (migration 0068). Migration 0069 adds a small table of switches, `comm_mirror_settings`, that says which chats are copied in (Instagram on; team chat off until the staff papers are signed, groups only unless the directors also include one-to-one chats), the copy itself, and the `comms_record` permission that lets the top tier read the record. Both migrations have an undo script, and both were proven against the live database in a transaction that was rolled back before they were applied. The other three tables are not built yet.

The optional company id costs little now and avoids a rewrite if we ever sell. Source tags are inherited: anything derived from a WhatsApp row carries the WhatsApp tag. Deleting a message or honouring a deletion request must also remove or redact it in `comm_events`, because Meta's platform terms expect deletion when a person asks.

**How each phase is built**

1. **Foundation.** The tables above, applied by hand one file at a time because the repository's automatic migration script is out of date. Built so far: `comm_events` (0068) and the copies (0069). Team chat is mirrored with a database trigger on `chat_messages` and Instagram rows from `ig_bot_messages`; both triggers run after the message is saved and swallow every error, so the record can never stop a chat message or the bot from working. Only group chats are copied unless the directors decide one-to-one chats are in scope too, and nothing at all is copied from team chat until the staff papers are signed. Rows copied without the other person having been told are marked "no consent recorded", and the assistant and any training should leave those out. The top tier reads the record through the `comms_record` permission, and no one can write to it from the apps.
2. **WhatsApp chat.** New Worker routes for Meta's webhook (a GET to verify, a POST for events), modelled on the existing Meta Ads webhook; check Meta's signature on every event and store the raw event before processing. Replies go out through Meta's Graph API with a WhatsApp-specific token kept as a Worker secret, separate from the ads token. Free-form replies work only within 24 hours of the client's last message; after that only approved templates. Customers are matched by `customers.phone`. The inbox extends the existing Leads inbox on the website and in the phone app as another channel. Build and test on Meta's test number first.
3. **Transcription.** A test kit on the office PC: about 30 real recordings, corrected by a Nepali speaker, run through each candidate and scored by word error rate. Two things keep the test fair and make the result better. First, a glossary of our own words (garment terms, products, customer and staff names, Nepali business terms) is given to each model as a prompt; the kit runs every model with and without it and reports how many glossary words came out right. Second, one fixed way of writing is used in every reference transcript (Nepali words in Devanagari, English words in English letters), because the error rate only means something if every transcript is written the same way. The kit is in `scripts/transcription-test`. First check that the CUDA and PyTorch builds support the RTX 50 series. The winner runs as a worker that polls `transcription_jobs`, fetches the audio and writes transcript segments back as `comm_events`. The PC must be on for this; a small always-on machine can take over later.
4. **Assistant.** Read-only typed tools over ERP data (who is present, orders by stage or customer, stock, money owed, tasks) plus search over `comm_events`, with every answer citing the rows it used. Approved suggestions run through the existing write helpers (`src/lib/*Writes.js`), so permissions, validation and the activity log still apply. Start with low-risk actions (add a note, create a task, link a chat to a customer or order, draft a reply); stage, stock, payment and payroll changes need a named approver.
5. **Calls.** Team calls: the Worker mints short-lived join tokens after checking the person is in the thread; a call provider sits beside the chat provider so a call survives closing the chat window; the phone app needs a development build (Expo Go cannot run it); recordings go to storage and then to transcription; ringing a locked phone needs push and native call screens, which come later. WhatsApp calls: Meta's webhook delivers the call offer, our server answers through Meta's Calls API, and the audio is bridged into a call room; Meta does not document this bridge, so test it first.
6. **Training.** Tune a speech model on corrected transcripts and measure it on a held-out set. Train the action model from `ai_suggestions` decisions. Build datasets only through `training_exports`; any model that touched a WhatsApp-tagged row stays internal.
7. **Cameras.** Frigate on the office PC or a small machine, on an isolated camera network; text events are written to `comm_events` with links to snapshots; set retention for raw video.

**Security basics.** Secrets live as Worker secrets, never in the apps. Meta tokens are separate for ads and WhatsApp. Backups are encrypted. Access follows the existing position permissions, and actions are recorded in the activity log. The office PC makes outbound connections only, with no ports opened to the internet. Cameras never touch the internet directly.

---

## 17. Background and current state (for an outside reader)

This section is for anyone reading without our code or earlier conversations. Facts dated 9 Nov 2026 were read from the vendors' own pages that day, so a reviewer's memory of older terms or prices may differ. Paths and table names in section 16 refer to our code repository, which is not included with this file, and section 16 is a proposal. As of 10 Nov 2026 nothing is running: the first database migration (the central record's table) and a speech test kit are written and tested, but not yet applied or used on our own data.

**The business.** Kazi Manufacturing runs a garment factory with a team in Kathmandu and directors in the UK. About a dozen people use the ERP today; we plan for up to about 25. Money is stored in Nepali rupees with pounds shown beside it, and billing follows Nepal's tax rules with Bikram Sambat fiscal years.

**What the ERP does today**

| Area | What it covers |
| --- | --- |
| People | Clock-in with GPS, leave, overtime requests, payroll runs, roles and a permission matrix by position |
| Orders and production | Orders, production stages and notes, tech packs |
| Stock and buying | Stock items, product recipes, purchases, expenses |
| Sales and billing | Customers, quotations, invoices, payments, VAT |
| Money | Day book, bank balances, budget requests, accounting, fiscal-year views |
| Tasks | A task board, points and a leaderboard |
| Marketing | Content calendar, Meta Ads reporting, Reddit leads, a contact finder |
| Chat | Team chat on the website and phone app (voice notes, push notifications) and a Leads inbox for Instagram and Messenger |
| Embroidery digitizer | A tool that turns pictures into stitch files |
| Administration | Roles, permissions, usage analytics, bug reports |
| Conversation record (new, 10 Nov 2026) | A protected, append-only table of conversations with source tags, filled today from the Instagram lead chats (526 messages); a switch to copy team chat once the staff papers are signed; a read-only page for the top tier (built, not yet on the live website) |

**What does not exist yet.** WhatsApp chat, any calling, the AI assistant, the log of AI suggestions, the transcription queue and the training log (their tables are not built), transcription itself (a speech test kit is written but has not yet been run on our recordings), anything from team chat in the central record (the copy is built but off), camera analysis, office backups, and support for more than one company.

**Ideas raised internally and how this plan treats them**

| Idea | What the plan does | Why |
| --- | --- | --- |
| Move every work conversation into the ERP | Adopted, using dedicated WhatsApp numbers staff use through the ERP | Only conversations on numbers we register can be captured; personal chats and SIM calls cannot |
| Train our own AI model on all the data | An assistant that reads live data comes first; tuning our own models (speech, choosing the right action) comes in phase 6 | A trained model does not reliably remember figures; the assistant's approvals become the training data |
| Record and transcribe all calls, including ordinary phone calls | Team calls and WhatsApp calls with an announcement; phone lines wait for a legal answer, with a voice note after each call meanwhile | Nepal's rules are unconfirmed and a SIM call cannot be captured from the ERP |
| Build an office data centre and wire cameras into the database | Live system in the cloud, the office PC for AI work, a local recorder for cameras; only text events reach the database | The data is small, the system must stay online, and video is far too large for a database |
| Transcribe all camera footage and train on it | A narrow pilot, last | Video-to-text is weak, and visitors never signed staff papers |
| Sell the trained AI to other manufacturers later | A separate later decision; source tags keep the option open | Meta's terms bar selling a model that learned from WhatsApp data |
| Run models locally | Speech models and training on the office PC; the assistant's model is decided in phase 4 | Keeps raw WhatsApp text on our own machine where possible |

**Alternatives considered and set aside**

| Option | Why it was set aside | Basis |
| --- | --- | --- |
| Hand-built calling technology | Large effort; a managed call-room service does it | Our judgment |
| Free public Jitsi servers | Starting a room requires signing in with Google, GitHub or Facebook, which embedded apps cannot do | Earlier research on 1 Nov 2026; not re-checked |
| A middleman company for WhatsApp | Extra cost and a third party holding the data; keep as a fallback if Meta's onboarding stalls | Our judgment |
| Keeping the old number in the phone app and the software together (coexistence) | Needs a partner company, group chats do not sync, and it is unclear whether calls work | Meta's pages, read 9 Nov 2026 |
| Unofficial WhatsApp Web libraries | Risk of the number being banned | General industry knowledge; not checked against Meta's pages |
| Training a model from scratch | Not enough data; tuning an existing model on our data does better | Our judgment |
| Storing video in the database | Too large | Arithmetic in section 7 |

**What was checked and what was assumed**

| Claim | Basis |
| --- | --- |
| Meta's rule on AI training with WhatsApp data (clause 4.7, terms modified 23 Sep 2026) | Read on Meta's page on 9 Nov 2026; our reading, not legal advice |
| Instagram and Messenger terms (updated 3 Feb 2026): no AI-training clause found | Read on Meta's pages; whether Instagram messages fall under the messaging exemption is unresolved |
| Messaging levels, calling prerequisites, recording behaviour | Read on Meta's developer pages on 9 Nov 2026; Meta's pages contradict each other in places |
| Nepal rates for calls and messages | Read from Meta's rate-card files effective 1 Oct 2026 |
| Supabase, Cloudflare R2 and LiveKit prices; Frigate features | Read on the vendors' pages on 9 Nov 2026; LiveKit's Ship-tier allowance (150,000 call minutes, 600 recording minutes, then per-minute rates) was read on 10 Nov 2026 |
| Data volumes, staff numbers, time and effort estimates | Our assumptions; please correct them |
| Nepali speech-recognition accuracy on our audio | Not tested; model names came from search results |
| Nepal's rules on call recording, phone-line calling and workplace cameras | Not confirmed; needs a Nepali lawyer |
| Whether coexistence is offered in Nepal | Not found |
| Which documents Meta accepts for business verification | Not read; Meta's help pages returned no text |

---

## 18. Sources

All pages below were opened and checked on 9 Nov 2026 unless stated.

- [Meta Terms for WhatsApp Business Platform](https://www.facebook.com/legal/Meta-Terms-for-WhatsApp-Business-Platform) (modified 23 Sep 2026): the AI-training rule and data sharing.
- [WhatsApp Business Messaging Policy](https://whatsappbusiness.com/policy/): notices, consent and privacy policy duties.
- [Meta Platform Terms](https://developers.facebook.com/terms/) and Developer Policies (updated 3 Feb 2026): Instagram and Messenger data.
- [WhatsApp messaging limits](https://developers.facebook.com/docs/whatsapp/messaging-limits): the 250 start and the routes to 2,000.
- [WhatsApp Cloud API calling](https://developers.facebook.com/docs/whatsapp/cloud-api/calling/): prerequisites, voice only, call recording.
- [WhatsApp calling pricing](https://developers.facebook.com/docs/whatsapp/cloud-api/calling/pricing) and [messaging pricing](https://developers.facebook.com/docs/whatsapp/pricing): Meta's rate cards for Nepal, both effective 1 Oct 2026.
- [Moving a Business app number to the Cloud API](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/migrate-existing-whatsapp-number-to-a-business-account) and [Business app coexistence](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users): what happens to an existing number.
- [Supabase pricing](https://supabase.com/pricing) and [self-hosting guide](https://supabase.com/docs/guides/self-hosting/docker); [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/); [LiveKit pricing](https://livekit.io/pricing).
- [Frigate generative AI](https://docs.frigate.video/configuration/genai/genai_config/) and [hardware guide](https://docs.frigate.video/frigate/hardware/): camera software.

Not opened: the commentary on recording law in Nepal, Nepal Telecom's SIP service and Nepali speech-model results came from search summaries. Treat those as unconfirmed.
