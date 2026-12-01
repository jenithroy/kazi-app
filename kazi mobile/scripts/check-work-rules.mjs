#!/usr/bin/env node
/**
 * Checks that the phone judges attendance exactly as the website does.
 *
 * Both write the day's attendance record, and both price the month, so they have to agree to the minute: the date the memo's rules start
 * (`NEW_RULES_FROM`), the grace, the old rule's cut, the pay constants, which rules a month follows (old, new or mixed), and the status,
 * minutes and cut flag for an arrival at every minute of a working day, across the start date and for people with and without hours of
 * their own. The website's rules are `src/lib/workRules.js` in the website's repo; the phone's are `src/data/attendance/work-rules.ts`.
 *
 *   node scripts/check-work-rules.mjs        (Node 23.6 or newer, which reads TypeScript directly)
 *
 * The website is looked for beside this repo (`../kazi-app`); set KAZI_WEB to its folder when it is somewhere else.
 *
 * Exits 1, and prints the first differences, when they have drifted apart. Run it whenever either side's rules change.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

// The website reads the clock of the device it runs on; the office is in Kathmandu, so compare on that clock.
process.env.TZ = 'Asia/Kathmandu';

const here = dirname(fileURLToPath(import.meta.url));
const webRules = resolve(process.env.KAZI_WEB || resolve(here, '../../kazi-app'), 'src/lib/workRules.js');
if (!existsSync(webRules)) {
  console.error(`Cannot find the website's rules at ${webRules}. Put the website's repo beside this one, or set KAZI_WEB to its folder.`);
  process.exit(2);
}
const web = await import(pathToFileURL(webRules).href);
const phone = await import(pathToFileURL(resolve(here, '../src/data/attendance/work-rules.ts')).href);

const problems = [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const k of [
  'NEW_RULES_FROM', 'NEW_RULES_LABEL', 'GRACE_MIN', 'OLD_CUT_AFTER_MIN', 'ABSENCES_PER_DAY_CUT',
  'PAY_DIVISOR', 'STANDARD_DAY_HOURS', 'OT_RATE', 'DEFAULT_TDS_PCT', 'DASHAIN_PCT', 'BONUS_REASON_MAX',
]) {
  if (web[k] !== phone[k]) problems.push(`${k}: website ${web[k]}, phone ${phone[k]}`);
}
for (const k of ['DEFAULT_SHIFT', 'BONUS_SUGGESTIONS', 'OT_REASONS']) {
  if (!same(web[k], phone[k])) problems.push(`${k}: website ${JSON.stringify(web[k])}, phone ${JSON.stringify(phone[k])}`);
}

const NEPAL_MS = (5 * 60 + 45) * 60_000;
const startDay = web.NEW_RULES_FROM;
const shiftDay = (iso, by) => new Date(Date.parse(`${iso}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
const dayBefore = shiftDay(startDay, -1);
const dayAfter = shiftDay(startDay, 1);

// Which rule judges a day, across the switch.
let days = 0;
for (let by = -40; by <= 40; by += 1) {
  const iso = shiftDay(startDay, by);
  days += 1;
  if (web.rulesOn(iso) !== phone.rulesOn(iso)) problems.push(`rulesOn(${iso}): website ${web.rulesOn(iso)}, phone ${phone.rulesOn(iso)}`);
}

// Which rules a month follows: every month from two years before the switch to two years after.
let months = 0;
const startYear = Number(startDay.slice(0, 4));
for (let y = startYear - 2; y <= startYear + 2; y += 1) {
  for (let m = 0; m < 12; m += 1) {
    const iso = `${y}-${String(m + 1).padStart(2, '0')}`;
    months += 1;
    if (web.rulesOfMonth(y, m) !== phone.rulesOfMonth(iso)) problems.push(`rulesOfMonth(${iso}): website ${web.rulesOfMonth(y, m)}, phone ${phone.rulesOfMonth(iso)}`);
  }
}

const shifts = [null, ...['09:00', '10:00', '10:30', '11:00', '12:30'].map((start) => ({ start, end: '18:00' }))];

let arrivals = 0;
for (const day of [dayBefore, startDay, dayAfter]) {
  const [y, m, d] = day.split('-').map(Number);
  for (const shift of shifts) {
    for (let min = 5 * 60; min <= 16 * 60; min += 1) {
      // The instant whose Kathmandu wall clock is `day min`; the phone reads it shifted, the website on this process's clock.
      const at = new Date(Date.UTC(y, m - 1, d, 0, min) - NEPAL_MS);
      const a = web.judgeArrival(shift, at);
      const b = phone.judgeArrival(shift, new Date(at.getTime() + NEPAL_MS));
      arrivals += 1;
      if (a.status !== b.status || a.lateMinutes !== b.lateMinutes || a.lateCutApplied !== b.lateCutApplied) {
        problems.push(`${day} ${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')} shift ${shift?.start ?? 'none'}: website ${JSON.stringify(a)}, phone ${JSON.stringify(b)}`);
      }
    }
  }
}

if (problems.length) {
  console.error(`The phone and the website judge attendance differently (${problems.length} differences):`);
  for (const p of problems.slice(0, 12)) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`The phone and the website agree: the constants, ${days} days and ${months} months of which rules apply, and ${arrivals} arrivals either side of ${startDay}.`);
