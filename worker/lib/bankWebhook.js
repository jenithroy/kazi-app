/**
 * The bank feed: POST /api/bank-webhook.
 *
 * Takes the Nabil Bank transactions that the Google Apps Script (scripts/bank-feed/Code.gs) reads out of the bank's alert emails and
 * writes them to `bank_transactions`.
 *
 * It used to be a Worker of its own, deployed by hand. That one stayed on the old Firestore code after the app moved to Supabase,
 * answering "success" while the app saw nothing. Here it ships with the app on every push, and every success reply says
 * `store: "supabase"`, which the script insists on.
 */
import { insert, select } from "./supabaseRest.js";

/**
 * SHA-256 of the key the script sends. The key itself is only in the script's properties; its fingerprint is safe to publish because the
 * key is 32 random bytes. To change it: `openssl rand -hex 32` for the new key, put that in the script property WEBHOOK_SECRET_KEY, and
 * put `printf %s <key> | sha256sum` here.
 */
export const BANK_KEY_SHA256 = "3bb25983e0f30d1b775057cec3130ae823ad9bb309ef42cdb26b1f8f8566e47e";

// The bank writes its times in Nepal time.
const BANK_UTC_OFFSET = "+05:45";

const reply = (status, text) => new Response(text, { status });
const bad = (why) => reply(400, `Bad Request: ${why}`);

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * When the transaction happened: the bank's own minute, with the email's seconds so that two in one minute keep an order.
 * The email's arrival time alone would let a delayed alert pass for the newest balance.
 */
function transactionTime(dateText, emailTime) {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec(dateText);
  const bankTime = m ? new Date(`${m[1]}T${m[2]}:00${BANK_UTC_OFFSET}`) : null;
  if (!bankTime || Number.isNaN(bankTime.getTime())) return emailTime;
  return new Date(bankTime.getTime() + (emailTime.getTime() % 60000));
}

const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim();

/**
 * NPR per £1 right now, from the same open rates feed the app reads. Saved on the bank row so the notification's
 * £ amount keeps the rate of the day the money moved. Null when the feed can't be reached or the value is implausible
 * (the same band the app accepts); the database then falls back to the app's fixed rate.
 */
async function nprPerGbpNow() {
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/GBP", { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const rate = Number((await res.json())?.rates?.NPR);
    return rate >= 50 && rate <= 1000 ? rate : null;
  } catch {
    return null;
  }
}

const isNumber = (value) => value !== null && value !== "" && Number.isFinite(Number(value));

export async function handleBankWebhook(request, env, keySha256 = BANK_KEY_SHA256) {
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });

  const key = /^Bearer (.+)$/.exec(request.headers.get("authorization") || "")?.[1];
  if (!key || (await sha256Hex(key)) !== keySha256) {
    console.warn("Unauthorized bank webhook access attempt");
    return reply(401, "Unauthorized");
  }

  const payload = await request.json().catch(() => null);
  const { date, type, amount, balance, remarks, timestamp } = payload || {};
  if (!date || !type || amount === undefined || balance === undefined || !timestamp) return bad("Missing required fields");
  const emailTime = new Date(timestamp);
  if (Number.isNaN(emailTime.getTime())) return bad("Unreadable timestamp");
  if (!isNumber(amount) || !isNumber(balance)) return bad("Amount and balance must be numbers");

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) {
    console.error("Bank webhook: SUPABASE_URL or SUPABASE_SERVICE_KEY is not set.");
    return reply(500, "Internal Server Error: Missing server credentials");
  }

  // `date` is kept in txn_date_text as the bank wrote it (spaces tidied), and txn_at carries the machine-readable instant. `type` must be
  // exactly 'Credit' or 'Debit'; the bank's casing varies, so it is normalised rather than let a lowercase "credit" be refused.
  const dateText = String(date).replace(/\s+/g, " ").trim();
  const row = {
    txn_date_text: dateText,
    txn_at: transactionTime(dateText, emailTime).toISOString(),
    type: /^cr/i.test(String(type)) ? "Credit" : "Debit",
    amount: Number(amount),
    balance: Number(balance),
    remarks: String(remarks || ""),
    description: String(remarks || ""),
  };

  try {
    // Already saved? Only when this is the same alert again: the same minute, type, amount, balance and remarks, AND the same email
    // time. The balance proves nothing by itself: for payments made close together the bank can quote one balance in several alerts
    // (6 July 2026: two real debits of 25,000 in one minute, both saying 635.01, told apart only by their reference numbers).
    // Rows saved by the first script carry the email's time as txn_at, later ones the bank's minute with the email's seconds.
    const alike = await select(env, "bank_transactions", {
      select: "txn_at,remarks",
      txn_date_text: `eq.${row.txn_date_text}`,
      type: `eq.${row.type}`,
      amount: `eq.${row.amount}`,
      balance: `eq.${row.balance}`,
    });
    const times = [Date.parse(row.txn_at), emailTime.getTime()];
    if (alike.some((r) => times.includes(Date.parse(r.txn_at)) && tidy(r.remarks) === tidy(row.remarks))) return Response.json({ success: true, store: "supabase", duplicate: true });
    row.fx_npr_per_gbp = await nprPerGbpNow();
    await insert(env, "bank_transactions", [row]);
  } catch (err) {
    console.error("Bank webhook:", err.message);
    return reply(500, "Internal Server Error: Database call failed");
  }
  return Response.json({ success: true, store: "supabase", duplicate: false });
}
