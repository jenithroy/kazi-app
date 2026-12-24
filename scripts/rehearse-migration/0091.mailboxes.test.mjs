// Five mailboxes on Cloudflare's free plan, on a scratch Postgres with Gmail played in memory and the clock moved a minute at a time. Nothing here
// touches the live database or the network. Run: node scripts/rehearse-migration/0091.mailboxes.test.mjs
//
// The free plan refuses a run's 51st outgoing request. What it proves, with that rule played too: no run ever gets there, not even when mail lands in
// every mailbox at once; every run closes; all the mail is read; the mailboxes share the sending evenly, each stops at its daily limit, and nobody
// is written to twice.
import { IDS, buildOutreachEnv } from "./outreach-env.mjs";
import { WORKER_ENV, installFakes } from "./outreach-fakes.mjs";
import { encryptSecret } from "../../worker/lib/outreach/crypto.js";
import { runOutreachCron } from "../../worker/lib/outreach/index.js";

const HARD_CAP = 50;
const BOXES = 5;
const LIMIT = 6;

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail !== "" ? `-> ${JSON.stringify(detail).slice(0, 500)}` : ""); }
};

// The clock of this process and of the scratch database (which asks this process for the time), moved forward by `ahead`.
const RealDate = Date;
let ahead = 0;
globalThis.Date = class extends RealDate {
  constructor(...args) { if (args.length) super(...args); else super(RealDate.now() + ahead); }
  static now() { return RealDate.now() + ahead; }
};

const db = await buildOutreachEnv({ letters: true, through: "0091" });
const rows = async (sql, args) => (await db.query(sql, args)).rows;
ahead = 3_600_000;
ok("the database's clock moves with the test's", Math.abs((await rows("select now() n"))[0].n - Date.now()) < 60_000);
ahead = 0;

await db.exec(`delete from outreach_prospects;
  update outreach_mailboxes set warmup_enabled = false, daily_limit = ${LIMIT}, gmail_history_id = '100';
  update outreach_letter_settings set sender_name = 'Sam Rai';
  update outreach_autopilot set enabled = true, review_first = 0`);
const boxes = [IDS.mailbox];
for (let i = 2; i <= BOXES; i++) {
  boxes.push((await rows(`insert into outreach_mailboxes (email, from_name, status, gmail_history_id, warmup_enabled, daily_limit)
    values ($1, 'Sam Rai', 'active', '100', false, ${LIMIT}) returning id`, [`box${i}@kazi.test`]))[0].id);
}
for (const id of boxes) {
  await db.query("insert into outreach_mailbox_credentials (mailbox_id, refresh_token, access_token, access_token_expires_at) values ($1,$2,$3, now() + interval '5 days')",
    [id, await encryptSecret(WORKER_ENV, "r"), await encryptSecret(WORKER_ENV, "ya29.x")]);
}
for (let i = 0; i < BOXES * LIMIT + 10; i++) {
  const [{ id }] = await rows("insert into outreach_prospects (email, first_name, company, website) values ($1, $2, $3, 'https://x.test') returning id", [`p${i}@brand${i}.test`, `Pat${i}`, `Brand ${i}`]);
  await db.query("select outreach_letters_start(array[$1]::uuid[])", [id]);
  await db.query(`update outreach_letters set status = 'drafted', facts = '[{"fact":"a","quote":"a","url":"https://x.test/"}]', email_subject = 'Hoodies',
    email_body = 'Hi there', email_problems = '{}' where prospect_id = $1`, [id]);
}
await db.query("select outreach_autopilot_tick()");
await db.exec("update outreach_sequences set send_days = '{1,2,3,4,5,6,7}', send_from = '00:00', send_until = '23:59:59'");

const net = installFakes(db);
const answer = globalThis.fetch;
let used = 0;
globalThis.fetch = async (input, init) => {
  if (++used > HARD_CAP) throw new Error("Too many subrequests.");
  return answer(input, init);
};
const mail = (from) => net.gmail.deliver({ from, subject: "Winter sale", text: "Big sale" });
let most = 0, unclosed = 0, failed = 0;
async function minutes(count, each = () => {}) {
  for (let i = 0; i < count; i++) {
    ahead += 60_000;
    each(i);
    used = 0;
    await runOutreachCron(WORKER_ENV);
    most = Math.max(most, used);
    const [state] = await rows("select locked_until, last_error, last_run_summary s from outreach_worker_state");
    if (state.locked_until) unclosed++;
    if (state.last_error || state.s?.errors?.length) failed++;
  }
}
// Mailboxes that have not read up to `point` in Gmail's history yet.
const behind = async (point) => (await rows("select count(*)::int c from outreach_mailboxes where gmail_history_id::bigint < $1", [point]))[0].c;
const sent = () => rows("select m.email, count(x.id)::int c from outreach_mailboxes m left join outreach_messages x on x.mailbox_id = m.id and x.direction = 'outbound' group by 1 order by 1");

console.log("\nTwelve emails land in every mailbox in the same minute");
for (let k = 0; k < 12; k++) mail(`News <n${k}@shop.test>`);
const burst = net.gmail.state.historyId;
await minutes(8);
ok("no run reaches the free plan's cap", most <= HARD_CAP, most);
ok("every run is closed, so none holds up the next", unclosed === 0, unclosed);
ok("and none reports an error", failed === 0, failed);
ok("all of it is read within a few minutes", (await behind(burst)) === 0, await behind(burst));

console.log("\nAn ordinary stretch: an email in every mailbox every five minutes, and brands to write to");
await minutes(70, (i) => { if (i % 5 === 0) mail(`News <m${i}@shop.test>`); });
const per = await sent();
ok("no run reaches the cap", most <= HARD_CAP, most);
ok("every run is closed, without an error", unclosed === 0 && failed === 0, [unclosed, failed]);
ok("every mailbox sent, up to its daily limit and not past it", per.length === BOXES && per.every((row) => row.c === LIMIT), per);
ok("nobody was written to twice", (await rows("select prospect_id from outreach_messages where direction = 'outbound' group by 1 having count(*) > 1")).length === 0);
ok("waiting for a turn is not shown as a problem", (await rows("select last_error from outreach_mailboxes where last_error is not null")).length === 0);

console.log(`\n${pass} passed, ${fail} failed (most requests in one run: ${most})`);
process.exit(fail ? 1 : 0);
