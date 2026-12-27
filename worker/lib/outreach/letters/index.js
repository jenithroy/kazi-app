/**
 * Letters in Marketing > Outreach, server side: the page's actions, the public QR-code address, and the schedule.
 *
 *   POST /api/outreach { action, ... }, through LETTER_ACTIONS (spread into the outreach ACTIONS table, so the same access check applies):
 *       local_next       { id?, only? }                          the next question for the model on the person's computer (local.js)
 *       local_save       { id, kind, version, try, text, ... }   its answer: checked here and saved (local.js)
 *       letter_edit      { id, body?, email_subject?, email_body? }   save a person's edit and check it against the house rules
 *   GET|HEAD /l/<code>   public. The QR code on a posted letter: counts the scan (GET only), then forwards to the letter's landing page.
 *   scheduled            runLettersCron(): the autopilot's bookkeeping. No AI is called here or anywhere on the server.
 *
 * Settings: OUTREACH_SUBREQUEST_LIMIT (as for the rest of outreach: 45 on the free plan). The sender and the rest are the
 * outreach_letter_settings row (migration 0086), which the page edits.
 *
 * Every action and the scheduled run counts its outgoing requests in a count of its own (withBudget), so one that is running can't
 * use up or reset another's; the public scan makes its one database call outside any count.
 */
import { check, errorMessage, HttpError, serviceClient, withBudget } from "../util.js";
import { localNext, localSave } from "./local.js";
import { editOne } from "./service.js";

/**
 * The cron string in wrangler.jsonc's triggers.crons that runs the autopilot's bookkeeping, in a slot of its own (worker/index.js tells
 * the schedules apart by this).
 */
export const LETTERS_CRON = "*/3 * * * *";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function letterId(body) {
  const id = body?.id;
  if (typeof id !== "string" || !UUID.test(id)) throw new HttpError(400, "Send the letter's id.");
  return id;
}

async function letterEdit(env, who, body) {
  const id = letterId(body);
  const edit = { body: body.body, email_subject: body.email_subject, email_body: body.email_body };
  return withBudget(env, async () => ({ ok: true, letter: await editOne(serviceClient(env), id, edit) }));
}

// No prototype: the action name comes from the request, and with a plain object "constructor" would find Object and hand back `env`.
export const LETTER_ACTIONS = Object.assign(Object.create(null), {
  local_next: (env, who, body) => withBudget(env, () => localNext(env, body)),
  local_save: (env, who, body) => withBudget(env, () => localSave(env, body)),
  letter_edit: letterEdit,
});

// --- the QR code (public) --------------------------------------------------------------------

const DEFAULT_LANDING = "https://kazimanufacturing.com";
const SCAN_CODE = /^[a-z0-9]{8}$/;
const PRIVATE_HEADERS = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };

function notFound() {
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Not found</title></head>' +
    '<body style="font:16px/1.5 system-ui,sans-serif;margin:3rem 1.5rem"><p>This link isn\'t valid.</p></body></html>';
  return new Response(html, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", ...PRIVATE_HEADERS } });
}

const redirectTo = (location) => new Response(null, { status: 302, headers: { Location: location, ...PRIVATE_HEADERS } });

/**
 * A value the database gave back, only if it is an https address; anything else is not followed. It is used as it is, unless it holds a
 * space or a control character (a header can't carry those), in which case the parsed, escaped form is used.
 */
function httpsTarget(value) {
  if (typeof value !== "string" || !value.startsWith("https://")) return null;
  try {
    const parsed = new URL(value);
    return /[\u0000-\u0020\u007f]/.test(value) ? parsed.href : value;
  } catch {
    return null;
  }
}

/**
 * GET /l/<code>: counts the scan (outreach_letter_scan) and answers 302 to the letter's landing page. An unknown code, a letter that isn't
 * approved yet, or a database that can't be reached all land on the landing site's front page: a printed QR code must never show an error page.
 * Only a malformed code gets the 404. The code may be in either case. HEAD (link previews, scanners that only look) gets the same 302 to the
 * front page without counting and without touching the database. Never throws.
 */
export async function handleLetterScan(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD", ...PRIVATE_HEADERS } });
  }
  let code = "";
  try {
    code = new URL(request.url).pathname.replace(/^\/l\//, "").replace(/\/$/, "").toLowerCase();
  } catch {
    return notFound();
  }
  if (!SCAN_CODE.test(code)) return notFound();
  if (request.method === "HEAD") return redirectTo(DEFAULT_LANDING);

  let target = DEFAULT_LANDING;
  try {
    // Not counted: a visitor's request belongs to no run, and must not use up the allowance of one that is researching a letter.
    const { data, error } = await serviceClient(env, { counted: false }).rpc("outreach_letter_scan", { p_code: code });
    if (error) throw new Error(errorMessage(error));
    target = httpsTarget(data) ?? DEFAULT_LANDING;
  } catch (error) {
    console.error("Letter scan:", errorMessage(error));
  }
  return redirectTo(target);
}

// --- the schedule ----------------------------------------------------------------------------

/**
 * The schedule: outreach_autopilot_tick (migration 0091), which when the autopilot is on starts drafts for new prospects and puts approved
 * ones in the follow up. The drafts themselves are written from the page, by the model on the person's computer. Never throws.
 */
export async function runLettersCron(env) {
  try {
    return await withBudget(env, async () => {
      const db = serviceClient(env);
      // A small model writes the drafts and nothing checks what an email claims, so a person approves every one: approval by rule is
      // switched off here, before the tick that would do it. If that can't be saved, the tick doesn't run.
      check(await db.from("outreach_autopilot").update({ review_all: true }).eq("id", true).eq("review_all", false));
      return check(await db.rpc("outreach_autopilot_tick")).data;
    });
  } catch (error) {
    console.error("Letters cron pass failed:", errorMessage(error));
    return undefined;
  }
}
