#!/usr/bin/env node
/**
 * Checks that the phone works out pay exactly as the website does.
 *
 * Money is paid out of these sums, so the phone's `src/data/employees-hr/payroll-math.ts` and the website's `src/lib/payrollMath.js`
 * have to agree to the paisa. This runs both on thousands of made-up months (every rule: old, new and the mixed month; typed and blank
 * boxes; counts typed over the attendance's; exemptions from TDS; overtime in fractions of a shift) and on the single sums, and
 * prints the first differences.
 *
 *   node scripts/check-payroll-math.mjs        (Node 23.6 or newer, which reads TypeScript directly)
 *
 * The website is looked for beside this repo (`../kazi-app`); set KAZI_WEB to its folder when it is somewhere else. Exits 1 when they
 * have drifted apart. Run it whenever either side's sums change.
 */
import { existsSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const webRoot = resolve(process.env.KAZI_WEB || resolve(root, '../kazi-app'));
const webMath = resolve(webRoot, 'src/lib/payrollMath.js');
if (!existsSync(webMath)) {
  console.error(`Cannot find the website's payroll maths at ${webMath}. Put the website's repo beside this one, or set KAZI_WEB to its folder.`);
  process.exit(2);
}

// Both sides import their neighbours without an extension (and the phone through the `@/` alias); a vite or metro build resolves that,
// plain Node does not, so teach it the same three things.
const hook = `
  import { pathToFileURL } from 'node:url';
  import { existsSync } from 'node:fs';
  const SRC = ${JSON.stringify(resolve(root, 'src'))};
  export async function resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) specifier = pathToFileURL(SRC + '/' + specifier.slice(2)).href;
    try { return await next(specifier, context); } catch (e) {
      if (e.code !== 'ERR_MODULE_NOT_FOUND' && e.code !== 'ERR_UNSUPPORTED_DIR_IMPORT') throw e;
      for (const ext of ['.ts', '.js']) {
        try { return await next(specifier + ext, context); } catch {}
      }
      throw e;
    }
  }`;
register(`data:text/javascript,${encodeURIComponent(hook)}`, import.meta.url);

const web = await import(pathToFileURL(webMath).href);
const phone = await import(pathToFileURL(resolve(root, 'src/data/employees-hr/payroll-math.ts')).href);

const problems = [];
const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
const agree = (label, a, b) => {
  if (canon(a) !== canon(b)) problems.push(`${label}: website ${canon(a)}, phone ${canon(b)}`);
};

// A small seeded generator, so a failure can be run again.
let seed = 20261104;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const pick = (list) => list[Math.floor(rnd() * list.length)];
const between = (lo, hi) => lo + rnd() * (hi - lo);

let cases = 0;

// The single sums.
for (let i = 0; i < 2000; i += 1) {
  const v = pick([between(-5000, 5000), Math.round(between(0, 200000)), Math.round(between(0, 200000)) + 0.5, between(0, 3), '', null, undefined, 'abc', '12.345']);
  agree(`round2(${v})`, web.round2(v), phone.round2(v));
  const basic = Math.round(between(0, 150000));
  const hours = pick([undefined, 0, 7.5, 8, 9, between(1, 12)]);
  agree(`hourRate(${basic}, ${hours})`, web.hourRate(basic, hours), phone.hourRate(basic, hours));
  agree(`dayRate(${basic})`, web.dayRate(basic), phone.dayRate(basic));
  const shifts = pick([0, 1, 0.5, between(0, 8), 2.3333]);
  agree(`overtimePay(${shifts}, ${basic})`, web.overtimePay(shifts, basic), phone.overtimePay(shifts, basic));
  const basis = pick(['percent', 'amount', undefined]);
  const value = pick([0, 50, 10, 1500, between(0, 100), '', '25']);
  agree(`bonusAmount(${basic}, ${basis}, ${value})`, web.bonusAmount(basic, basis, value), phone.bonusAmount(basic, basis, value));
  cases += 6;
}

// A whole person-month.
const typed = () => pick(['', '', null, undefined, '0', '1', '2', '3.5', '7', '12', 'x', 0, 4]);
const money = () => pick(['', '', undefined, '0', '500', '1500.5', '10000', 250, null]);
const lines = [];
for (let i = 0; i < 6000; i += 1) {
  const input = {
    basic: pick([0, 10000, 12500, 20000, 25000, 33333, 41500, Math.round(between(5000, 150000))]),
    rules: pick(['old', 'new', 'mixed']),
    facts: pick([
      null,
      undefined,
      {
        records: Math.round(between(0, 30)), lateDays: Math.round(between(0, 15)), cuts: Math.round(between(0, 12)), absences: Math.round(between(0, 20)),
        missedClockOuts: Math.round(between(0, 3)), leaveRecorded: Math.round(between(0, 5)), overtimeMinutes: Math.round(between(0, 900)),
        overtimeShifts: pick([0, 0.5, 1, 2.25, between(0, 6)]),
      },
    ]),
    manual: {
      bonus: money(), receivable: money(), advance: money(), other: money(), adjustment: pick(['', undefined, '-300', '250', '0', 120, -50]),
      tdsRate: pick(['', null, undefined, '0', '1', '1', '1', '2.5', 1]),
      cuts: typed(), absences: typed(), leaveDays: pick(['', undefined, '0', '1', '2.5', '6', 4]),
    },
  };
  const a = web.payLine(input);
  const b = phone.payLine(input);
  cases += 1;
  agree(`payLine ${canon(input)}`, a, b);
  if (i < 200) lines.push([a, b]);
}

// The foot of a run.
agree('runTotals', web.runTotals(lines.map(([a]) => a)), phone.runTotals(lines.map(([, b]) => b)));
agree('NO_FACTS', web.NO_FACTS, phone.NO_FACTS);

// The deduction alone, for every rule and a spread of counts.
for (const rules of ['old', 'new', 'mixed']) {
  for (let cuts = 0; cuts <= 12; cuts += 1) {
    for (let absences = 0; absences <= 22; absences += 1) {
      for (const leaveDays of [0, 1, 2.5, 6]) {
        const counts = { cuts, absences, leaveDays };
        agree(`attendanceDeduction(${rules}, ${canon(counts)})`, web.attendanceDeduction(rules, counts, 25000), phone.attendanceDeduction(rules, counts, 25000));
        cases += 1;
      }
    }
  }
}

if (problems.length) {
  console.error(`The phone and the website work out pay differently (${problems.length} differences):`);
  for (const p of problems.slice(0, 12)) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`The phone and the website agree on pay to the paisa: ${cases} sums checked.`);
