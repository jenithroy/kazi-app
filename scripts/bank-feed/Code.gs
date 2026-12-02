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
//   5. After an outage, run importMissedEmails until the log says it has finished. Sending an email twice is harmless.
//   6. Somebody says money came in and the app does not show it: run checkRecentAlerts. It emails you what the bank sent and whether any alert is missing.
//
// An email counts as dealt with when its ID is noted in the script properties. Whether somebody has opened it makes no difference.
//
// When something goes wrong:
//   - the app cannot be reached or answers with an error: tried 3 times, then again on every run; you are emailed if it lasts an hour;
//   - one email cannot be read or is refused: you are emailed at once, and it never holds up the emails after it;
//   - anything still unsaved is tried again for GIVE_UP_DAYS days, with a reminder once a day;
//   - no bank alert at all for QUIET_DAYS days: you are emailed once, in case the bank changed its address or Gmail is filtering it.

const BANK_WEBHOOK_URL = "https://kazimfg.com.np/api/bank-webhook";
const BANK_EMAIL_SENDER = "txn-alert@nabilbank.com";
const LOOK_BACK_DAYS = 14;                    // how far back each ordinary run looks
const MISSED_SINCE = "2026-09-01";            // importMissedEmails: the app moved to its new database on 2 September 2026
const REMEMBER_DAYS = 30;                     // how long a dealt-with ID is kept (longer than LOOK_BACK_DAYS)
const STOP_AFTER_MS = 5 * 60 * 1000;          // Apps Script ends a run at 6 minutes
const SEND_TRIES = 3;                         // tries within one run when the app cannot be reached
const SERVER_FAILURES_BEFORE_STOP = 3;        // this many emails in a row failing that way ends the run
const WARN_AFTER_MS = 60 * 60 * 1000;         // a short outage is not worth an email
const GIVE_UP_DAYS = 30;                      // how long an unsaved email is retried (longer than LOOK_BACK_DAYS)
const QUIET_DAYS = 4;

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
  const search = findMessages(since);
  const waiting = queue(search.messages, known);
  const problems = [];
  let saved = 0;
  let repeats = 0;
  let serverFailures = 0;
  let finished = true;

  search.strangers.forEach(function (message) {
    const id = message.getId();
    if (!known["warned_" + id]) {
      problems.push({ id: id, date: message.getDate(), why: "Ignored: it is from \"" + message.getFrom() + "\", which is not exactly " + BANK_EMAIL_SENDER + "." });
    }
  });

  for (const message of waiting) {
    if (Date.now() - started > STOP_AFTER_MS) {
      finished = false;
      break;
    }
    const id = message.getId();
    let failure = null;   // { kind: "setup" | "server" | "email", why }

    try {
      const parsed = parseBankEmail(message.getPlainBody(), message.getDate());
      for (const payload of parsed.rows) {
        const result = sendToApp(payload, secret);
        if (!result.ok) {
          failure = result;
          break;
        }
        if (result.duplicate) repeats++; else saved++;
      }
      if (!failure && (parsed.rows.length === 0 || parsed.rows.length < parsed.expected)) {
        failure = { kind: "email", why: "Only " + parsed.rows.length + " of " + Math.max(parsed.expected, 1) + " transaction line(s) could be read. The bank may have changed its email." };
      }
    } catch (error) {
      failure = { kind: "email", why: String(error) };
    }

    if (!failure) {
      serverFailures = 0;
      store.setProperty("done_" + id, String(Date.now()));
      store.deleteProperty("failed_" + id);
      store.deleteProperty("warned_" + id);
      try { message.markRead(); } catch (error) { Logger.log("Saved, but could not mark as read: " + error); }
      continue;
    }

    Logger.log("Not finished: " + message.getDate() + " (" + id + "): " + failure.why);
    const firstFailed = Number(known["failed_" + id]) || Date.now();
    const givingUp = Date.now() - firstFailed > GIVE_UP_DAYS * DAY_MS;
    if (givingUp) store.deleteProperty("failed_" + id);
    else store.setProperty("failed_" + id, String(firstFailed));

    const lastWarned = Number(known["warned_" + id]) || 0;
    const worthTelling = failure.kind !== "server" || Date.now() - firstFailed >= WARN_AFTER_MS;
    if (givingUp || (worthTelling && Date.now() - lastWarned >= DAY_MS)) {
      problems.push({ id: id, date: message.getDate(), why: failure.why + (givingUp ? " NOT TRIED AGAIN: add it by hand under Finance -> Bank." : "") });
    }

    serverFailures = failure.kind === "server" ? serverFailures + 1 : 0;
    // a wrong key or address fails every email the same way, and so does a server that keeps failing
    if (failure.kind === "setup" || serverFailures >= SERVER_FAILURES_BEFORE_STOP) {
      finished = false;
      break;
    }
  }

  if (problems.length) warn(store, problems);
  warnIfQuiet(store, search.messages);
  Logger.log("Saved " + saved + ", already saved " + repeats + ", emails waiting " + waiting.length + ". " +
    (finished ? "Finished." : "NOT finished: run it again."));
}

/** The bank's emails since a date, oldest first, and any that only look as if they are from the bank. */
function findMessages(since) {
  const after = Math.floor(since.getTime() / 1000);
  const query = "from:" + BANK_EMAIL_SENDER + " after:" + after;
  const messages = [];
  const strangers = [];
  for (let start = 0; ; start += 100) {
    const threads = GmailApp.search(query, start, 100);
    for (const thread of threads) {
      for (const message of thread.getMessages()) {
        // a thread can hold older alerts, and replies from somebody else
        if (message.getDate() < since) continue;
        const from = message.getFrom().toLowerCase();
        if (senderAddress(from) === BANK_EMAIL_SENDER) messages.push(message);
        else if (from.indexOf(BANK_EMAIL_SENDER) !== -1) strangers.push(message);
      }
    }
    if (threads.length < 100) break;
  }
  return { messages: messages.sort(oldestFirst), strangers: strangers };
}

/** The address itself out of 'Name <address>'. A name can be made to say anything, the bank's address included. */
function senderAddress(from) {
  const match = /<([^<>]*)>\s*$/.exec(from);
  return (match ? match[1] : from).trim().toLowerCase();
}

function oldestFirst(a, b) {
  return a.getDate() - b.getDate();
}

/** What to send in this run: new emails first, then those that failed before, so a bad one cannot hold up the rest. */
function queue(found, known) {
  const fresh = [];
  const again = [];
  const seen = {};
  found.forEach(function (m) {
    const id = m.getId();
    seen[id] = true;
    if (known["done_" + id]) return;
    (known["failed_" + id] ? again : fresh).push(m);
  });
  // one that failed and has since dropped out of the search window is fetched by its ID
  Object.keys(known).forEach(function (key) {
    if (key.indexOf("failed_") !== 0) return;
    const id = key.slice("failed_".length);
    if (seen[id] || known["done_" + id]) return;
    try {
      const message = GmailApp.getMessageById(id);
      if (message) again.push(message);
    } catch (error) {
      Logger.log("Could not open the email " + id + ": " + error);
    }
  });
  return fresh.concat(again.sort(oldestFirst));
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

/** Sends one transaction, trying again if the app cannot be reached. Sending it twice is harmless. */
function sendToApp(payload, secret) {
  for (let attempt = 1; ; attempt++) {
    const result = sendOnce(payload, secret);
    if (result.ok || result.kind !== "server" || attempt >= SEND_TRIES) return result;
    Utilities.sleep(attempt * 2000);
  }
}

function sendOnce(payload, secret) {
  let code;
  let text;
  try {
    const response = UrlFetchApp.fetch(BANK_WEBHOOK_URL, {
      method: "post",
      contentType: "application/json",
      headers: { "Authorization": "Bearer " + secret },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    code = response.getResponseCode();
    text = response.getContentText();
  } catch (error) {
    return { ok: false, kind: "server", why: "The app could not be reached: " + error };
  }
  if (code !== 200) {
    const kind = code === 429 || code >= 500 ? "server" : [401, 403, 404, 405].indexOf(code) !== -1 ? "setup" : "email";
    return { ok: false, kind: kind, why: "The app answered " + code + ": " + text.slice(0, 200) };
  }
  let reply = {};
  try { reply = JSON.parse(text) || {}; } catch (e) { /* handled below */ }
  if (reply.store !== "supabase") {
    return { ok: false, kind: "setup", why: "The reply did not come from the bank receiver: check BANK_WEBHOOK_URL and that the latest app is deployed." };
  }
  return { ok: true, duplicate: reply.duplicate === true };
}

/**
 * A check you run by hand when somebody says money came in and the app does not show it. It reads the last 21 days of mail from the bank
 * (Spam and Trash too, which the importer never reads) and says, in an email to you and in the log: how many credits and debits there are,
 * which of them the importer has saved, which it could not read, and whether the running balances follow on from one another. When they do
 * not, an alert is missing: the bank did not send it, or it is not in this mailbox. It sends nothing to the app and changes nothing.
 */
function checkRecentAlerts() {
  const DAYS = 21;
  const known = PropertiesService.getScriptProperties().getProperties();
  const after = Math.floor((Date.now() - DAYS * DAY_MS) / 1000);
  const folders = [
    ["inbox", "from:nabilbank.com after:" + after],
    ["SPAM", "in:spam from:nabilbank.com after:" + after],
    ["trash", "in:trash from:nabilbank.com after:" + after]
  ];
  const seen = {};
  const lines = [];
  const rows = [];
  const odd = [];
  const count = { Credit: 0, Debit: 0 };
  const state = { saved: 0, notSaved: 0, unreadable: 0, strangers: 0 };

  folders.forEach(function (folder) {
    for (let start = 0; ; start += 100) {
      const threads = GmailApp.search(folder[1], start, 100);
      threads.forEach(function (thread) {
        thread.getMessages().forEach(function (message) {
          const id = message.getId();
          if (seen[id]) return;
          seen[id] = true;
          const from = senderAddress(message.getFrom().toLowerCase());
          const when = Utilities.formatDate(message.getDate(), "Asia/Kathmandu", "d MMM HH:mm");
          const status = known["done_" + id] ? "saved" : known["failed_" + id] ? "TRIED, NOT SAVED" : "not handled";
          if (from !== BANK_EMAIL_SENDER) {
            state.strangers++;
            odd.push(when + " (" + folder[0] + "): from " + from + ", not " + BANK_EMAIL_SENDER + ", so the importer ignores it");
            return;
          }
          let parsed;
          try { parsed = parseBankEmail(message.getPlainBody(), message.getDate()); } catch (error) { parsed = { rows: [], expected: 0 }; }
          if (!parsed.rows.length) {
            state.unreadable++;
            odd.push(when + " (" + folder[0] + "): cannot be read as a transaction. It starts: " + message.getPlainBody().replace(/\s+/g, " ").slice(0, 120));
            return;
          }
          parsed.rows.forEach(function (row) {
            count[/^cr/i.test(row.type) ? "Credit" : "Debit"]++;
            rows.push({ row: row, folder: folder[0], status: status, id: id });
            if (status === "saved") state.saved++; else state.notSaved++;
            lines.push(row.date + " | " + folder[0] + " | " + row.type + " " + row.amount.toFixed(2) + " | balance " + row.balance.toFixed(2) + " | " + status + " | " + row.remarks.slice(0, 40));
          });
        });
      });
      if (threads.length < 100) break;
    }
  });

  // do the balances follow on? sorted by the bank's own minute; two in one minute can be in either order, so a break there is not reported
  rows.sort(function (a, b) { return a.row.date < b.row.date ? -1 : a.row.date > b.row.date ? 1 : 0; });
  const breaks = [];
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1].row;
    const cur = rows[i].row;
    if (prev.date === cur.date) continue;
    const credit = /^cr/i.test(cur.type);
    const expected = prev.balance + (credit ? cur.amount : -cur.amount);
    const gap = Math.round((cur.balance - expected) * 100) / 100;
    if (Math.abs(gap) > 0.005) {
      breaks.push("Between " + prev.date + " and " + cur.date + " the balance " + (gap > 0 ? "rose" : "fell") + " by " + Math.abs(gap).toFixed(2) +
        " more than these alerts explain: " + (gap > 0 ? "money came IN" : "money went OUT") + " with no alert in this mailbox.");
    }
  }

  const report = [
    "Bank alerts in this mailbox, last " + DAYS + " days (Spam and Trash included).",
    "Credits (money in): " + count.Credit + ". Debits (money out): " + count.Debit + ".",
    "Saved by the importer: " + state.saved + ". Not saved yet: " + state.notSaved + ". Could not be read: " + state.unreadable + ". Not from " + BANK_EMAIL_SENDER + ": " + state.strangers + ".",
    "",
    breaks.length ? "BALANCE GAPS (" + breaks.length + "):" : "The balances follow on from one another: no alert is missing.",
    breaks.join("\n"),
    "",
    odd.length ? "UNUSUAL EMAILS:\n" + odd.join("\n") : "No unusual emails.",
    "",
    "EVERY ALERT, oldest first:",
    lines.join("\n")
  ].join("\n");
  Logger.log(report);
  tellOwner("Kazi: bank alert check, " + count.Credit + " credits and " + count.Debit + " debits in " + DAYS + " days", report);
}

/** One email to the account's owner about alerts that did not get through. */
function warn(store, problems) {
  const lines = problems.slice(0, 20).map(function (p) { return "- " + p.date + ": " + p.why; });
  if (problems.length > 20) lines.push("...and " + (problems.length - 20) + " more.");
  tellOwner(
    "Kazi: " + problems.length + " bank alert(s) not saved",
    "These Nabil Bank alert emails did not reach the app:\n\n" + lines.join("\n") +
    "\n\nThey are tried again on every run for " + GIVE_UP_DAYS + " days. See Executions at script.google.com for details."
  );
  problems.forEach(function (p) { store.setProperty("warned_" + p.id, String(Date.now())); });
}

/** One email when the bank goes silent, and no more until an alert has arrived again. */
function warnIfQuiet(store, messages) {
  const newest = messages.length ? messages[messages.length - 1].getDate().getTime() : 0;
  if (Date.now() - newest < QUIET_DAYS * DAY_MS) {
    store.deleteProperty("quietWarned");
    return;
  }
  if (store.getProperty("quietWarned")) return;
  tellOwner(
    "Kazi: no bank alerts for " + QUIET_DAYS + " days",
    "No email from " + BANK_EMAIL_SENDER + " has arrived for " + QUIET_DAYS + " days or more. If the account has been used since, " +
    "check Spam, check the bank's alert settings, and check whether the bank now writes from another address."
  );
  store.setProperty("quietWarned", String(Date.now()));
}

function tellOwner(subject, body) {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), subject, body);
}

function forgetOld(store) {
  const all = store.getProperties();
  const limit = Date.now() - REMEMBER_DAYS * DAY_MS;
  const failedLimit = limit - GIVE_UP_DAYS * DAY_MS;   // only reached by an email that has since been deleted
  Object.keys(all).forEach(function (key) {
    if ((/^(done|warned)_/.test(key) && Number(all[key]) < limit) || (/^failed_/.test(key) && Number(all[key]) < failedLimit)) {
      store.deleteProperty(key);
    }
  });
}
