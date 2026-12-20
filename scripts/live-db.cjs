#!/usr/bin/env node
/**
 * The one way every session talks to the LIVE Supabase database. It reads the connection string, runs what it is given, and never prints the
 * password (not even in an error).
 *
 *   node scripts/live-db.cjs query "select count(*) from orders"
 *       read only: a READ ONLY transaction that is always rolled back. Prints the rows as JSON (the first 200).
 *
 *   node scripts/live-db.cjs sql supabase/migrations/0086_x.sql [--check "select ..."]...
 *       a DRY RUN: runs the file inside a transaction, prints each statement, then rolls everything back. Each --check is a query run
 *       inside the transaction after the file, so what the file did can be looked at before it is undone.
 *
 *   node scripts/live-db.cjs sql supabase/migrations/0086_x.sql --apply
 *       the same, then COMMITS. Only when the user has asked for that migration, and only after the dry run came out clean.
 *
 * Why a script and not scripts/migrate.cjs: that one's record of applied migrations is out of date (README) and it applies everything
 * pending. This one runs the one file it is given, and for a dry run it takes the file's own begin / commit out, so a dry run can never
 * commit. A file with a commit, rollback or begin anywhere else is refused.
 *
 * The connection string is the first postgresql:// address in mentions/supabase.txt (gitignored: never commit it, never print it, never put it in
 * a message or a document), or the KAZI_DB_URL environment variable. A session-pooler address is preferred when the file has both.
 */
const fs = require("fs");
const path = require("path");
const { Client } = require("pg");

const ROOT = path.join(__dirname, "..");
const out = (s = "") => process.stdout.write(`${s}\n`);

let SECRETS = [];
const mask = (s) => SECRETS.reduce((t, secret) => (secret ? String(t).split(secret).join("****") : t), String(s));
function fail(message) {
  process.stderr.write(`${mask(message)}\n`);
  process.exit(1);
}

function connection() {
  let text = process.env.KAZI_DB_URL || "";
  if (!text) {
    const file = path.join(ROOT, "mentions", "supabase.txt");
    if (!fs.existsSync(file)) fail("No connection string: mentions/supabase.txt is missing and KAZI_DB_URL is not set. Ask the owner for it; do not look for one elsewhere.");
    text = fs.readFileSync(file, "utf8");
  }
  const found = text.match(/postgres(?:ql)?:\/\/[^\s"']+/g) || [];
  const url = found.find((u) => /pooler\.supabase\.com/.test(u)) || found[0];
  if (!url) fail("mentions/supabase.txt holds no postgresql:// address.");
  try {
    const u = new URL(url);
    SECRETS = [u.password, decodeURIComponent(u.password), url];
  } catch { SECRETS = [url]; }
  return url;
}

/* ── Reading a .sql file as statements ─────────────────────────── */

/** Splits on the semicolons that end a statement: not those inside a string, a quoted name, a comment or a $$ body. */
function split(sql) {
  const parts = [];
  let cur = "";
  let i = 0;
  const take = (end) => { cur += sql.slice(i, end); i = end; };
  while (i < sql.length) {
    const c = sql[i];
    const two = sql.slice(i, i + 2);
    if (two === "--") { const j = sql.indexOf("\n", i); take(j < 0 ? sql.length : j); continue; }
    if (two === "/*") { const j = sql.indexOf("*/", i + 2); take(j < 0 ? sql.length : j + 2); continue; }
    if (c === "'") {
      let j = i + 1;
      while (j < sql.length) { if (sql[j] === "'") { if (sql[j + 1] === "'") { j += 2; continue; } break; } j += 1; }
      take(j + 1); continue;
    }
    if (c === '"') { const j = sql.indexOf('"', i + 1); take(j < 0 ? sql.length : j + 1); continue; }
    if (c === "$") {
      const m = /^\$[A-Za-z_]*\$/.exec(sql.slice(i, i + 64));
      if (m) { const j = sql.indexOf(m[0], i + m[0].length); take(j < 0 ? sql.length : j + m[0].length); continue; }
    }
    if (c === ";") { parts.push(cur); cur = ""; i += 1; continue; }
    cur += c; i += 1;
  }
  parts.push(cur);
  return parts;
}

const stripComments = (s) => s.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "").trim();
const label = (s) => { const line = stripComments(s).split("\n")[0].replace(/\s+/g, " "); return line.length > 96 ? `${line.slice(0, 93)}...` : line; };
const CONTROL = /^(begin|start\s+transaction|commit|end|rollback|abort)\b/i;

/** The statements to run: comments-only pieces are dropped, a leading begin and a trailing commit are taken out, any other begin / commit / rollback refuses the file. */
function statementsOf(file) {
  const all = split(fs.readFileSync(file, "utf8")).map((s) => s.trim()).filter((s) => stripComments(s));
  if (all.length && /^(begin|start\s+transaction)\b/i.test(stripComments(all[0]))) all.shift();
  if (all.length && /^(commit|end)\b/i.test(stripComments(all[all.length - 1]))) all.pop();
  const odd = all.find((s) => CONTROL.test(stripComments(s)));
  if (odd) fail(`Refused: ${path.basename(file)} has "${label(odd)}" in the middle. Only a first begin and a last commit are allowed, or a dry run could not be undone.`);
  return all;
}

/* ── Commands ──────────────────────────────────────────────────── */

async function main() {
  const [cmd, arg, ...rest] = process.argv.slice(2);
  if (!["query", "sql"].includes(cmd) || !arg) fail('Usage:\n  node scripts/live-db.cjs query "select ..."\n  node scripts/live-db.cjs sql <file.sql> [--check "select ..."]... [--apply]');

  const apply = rest.includes("--apply");
  const checks = [];
  rest.forEach((a, i) => { if (a === "--check" && rest[i + 1]) checks.push(rest[i + 1]); });
  const statements = cmd === "sql" ? statementsOf(path.resolve(arg)) : [];

  const client = new Client({ connectionString: connection(), ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20000, statement_timeout: 120000 });
  try {
    await client.connect();
  } catch (err) {
    fail(`Could not connect: ${err.message}\nThe direct address (db.<project>.supabase.co) is IPv6 only; if that is the problem, put the session-pooler address in mentions/supabase.txt.`);
  }

  try {
    if (cmd === "query") {
      await client.query("begin read only");
      const res = await client.query(arg);
      const rows = res.rows || [];
      out(JSON.stringify(rows.slice(0, 200), null, 1));
      out(`(${rows.length} row${rows.length === 1 ? "" : "s"}${rows.length > 200 ? ", the first 200 shown" : ""})`);
      await client.query("rollback");
      return;
    }

    out(`${apply ? "APPLYING" : "DRY RUN of"} ${path.basename(arg)}: ${statements.length} statements`);
    await client.query("begin");
    let n = 0;
    for (const s of statements) {
      n += 1;
      try {
        const res = await client.query(s);
        out(`  ${String(n).padStart(3)}/${statements.length} ${res.command || "ok"}  ${label(s)}`);
      } catch (err) {
        await client.query("rollback").catch(() => {});
        fail(`FAILED at statement ${n}/${statements.length}: ${label(s)}\n  ${err.message}\nEverything was rolled back; nothing changed.`);
      }
    }
    for (const q of checks) {
      const res = await client.query(q);
      out(`check: ${q}`);
      out(JSON.stringify((res.rows || []).slice(0, 50), null, 1));
    }
    if (apply) { await client.query("commit"); out("COMMITTED."); }
    else { await client.query("rollback"); out("DRY RUN: rolled back, nothing changed."); }
  } catch (err) {
    await client.query("rollback").catch(() => {});
    fail(`Failed: ${err.message}\nRolled back; nothing changed.`);
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((err) => fail(`Failed: ${err.message}`));
