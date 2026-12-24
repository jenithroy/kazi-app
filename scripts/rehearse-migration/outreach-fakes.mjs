// What the Worker talks to, played in memory for the tests: Supabase's REST API (a small PostgREST over the scratch Postgres, so the REAL SQL of
// 0084 and 0088 answers every call, as the service role or as a signed-in person) and Gmail's API (a mailbox that can receive mail, list what
// arrived, return a message in full, and send). Installed as globalThis.fetch, so the Worker's own code runs unchanged.
import { as } from "./env.mjs";

export const KEYS = { service: "service-role-key-for-the-tests-0000000000", anon: "anon-key-for-the-tests" };
export const WORKER_ENV = {
  SUPABASE_URL: "https://db.test",
  SUPABASE_SERVICE_KEY: KEYS.service,
  SUPABASE_ANON_KEY: KEYS.anon,
  OUTREACH_SECRET: "an-outreach-secret-that-is-long-enough-0123456789",
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
  OUTREACH_SUBREQUEST_LIMIT: "45",
};
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const SKIP_PARAMS = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
const q = (name) => `"${String(name).replace(/"/g, '""')}"`;

/** A bearer token for a signed-in person: the fake knows it as that person's login id. */
export const tokenFor = (sub) => `token:${sub}`;

export function installFakes(db) {
  const ctl = {
    log: [], // every outgoing request: { host, method, path }
    dbFail: [], // [{ rpc|table, method?, status, message, code? }] answered once with an error
    gmail: makeGmail(),
    count: (host) => ctl.log.filter((l) => l.host === host).length,
    reset() {
      ctl.log.length = 0;
    },
  };
  const returnTypes = new Map();
  async function isVoid(name) {
    if (!returnTypes.has(name)) {
      const row = (await db.query("select pg_get_function_result(p.oid) r from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1 limit 1", [name])).rows[0];
      returnTypes.set(name, row?.r === "void");
    }
    return returnTypes.get(name);
  }
  const asParam = (value) => (value === null || value === undefined ? null : typeof value === "object" ? JSON.stringify(value) : String(value));
  const pgError = (error) => {
    const status = error.code === "42501" ? 403 : error.code === "23505" ? 409 : 400;
    return json({ code: error.code ?? "XX000", message: error.message, details: error.detail ?? null, hint: error.hint ?? null }, status);
  };

  async function callFunction(name, args, who) {
    const keys = Object.keys(args ?? {});
    const run = async () => {
      if (name === "me") {
        const rows = (await db.query("select id as person_id, full_name, email from people where id = app_person_id()")).rows;
        return rows[0] ? [rows[0]] : [];
      }
      const call = `public.${name}(${keys.map((key, i) => `${key} => $${i + 1}`).join(", ")})`;
      if (await isVoid(name)) {
        await db.query(`select ${call}`, keys.map((key) => asParam(args[key])));
        return undefined;
      }
      const row = (await db.query(`select to_jsonb(${call}) as r`, keys.map((key) => asParam(args[key])))).rows[0];
      return row.r;
    };
    return who ? as(db, { sub: who }, run) : run();
  }

  function filtersOf(url, params) {
    const clauses = [];
    const push = (value) => {
      params.push(value);
      return `$${params.length}`;
    };
    for (const [key, raw] of url.searchParams) {
      if (SKIP_PARAMS.has(key)) continue;
      let rest = raw;
      let negate = false;
      if (rest.startsWith("not.")) {
        negate = true;
        rest = rest.slice(4);
      }
      const dot = rest.indexOf(".");
      const op = rest.slice(0, dot);
      const value = rest.slice(dot + 1);
      let sql;
      if (op === "is") sql = `${q(key)} is ${value === "null" ? "null" : value}`;
      else if (op === "in") {
        const list = value.replace(/^\(|\)$/g, "").split(",").map((v) => v.replace(/^"|"$/g, ""));
        sql = `${q(key)}::text = any (${push(list)}::text[])`;
      } else {
        const cmp = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=", like: "like", ilike: "ilike" }[op];
        if (!cmp) throw Object.assign(new Error(`the fake PostgREST has no operator "${op}"`), { code: "XX000" });
        sql = `${q(key)} ${cmp} ${push(value)}`;
      }
      clauses.push(negate && op !== "is" ? `not (${sql})` : negate ? sql.replace(" is ", " is not ") : sql);
    }
    return clauses.length ? ` where ${clauses.join(" and ")}` : "";
  }

  async function handleTable(table, method, url, headers, init) {
    const t = `public.${q(table)}`;
    const prefer = headers.get("Prefer") ?? "";
    const wantsRows = /return=representation/.test(prefer);
    const wantsCount = /count=exact/.test(prefer);
    const wantsOne = (headers.get("Accept") ?? "").includes("vnd.pgrst.object");
    const params = [];
    let rows;
    let total = null;
    if (method === "GET" || method === "HEAD") {
      const where = filtersOf(url, params);
      let select = url.searchParams.get("select") ?? "*";
      // The one embedded read the tests need: a letter with its prospect.
      const embed = table === "outreach_letters" ? /,\s*prospect:outreach_prospects\([^)]*\)/.exec(select) : null;
      if (embed) select = select.replace(embed[0], "");
      if (select.includes("(")) throw Object.assign(new Error("the fake PostgREST has no embedded resources"), { code: "XX000" });
      const columns = select === "*" ? "*" : select.split(",").map((c) => q(c.trim())).join(", ") + (embed ? `, (select to_jsonb(p) from public.outreach_prospects p where p.id = prospect_id) as prospect` : "");
      const order = url.searchParams.get("order");
      const orderSql = order ? ` order by ${order.split(",").map((part) => { const [col, dir] = part.split("."); return `${q(col)} ${dir === "desc" ? "desc" : "asc"}`; }).join(", ")}` : "";
      const limit = url.searchParams.get("limit");
      if (wantsCount) total = Number((await db.query(`select count(*)::int c from ${t}${where}`, params)).rows[0].c);
      if (method === "HEAD") return new Response(null, { status: 200, headers: { "Content-Range": `*/${total ?? 0}` } });
      rows = (await db.query(`select ${columns} from ${t}${where}${orderSql}${limit ? ` limit ${Number(limit)}` : ""}`, params)).rows;
    } else if (method === "POST") {
      const body = JSON.parse(init.body);
      const list = Array.isArray(body) ? body : [body];
      const keys = [...new Set(list.flatMap((row) => Object.keys(row)))];
      const onConflict = url.searchParams.get("on_conflict");
      let conflict = "";
      if (/resolution=merge-duplicates/.test(prefer)) conflict = ` on conflict (${(onConflict ?? "id").split(",").map(q).join(", ")}) do update set ${keys.map((k) => `${q(k)} = excluded.${q(k)}`).join(", ")}`;
      else if (/resolution=ignore-duplicates/.test(prefer)) conflict = onConflict ? ` on conflict (${onConflict.split(",").map(q).join(", ")}) do nothing` : " on conflict do nothing";
      params.push(JSON.stringify(list));
      const result = await db.query(`insert into ${t} (${keys.map(q).join(", ")}) select ${keys.map(q).join(", ")} from jsonb_populate_recordset(null::${t}, $1::jsonb)${conflict} returning *`, params);
      rows = result.rows;
      if (!wantsRows) return new Response(null, { status: 201 });
    } else if (method === "PATCH") {
      const body = JSON.parse(init.body);
      const keys = Object.keys(body);
      params.push(JSON.stringify(body));
      const where = filtersOf(url, params);
      const set = keys.map((k) => `${q(k)} = (jsonb_populate_record(null::${t}, $1::jsonb)).${q(k)}`).join(", ");
      rows = (await db.query(`update ${t} set ${set}${where} returning *`, params)).rows;
      if (!wantsRows) return new Response(null, { status: 204 });
    } else if (method === "DELETE") {
      const where = filtersOf(url, params);
      rows = (await db.query(`delete from ${t}${where} returning *`, params)).rows;
      if (!wantsRows) return new Response(null, { status: 204 });
    } else return json({ message: `the fake PostgREST has no ${method}` }, 405);
    const headersOut = total !== null ? { "Content-Range": `0-${Math.max(rows.length - 1, 0)}/${total}` } : {};
    if (wantsOne) {
      if (rows.length !== 1) return json({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null }, 406);
      return json(rows[0], 200, headersOut);
    }
    return json(rows, method === "POST" ? 201 : 200, headersOut);
  }

  async function handleDb(url, init) {
    const method = (init.method ?? "GET").toUpperCase();
    const headers = new Headers(init.headers);
    const path = url.pathname.replace(/^\/rest\/v1\//, "");
    const failAt = ctl.dbFail.findIndex((f) => (f.rpc ? path === `rpc/${f.rpc}` : path === f.table && (!f.method || f.method === method)));
    if (failAt >= 0) {
      const f = ctl.dbFail.splice(failAt, 1)[0];
      return json({ code: f.code ?? "XX000", message: f.message ?? "boom", details: null, hint: null }, f.status ?? 500);
    }
    const bearer = (headers.get("Authorization") ?? "").replace(/^Bearer /, "");
    const isService = bearer === KEYS.service || headers.get("apikey") === KEYS.service;
    const who = bearer.startsWith("token:") ? bearer.slice(6) : null;
    if (!isService && !who) return json({ message: "Invalid API key" }, 401);
    try {
      if (path.startsWith("rpc/")) {
        const result = await callFunction(path.slice(4), init.body ? JSON.parse(init.body) : {}, isService ? null : who);
        return result === undefined ? new Response(null, { status: 204 }) : json(result);
      }
      if (!isService) return json({ message: "the fake lets only the service role read tables" }, 403);
      return await handleTable(path, method, url, headers, init);
    } catch (error) {
      return pgError(error);
    }
  }

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : (input.url ?? String(input)));
    ctl.log.push({ host: url.host, method: (init.method ?? "GET").toUpperCase(), path: url.pathname });
    if (url.host === "db.test") return handleDb(url, init);
    if (url.host === "gmail.googleapis.com") return ctl.gmail.handle(url, init);
    if (url.host === "cloudflare-dns.com") return json({ Status: 0, Answer: [{ type: 15, data: "10 mx.test." }] });
    if (url.host === "oauth2.googleapis.com") return json({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400);
    throw new TypeError(`the tests have no network: ${url.href}`);
  };
  return ctl;
}

// ─── Gmail ───────────────────────────────────────────────────────────────────────────────

const b64url = (data) => Buffer.from(data).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (text) => Buffer.from(text.replace(/-/g, "+").replace(/_/g, "/"), "base64");
const escapeSnippet = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// What Gmail adds to mail it received from a sender it could check (every reply the tests deliver has it unless a test says otherwise).
export const AUTH_PASS = "mx.google.com; dkim=pass header.i=@sender.test header.s=s1; spf=pass (google.com: domain of reply@sender.test designates 203.0.113.9 as permitted sender) smtp.mailfrom=reply@sender.test; dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=sender.test";

export function makeGmail() {
  const state = {
    historyId: 100,
    messages: new Map(),
    history: [], // { id, messageId }
    sent: [], // { id, threadId, raw (the text of the message), body (what was posted) }
    failSend: [], // [{ status, message, reason }] answered once with an error, or { network: true }
    failGet: new Map(), // message id -> status
    requests: [],
    threadCounter: 0,
    counter: 0,
    mailbox: "sam@kazi.test",
    // access token -> address: a mailbox listed here sees only the mail addressed to it, like a real one. One that isn't listed sees everything.
    owners: new Map(),
  };
  const gmail = {
    state,
    /** A message arrives in the mailbox. Returns its id. */
    // auth: true (Gmail vouches for the sender), false (no Authentication-Results header at all) or the header's own text
    deliver({ from, to = state.mailbox, subject = "Re: Hoodies for Northbound", text = "", html = null, threadId, labelIds = ["INBOX"], headers = {}, charset = "UTF-8", raw = null, mimeType = null, auth = true }) {
      const id = `gm-${++state.counter}`;
      state.historyId += 1;
      const parts = [];
      if (text !== null && text !== undefined && !html) parts.push({ mimeType: "text/plain", headers: [{ name: "Content-Type", value: `text/plain; charset="${charset}"` }], body: { size: text.length, data: b64url(raw ?? Buffer.from(text, charset === "ISO-8859-1" ? "latin1" : "utf8")) } });
      else if (text) parts.push({ mimeType: "text/plain", headers: [{ name: "Content-Type", value: `text/plain; charset="${charset}"` }], body: { size: text.length, data: b64url(text) } });
      if (html) parts.push({ mimeType: "text/html", headers: [{ name: "Content-Type", value: 'text/html; charset="UTF-8"' }], body: { size: html.length, data: b64url(html) } });
      const allHeaders = { From: from, To: to, Subject: subject, "Message-ID": `<reply-${state.counter}@northbound.test>`, ...(auth === false ? {} : { "Authentication-Results": typeof auth === "string" ? auth : AUTH_PASS }), ...headers };
      const visible = (text || html?.replace(/<[^>]+>/g, " ") || "").replace(/\s+/g, " ").trim();
      const message = {
        id,
        threadId: threadId ?? `thread-new-${++state.threadCounter}`,
        labelIds,
        snippet: escapeSnippet(visible.slice(0, 200)),
        internalDate: String(Date.now()),
        payload: { mimeType: mimeType ?? (parts.length > 1 ? "multipart/alternative" : parts[0]?.mimeType ?? "text/plain"), headers: Object.entries(allHeaders).map(([name, value]) => ({ name, value })), parts: parts.length > 1 ? parts : undefined, body: parts.length === 1 ? parts[0].body : { size: 0 } },
      };
      if (parts.length === 1) message.payload.headers.push({ name: "Content-Type", value: parts[0].headers[0].value });
      state.messages.set(id, message);
      state.history.push({ id: String(state.historyId), messageId: id });
      return id;
    },
    async handle(url, init) {
      const method = (init.method ?? "GET").toUpperCase();
      const path = url.pathname.replace("/gmail/v1/users/me", "");
      state.requests.push({ method, path, search: url.search });
      if (path === "/profile") return json({ emailAddress: state.mailbox, historyId: String(state.historyId) });
      if (path === "/history") {
        const start = Number(url.searchParams.get("startHistoryId"));
        const owner = state.owners.get((new Headers(init.headers).get("Authorization") ?? "").replace(/^Bearer /, ""));
        const theirs = (h) => !owner || state.messages.get(h.messageId).payload.headers.some((header) => header.name === "To" && header.value === owner);
        const records = state.history.filter((h) => Number(h.id) > start && theirs(h)).map((h) => {
          const m = state.messages.get(h.messageId);
          return { id: h.id, messagesAdded: [{ message: { id: m.id, threadId: m.threadId, labelIds: m.labelIds } }] };
        });
        return json(records.length ? { history: records, historyId: String(state.historyId) } : { historyId: String(state.historyId) });
      }
      const get = /^\/messages\/([^/]+)$/.exec(path);
      if (get && method === "GET") {
        const id = get[1];
        const failed = url.searchParams.get("format") === "full" ? state.failGet.get(id) : undefined;
        if (failed) return json({ error: { code: failed, message: failed === 404 ? "Requested entity was not found." : "Backend Error", errors: [{ reason: failed === 404 ? "notFound" : "backendError" }] } }, failed);
        const message = state.messages.get(id);
        if (!message) return json({ error: { code: 404, message: "Requested entity was not found.", errors: [{ reason: "notFound" }] } }, 404);
        const format = url.searchParams.get("format") ?? "full";
        if (format === "metadata") {
          const wanted = new Set(url.searchParams.getAll("metadataHeaders").map((h) => h.toLowerCase()));
          return json({ ...message, payload: { mimeType: message.payload.mimeType, headers: message.payload.headers.filter((h) => !wanted.size || wanted.has(h.name.toLowerCase())) } });
        }
        return json(message);
      }
      if (path === "/messages/send" && method === "POST") {
        const failure = state.failSend.shift();
        if (failure?.network) throw new TypeError("fetch failed");
        if (failure) return json({ error: { code: failure.status, message: failure.message ?? "Backend Error", errors: [{ reason: failure.reason ?? "backendError" }] } }, failure.status);
        const body = JSON.parse(init.body);
        const raw = fromB64url(body.raw).toString("latin1");
        const id = `sent-${++state.counter}`;
        const threadId = body.threadId ?? `thread-new-${++state.threadCounter}`;
        state.sent.push({ id, threadId, raw, body });
        state.historyId += 1;
        const mid = `<${id}@kazi.test>`;
        state.messages.set(id, { id, threadId, labelIds: ["SENT"], snippet: "", internalDate: String(Date.now()), payload: { mimeType: "text/plain", headers: [{ name: "Message-ID", value: mid }], body: { size: 0 } } });
        state.history.push({ id: String(state.historyId), messageId: id });
        return json({ id, threadId, labelIds: ["SENT"] });
      }
      return json({ error: { code: 404, message: `the fake Gmail has no ${method} ${path}`, errors: [] } }, 404);
    },
  };
  return gmail;
}
