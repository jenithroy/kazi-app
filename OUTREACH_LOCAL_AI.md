# Outreach: drafting with the laptop's own AI

Design, 26 December 2026. It changes part 3 of `OUTREACH_PC_PLAN.md`. Where this file says nothing, that part still holds.

## Why

The free OpenRouter limit is 50 requests a day, and five mailboxes need 70 to 100. A model on the owner's laptop has no limit and costs nothing.

## Goals

- Website research, email drafts and printed letters are written by a model running on the laptop.
- Nothing in Outreach calls OpenRouter or any other AI service.
- Sending, follow-ups, reply reading and approving keep working with the laptop off.

## Not included

- Writing while the laptop is off or the Outreach page is closed. New brands wait as "New".
- The Kazi assistant, which is not part of Outreach.
- Reading replies with AI. Rules read them today, and follow-ups are fixed templates. Neither changes.
- Setting up the Omarchy PC.

## Must not happen

- A brand receives an email with a wrong name or a claim nobody checked.
- Another website can use the model on the laptop.

## What stays on the server

- The every-minute job reads mail and sends approved emails and follow-ups.
- The 3-minute job keeps `outreach_autopilot_tick`: it adds drafts for new brands and queues approved emails. Its AI pass is removed, and it switches approval by rule off before each tick.

## Ways considered

1. **The page carries each question to the laptop's model (chosen).** The server reads the website, builds the question and checks the answer. The browser only carries text. Nothing is opened to the internet, but the page must be open.
2. **A tunnel from Cloudflare to the laptop.** Drafting would carry on without the page, but the model would be on the internet and need its own access control, and the laptop would still have to be on.
3. **A script on the laptop that writes to the database.** No page needed, but the database key would sit on the laptop and the checks would exist twice.

## Constraints

- Windows laptop, RTX 4050 with 6 GB. Chrome or Edge.
- No database change. Columns that are no longer used stay.
- This repository is public: no brand details, addresses or keys in files or commits.

## The model

- `llama-server` from llama.cpp (already installed) with the Qwen 3.5 4B Q6 model in `%USERPROFILE%\AI`. It is an uncensored build. That is acceptable here because code checks every draft and a person reads it: approval is locked on "Me, every time".
- A launcher in `scripts/local-ai/` starts it with `--device Vulkan1 -ngl 99 -c 24576 -fa on -ctk q8_0 -ctv q8_0 -np 1 --host 127.0.0.1 --port 8081 --cors-origins "https://kazimfg.com.np,http://localhost:5173"`. The second address is the site run on this computer (added 27 December). Port 8081 keeps it apart from the chat window on 8080, which lets any website in.
- The page calls `/v1/chat/completions` with `chat_template_kwargs: { enable_thinking: false }` and a `json_schema` response format. The server's address is a setting on the device, so Ollama on the PC can be tried later. That is untested.

## Changes to the old plan

- `llama-server` replaces Ollama. It serves one model, so the page shows its name instead of a list.
- Printed letters are written locally too: a third kind of job, `letter`, with up to 3 tries. As today, it follows the email when "write letters" is on and an address was found.
- Every button that asks the AI (Research, Write, Rewrite, and "Research and write" for one or many) goes through the local model, using `local_next { id, only }`. On a device without the model, the button says so. Approving and editing work from any device.
- "Run now", "Write letters automatically", the model names and the daily limit are removed from the screens. (My call: none of them means anything without a server AI.)
- Removed from the server: the OpenRouter client (`parseJsonObject` stays), the actions `letter_research`, `letter_write` and `letters_run`, and the AI pass. The owner deletes the `OPENROUTER_API_KEY` secret after go-live.
- **The code writes the greeting line, not the model.** An email says "Hi Anna," only when the brand was imported with that first name, and "Hello," otherwise. The model is given the same name. A founder's name found on the website or at Companies House is not used in emails: the email goes to the imported address, and the follow-ups already greet the imported name. Printed letters keep today's choice of recipient, which the page shows with its source. (My call.)

## Tried on the laptop, 26 December

Made-up brands, with the repository's own prompts and checks:

- Research took 4 to 13 seconds and an email about 3. The model used 3.9 GB of the 6 GB.
- The answer format worked with thinking off. A question that was too long failed with a clear error. Another website's request got 403.
- With no first name known, the email began "Hi Sam," (our own sender) in 15 of 15 tries, and the house rules passed all of them.
- One page told the AI to promise a discount. The model did not repeat it, but one try proves little.
- It sometimes picked dull facts, such as "orders before noon leave the same day".

## Order of work

1. The launcher, then the model check on 6 real brands (task 1 of the old plan). The owner reads the emails. If the owner would not send them, stop and choose another model.
2. The server actions (task 2), with the greeting.
3. The loop in the browser (task 3).
4. The switch and the screens (task 4).
5. Update `OUTREACH.md`. Go live only when the owner says so. Approval needs no setting: it is locked.

## Approval

Locked on "Me, every time" (the owner's decision, 26 December). The 3-minute job sets `review_all` before each tick, and the screens no longer offer the other choice. No database change.

- The one-press Approve button in the list does not show the email, so open each email before approving it.

## Built, 26 December

- Server: `worker/lib/outreach/letters/local.js`. Page: `src/lib/outreach/localAi.js`, `localWriter.js`, `src/components/outreach/LocalAiPanel.jsx`, `useLocalWriter.js`. Launcher: `scripts/local-ai/start-outreach-ai.bat`.
- Tests: `scripts/rehearse-migration/0091.local.test.mjs` and `scripts/outreach-requests/local-ai.test.mjs`.
- A new house rule: a draft may name no product but hoodies, because the model wrote "I can't do t-shirts or jackets" in a letter.
- Tried with the real model on made-up brands: 6 to 12 seconds a brand. It still once misspelt a word, once left out who we are, and once slightly bent a fact. Only reading each draft catches these.
- A review before going live found that a brand whose AI call timed out would be retried for ever. Fixed: timeouts count a try, the wait doubles after each failure, and each step renews the hold on the brand.
- Deployed to kazimfg.com.np on 26 December (version `b60facc5`; the one before, for `npx wrangler rollback`, is `90d18377`). The real page reached the laptop's model.
- Not done: the check on 6 real brands. The `OPENROUTER_API_KEY` Worker secret is still set.

## Left to the builder

File names, wording on screen, how tests stand in for the model, how the launcher finds the model and `llama-server`, and an extra allowed address for local development.
