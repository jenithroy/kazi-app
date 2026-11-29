// Reads Nabil Bank's alert emails and sends each transaction to the Kazi app
// (worker/lib/bankWebhook.js), which saves it.
//
// This runs in Google Apps Script (script.google.com), on the Google account that receives the alerts. The copy here is the one to edit:
// paste the whole file over Code.gs there.
//
// Setup, once:
//   1. The receiver is part of the app and goes live with every push to master. Nothing to deploy by hand.
//   2. Project Settings -> Script properties: add WEBHOOK_SECRET_KEY, the key whose fingerprint is in worker/lib/bankWebhook.js. Never
//      write it in here.
//   3. Run processBankEmails once by hand and allow the permissions it asks for.
//   4. Triggers: processBankEmails, time-driven, every 5 or 10 minutes.
//   5. After an outage, run importMissedEmails until the log says it has finished. Sending a transaction twice is harmless.
//
// An email counts as dealt with when its ID is noted in the script properties. Whether somebody has opened it makes no difference.

const BANK_WEBHOOK_URL = "https://kazimfg.com.np/api/bank-webhook";
const BANK_EMAIL_SENDER = "txn-alert@nabilbank.com";
const LOOK_BACK_DAYS = 14;                    // how far back each ordinary run looks
const MISSED_SINCE = "2026-09-01";            // importMissedEmails: the app moved to its new database on 2 September 2026
const REMEMBER_DAYS = 30;                     // how long a dealt-with ID is kept (longer than LOOK_BACK_DAYS)
const STOP_AFTER_MS = 5 * 60 * 1000;          // Apps Script ends a run at 6 minutes

const DAY_MS = 24 * 60 * 60 * 1000;
const ROW_START = "\\d{4}-\\d{2}-\\d{2}\\s+\\d{2}:\\d{2}\\s*(?:Debit|Credit)";

function processBankEmails() {
  runImport(new Date(Date.now() - LOOK_BACK_DAYS * DAY_MS));
}

function importMissedEmails() {
  runImport(new Date(MISSED_SINCE + "T00:00:00+05:45"));
}

function runImport(since) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    Logger.log("Another run is still going. This one stops.");
    return;
  }
  try {
    importSince(since);
  } finally {
    lock.releaseLock();
  }
}

function importSince(since) {
  const started = Date.now();
  const store = PropertiesService.getScriptProperties();
  const secret = store.getProperty("WEBHOOK_SECRET_KEY");
  if (!secret) throw new Error("Add WEBHOOK_SECRET_KEY under Project Settings -> Script properties.");

  forgetOld(store);
  const known = store.getProperties();
  const waiting = findMessages(since).filter(function (m) { return !known["done_" + m.getId()]; });
  const problems = [];
  let saved = 0;
  let repeats = 0;
  let finished = true;

  for (const message of waiting) {
    if (Date.now() - started > STOP_AFTER_MS) {
      finished = false;
      break;
    }
    const id = message.getId();
    let problem = null;
    let stopAll = false;

    try {
      const parsed = parseBankEmail(message.getPlainBody(), message.getDate());
      for (const payload of parsed.rows) {
        const result = sendToApp(payload, secret);
        if (result.ok) {
          if (result.duplicate) repeats++; else saved++;
        } else {
          problem = result.why;
          stopAll = result.stopAll;
          break;
        }
      }
      if (!problem && (parsed.rows.length === 0 || parsed.rows.length < parsed.expected)) {
        problem = "Only " + parsed.rows.length + " of " + Math.max(parsed.expected, 1) + " transaction line(s) could be read. The bank may have changed its email.";
      }
    } catch (error) {
      problem = String(error);
    }

    if (problem) {
      Logger.log("Not finished: " + message.getDate() + " (" + id + "): " + problem);
      if (!known["warned_" + id]) problems.push({ id: id, date: message.getDate(), why: problem });
      if (stopAll) {
        finished = false;
        break;
      }
    } else {
      store.setProperty("done_" + id, String(Date.now()));
      message.markRead();
    }
  }

  if (problems.length) warn(store, problems);
  Logger.log("Saved " + saved + ", already saved " + repeats + ", emails looked at " + waiting.length + ". " +
    (finished ? "Finished." : "NOT finished: run it again."));
}

/** The bank's emails since a date, oldest first. */
function findMessages(since) {
  const after = Math.floor(since.getTime() / 1000);
  const query = "from:" + BANK_EMAIL_SENDER + " after:" + after;
  const found = [];
  for (let start = 0; ; start += 100) {
    const threads = GmailApp.search(query, start, 100);
    for (const thread of threads) {
      for (const message of thread.getMessages()) {
        // a thread can hold older alerts, and replies from somebody else
        if (message.getDate() >= since && message.getFrom().toLowerCase().indexOf(BANK_EMAIL_SENDER) !== -1) found.push(message);
      }
    }
    if (threads.length < 100) break;
  }
  return found.sort(function (a, b) { return a.getDate() - b.getDate(); });
}

/** Every transaction line in one email, and how many lines look as if they are there. */
function parseBankEmail(body, emailDate) {
  // date time | Debit/Credit | amount | balance | remarks (up to the next line, the footer, or a blank line)
  const pattern = new RegExp(
    "(\\d{4}-\\d{2}-\\d{2})\\s+(\\d{2}:\\d{2})\\s*(Debit|Credit)\\s*(-?[\\d,]+\\.\\d{2})\\s*(-?[\\d,]+\\.\\d{2})\\s*" +
    "([\\s\\S]*?)(?=" + ROW_START + "|Enjoy|\\n\\s*\\n|$)", "gi");
  const rows = [];
  let match;
  while ((match = pattern.exec(body)) !== null) {
    rows.push({
      date: match[1] + " " + match[2],
      type: match[3],
      amount: toNumber(match[4]),
      balance: toNumber(match[5]),
      remarks: match[6].replace(/\s+/g, " ").trim().slice(0, 500),
      timestamp: emailDate.toISOString()
    });
  }
  const expected = (body.match(new RegExp(ROW_START, "gi")) || []).length;
  return { rows: rows, expected: expected };
}

function toNumber(text) {
  return parseFloat(text.replace(/,/g, ""));
}

function sendToApp(payload, secret) {
  const response = UrlFetchApp.fetch(BANK_WEBHOOK_URL, {
    method: "post",
    contentType: "application/json",
    headers: { "Authorization": "Bearer " + secret },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  const code = response.getResponseCode();
  const text = response.getContentText();
  if (code !== 200) {
    // a wrong key or a broken server fails every email the same way: stop and try again next run
    return { ok: false, stopAll: code === 401 || code >= 500, why: "The app answered " + code + ": " + text.slice(0, 200) };
  }
  let reply = {};
  try { reply = JSON.parse(text); } catch (e) { /* handled below */ }
  if (reply.store !== "supabase") {
    return { ok: false, stopAll: true, why: "The reply did not come from the bank receiver: check BANK_WEBHOOK_URL and that the latest app is deployed." };
  }
  return { ok: true, duplicate: reply.duplicate === true };
}

/** One email to the account's owner about alerts that did not get through, once per alert. */
function warn(store, problems) {
  const lines = problems.slice(0, 20).map(function (p) { return "- " + p.date + ": " + p.why; });
  if (problems.length > 20) lines.push("...and " + (problems.length - 20) + " more.");
  MailApp.sendEmail(
    Session.getEffectiveUser().getEmail(),
    "Kazi: " + problems.length + " bank alert(s) not saved",
    "These Nabil Bank alert emails did not reach the app:\n\n" + lines.join("\n") +
    "\n\nThey are tried again on every run for " + LOOK_BACK_DAYS + " days. See Executions at script.google.com for details."
  );
  problems.forEach(function (p) { store.setProperty("warned_" + p.id, String(Date.now())); });
}

function forgetOld(store) {
  const all = store.getProperties();
  const limit = Date.now() - REMEMBER_DAYS * DAY_MS;
  Object.keys(all).forEach(function (key) {
    if (/^(done|warned)_/.test(key) && Number(all[key]) < limit) store.deleteProperty(key);
  });
}
