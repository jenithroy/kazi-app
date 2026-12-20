/**
 * Piece work: the rules and the sums, with nothing here that draws or talks to the database (lib/pieceWorkWrites.js does that),
 * so they can be reasoned about on their own.
 *
 * Words used throughout:
 *   worker   somebody paid per piece, not a month. A row of `workers`, not of `people`: they do not sign in. Listed on the Employees
 *            page under the team.
 *   step     Cutting, Stitching or Finishing & Pressing: the only three stages of an order that have piece work.
 *   work     one worker's share of one step of one order: the price per piece for that order and the pieces done so far
 *            (a row of `order_piece_work`). Two workers can share a step; their pieces add up against the order's quantity.
 *   log      what the database wrote about those rows (`order_piece_log`): who handed the work over, who changed the pieces or the price.
 *
 * Money here is always NPR: a worker is paid in rupees whatever currency the page is showing.
 */
import { stageShort } from "./production";

/** The stages that have piece work. These exact words are in the database's own checks (migration 0085). */
export const PIECE_STAGES = ["Cutting", "Stitching", "Finishing & Pressing"];
export const isPieceStage = (stage) => PIECE_STAGES.includes(stage);

/** The step in a sentence: "Finishing & Pressing" is "finishing" there, as the workers say it. */
const WORD = { "Cutting": "cutting", "Stitching": "stitching", "Finishing & Pressing": "finishing" };
export const stepWord = (stage) => WORD[stage] || String(stage || "").toLowerCase();

/* ── Numbers ───────────────────────────────────────────────────── */

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** "NPR 8.50", "NPR 765", "NPR 1,24,000": whole rupees show without paisa, anything else with two decimals. */
export function nprText(n) {
  const v = round2(n);
  return `NPR ${v.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** What one worker has earned on one piece of work so far: pieces done × the price of a piece. */
export const payOf = (work) => round2((Number(work?.piecesDone) || 0) * (Number(work?.ratePerPiece) || 0));

/** What a list of work comes to. */
export const totalPay = (rows) => round2((rows || []).reduce((sum, w) => sum + payOf(w), 0));

/** A whole number from 0 typed in a box (a comma for thousands is fine), or null when it is not one. */
export function parsePieces(text) {
  const s = String(text ?? "").trim().replace(/,/g, "");
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n <= 10000000 ? n : null;
}

/** A price per piece typed in a box: more than 0, at most two decimals, and nothing absurd. Null when it is not one. */
export function parseRate(text) {
  const s = String(text ?? "").trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n < 100000 ? n : null;
}

/* ── One step of one order ─────────────────────────────────────── */

/** The work on one step, in the order it was handed over. */
export const workOn = (rows, stage) =>
  (rows || []).filter((w) => w.stage === stage).sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));

/**
 * How one step stands: the pieces done by everybody on it out of the order's quantity, what it has cost so far, and who is on it.
 * `total` is 0 for an order with no quantity set (the database does not count pieces against it either, then).
 */
export function stepSummary(rows, stage, quantity) {
  const list = workOn(rows, stage);
  const total = Math.max(0, Math.floor(Number(quantity) || 0));
  const done = list.reduce((sum, w) => sum + (Number(w.piecesDone) || 0), 0);
  return {
    list,
    workers: list.length,
    done,
    total,
    left: Math.max(0, total - done),
    pct: total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0,
    complete: total > 0 && done >= total,
    pay: totalPay(list),
  };
}

/**
 * Whether moving an order into `stage` has to be stopped to ask who gets the work: it is a step with piece work and nobody
 * has it yet. Work already on record for the step (an order stepped back and moved on again) is enough, it is not asked twice.
 */
export const needsHandover = (rows, stage) => isPieceStage(stage) && !(rows || []).some((w) => w.stage === stage);

/**
 * The pieces a step can still take for one worker: the order's quantity less what the other workers on that step have done.
 * `limited` is false for an order with no quantity set, which no number is checked against.
 */
export function roomLeft(rows, stage, quantity, exceptId = "") {
  const total = Math.max(0, Math.floor(Number(quantity) || 0));
  const others = (rows || [])
    .filter((w) => w.stage === stage && String(w.id) !== String(exceptId))
    .reduce((sum, w) => sum + (Number(w.piecesDone) || 0), 0);
  return { total, others, room: Math.max(0, total - others), limited: total > 0 };
}

/** The price to offer for the next worker on a step: what the last one on it is paid (the price is set for the order, not the worker). */
export function suggestedRate(rows, stage) {
  const list = workOn(rows, stage);
  const last = list[list.length - 1];
  return last && Number(last.ratePerPiece) > 0 ? String(Number(last.ratePerPiece)) : "";
}

/**
 * Checks what was typed in the hand-over / update card. Resolves to { ok: true, value } with the numbers to write, or
 * { ok: false, field, message } for the first thing that is wrong. `exceptId` is the work being edited (its own pieces do not count against it).
 */
export function checkWork({ workerId, rate, pieces, rows, stage, quantity, exceptId = "", needWorker = true }) {
  const bad = (field, message) => ({ ok: false, field, message });
  if (needWorker && !workerId) return bad("worker", "Choose the worker who is getting this work.");
  const price = parseRate(rate);
  if (price == null) return bad("rate", "Enter the price per piece for this order: a number more than 0, like 8.50.");
  const done = parsePieces(pieces);
  if (done == null) return bad("pieces", "Enter how many pieces are done so far, as a whole number (0 if none yet).");
  const { total, others, room, limited } = roomLeft(rows, stage, quantity, exceptId);
  if (limited && done > room) {
    return bad("pieces", others > 0
      ? `The order has ${total.toLocaleString()} pieces and ${others.toLocaleString()} are already counted for the others on ${stepWord(stage)}, so ${room.toLocaleString()} at most.`
      : `The order has only ${total.toLocaleString()} pieces.`);
  }
  return { ok: true, value: { workerId, ratePerPiece: price, piecesDone: done } };
}

/* ── Workers ───────────────────────────────────────────────────── */

export const isActiveWorker = (w) => w?.status !== "Inactive";
const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" });

/** "Cutting, Stitching" or "Any step": what a worker usually does, in a few words. */
export function usualWork(worker) {
  const list = (worker?.stages || []).filter(isPieceStage);
  return list.length ? list.map(stageShort).join(", ") : "Any step";
}

/**
 * The workers to offer for a step, as dropdown options: active ones (and `keepId`, so a worker who has since been made inactive still
 * reads in a card that holds them), not those already on this step, and the ones who usually do this step first, then those who do any
 * step, then the rest. Each says what they usually do.
 */
export function workerOptions(workers, stage, takenIds = [], keepId = "") {
  const taken = new Set((takenIds || []).map(String));
  const rank = (w) => {
    const list = (w.stages || []).filter(isPieceStage);
    return list.includes(stage) ? 0 : list.length === 0 ? 1 : 2;
  };
  return (workers || [])
    .filter((w) => (isActiveWorker(w) || String(w.id) === String(keepId)) && !taken.has(String(w.id)))
    .sort((a, b) => rank(a) - rank(b) || byName(a, b))
    .map((w) => ({ value: String(w.id), label: w.name, hint: isActiveWorker(w) ? usualWork(w) : "Inactive" }));
}

/** The worker card's form: what is typed, as the card opens. `row` is null for a new worker. */
export function workerForm(row) {
  return {
    name: row?.name || "",
    phone: row?.phone || "",
    stages: (row?.stages || []).filter(isPieceStage),
    notes: row?.notes || "",
    status: row?.status === "Inactive" ? "Inactive" : "Active",
  };
}

const clean = (v) => String(v ?? "").trim();

/** What is wrong with the card's form, in words, or "". */
export function workerProblem(form) {
  if (!clean(form.name)) return "Enter the worker's name.";
  if (clean(form.name).length > 120) return "The name is too long (120 letters at most).";
  if (clean(form.phone).length > 40) return "The phone number is too long.";
  if (clean(form.notes).length > 1000) return "The notes are too long (1,000 letters at most).";
  return "";
}

/** The database's own columns for a form (the order of the steps is kept the way the order card lists them). */
export function workerPayload(form) {
  return {
    name: clean(form.name),
    phone: clean(form.phone) || null,
    stages: PIECE_STAGES.filter((s) => (form.stages || []).includes(s)),
    notes: clean(form.notes) || null,
    status: form.status === "Inactive" ? "Inactive" : "Active",
  };
}

/** Whether somebody already has this name (any capitals, stray spaces), so the card can say so before the database does. */
export function nameTaken(workers, name, exceptId = "") {
  const key = clean(name).replace(/\s+/g, " ").toLowerCase();
  return Boolean(key) && (workers || []).some((w) => String(w.id) !== String(exceptId) && clean(w.name).replace(/\s+/g, " ").toLowerCase() === key);
}

/* ── The log ───────────────────────────────────────────────────── */

const WHEN = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kathmandu" });
/** "14 Oct, 3:42 pm" in the office's time; "" for something that is not a time. */
export function whenText(at) {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : WHEN.format(d).replace(/\b(am|pm)\b/gi, (m) => m.toLowerCase());
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kathmandu" });
/** "14 Oct 2026" in the office's time; "" for something that is not a time. */
export function dayText(at) {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : DAY.format(d);
}

/**
 * One line of the log in words: what changed and for whom. `tone` is "good" for work handed over or pieces added, "warn" for a change of
 * price, "bad" for a worker taken off or pieces taken back.
 */
export function logLine(entry) {
  const who = entry.workerName || "A worker";
  const step = stageShort(entry.stage);
  const before = Number(entry.piecesBefore);
  const after = Number(entry.piecesAfter);
  if (entry.kind === "assigned") {
    const pieces = Number(entry.piecesAfter) > 0 ? `, ${Number(entry.piecesAfter).toLocaleString()} pieces already done` : "";
    return { tone: "good", text: `${step} handed to ${who} at ${nprText(entry.rateAfter)} a piece${pieces}` };
  }
  if (entry.kind === "pieces") {
    const delta = after - before;
    return {
      tone: delta >= 0 ? "good" : "bad",
      text: `${who}: pieces done ${before.toLocaleString()} → ${after.toLocaleString()} (${delta >= 0 ? "+" : "−"}${Math.abs(delta).toLocaleString()})`,
    };
  }
  if (entry.kind === "rate") return { tone: "warn", text: `${who}: price ${nprText(entry.rateBefore)} → ${nprText(entry.rateAfter)} a piece` };
  if (entry.kind === "removed") {
    const had = Number(entry.piecesBefore) > 0 ? `, had ${Number(entry.piecesBefore).toLocaleString()} pieces done` : "";
    return { tone: "bad", text: `${who} taken off ${step}${had}` };
  }
  return { tone: "", text: `${who}: ${entry.kind || "changed"}` };
}
