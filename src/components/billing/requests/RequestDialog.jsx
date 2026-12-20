/**
 * One quote or sample request, in a pop-up: what they asked for, what they wrote, what to do next and what has happened so far.
 *
 * It is the same pop-up from the Requests list and from a link that names the request (Billing's address with `?request=<id>`, which the phone
 * app and the notification open). Everything is decided here, by a person: each button is one step with its own small card (RequestSteps.jsx),
 * and nothing is emailed except by a button that says so.
 *
 *   quote    new → Prepare quote (the new-quotation card, started from what the request knows) → the quotation is linked →
 *            Send the quote by email (the real email, with the quotation PDF) → sent. "Link an existing quotation" and "I sent it myself" too.
 *   sample   new → Accept (the email that asks where to post it is shown first) or Decline → waiting for their address →
 *            address received → Mark as posted. "Enter the address myself" whenever the address came another way.
 *
 * `canEdit` is Billing edit (every button); `canSend` is Billing edit and Outreach edit (the email itself: the Worker checks both again).
 */
import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import EditCard, { KV, Tag } from "../../EditCard";
import Modal from "../../Modal";
import {
  KIND_LABEL, addressLines, assignRequest, getRequest, getRequestEvents, isOpen, prospectPath, requestName, specLines, statusLabel, statusTone,
  unlockQuoteSend, when, ago,
} from "../../../lib/outreach/requests";
import { fmtCurrency } from "../../../utils/billing.jsx";
import { AcceptStep, AddressStep, DeclineStep, DismissStep, LinkStep, MarkSentStep, PostedStep, SendStep } from "./RequestSteps";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCK_MINUTES = 2;

// What the timeline says when an event has no sentence of its own (the database writes one for nearly all of them).
const EVENT_LABEL = {
  created: "Request raised", details_added: "More detail came in", needs_attention: "Needs a look", address_received: "They sent an address", reply_received: "They replied",
  address_entered: "Address typed in", accepted: "Accepted", declined: "Declined", posted: "Posted", dismissed: "Dismissed", assigned: "Taken", preparing: "Started on the quotation",
  quotation_linked: "Quotation linked", quotation_unlinked: "Quotation unlinked", quote_sent: "Quotation emailed", marked_sent: "Marked as sent", send_released: "Send released",
  email_failed: "An email could not be sent", email_unknown: "An email may not have gone out", email_unconfirmed: "An email was not confirmed",
  address_email_sent: "Asked where to post it", address_reask_sent: "Asked for the address again", decline_email_sent: "Told them no", dispatch_email_sent: "Told them it is on its way",
};
const EVENT_TONE = {
  needs_attention: "bad", email_failed: "bad", email_unknown: "bad", email_unconfirmed: "bad",
  quote_sent: "good", posted: "good", address_email_sent: "good", address_reask_sent: "good", decline_email_sent: "good", dispatch_email_sent: "good", accepted: "good",
};

// Events whose own sentence is only a value (a number, a reason): said with what happened in front of it
const PREFIXED = new Set(["quotation_linked", "dismissed", "details_added"]);
const EMAILS = new Set(["address_email_sent", "address_reask_sent", "decline_email_sent", "dispatch_email_sent"]);       // their detail is "Emailed <address>"
function eventText(e) {
  const label = EVENT_LABEL[e.event] || e.event;
  const detail = (e.detail || "").trim();
  if (!detail || detail.toLowerCase() === label.toLowerCase()) return label;
  if (EMAILS.has(e.event)) return `${label} (${detail.replace(/^Emailed /, "emailed to ")})`;
  return PREFIXED.has(e.event) ? `${label}: ${detail}` : detail;
}

/** Re-renders every so often while `on` (a lock's two minutes run out without anything else changing on screen). */
function useTick(on, ms = 15_000) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [on, ms]);
}

function useEvents(request) {
  const [state, setState] = useState({ status: "loading", rows: [] });
  useEffect(() => {
    let on = true;
    getRequestEvents(request.id).then(
      (rows) => on && setState({ status: "ready", rows }),
      (error) => on && setState((was) => ({ status: "error", rows: was.rows, message: error.message })),
    );
    return () => { on = false; };
  }, [request.id, request.updated_at, request.status, request.sending_at, request.quotation_id, request.pending_email]);
  return state;
}

function Timeline({ events }) {
  if (events.status === "loading" && events.rows.length === 0) return <p className="ec-note">Loading what has happened…</p>;
  if (events.status === "error" && events.rows.length === 0) return <p className="ec-note">The timeline could not be loaded.</p>;
  if (events.rows.length === 0) return <p className="ec-hist-empty">Nothing has happened yet.</p>;
  return (
    <ol className="rq-time">
      {events.rows.map((e) => (
        <li key={e.id} className={EVENT_TONE[e.event] ? `is-${EVENT_TONE[e.event]}` : undefined}>
          <span className="rq-time-t">{eventText(e)}</span>
          <small>{[e.actor_name || "Automatic", when(e.created_at)].filter(Boolean).join(" · ")}</small>
        </li>
      ))}
    </ol>
  );
}

const webUrl = (text) => {
  try {
    const url = new URL(/^[a-z]+:/i.test(text) ? text : `https://${text}`);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch { return null; }
};

function Contact({ request }) {
  const site = request.website ? webUrl(request.website) : null;
  const place = [request.contact_city, request.contact_country].filter(Boolean).join(", ");
  const rows = [
    request.contact_name && ["Name", request.contact_name],
    ["Email", request.contact_email],
    request.contact_phone && ["Phone", request.contact_phone],
    request.website && ["Website", site ? <a href={site} target="_blank" rel="noopener noreferrer">{request.website}</a> : request.website],
    place && ["Place", place],
  ].filter(Boolean);
  return <KV rows={rows} />;
}

/** The quotation a quote request is linked to, in one line. */
function QuotationRow({ request, quotation, ready, onOpen }) {
  if (!request.quotation_id) return null;
  if (!quotation) {
    return <p className="rq-q is-gone">{ready ? `${request.quotation_number || "The linked quotation"} can't be found. It may have been deleted. Link another one.` : "Loading the quotation…"}</p>;
  }
  return (
    <div className="rq-q">
      <b>{quotation.quotationNumber || "No number"}</b>
      <span>{quotation.clientName || "No client"}</span>
      <em>{fmtCurrency(Number(quotation.totalNPR) || 0, quotation.currency)}</em>
      <Tag>{quotation.status}</Tag>
      {onOpen && <button type="button" className="rq-link" onClick={onOpen}>Open</button>}
    </div>
  );
}

/** The "what next" part: what state this is in, in a sentence, and the buttons for it. Returns { tone, title, text, extra, buttons }. */
function nextStep(request, c) {
  const who = request.assigned_name || "Someone";
  if (request.status === "dismissed") {
    return { tone: "quiet", title: "Dismissed", text: `${request.dismissed_by_name || "Someone"} dismissed this ${ago(request.dismissed_at)}${request.dismiss_reason ? `: “${request.dismiss_reason}”` : "."}`, buttons: [] };
  }
  if (request.kind === "quote") {
    const link = { label: request.quotation_id ? "Link a different quotation" : "Link an existing quotation", onClick: () => c.setStep("link") };
    // The new quotation is numbered, and checked for renumbering other documents, against the quotations Billing has read: until it has, the number could be wrong
    const prepare = {
      label: "Prepare quote", primary: true, onClick: c.prepare, busy: c.busy === "prepare",
      disabled: !c.billingReady, title: c.billingReady ? undefined : "Billing is still loading its quotations. Wait a moment.",
    };
    const open = { label: "Open the quotation", onClick: c.openQuotation, disabled: !c.quotation };
    if (request.status === "sent") {
      return { tone: "good", title: "Quotation sent", text: `${request.quotation_number || "The quotation"} was emailed to ${request.contact_email} by ${request.sent_by_name || "someone"} ${ago(request.sent_at)}.`, buttons: request.quotation_id ? [open] : [] };
    }
    if (request.sending_at) {
      const stale = c.sendingMinutes >= LOCK_MINUTES;
      return {
        tone: "warn", title: "Sending…",
        text: stale
          ? `The email was started ${ago(request.sending_at)} and never finished, so it may or may not have gone out. Look in the mailbox's Sent folder first. If it is not there, release this and send it again.`
          : "The email is being sent. This clears in a moment. If it does not, it can be released after two minutes.",
        buttons: stale ? [{ label: "Release it", onClick: c.unlock, busy: c.busy === "unlock" }, { label: "It did go out: mark it as sent", onClick: () => c.setStep("markSent"), quiet: true }] : [],
      };
    }
    if (request.status === "new") {
      return { tone: "warn", title: "Make the quotation", text: "They want prices. Prepare the quotation in Billing (it starts with their details). Once it is saved it is linked here, and you can email it from this screen.", buttons: [prepare, link] };
    }
    if (!request.quotation_id) {
      return { tone: "info", title: "Quotation in progress", text: `${who} is on it. Make the quotation, or link one you already made.`, buttons: [prepare, link] };
    }
    const cancelled = c.quotation && ["Cancelled", "Rejected"].includes(c.quotation.status);
    const send = {
      label: "Send the quote by email", primary: true, send: true, onClick: () => c.setStep("send"),
      disabled: !c.canSend || !c.quotation || cancelled,
      title: !c.canSend ? "Sending needs Edit on the Outreach tab as well as on Billing" : !c.quotation ? "The quotation has not loaded" : cancelled ? `This quotation is ${c.quotation.status.toLowerCase()}` : undefined,
    };
    return {
      tone: "info", title: "Ready to send",
      text: `The quotation is linked. Check it, then email it to ${request.contact_email}. It goes from the mailbox their reply came in on, in the same conversation, with the PDF attached.`,
      extra: <QuotationRow request={request} quotation={c.quotation} ready={c.billingReady} />,
      error: request.send_error ? `The last try did not work: ${request.send_error}` : "",
      buttons: [send, open, link, { label: "I sent it myself", onClick: () => c.setStep("markSent"), quiet: true }],
      hint: c.canEdit && !c.canSend ? "Sending the email needs Edit on the Outreach tab as well as on Billing." : "",
    };
  }
  // a sample
  const address = { label: "Enter the address myself", onClick: () => c.setStep("address") };
  switch (request.status) {
    case "new":
      return {
        tone: "warn", title: "Decide on the sample",
        text: request.delivery ? "They asked for a physical sample, and their reply already has an address. Accept to post it, or decline." : "They asked for a physical sample. If you accept, we email them to ask where to post it (you see the email first). If you decline, you choose whether to tell them.",
        buttons: [{ label: "Accept", primary: true, onClick: () => c.setStep("accept") }, { label: "Decline", onClick: () => c.setStep("decline") }, ...(request.delivery ? [] : [{ ...address, label: "I already have their address", quiet: true }])],
      };
    case "accepted":
      return {
        tone: "info", title: "Accepted",
        text: request.email_error ? "The email asking where to post it has not gone out yet. It will be tried again." : "The email asking where to post it goes out within a minute. When they answer, you are told.",
        error: request.email_error ? `Last try: ${request.email_error}` : "", buttons: [address],
      };
    case "awaiting_address":
      return {
        tone: "info", title: "Waiting for their address",
        text: `We have asked ${request.address_requests_sent || 1} ${request.address_requests_sent > 1 ? "times" : "time"}${request.last_address_request_at ? `, the last ${ago(request.last_address_request_at)}` : ""}. When they reply with an address it appears here and you are told.`,
        buttons: [address],
      };
    case "address_received":
      return { tone: "warn", title: "Post the sample", text: "The address is below. Post the sample, then mark it as posted. You can also tell them it is on its way.", buttons: [{ label: "Mark as posted", primary: true, onClick: () => c.setStep("posted") }, { label: "Correct the address", onClick: () => c.setStep("address") }] };
    case "posted":
      return { tone: "good", title: "Posted", text: `${request.posted_by_name || "Someone"} marked it as posted ${ago(request.posted_at)}.${request.tracking_note ? ` Tracking note: ${request.tracking_note}` : ""}`, buttons: [] };
    case "declined":
      return { tone: "quiet", title: "Declined", text: `${request.decided_by_name || "Someone"} declined it ${ago(request.decided_at)}.${request.decision_note ? ` Note: ${request.decision_note}` : ""}`, buttons: [] };
    case "needs_attention":
      return { tone: "bad", title: "Needs a look", text: request.attention_reason || "Something here needs a person to look at it.", buttons: [address] };
    default:
      return { tone: "quiet", title: statusLabel(request.kind, request.status), text: "", buttons: [] };
  }
}

function RequestCard({ request, requests, billing, canEdit, canSend, canSeeOutreach, onPrepareQuote, onOpenQuotation, onClose }) {
  const uid = useId();
  const [step, setStep] = useState(null);
  const [busy, setBusy] = useState("");
  const [flash, setFlash] = useState(null);                      // { text, tone }: what the last step did, said here because a page banner would sit behind this card
  const events = useEvents(request);
  const sample = request.kind === "sample";
  const quotation = request.quotation_id ? billing.quotations.find((q) => q.id === request.quotation_id) ?? null : null;
  useTick(Boolean(request.sending_at));
  const sendingMinutes = request.sending_at ? (Date.now() - Date.parse(request.sending_at)) / 60_000 : 0;

  // What the database now says about this request, for after something that changed it from the Worker's side (the email went, or did not)
  const refreshOne = async () => {
    try { const row = await getRequest(request.id); if (row) requests.patch(row); } catch { /* the next list read will catch up */ }
  };
  const done = (row, text, tone = "good") => {
    if (row) requests.patch(row); else refreshOne();
    setStep(null);
    setFlash(text ? { text, tone } : null);
  };
  const run = async (name, work) => {
    setBusy(name);
    setFlash(null);
    try { await work(); } catch (error) { setFlash({ text: error.message, tone: "bad" }); } finally { setBusy(""); }
  };
  const prepare = () => run("prepare", async () => {
    const row = await assignRequest(request.id);
    requests.patch(row);
    onPrepareQuote(row);
  });
  const unlock = () => run("unlock", async () => {
    const row = await unlockQuoteSend(request.id);
    done(row, "Released. Check the mailbox's Sent folder before you send it again, so they do not get it twice.", "warn");
  });

  const next = nextStep(request, {
    canEdit, canSend, quotation, billingReady: billing.ready, busy, sendingMinutes, setStep, prepare, unlock,
    openQuotation: () => onOpenQuotation(request.quotation_id),
  });
  const reply = (request.reply_excerpt || "").trim();
  const specs = specLines(request.specs);
  const address = addressLines(request.delivery, request.delivery_source);
  const canDismiss = canEdit && isOpen(request) && !request.sending_at;

  const main = (
    <div className="rq-flow ec-wide">
      {flash && <p className={`ec-strip${flash.tone === "bad" ? " is-bad" : flash.tone === "warn" ? " is-warn" : ""}`} role={flash.tone === "bad" ? "alert" : "status"}><span><b>{flash.text}</b></span></p>}

      <section className={`rq-next rq-next--${next.tone}`} aria-labelledby={`${uid}-next`}>
        <h3 id={`${uid}-next`}>{next.title}</h3>
        {next.text && <p>{next.text}</p>}
        {next.error && <p className="rq-next-err" role="alert">{next.error}</p>}
        {next.extra}
        {canEdit && next.buttons.length > 0 && (
          <div className="rq-btns">
            {next.buttons.map((b) => (
              <button
                key={b.label} type="button" disabled={b.disabled || Boolean(busy)} title={b.title} onClick={b.onClick}
                className={b.primary ? "primary-button" : b.quiet ? "ghost-button rq-quiet" : "ghost-button"} data-rq={b.send ? "send" : undefined}
              >
                {b.busy ? "Working…" : b.label}
              </button>
            ))}
          </div>
        )}
        {canEdit && next.hint && <p className="ec-note">{next.hint}</p>}
        {!canEdit && isOpen(request) && <p className="ec-note">View only. You do not have permission to act on requests.</p>}
      </section>

      <section className="rq-sec" aria-labelledby={`${uid}-asked`}>
        <h3 id={`${uid}-asked`} className="ec-cap">What they asked for</h3>
        {request.summary ? <p className="rq-summary">{request.summary}</p> : <p className="ec-note">Nothing more specific could be picked out of their reply. Read what they wrote below.</p>}
        {specs.length > 0 && <ul className="rq-specs">{specs.map((line, i) => <li key={i}>{line}</li>)}</ul>}
        {(request.summary || specs.length > 0) && (
          <p className="ec-note">{request.analysis_source === "ai" ? "Picked out of their reply by the AI reader." : "Picked out of their reply by simple rules."} Check it against what they wrote.</p>
        )}
      </section>

      {sample && address.length > 0 && (
        <section className="rq-sec" aria-labelledby={`${uid}-addr`}>
          <h3 id={`${uid}-addr`} className="ec-cap">Where to post it</h3>
          <div className="rq-addr">{address.map((line, i) => <span key={i}>{line}</span>)}</div>
          <p className="ec-note">{request.delivery_source === "team" ? "Typed in by the team" : "Taken from their reply"}{request.delivery_received_at ? `, ${when(request.delivery_received_at)}` : ""}. Check it before you post.</p>
        </section>
      )}

      <section className="rq-sec" aria-labelledby={`${uid}-said`}>
        <h3 id={`${uid}-said`} className="ec-cap">What they wrote{request.reply_received_at ? ` · ${when(request.reply_received_at)}` : ""}</h3>
        {reply ? <blockquote className="rq-reply">{reply}</blockquote> : <p className="ec-note">Their reply text is not stored (for example, because it was a request to stop).</p>}
        {request.reason && <p className="ec-note">Why it is here: {request.reason}</p>}
      </section>
    </div>
  );

  const side = (
    <div className="rq-side ec-wide">
      <div className="ec-block">
        <span className="ec-cap">This request</span>
        <div className="rq-tags">
          <Tag tone={sample ? "info" : undefined}>{KIND_LABEL[request.kind]}</Tag>
          <Tag tone={statusTone(request.status)}>{statusLabel(request.kind, request.status)}</Tag>
        </div>
        <KV rows={[
          ["Raised", when(request.created_at)],
          request.assigned_name && ["Taken by", request.assigned_name],
          request.decided_by_name && ["Decided by", request.decided_by_name],
          request.quotation_number && ["Quotation", request.quotation_number],
          request.sent_at && ["Emailed", when(request.sent_at)],
          request.posted_at && ["Posted", when(request.posted_at)],
        ].filter(Boolean)} />
      </div>
      <div className="ec-block">
        <span className="ec-cap">Who</span>
        <Contact request={request} />
        {canSeeOutreach && request.prospect_id && <Link className="rq-link" to={prospectPath(request.prospect_id)}>See the whole conversation in Outreach</Link>}
      </div>
      <div className="ec-block">
        <span className="ec-cap">What has happened</span>
        <Timeline events={events} />
      </div>
    </div>
  );

  const card = { request, onDone: done, onClose: () => setStep(null) };
  return (
    <>
      <EditCard
        title={requestName(request)} subtitle={`${KIND_LABEL[request.kind]} request · ${statusLabel(request.kind, request.status)}`}
        className="rq-dc" canEdit={false} closeLabel="Close" main={main} side={side} mainLabel="Request" sideLabel="Who and when" onClose={onClose}
        footerExtra={canDismiss ? <button type="button" className="ghost-button ec-ft-l ec-danger" onClick={() => setStep("dismiss")}>Dismiss</button> : null}
      />
      {step === "accept" && <AcceptStep {...card} />}
      {step === "decline" && <DeclineStep {...card} />}
      {step === "address" && <AddressStep {...card} />}
      {step === "posted" && <PostedStep {...card} />}
      {step === "dismiss" && <DismissStep {...card} />}
      {step === "markSent" && <MarkSentStep {...card} />}
      {step === "link" && <LinkStep {...card} quotations={billing.quotations} ready={billing.ready} />}
      {step === "send" && quotation && <SendStep {...card} quotation={quotation} onRefresh={refreshOne} />}
    </>
  );
}

/**
 * Finds the request by its id (the list has it, or the database is asked once for one the list does not hold) and opens it.
 * `billing`: { quotations, ready } from the Billing page's own data.
 */
export default function RequestDialog({ id, requests, billing, canEdit, canSend, canSeeOutreach, onPrepareQuote, onOpenQuotation, onClose }) {
  const listed = requests.rows.find((r) => r.id === id) ?? null;
  const validId = UUID.test(id);
  const [found, setFound] = useState({ id: null, row: null, state: "idle", message: "" });
  const listReady = requests.status !== "loading";

  useEffect(() => {
    if (listed || !listReady) return undefined;
    if (!validId) { setFound({ id, row: null, state: "missing", message: "" }); return undefined; }
    let on = true;
    setFound({ id, row: null, state: "loading", message: "" });
    getRequest(id).then(
      (row) => { if (on) { setFound({ id, row, state: row ? "ready" : "missing", message: "" }); } },
      (error) => { if (on) setFound({ id, row: null, state: "error", message: error.message }); },
    );
    return () => { on = false; };
  }, [id, Boolean(listed), listReady, validId]);       // eslint-disable-line react-hooks/exhaustive-deps

  const request = listed ?? (found.id === id ? found.row : null);
  if (!request) {
    const state = !listReady || found.id !== id || found.state === "loading" ? "loading" : found.state;
    return (
      <Modal title="Request" size="sm" glass onClose={onClose} footer={<button type="button" className="ghost-button" onClick={onClose}>Close</button>}>
        <p className="ec-note">
          {state === "loading" ? "Opening the request…" : state === "error" ? `The request could not be opened. ${found.message}` : "That request was not found. It may have been removed, or you may not have access to it."}
        </p>
      </Modal>
    );
  }
  return (
    <RequestCard
      key={request.id} request={request} requests={requests} billing={billing} canEdit={canEdit} canSend={canSend} canSeeOutreach={canSeeOutreach}
      onPrepareQuote={onPrepareQuote} onOpenQuotation={onOpenQuotation} onClose={onClose}
    />
  );
}
