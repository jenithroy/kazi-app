/**
 * Letters in Marketing > Outreach, server side: the page's actions, the public QR-code address, and the automatic run.
 *
 *   POST /api/outreach { action, ... }, through LETTER_ACTIONS (spread into the outreach ACTIONS table, so the same access check applies):
 *       letter_research  { id }                                  read the prospect's website, keep what can be quoted word for word
 *       letter_write     { id, only? }                           write the email draft (and the printed letter, if the settings want one);
 *                                                                only: "email" or "letter" writes just that one
 *       letter_edit      { id, body?, email_subject?, email_body? }   save a person's edit and check it against the house rules
 *       letters_run      {}                                      "Run now": research and write the oldest waiting letter
 *     Each answers { ok: true, letter } (letters_run: { ok: true, summary }).
 *   GET|HEAD /l/<code>   public. The QR code on a posted letter: counts the scan (GET only), then forwards to the letter's landing page.
 *   scheduled            runLettersCron(): the autopilot's bookkeeping, then the same pass as "Run now" when the autopilot (or auto_write) is on.
 *
 * Secrets and settings: OPENROUTER_API_KEY (Worker secret, required to research or write); OUTREACH_PUBLIC_URL (optional, sent to OpenRouter
 * as the referer); OUTREACH_SUBREQUEST_LIMIT (as for the rest of outreach: 45 on the free plan). The models, the sender and the rest are
 * the outreach_letter_settings row (migration 0086), which the page edits.
 *
 * Every action and the scheduled run counts its outgoing requests in a count of its own (withBudget), so one that is running can't
 * use up or reset another's; the public scan makes its one database call outside any count.
 */
import { errorMessage, HttpError, serviceClient, withBudget } from "../util.js";
import { editOne, researchOne, runLettersPass, UI_DEADLINE_MS, writeOne } from "./service.js";

/**
 * The cron string in wrangler.jsonc's triggers.crons that runs the automatic letters pass, if it has a slot of its own (worker/index.js tells
 * the schedules apart by this). A slot of its own gives the pass its own 50 outgoing requests and its own CPU allowance on the free plan.
 */
export const LETTERS_CRON = "*/3 * * * *";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function letterId(body) {
  const id = body?.id;
  if (typeof id !== "string" || !UUID.test(id)) throw new HttpError(400, "Send the letter's id.");
  return id;
}

async function letterResearch(env, who, body) {
  const id = letterId(body);
  return withBudget(env, async () => ({ ok: true, letter: await researchOne(env, serviceClient(env), id, { deadline: Date.now() + UI_DEADLINE_MS }) }));
}

async function letterWrite(env, who, body) {
  const id = letterId(body);
  const only = ["email", "letter"].includes(body.only) ? body.only : null;
  return withBudget(env, async () => ({ ok: true, letter: await writeOne(env, serviceClient(env), id, { deadline: Date.now() + UI_DEADLINE_MS, only }) }));
}

async function letterEdit(env, who, body) {
  const id = letterId(body);
  const edit = { body: body.body, email_subject: body.email_subject, email_body: body.email_body };
  return withBudget(env, async () => ({ ok: true, letter: await editOne(serviceClient(env), id, edit) }));
}

async function lettersRun(env) {
  return withBudget(env, async () => ({ ok: true, summary: await runLettersPass(env, { manual: true, keepBudget: true, deadline: Date.now() + UI_DEADLINE_MS }) }));
}

// No prototype: the action name comes from the request, and with a plain object "constructor" would find Object and hand back `env`.
export const LETTER_ACTIONS = Object.assign(Object.create(null), {
  letter_research: letterResearch,
  letter_write: letterWrite,
  letter_edit: letterEdit,
  letters_run: lettersRun,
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
 * The automatic pass. First outreach_autopilot_tick (migration 0091), one database call: when the autopilot is on it starts drafts for new
 * prospects, approves by rule and puts approved drafts in the follow up. Then one draft is researched and written. Does nothing when the
 * autopilot and auto_write are both off. Never throws: a failed pass is recorded by the pass itself in outreach_letter_state.
 * It runs in a cron slot of its own, so it opens its own count of outgoing requests.
 */
export async function runLettersCron(env) {
  try {
    return await withBudget(env, async () => {
      const { data, error } = await serviceClient(env).rpc("outreach_autopilot_tick");
      if (error) console.error("Autopilot tick failed:", errorMessage(error));
      return runLettersPass(env, { manual: false, autopilot: data?.enabled === true, keepBudget: true });
    });
  } catch (error) {
    console.error("Letters cron pass failed:", errorMessage(error));
    return undefined;
  }
}
