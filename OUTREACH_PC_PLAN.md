# Outreach: what is done, and the plan for the PC

Written on 24 December 2026, at the end of the work on the laptop. The PC has none of that chat or its notes, so this file is the whole handover. How Outreach itself works is in `OUTREACH.md`.

**To carry on:** do part 1 on the PC, open Claude Code in the folder and say: "Read OUTREACH_PC_PLAN.md and carry on with part 3."

This repository is public. Keep email addresses, keys, passwords and brand details out of this file, commits and pull requests.

## 1. Set up the PC (Omarchy)

Omarchy comes with Claude Code, `gh` and Chromium. The live database file and the Cloudflare login are not needed for any of this.

1. **Check the graphics card.** Run `nvidia-smi` in a terminal. It should list the RTX 5070.
2. **Install Ollama, the program that runs the AI.** Press Super + Alt + Space, then Install, AI, Ollama. With the NVIDIA driver in place this picks `ollama-cuda`, the version that uses the card.
3. **Allow our website to use it, and start it.** Give it this one address only: with `*`, any website you open could use the PC's AI.

   ```bash
   sudo mkdir -p /etc/systemd/system/ollama.service.d
   printf '[Service]\nEnvironment="OLLAMA_ORIGINS=https://kazimfg.com.np"\n' | sudo tee /etc/systemd/system/ollama.service.d/kazi.conf
   sudo systemctl daemon-reload
   sudo systemctl enable ollama
   sudo systemctl restart ollama
   curl -si -H "Origin: https://kazimfg.com.np" http://127.0.0.1:11434/api/tags | head -n 1    # should say 200 OK; 403 means the address isn't allowed yet
   ```

4. **Download the two models to compare** (8.0 GB and 6.6 GB; both fit the card's 12 GB).

   ```bash
   ollama pull gemma4:12b
   ollama pull qwen3.5:9b
   ```

5. **Get the code.** Install Node with Super + Alt + Space, Install, Development, JavaScript, Node.js. Then:

   ```bash
   gh auth login
   gh repo clone jenithroy/kazi-app && cd kazi-app
   git switch feat/outreach-tracker
   npm ci && npm --prefix scripts/rehearse-migration ci
   git config user.name crrishav
   git config user.email "$(git log -1 --format=%ae --author=crrishav)"    # the same address as on the laptop
   ```

## 2. What is done

**Live on the site under Marketing › Outreach, with the autopilot switched off:**

- **One page instead of tabs.** New, Researched, To approve, Sending, Replied, Interested, Stopped, and a side panel for each brand. The old screens are under Settings › More.
- **The autopilot.** It reads each brand's website, writes the email, sends it, follows up after 3 days and again 4 days later, and stops on a reply, an unsubscribe or a bounce. You approve the first 20 emails. After that, drafts that pass every check go out by themselves.
- **20 emails a day per Gmail,** follow-ups included. The mailboxes take turns, and a brand always hears from the same one.
- **No quiz.** The QR code goes to kazimanufacturing.com.
- **The database change** `0091_outreach_autopilot.sql` is applied to the live database. Its undo is in `supabase/undo/`.

**Checked:** the 13 outreach test files pass, the site builds, and after the deploy the live page and its schedules ran without errors. In a simulated working day five mailboxes each reached 20 emails within Cloudflare's free request limit.

**Not done yet:** no real email has been sent, the autopilot has never been on, and no real AI run has been made with this version.

**Where the code is:** this branch is what is live, plus this file and one test fix. `master` on GitHub is older. The branch also has finnmackay's September commit `d48f469`, a first version of the same page. Today's page replaces it, so its files are only in the history. Pull request #5 is this branch, so it now holds all of this work.

## 3. The plan: the PC's own AI, through the website

> **For Claude on the PC:** work task by task, test first, and tick the boxes. If the superpowers plugin is installed, use superpowers:executing-plans.

**Goal:** while the Outreach page is open in Chromium on the PC, the PC's AI writes the drafts, free and with no daily limit. When the page is closed, the server's AI (OpenRouter) carries on as it does today.

**How it works**

1. The page asks our server for the next brand. The server reads the brand's website, which a browser isn't allowed to do, and sends the page the exact question for the AI.
2. The page passes the question to Ollama at `http://127.0.0.1:11434`, on the same PC.
3. The page sends the raw answer back. The server checks it as it does today (every fact word for word on the site, every email against the house rules) and saves the draft. Approving and sending don't change.

**Why it is worth doing:** five mailboxes send 100 emails a day, which is about 33 new brands and 70 to 100 AI requests. The free OpenRouter limit is 50. At under a minute a brand, the PC needs about half an hour a day.

**Decided**

- The prompts and checks stay on the server. The browser only carries text and never decides whether a draft is good.
- No database change. The lock the schedule already uses (`outreach_letters_claim`) keeps the two from working on the same brand.
- The switch belongs to the device (localStorage) and is off by default.
- Emails only. Printed letters stay with OpenRouter.
- Use Ollama's own `/api/chat`, not its OpenAI-style address, because the context size can only be set per request there. On a card under 24 GB Ollama keeps 4,000 tokens by default. A site's text is up to 48,000 characters, about 12,000 tokens.
- The Outreach tab has to stay open. Working with the browser closed would need a tunnel from Cloudflare to the PC; that is a separate job, only if it is wanted later.

**Most likely to go wrong** (each has a test below): the tab closes halfway through a brand; someone edits a draft while the PC is on its second try; the model was removed or renamed; a site's text is longer than the context; two tabs or devices are on at once.

### Task 1: are these models good enough? Find out before building the rest

**Files:** modify `worker/lib/outreach/letters/research.js` and `write.js`; create `src/lib/outreach/localAi.js` and `scripts/outreach-requests/local-ai-compare.mjs`; test in `scripts/outreach-requests/local-ai.test.mjs`.

**Produces**

- `research.js`: `researchAsk(prospect, pages)` returns `{ system, user, temperature, maxTokens, schema }`. `research()` builds its question with it.
- `write.js`: `emailAsk({ company, founder, facts, sender, problems })` returns the same shape. `writeEmail()` builds every try with it.
- The schemas are JSON Schema for the answers the prompts already ask for: `{ facts: [{ fact, quote, url }] (at most 2), founder: object or null, address: object or null }` and `{ subject, body }`.
- `localAi.js` imports nothing, so Node and the browser can both load it: `LOCAL_AI_URL` and `askLocalAi({ model, url }, ask, { signal, fetchImpl })`, which resolves to the answer's text.

**Steps**

- [ ] Test that the prompts didn't change: record the `ask` arguments of `research()` and `writeEmail()` for one fixed brand before the change. After it, `system`, `user`, `temperature` and `maxTokens` are identical, including the second try with its list of problems.
- [ ] Test `askLocalAi` against a stand-in Ollama (`node:http`). The request is a POST to `/api/chat` with exactly this body:

  ```js
  { model, stream: false, think: false, truncate: false, keep_alive: "30m", format: ask.schema,
    options: { num_ctx: 24576, temperature: ask.temperature, num_predict: ask.maxTokens },
    messages: [{ role: "system", content: ask.system }, { role: "user", content: ask.user }] }
  ```

  `truncate: false` makes a question that is too long fail instead of being cut without a word. Also test: a 200 gives `message.content`; a 404 names the model and says `ollama pull <model>`; any other error gives Ollama's own `error` text; no answer in 180 seconds is an error; `signal` stops the request.
- [ ] Write `local-ai-compare.mjs <brands.csv> <model> [more models]`. For each `company,website` line it reads the site once with `readSite`, then runs `research()` and `writeEmail({ maxAttempts: 4 })` for each model through `askLocalAi`. It writes `scratch/local-ai-report.md` (`scratch/` is not in git, because the report has brand details): facts with their quotes, the email, the problems left, tries and seconds, then one line of totals per model.
- [ ] Run it on at least 6 real brands. The owner copies them from Settings › More › All brands as a table into `scratch/brands.csv`. While it runs, `ollama ps` must say `100% GPU`. If it doesn't, try `num_ctx: 16384`, then the smaller model.
- [ ] **Stop and show the owner the emails.** Go on with a model if it found a true fact for most brands whose site could be read, its emails pass the house rules within 4 tries, a brand takes under a minute, and the owner would send them. If neither model does, say so and suggest $10 of OpenRouter credit (1,000 requests a day) instead of tasks 2 to 5.

### Task 2: the server hands out a brand and takes back the answer

**Files:** create `worker/lib/outreach/letters/local.js`; modify `service.js` and `index.js` in the same folder; test in `scripts/rehearse-migration/0091.local.test.mjs`.

**Produces:** two actions in `LETTER_ACTIONS`, behind the existing sign-in and Edit check, each in its own `withBudget`:

```
POST /api/outreach { action: "local_next", id? }
  answers { ok, job } or { ok, wait }
  job  = { id, kind: "research" | "email", company, version, try, pages?, ask }
  wait = "busy"     the schedule or another device has the lock
         "nothing"  no brand is waiting
         "again"    this brand's site didn't answer; ask for the next one
         any other text is a sentence for the person, such as a missing sender name

POST /api/outreach { action: "local_save", id, kind, version, try, pages?, text }   the AI's answer, as it came
                   { action: "local_save", id, kind, error: true }                  the AI didn't answer
  answers { ok, letter, job }   job = the next step for this brand, null when it is finished
```

**Rules**

- `local_next` takes the lock with `outreach_letters_claim(600)`. Whenever there is no next job, and when anything throws, `outreach_letters_finish(summary, null)` lets it go. A closed tab therefore frees its brand after 10 minutes at most.
- The brand is `id` if given, otherwise `oldestWaiting(db, true)`. With an `id`, errors reach the person as they do from `letter_research` today.
- `again` counts a failed try with `countFailedTry`, as the schedule does, so a site that never answers ends as failed after three and can't loop.
- The page text travels to the browser and back, so the site is read once. `local_save` refuses (400) more than 4 pages, a page over 12,000 characters, or an address that isn't http(s).
- Saving reuses `researchOne` and `writeOne` (`only: "email"`) with four new options: `ask` (gives back the answer that was sent, and no OpenRouter key is needed), `pages` (don't read the site again), `attempts`, and `version` (the brand's `updated_at` when the job went out; 409 if it has changed since).
- An email that breaks a rule comes back as a new job with `try` one higher and the problems listed, as `writeEmail` does today. Only a clean email or the fourth try is saved; the fourth keeps its problems, for a person.
- An answer `parseJsonObject` can't read also uses up a try. After the fourth, call `countFailedTry`. (It needs `auto_attempts`, which isn't in `LETTER_FIELDS`.)
- Nothing is added to `outreach_ai_usage`, and the daily limit doesn't apply.

**Tests** (scratch database; websites and postcodes faked; no `OPENROUTER_API_KEY`, and any call to openrouter.ai fails the test)

- [ ] `local_next` hands out the oldest new brand: kind `research`, with its pages and the same question `researchAsk` gives.
- [ ] While a job is out, a second `local_next` gets `busy` and `runLettersCron` drafts nothing.
- [ ] A quote that is on the page: the brand is `researched` and an email job comes back. An invented quote: `no_facts`, no job, lock free.
- [ ] A clean email: `drafted`, no problems, not approved, lock free, `outreach_ai_usage` unchanged.
- [ ] An email with an exclamation mark: a second job whose `ask.user` says "contains an exclamation mark". The fourth such answer is saved with its problem and no job.
- [ ] A person edits the draft between two tries: 409, and their text stays.
- [ ] `error: true`: lock free, brand unchanged, no failed try counted.
- [ ] A site that is down: `again` each time, and after the third the brand is `failed`.
- [ ] A tab that closed: with `locked_until` in the past, `local_next` gives the same brand again.
- [ ] Five pages, a page of 12,001 characters and a `file:` address are each refused with 400. Someone without Edit gets 403.
- [ ] The 13 existing test files still pass (command in part 5).

### Task 3: the page talks to Ollama and keeps going

**Files:** modify `src/lib/outreach/localAi.js` and `lettersApi.js`; create `src/lib/outreach/localWriter.js`; test in `scripts/outreach-requests/local-ai.test.mjs`.

**Produces**

- `localAi.js`: `checkLocalAi({ url, fetchImpl, permissions })` resolves to `{ ok: true, models: [name] }` or `{ ok: false, reason: "blocked" | "origins" | "off" }`. `loadLocalAi()` and `saveLocalAi(patch)` keep `{ on, model }` in localStorage under `kazi.outreach.localAi`.
- `lettersApi.js`: `localNext(id)` and `localSave(answer)`.
- `localWriter.js`: `finishJob(job, { ask, save, signal })` follows one brand's jobs to the end and resolves to its letter. `runLocalWriter({ start, next, save, ask, onState, signal, sleep })` is the loop around it; `start` is the existing `addLetters`, which gives newly imported brands a draft row.

**Rules**

- Every request to Ollama carries `targetAddressSpace: "loopback"`. Since version 142 Chromium asks the person before a website may reach a program on the same computer ([Chrome's guide](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access.md)).
- `checkLocalAi`: the `loopback-network` permission is denied, so `blocked`. `/api/tags` answers, so ok. It fails but the same address answers a `no-cors` request, so `origins`. Neither answers, so `off`.
- The loop: `busy`, wait 20 seconds. `nothing`, call `start()` and go on if it added any, otherwise wait 60 seconds. `again`, go on at once. A sentence, show it and wait 60 seconds.
- Ollama fails: `save({ error: true })`, say so, wait 30 seconds, carry on. The server can't be reached or answers 409: say so, wait 30 seconds, carry on.
- Switched off: give back a job that is out with `error: true`, then make no more calls.

**Tests** (all parts injected, no real waiting)

- [ ] Two brands are done one after the other: research, email, next brand.
- [ ] `nothing` with new imports goes straight on; without any it waits 60 seconds.
- [ ] Ollama stops halfway: the brand is given back once, and the loop carries on when Ollama is back.
- [ ] The model is missing: the message names it, and no try is counted against the brand.
- [ ] Switching off halfway gives the job back, and nothing is called after that.
- [ ] `checkLocalAi` gives each of its four results. Storage that is empty, broken or blocked means off.

### Task 4: the switch on the page

**Files:** create `src/components/outreach/LocalAi.jsx`; modify `OutreachBoard.jsx`, `BoardSettings.jsx`, `BrandPanel.jsx` and `board.css` in the same folder.

- [ ] Settings › Sender and AI starts with a block "This PC's AI", for anyone with Edit: a Connect button (the first request must come from a click, or Chromium doesn't ask), the list of models, and the switch "Write drafts with this PC's AI". Under it: "Free, with no daily limit. It works while this page is open on this PC."
- [ ] When it can't connect it says what to do. `blocked`: "The browser is blocking it. Click the icon to the left of the address, allow access to this device, then try again." (Check that wording against Chromium on the PC.) `origins`: "Ollama is running but doesn't allow this website yet." `off`: "Ollama isn't running on this computer. Start it with: sudo systemctl start ollama".
- [ ] Under the autopilot switch, only while it is on: "This PC is writing: <brand>", or "This PC's AI is on. Nothing to write right now.", or what is wrong with a link to the block.
- [ ] While it is on, the notice about used-up AI requests is hidden, and "Research and write now" and "Rewrite" in the brand panel use the PC too (`localNext(id)`, then `finishJob`). If the PC is on another brand they say "This PC is busy with another brand. Try again in a minute."
- [ ] Only one tab writes: `navigator.locks.request("kazi-outreach-local-ai", { ifAvailable: true })`. A second tab says "Another tab is already writing."
- [ ] Look at it in Chromium with made-up brands, in light, dark and at phone width. `npm run build` passes.

### Task 5: put it live and try it

- [ ] Add a short "This PC's AI" section to `OUTREACH.md`: what it does, steps 1 to 4 of part 1, and the three things that can go wrong.
- [ ] **Ask the owner before it goes live.** Merging pull request #5 into `master` makes Cloudflare build and deploy it.
- [ ] On the PC with the autopilot off: Settings › Sender and AI, Connect, allow it, choose the model, switch it on. Three brands move from New to To approve, `ollama ps` says `100% GPU`, and "Used today" doesn't go up.
- [ ] Close the tab halfway through a brand and open it again. The brand carries on within 10 minutes.

## 4. Before real brands get emails (for the owner)

1. **Connect the other Gmails** in Settings › Mailboxes. Give every mailbox the sender name the emails are signed with; the page warns when they differ. A new mailbox starts at 10 emails a day and reaches 20 on day three.
2. **Test on yourself.** Import yourself as a brand, with a website, and approve only that email. Turn the autopilot on, check the email arrives outside spam, reply, and see it move to Replied.
3. **Import more brands.** Five mailboxes use up about 33 a day. A start: finnmackay's September list has 58 brands, none of them in Outreach yet. 46 have a website and 9 of those also have an email address; the others need one first. See it with `git show d48f469:supabase/migrations/0045_outreach_prospects.sql`. Read it only: that file must never be run on the live database, where a different table has the same name.
4. **Mind the holidays.** It sends on UK weekdays from 9 to 5 and doesn't know about bank holidays, so wait until after New Year.

## 5. Good to know

- **Don't deploy `feat/digitizer` or merge it into `master` on its own.** It has older code without this page. Merge this branch into it first.
- **Going live.** The current version was deployed from the laptop with `npm run deploy`, which ends with an error about the custom domain (403) although the new version is live. The last two Cloudflare builds of `master` failed with error 10021; commit `02123ca` on this branch fixes that.
- **Processor time.** Cloudflare's free plan allows 10 ms a run, and the live runs used 5 to 15. If the page says the schedule isn't running, or research fails with "Worker exceeded CPU time limit", the $5 a month plan fixes it.
- **Requests.** A free run may make 50 outgoing requests and the code stops at 45. An earlier version let one mailbox's backlog use up a whole run, so after changing `worker/lib/outreach/worker.js` run `0088.worker.test.mjs` and `0091.mailboxes.test.mjs`.
- **Not fixed:** a Gmail that was disconnected for over a week may stop reading replies once it is reconnected. `resyncFromThreads` in `worker.js` gives up with fewer than 40 requests left. This comes from reading the code; it hasn't been seen to happen.
- **All 13 outreach tests,** about 10 seconds. They need no database. They have only been run on Windows so far. `hostile.test.mjs` has a 50 ms limit and can fail on a busy computer; run it again alone.

  ```bash
  ls scripts/rehearse-migration/00{87,88,90,91}*.test.mjs scripts/outreach-requests/*.test.mjs |
    xargs -P 4 -I{} sh -c 'node {} >/dev/null 2>&1 && echo "ok   {}" || echo "FAIL {}"'
  ```

## 6. Rules

- **Commits are the owner's alone:** the name and address from part 1, with no "Co-Authored-By", "Generated with" or session link. Subjects need a scope, such as `feat(web): ...` (see `CLAUDE.md`).
- **Ask first** before pushing to `master`, changing the live database, turning the autopilot on, or sending an email to anyone but the owner.
- **The live database:** follow `CLAUDE.md`. Its connection file isn't in git. If it is ever needed on the PC, the owner copies it by hand, never through GitHub or a chat.
- **Decided by the owner:** 20 emails a day per Gmail, about five Gmails, no quiz, the QR code goes to kazimanufacturing.com, everything on one page, and the PC's AI works through the website in the browser.
