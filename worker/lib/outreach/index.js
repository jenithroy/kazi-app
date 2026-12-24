/**
 * Outreach, server side: the routes the Marketing › Outreach page calls, the public unsubscribe link, and the minute-by-minute run.
 *
 *   POST /api/outreach                    { action, ... } for people with Edit on the Outreach tab (migration 0084):
 *       connect_url  the Google sign-in address for connecting a mailbox
 *       connect      finishes that sign-in (the page's /marketing/outreach/connect)
 *       disconnect   revokes a mailbox's Google access and pauses its sequences
 *       send_test    sends one saved email to the caller's own address
 *       run_worker   "Run now": the same pass the schedule runs
 *       quote_send   emails the quotation PDF to the person who asked for a quote, from the mailbox their reply came in on (requests.js)
 *   GET|POST /api/outreach/unsubscribe?t=  public. A prospect's unsubscribe link and mail apps' one-click unsubscribe (RFC 8058); the
 *                                          signed token in the address is the only credential
 *   scheduled (OUTREACH_CRON, every minute)  runOutreachCron(): reads every connected mailbox's new mail, then sends what is due
 *
 * Everything here talks to the database as the service role, but only after the caller was checked as themselves (access.js). Google's
 * tokens are encrypted with the Worker secret OUTREACH_SECRET and live in outreach_mailbox_credentials, which only the service role can read.
 * Secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, OUTREACH_SECRET (32+ characters), SUPABASE_SERVICE_KEY. Optional: OUTREACH_PUBLIC_URL.
 * Set-up and what each part does: OUTREACH.md.
 */
import { AuthError } from "../metaAuth.js";
import { ConfigError, decryptSecret, encryptSecret, prospectFromUnsubscribeToken, signPayload, verifyPayload } from "./crypto.js";
import { authorizeUrl, exchangeCode, GMAIL_READ, GMAIL_SEND, gmail, GoogleError, idTokenClaims, revokeToken } from "./google.js";
import { buildMessage } from "./mime.js";
import { composeEmail, TEMPLATE_FIELDS } from "./template.js";
import { mailboxAccessToken, runWorker, sendRaw, unsubscribeLinks } from "./worker.js";
import { check, errorMessage, HttpError, requestsLeft, serviceClient, withBudget } from "./util.js";
import { REQUEST_ACTIONS, REQUEST_EMAILS_NEED, runRequestEmails } from "./requests.js";
import { checkOutreachAccess } from "./access.js";
import { LETTER_ACTIONS } from "./letters/index.js";

/** The cron string in wrangler.jsonc's triggers.crons that runs the outreach pass; index.js tells it from the other schedules by this. */
export const OUTREACH_CRON = "* * * * *";

/**
 * The mail pass spends most of a run's outgoing requests, and with two or more mailboxes what is left is seldom 25: the emails a sample request sends by
 * itself would wait for ever. They are looked at whenever the run has room for the look and one email, about 15 (runRequestEmails sends what fits and
 * says why when nothing does). The gate here is the lower of that and requests.js's own allowance (REQUEST_EMAILS_NEED), so this file never holds
 * back a run that requests.js would send in.
 */
export const REQUEST_EMAILS_RUN_AT = 15;
export const shouldRunRequestEmails = (left) => left >= Math.min(REQUEST_EMAILS_NEED, REQUEST_EMAILS_RUN_AT);

const CALLBACK_PATH = "/marketing/outreach/connect";

const SAMPLE_PROSPECT = {
  id: "00000000-0000-0000-0000-000000000000",
  email: "anna@example.com",
  fields: {},
  ...Object.fromEntries(TEMPLATE_FIELDS.filter((field) => !field.key.startsWith("sender_")).map((field) => [field.key, field.sample])),
};

// --- connecting a mailbox ------------------------------------------------------------------

function checkRedirectUri(value, origin) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    throw new HttpError(400, "Missing or invalid redirect_uri.");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  // Only this dashboard's own page: Google also checks the address against the ones registered, but this keeps the Worker from signing anything else.
  if ((url.protocol !== "https:" && !local) || url.origin !== origin || url.pathname.replace(/\/$/, "") !== CALLBACK_PATH || url.search || url.hash) {
    throw new HttpError(400, `redirect_uri must be this site's ${CALLBACK_PATH} page.`);
  }
  return url.toString();
}

async function connectUrl(env, who, body) {
  const redirectUri = checkRedirectUri(body.redirect_uri, who.origin);
  const state = await signPayload(env, "google-connect", { uid: who.personId, redirect_uri: redirectUri }, 15 * 60);
  return { url: authorizeUrl(env, { redirectUri, state }) };
}

async function connect(env, who, body) {
  const state = await verifyPayload(env, "google-connect", String(body.state ?? ""));
  if (!state || state.uid !== who.personId) {
    throw new HttpError(400, "This sign-in link has expired or belongs to someone else. Start again from the mailboxes in Mail.");
  }
  const redirectUri = String(state.redirect_uri);

  let tokens;
  try {
    tokens = await exchangeCode(env, String(body.code ?? ""), redirectUri);
  } catch (error) {
    throw new HttpError(400, `Google didn't accept the sign-in: ${errorMessage(error)}`);
  }
  const granted = new Set((tokens.scope ?? "").split(/\s+/));
  if (!granted.has(GMAIL_SEND) || !granted.has(GMAIL_READ)) {
    await revokeToken(env, tokens.access_token);
    throw new HttpError(
      400,
      "Outreach needs permission both to send email and to read replies. Connect again and leave both boxes ticked on Google's screen.",
    );
  }
  if (!tokens.refresh_token) {
    throw new HttpError(400, "Google didn't grant ongoing access. Connect again and approve every permission it asks for.");
  }

  const profile = await gmail(env, tokens.access_token, "/profile");
  const email = profile.emailAddress.toLowerCase();
  const claims = idTokenClaims(tokens.id_token);
  const db = serviceClient(env);

  const { data: existing } = check(await db.from("outreach_mailboxes").select("id, gmail_history_id").eq("email", email).maybeSingle());
  let mailboxId;
  if (existing) {
    // Reconnecting keeps the history cursor, so replies that arrived meanwhile are still read.
    check(
      await db
        .from("outreach_mailboxes")
        .update({
          status: "active",
          last_error: null,
          connected_at: new Date().toISOString(),
          gmail_history_id: existing.gmail_history_id ?? String(profile.historyId),
        })
        .eq("id", existing.id),
    );
    mailboxId = existing.id;
  } else {
    const { data: created } = check(
      await db
        .from("outreach_mailboxes")
        .insert({
          email,
          from_name: typeof claims.name === "string" ? claims.name : "",
          connected_by: who.personId,
          gmail_history_id: String(profile.historyId),
        })
        .select("id")
        .single(),
    );
    mailboxId = created.id;
  }

  check(
    await db.from("outreach_mailbox_credentials").upsert({
      mailbox_id: mailboxId,
      refresh_token: await encryptSecret(env, tokens.refresh_token),
      access_token: await encryptSecret(env, tokens.access_token),
      access_token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
      scopes: tokens.scope ?? null,
      updated_at: new Date().toISOString(),
    }),
  );
  return { mailbox_id: mailboxId, email };
}

async function disconnect(env, who, body) {
  const db = serviceClient(env);
  const { data: mailbox } = check(
    await db.from("outreach_mailboxes").select("id, email, connected_by").eq("id", String(body.mailbox_id ?? "")).maybeSingle(),
  );
  if (!mailbox) throw new HttpError(404, "That mailbox doesn't exist.");
  if (mailbox.connected_by !== who.personId && !who.isAdmin) {
    throw new HttpError(403, "Only the person who connected this mailbox, or an admin, can disconnect it.");
  }

  const { data: credential } = check(
    await db.from("outreach_mailbox_credentials").select("refresh_token").eq("mailbox_id", mailbox.id).maybeSingle(),
  );
  if (credential) {
    try {
      await revokeToken(env, await decryptSecret(env, credential.refresh_token));
    } catch (error) {
      console.error("Couldn't revoke the Google token", error);
    }
  }
  check(await db.from("outreach_mailbox_credentials").delete().eq("mailbox_id", mailbox.id));
  check(await db.from("outreach_mailboxes").update({ status: "disconnected", last_error: null }).eq("id", mailbox.id));
  const { data: paused } = check(
    await db.from("outreach_sequences").update({ status: "paused" }).eq("mailbox_id", mailbox.id).eq("status", "active").eq("all_mailboxes", false).select("id"),
  );
  return { ok: true, paused_sequences: paused?.length ?? 0 };
}

// --- test emails ---------------------------------------------------------------------------

async function sendTest(env, who, body) {
  if (!who.email) throw new HttpError(400, "Your account has no email address to send the test to.");
  const db = serviceClient(env);
  const { data: sequence } = check(
    await db.from("outreach_sequences").select("id, mailbox_id, unsubscribe_link").eq("id", String(body.sequence_id ?? "")).maybeSingle(),
  );
  if (!sequence) throw new HttpError(404, "Save the follow up first.");
  if (!sequence.mailbox_id) throw new HttpError(400, "Choose the mailbox this follow up sends from first.");

  const { data: mailbox } = check(await db.from("outreach_mailboxes").select("*").eq("id", sequence.mailbox_id).single());
  if (!["active", "paused"].includes(mailbox.status)) {
    throw new HttpError(400, `${mailbox.email} needs reconnecting before it can send.`);
  }

  const { data: steps } = check(
    await db.from("outreach_steps").select("position, subject, body").eq("sequence_id", sequence.id).order("position"),
  );
  const position = Number(body.step_position ?? 1);
  const step = steps?.find((candidate) => candidate.position === position);
  if (!steps || !step) throw new HttpError(404, "Save the follow up first, so the test sends the saved version of this email.");

  let prospect = SAMPLE_PROSPECT;
  if (body.prospect_id) {
    const { data: found } = check(await db.from("outreach_prospects").select("*").eq("id", String(body.prospect_id)).maybeSingle());
    if (!found) throw new HttpError(404, "That prospect no longer exists.");
    prospect = found;
  }

  const sender = { name: mailbox.from_name, email: mailbox.email };
  const first = steps[0];
  const threadSubject =
    position > 1 && first ? composeEmail({ subjectTemplate: first.subject, bodyTemplate: "", prospect, sender }).subject : null;
  const links = sequence.unsubscribe_link ? await unsubscribeLinks(env, prospect.id) : null;
  const email = composeEmail({
    subjectTemplate: step.subject,
    bodyTemplate: step.body,
    threadSubject,
    inThread: true,
    prospect,
    sender,
    signature: mailbox.signature,
    unsubscribeUrl: links?.page ?? null,
    seed: `test:${prospect.id}:${position}`,
  });

  const token = await mailboxAccessToken(env, db, mailbox);
  const subject = `[Test] ${email.subject ?? "(no subject)"}`;
  const note = email.missing.length
    ? `\n\n---\nTest note: this prospect has nothing for ${email.missing.map((key) => `{{${key}}}`).join(", ")}, so the real email wouldn't send until that's fixed.`
    : "";
  const raw = buildMessage({ from: sender, to: { email: who.email }, subject, body: email.body + note });
  const sent = await sendRaw(env, token, raw, null);

  await db.from("outreach_messages").insert({
    mailbox_id: mailbox.id,
    sequence_id: sequence.id,
    step_position: position,
    direction: "outbound",
    kind: "test",
    from_email: mailbox.email,
    to_email: who.email,
    subject,
    body: email.body,
    gmail_message_id: sent.id,
    gmail_thread_id: sent.threadId,
  });
  return { ok: true, to: who.email, missing: email.missing };
}

// --- the page's route ----------------------------------------------------------------------

// No prototype: the action name comes from the request, and with a plain object "constructor" would find Object and hand back `env`.
const ACTIONS = Object.assign(Object.create(null), {
  connect_url: connectUrl,
  connect,
  disconnect,
  send_test: sendTest,
  run_worker: (env) => withBudget(env, () => runWorker(env, serviceClient(env))),
}, LETTER_ACTIONS, REQUEST_ACTIONS);

/** POST /api/outreach. Throws AuthError for the caller; everything else is answered here. */
export async function handleOutreachApi(request, env) {
  const who = await checkOutreachAccess(request, env);
  if (!who.canEdit) {
    return Response.json({ error: "Your role can't do this. Ask an admin for Edit on the Outreach tab." }, { status: 403 });
  }
  if (!who.personId) return Response.json({ error: "Your account isn't linked to a person yet." }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const action = ACTIONS[String(body.action)];
  if (!action) return Response.json({ error: `Unknown action “${body.action}”.` }, { status: 400 });
  try {
    return Response.json(await action(env, { ...who, origin: new URL(request.url).origin }, body));
  } catch (error) {
    if (error instanceof AuthError) throw error;
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof ConfigError) return Response.json({ error: error.message }, { status: 503 });
    if (error instanceof GoogleError) return Response.json({ error: `Google: ${error.message}` }, { status: 502 });
    console.error("Outreach:", error);
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}

// --- unsubscribe (public) --------------------------------------------------------------------

function mask(email) {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}${"•".repeat(Math.max(2, Math.min(local.length - 1, 6)))}@${domain}`;
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

function page(title, message, form = "", status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f6f4;color:#0f2e22;font:16px/1.5 system-ui,sans-serif}main{max-width:420px;margin:24px;padding:28px;border-radius:16px;background:#fff;box-shadow:0 12px 30px -16px rgba(15,46,34,.3)}h1{margin:0 0 8px;font-size:20px}p{margin:0 0 16px;color:#3d5247}button{height:42px;padding:0 20px;border:0;border-radius:999px;background:#1f6e4c;color:#fff;font:600 15px system-ui;cursor:pointer}</style></head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${form}</main></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

/**
 * GET shows a confirmation page (a mail scanner opening the link must not unsubscribe anybody); POST unsubscribes. Mail apps send the POST
 * themselves for one-click unsubscribe, so no session is needed: the signed token is the only credential.
 */
export async function handleUnsubscribe(request, env) {
  const url = new URL(request.url);
  const token = url.searchParams.get("t") ?? "";
  const wantsJson = (request.headers.get("Accept") ?? "").includes("application/json");
  const answer = (status, title, message, form) => (wantsJson ? Response.json({ ok: status < 400, message }, { status }) : page(title, message, form, status));
  try {
    const prospectId = await prospectFromUnsubscribeToken(env, token);
    if (!prospectId) return answer(404, "Link not valid", "This unsubscribe link isn't valid.");

    const db = serviceClient(env);
    const { data: prospect } = check(await db.from("outreach_prospects").select("id, email, status").eq("id", prospectId).maybeSingle());
    // The prospect was deleted (and may have been added again under a new id): nothing here can say who to stop, so do not claim it was done.
    if (!prospect) {
      return answer(410, "Link no longer valid", "This unsubscribe link is no longer valid. Reply to the email and ask us to stop, and we will.");
    }

    if (request.method === "GET") {
      if (prospect.status === "unsubscribed") return answer(200, "You're unsubscribed", "You won't hear from us again.");
      const form = `<form method="post" action="/api/outreach/unsubscribe?t=${encodeURIComponent(token)}"><button type="submit">Unsubscribe</button></form>`;
      return answer(200, "Unsubscribe", `Stop emails to ${mask(prospect.email)}?`, form);
    }

    check(
      await db
        .from("outreach_suppressions")
        .upsert({ value: prospect.email, reason: "unsubscribed", note: "Unsubscribe link" }, { onConflict: "value", ignoreDuplicates: true }),
    );
    // The list entry may already have existed for another reason; record the request anyway.
    check(await db.from("outreach_prospects").update({ status: "unsubscribed" }).eq("id", prospect.id).neq("status", "customer"));
    check(
      await db
        .from("outreach_enrollments")
        .update({ status: "unsubscribed", status_detail: "Unsubscribed with the link" })
        .eq("prospect_id", prospect.id)
        .in("status", ["active", "paused", "error"]),
    );
    return answer(200, "You're unsubscribed", `${mask(prospect.email)} won't hear from us again.`);
  } catch (error) {
    console.error("Outreach unsubscribe:", error);
    return answer(500, "Something went wrong", "That didn't work. Please try again in a moment.");
  }
}

// --- the schedule ----------------------------------------------------------------------------

/** One pass over every connected mailbox, on the minute. Never throws: a failed pass is written to outreach_worker_state by runWorker. */
export async function runOutreachCron(env) {
  try {
    // One count of outgoing requests for the whole minute (util.js withBudget): the mail pass and the request emails after it share it.
    await withBudget(env, async () => {
      const db = serviceClient(env);
      const summary = await runWorker(env, db);
      // After the mail pass, in the same minute: the fixed emails a sample request sends by itself. Only when this run still has room for them
      // (the mail pass counts every outgoing request; there is no extra schedule), and not when another run holds the lease.
      if (!summary?.skipped && shouldRunRequestEmails(requestsLeft())) await runRequestEmails(env, db);
    });
  } catch (error) {
    console.error("Outreach cron pass failed:", errorMessage(error));
  }
}
