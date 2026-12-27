// The one Outreach page's arithmetic for several connected accounts (components/outreach/boardModel.js).
// Run: node scripts/outreach-requests/accounts.test.mjs
import { accountList, lineFor, resign, stageCounts } from "../../src/components/outreach/boardModel.js";

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail !== "" ? `-> ${JSON.stringify(detail).slice(0, 400)}` : ""); }
};

const rows = [
  { mailbox_id: "a", stage: "new", n: "3" },
  { mailbox_id: "b", stage: "new", n: 2 },
  { mailbox_id: "b", stage: "sending", n: "1" },
  { mailbox_id: "c", stage: "replied", n: "1" },
  { mailbox_id: null, stage: "new", n: "4" },
];
ok("all accounts count everything", JSON.stringify(stageCounts(rows)) === JSON.stringify({ new: 9, sending: 1, replied: 1 }), stageCounts(rows));
ok("one account counts its own", JSON.stringify(stageCounts(rows, "b")) === JSON.stringify({ new: 2, sending: 1 }), stageCounts(rows, "b"));
ok("an account with nothing counts nothing", JSON.stringify(stageCounts(rows, "z")) === "{}");

const mailboxes = [
  { id: "a", email: "a@kazi.test", status: "active" },
  { id: "b", email: "b@kazi.test", status: "paused" },
  { id: "c", email: "c@kazi.test", status: "disconnected" },
  { id: "d", email: "d@kazi.test", status: "disconnected" },
  { id: "e", email: "e@kazi.test", status: "error" },
];
const list = accountList(mailboxes, rows);
ok("the list keeps connected accounts and any other that still has brands", list.map((x) => x.id).join() === "a,b,c,e", list);
ok("and says what is wrong with one", list.map((x) => x.label).join(" | ") === "a@kazi.test | b@kazi.test (paused) | c@kazi.test (disconnected) | e@kazi.test (needs reconnecting)", list.map((x) => x.label));

const row = { stage: "sending", last_step_position: 0, enrollment_status: "active" };
const line = (account) => lineFor(row, { live: true, now: Date.now(), account });
ok("a queued email on a working account waits its turn", line(mailboxes[0]) === "Approved, waiting for its turn", line(mailboxes[0]));
ok("on a disconnected one it says why", line(mailboxes[2]) === "Approved. c@kazi.test is disconnected, so it waits", line(mailboxes[2]));
ok("and on a paused one", line(mailboxes[1]) === "Approved. b@kazi.test is paused, so it waits", line(mailboxes[1]));
ok("with no account known it reads as before", line(undefined) === "Approved, waiting for its turn");

// A brand moved to another account takes that account's name under its draft.
const draft = "Hello Pat,\n\nI asked Sam about hoodies.\n\nKind regards,\nSam";
ok("the name under a draft is swapped for the new one", resign(draft, "Sam Rai", "Zed Quill") === "Hello Pat,\n\nI asked Sam about hoodies.\n\nKind regards,\nZed", resign(draft, "Sam Rai", "Zed Quill"));
ok("blank lines after it don't hide it", resign(draft + "\n\n", "Sam Rai", "Zed Quill").endsWith("\nZed"));
ok("a last line that is more than the name is left alone", resign("Thanks,\nSam at Kazi", "Sam Rai", "Zed Quill") === "Thanks,\nSam at Kazi");
ok("so is a draft under some other name", resign("Thanks,\nAlex", "Sam Rai", "Zed Quill") === "Thanks,\nAlex");
ok("and nothing changes without a new name", resign(draft, "Sam Rai", "  ") === draft);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
