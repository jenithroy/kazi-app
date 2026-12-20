/**
 * The small cards a request's buttons open over its pop-up: one question each, and nothing happens until its own button is pressed.
 *
 *   AcceptStep   accept a sample: shows, word for word, the email that asks where to post it (their click is what sends it)
 *   DeclineStep  decline a sample, with or without telling them
 *   AddressStep  type or paste the delivery address (also to correct one)
 *   PostedStep   mark a sample as posted, with a tracking note and, if wanted, the "on its way" email
 *   DismissStep  close a request that is not one
 *   LinkStep     link a quotation that already exists to a quote request
 *   MarkSentStep say that the quotation was emailed by hand, outside the app (nothing is sent)
 *   SendStep     email the quotation to the person who asked: the real email, with the quotation's PDF attached
 *
 * Each is an EditCard (so it has the card's look, its Escape and Enter, its "throw away what you typed?" and its error line) whose onSave
 * does the one thing, through the database functions in lib/outreach/requests.js. `onDone(row, message, tone)` hands the changed request
 * back to the pop-up.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import EditCard, { Field, Tag } from "../../EditCard";
import {
  ADDRESS_FIELDS, RAW_LIMIT, addressLines, decideSample, dismissRequest, getRequestMailbox, linkRequestQuotation, markQuoteSent, markSamplePosted,
  quoteEmailBody, requestEmailBody, requestEmailSubject, requestName, sendQuoteEmail, setRequestAddress,
} from "../../../lib/outreach/requests";
import { fetchOne } from "../../../lib/db";
import { fmtCurrency } from "../../../utils/billing.jsx";

/** The mailbox a request is answered from: { status: "loading" } → { status: "ready", data } (data is null when it is gone) or { status: "error", message }. */
export function useMailbox(requestId) {
  const [state, setState] = useState({ status: "loading", data: null });
  useEffect(() => {
    let on = true;
    setState({ status: "loading", data: null });
    getRequestMailbox(requestId).then(
      (data) => on && setState({ status: "ready", data: data ?? null }),
      (error) => on && setState({ status: "error", data: null, message: error.message }),
    );
    return () => { on = false; };
  }, [requestId]);
  return state;
}

/**
 * One press, one go: a second press (a double click, a key held down) while the first is still working gets the first one's answer instead of
 * starting it again. The card disables its button the moment it re-draws, but two presses can land before that draw.
 */
function useOnce() {
  const running = useRef(null);
  return (work) => {
    if (!running.current) running.current = Promise.resolve().then(work).finally(() => { running.current = null; });
    return running.current;
  };
}

/** Enter in a one-line field would submit its card: where that card sends an email it must be the button that does it. */
const notOnEnter = (e) => { if (e.key === "Enter") e.preventDefault(); };

const usable = (mailbox) => Boolean(mailbox && ["active", "paused"].includes(mailbox.status));

/** The email as it will arrive: who it is from and to, its subject, and its text exactly. */
export function EmailPreview({ from, to, subject, body, caption }) {
  return (
    <div className="rq-mail ec-wide" role="group" aria-label={caption || "The email that will be sent"}>
      <dl className="rq-mail-h">
        <div><dt>From</dt><dd>{from}</dd></div>
        <div><dt>To</dt><dd>{to}</dd></div>
        <div><dt>Subject</dt><dd>{subject}</dd></div>
      </dl>
      <pre className="rq-mail-b">{body}</pre>
    </div>
  );
}

/** What the mailbox state means for an email we are about to have sent: nothing to say when all is well. */
function MailboxNote({ mailbox, what = "the email" }) {
  if (mailbox.status === "loading") return <p className="ec-note ec-wide">Looking up the mailbox…</p>;
  if (mailbox.status === "error") return <p className="ec-strip is-warn ec-wide" role="alert"><span><b>Couldn't look up the mailbox.</b><small>{mailbox.message}</small></span></p>;
  if (!mailbox.data) return <p className="ec-strip is-warn ec-wide" role="alert"><span><b>The mailbox this came in on has been removed.</b><small>Nothing can be sent from it, so {what} would not go out.</small></span></p>;
  if (!usable(mailbox.data)) return <p className="ec-strip is-warn ec-wide" role="alert"><span><b>{mailbox.data.email} needs reconnecting.</b><small>Until it is connected again in Outreach › Mailboxes, {what} will not go out.</small></span></p>;
  return null;
}

const previewOf = (kind, request, mailbox, extra = {}) => ({
  from: mailbox.data ? `${mailbox.data.from_name ? `${mailbox.data.from_name} ` : ""}<${mailbox.data.email}>` : "",
  to: `${request.contact_name ? `${request.contact_name} ` : ""}<${request.contact_email}>`,
  subject: requestEmailSubject(request.thread_subject, kind === "quote" ? "Your quotation" : "Your sample"),
  ...extra,
});

const sampleEmail = (which, request, mailbox, trackingNote = "") => requestEmailBody(which, {
  contactName: request.contact_name, senderName: mailbox.data?.from_name, signature: mailbox.data?.signature, trackingNote,
});

// ─── samples ─────────────────────────────────────────────────────────────────────────────────

export function AcceptStep({ request, onDone, onClose }) {
  const once = useOnce();
  const mailbox = useMailbox(request.id);
  const address = addressLines(request.delivery, request.delivery_source);
  const hasAddress = address.length > 0;

  const save = () => once(async () => {
    const row = await decideSample(request.id, true);
    onDone(row, hasAddress ? "Accepted. Their address was already in their reply." : "Accepted. The email asking where to post it goes out within a minute.", "good");
    return { ok: true };
  });
  return (
    <EditCard
      title="Accept this sample request?" subtitle={requestName(request)} className="rq-step" creating canEdit onClose={onClose} onSave={save}
      submitLabel={hasAddress ? "Accept" : "Accept and send the email"} savingLabel="Accepting…" closeLabel="Cancel"
      main={hasAddress ? (
        <>
          <p className="ec-note ec-wide">Their reply already has an address, so <b>no email is needed</b>. Accepting moves this straight to “Address received”, ready to post.</p>
          <div className="rq-addr ec-wide">{address.map((line, i) => <span key={i}>{line}</span>)}</div>
        </>
      ) : (
        <>
          <p className="ec-note ec-wide">
            Accepting sends the email below, <b>from {mailbox.data?.email ?? "the mailbox the reply came in on"}</b>, in their conversation, within about a minute.
            When they answer with an address you are told. Nothing else is sent without you.
          </p>
          <MailboxNote mailbox={mailbox} what="this email" />
          {mailbox.data && <EmailPreview {...previewOf("sample", request, mailbox, { body: sampleEmail("address_request", request, mailbox) })} />}
        </>
      )}
    />
  );
}

export function DeclineStep({ request, onDone, onClose }) {
  const once = useOnce();
  const uid = useId();
  const mailbox = useMailbox(request.id);
  const [tell, setTell] = useState(false);
  const [note, setNote] = useState("");
  const save = () => once(async () => {
    const row = await decideSample(request.id, false, { tellThem: tell, note: note.trim() || null });
    onDone(row, tell ? "Declined. They are being told by a short polite email." : "Declined. They were not told.", "good");
    return { ok: true };
  });
  return (
    <EditCard
      title="Decline this sample request?" subtitle={requestName(request)} className="rq-step" creating canEdit dirty={Boolean(note.trim())} onClose={onClose} onSave={save}
      submitLabel="Decline the sample" savingLabel="Declining…" closeLabel="Cancel"
      main={(
        <>
          <Field label="Note for the team (not sent to them)" htmlFor={`${uid}-note`} wide>
            <textarea id={`${uid}-note`} rows={3} maxLength={500} value={note} placeholder="Why not? For example: too small an order, or we do not post samples abroad" onChange={(e) => setNote(e.target.value)} />
          </Field>
          <label className="fn-check ec-wide">
            <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} />
            <span>Tell them. Send a short polite email saying no, and offering a quote instead.</span>
          </label>
          {tell && (
            <>
              <MailboxNote mailbox={mailbox} what="this email" />
              {mailbox.data && <EmailPreview {...previewOf("sample", request, mailbox, { body: sampleEmail("decline_notice", request, mailbox) })} />}
            </>
          )}
          {!tell && <p className="ec-note ec-wide">They will not hear from us. They are not emailed unless you tick the box.</p>}
        </>
      )}
    />
  );
}

const emptyAddress = () => Object.fromEntries([...ADDRESS_FIELDS.map((f) => [f.key, ""]), ["raw", ""]]);

/** What the address card starts with: the address on the request (to correct it), and the phone number the prospect gave if the address has none. */
function startingAddress(request) {
  const start = emptyAddress();
  const had = request.delivery && typeof request.delivery === "object" ? request.delivery : {};
  for (const key of Object.keys(start)) if (typeof had[key] === "string") start[key] = had[key];
  if (!start.phone) start.phone = request.contact_phone ?? "";
  return start;
}
const sameAddress = (a, b) => Object.keys(a).every((key) => a[key].trim() === b[key].trim());

export function AddressStep({ request, onDone, onClose }) {
  const once = useOnce();
  const uid = useId();
  const correcting = Boolean(request.delivery && addressLines(request.delivery, request.delivery_source).length);
  const start = useMemo(() => startingAddress(request), []);        // eslint-disable-line react-hooks/exhaustive-deps
  const [form, setForm] = useState(start);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const touched = !sameAddress(form, start);

  const save = () => once(async () => {
    const address = {};
    for (const [key, value] of Object.entries(form)) if (value.trim()) address[key] = value.trim();
    if (!address.line1 && !address.raw) return { ok: false, message: "Type the first line of the address, or paste the whole address." };
    const row = await setRequestAddress(request.id, address);
    onDone(row, correcting ? "The address was corrected." : "Address saved. The sample is ready to post.", "good");
    return { ok: true };
  });
  const field = (key, wide = false) => {
    const f = ADDRESS_FIELDS.find((x) => x.key === key);
    return (
      <Field key={key} label={f.label} htmlFor={`${uid}-${key}`} wide={wide}>
        <input id={`${uid}-${key}`} type={key === "phone" ? "tel" : "text"} autoComplete="off" maxLength={f.limit} value={form[key]} onChange={set(key)} />
      </Field>
    );
  };
  return (
    <EditCard
      title={correcting ? "Correct the delivery address" : "Enter the delivery address"} subtitle={requestName(request)} className="rq-step" creating canEdit dirty={touched} onClose={onClose} onSave={save}
      submitLabel={correcting ? "Save the correction" : "Save the address"} savingLabel="Saving…" closeLabel="Cancel"
      main={(
        <>
          <p className="ec-note ec-wide">{correcting ? "This replaces the address on the request." : "Use this when they gave the address another way (a call, a message), or when their email could not be read. Nobody is emailed."}</p>
          {field("name")}
          {field("phone")}
          {field("line1", true)}
          {field("line2", true)}
          {field("city")}
          {field("region")}
          {field("postal_code")}
          {field("country")}
          <Field label="Or paste the address as they wrote it" htmlFor={`${uid}-raw`} wide hint="Optional. Needed only when you do not fill in the lines above.">
            <textarea id={`${uid}-raw`} rows={3} maxLength={RAW_LIMIT} value={form.raw} onChange={set("raw")} />
          </Field>
        </>
      )}
    />
  );
}

export function PostedStep({ request, onDone, onClose }) {
  const once = useOnce();
  const uid = useId();
  const mailbox = useMailbox(request.id);
  const [tracking, setTracking] = useState("");
  const [tell, setTell] = useState(true);
  const save = () => once(async () => {
    const row = await markSamplePosted(request.id, { tracking: tracking.trim() || null, tellThem: tell });
    onDone(row, tell ? "Marked as posted. They are being told it is on its way." : "Marked as posted. They were not told.", "good");
    return { ok: true };
  });
  return (
    <EditCard
      title="Mark the sample as posted" subtitle={requestName(request)} className="rq-step" creating canEdit dirty={Boolean(tracking.trim())} onClose={onClose} onSave={save}
      submitLabel="Mark as posted" savingLabel="Saving…" closeLabel="Cancel"
      main={(
        <>
          <Field label="Tracking note" htmlFor={`${uid}-track`} wide hint="Optional: the courier and tracking number, or when it should arrive. It goes in the email below.">
            <input id={`${uid}-track`} type="text" maxLength={500} value={tracking} placeholder="Royal Mail tracked, AB123456789GB" onKeyDown={notOnEnter} onChange={(e) => setTracking(e.target.value)} />
          </Field>
          <label className="fn-check ec-wide">
            <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} />
            <span>Email them that it is on its way.</span>
          </label>
          {tell && (
            <>
              <MailboxNote mailbox={mailbox} what="this email" />
              {mailbox.data && <EmailPreview {...previewOf("sample", request, mailbox, { body: sampleEmail("dispatch_notice", request, mailbox, tracking) })} />}
            </>
          )}
        </>
      )}
    />
  );
}

// ─── any request ─────────────────────────────────────────────────────────────────────────────

export function DismissStep({ request, onDone, onClose }) {
  const once = useOnce();
  const uid = useId();
  const [reason, setReason] = useState("");
  const save = () => once(async () => {
    const row = await dismissRequest(request.id, reason.trim() || null);
    onDone(row, "Dismissed. Nobody was emailed.", "good");
    return { ok: true };
  });
  return (
    <EditCard
      title="Dismiss this request?" subtitle={requestName(request)} className="rq-step" creating canEdit dirty={Boolean(reason.trim())} onClose={onClose} onSave={save}
      submitLabel="Dismiss it" savingLabel="Dismissing…" closeLabel="Keep it"
      main={(
        <>
          <p className="ec-note ec-wide">For a reply that was not really a request, or one that is no longer wanted. It stays in the list under Dismissed, and nobody is emailed.</p>
          <Field label="Why? (optional)" htmlFor={`${uid}-why`} wide>
            <textarea id={`${uid}-why`} rows={3} maxLength={500} value={reason} placeholder="For example: they only asked to be removed from the list" onChange={(e) => setReason(e.target.value)} />
          </Field>
        </>
      )}
    />
  );
}

// ─── quotes ──────────────────────────────────────────────────────────────────────────────────

const money = (q) => (Number.isFinite(Number(q.totalNPR)) ? fmtCurrency(Number(q.totalNPR) || 0, q.currency) : "");

/** Link a quotation that already exists: the ones for the same client first, newest first, never a cancelled or rejected one. */
export function LinkStep({ request, quotations, ready, onDone, onClose }) {
  const once = useOnce();
  const uid = useId();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(request.quotation_id || "");
  const [problem, setProblem] = useState("");
  const name = requestName(request).toLowerCase();
  const choices = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return quotations
      .filter((q) => !["Cancelled", "Rejected"].includes(q.status))
      .filter((q) => { const text = `${q.quotationNumber} ${q.clientName} ${q.status}`.toLowerCase(); return words.every((w) => text.includes(w)); })
      .map((q) => ({ q, mine: name && (q.clientName || "").toLowerCase().includes(name) ? 0 : 1 }))
      .sort((a, b) => a.mine - b.mine || String(b.q.date || "").localeCompare(String(a.q.date || "")))
      .slice(0, 40)
      .map((x) => x.q);
  }, [quotations, query, name]);

  const save = () => once(async () => {
    if (!picked) return { ok: false, message: "Pick the quotation to link." };
    const row = await linkRequestQuotation(request.id, picked);
    onDone(row, `Linked ${row.quotation_number || "the quotation"}. It is ready to email.`, "good");
    return { ok: true };
  });
  async function unlink() {
    setProblem("");
    try {
      const row = await linkRequestQuotation(request.id, null);
      onDone(row, "The quotation was unlinked.", "good");
    } catch (error) {
      setProblem(error.message);
    }
  }
  return (
    <EditCard
      title="Link a quotation" subtitle={`for ${requestName(request)}`} className="rq-step" creating canEdit onClose={onClose} onSave={save}
      submitLabel="Link this quotation" savingLabel="Linking…" closeLabel="Cancel"
      footerExtra={request.quotation_id ? <button type="button" className="ghost-button ec-ft-l" onClick={unlink}>Unlink the current one</button> : null}
      main={(
        <>
          <Field label="Find a quotation" htmlFor={`${uid}-q`} wide>
            <input id={`${uid}-q`} type="search" autoComplete="off" value={query} placeholder="Number, client or status" onChange={(e) => setQuery(e.target.value)} />
          </Field>
          {problem && <p className="ec-strip is-warn ec-wide" role="alert"><span><b>{problem}</b></span></p>}
          <div className="rq-pick ec-wide" role="group" aria-label="Quotations">
            {!ready && <p className="ec-note">Loading the quotations…</p>}
            {ready && choices.length === 0 && <p className="ec-hist-empty">{query.trim() ? "No quotation matches that." : "There are no quotations to link yet. Make one with “Prepare quote”."}</p>}
            {choices.map((q) => (
              <button
                key={q.id} type="button" aria-pressed={picked === q.id} className={`rq-pick-row${picked === q.id ? " is-on" : ""}`}
                onClick={() => setPicked(q.id)}
              >
                <b>{q.quotationNumber || "No number"}</b>
                <span>{q.clientName || "No client"}</span>
                <em>{money(q)}</em>
                <Tag>{q.status}</Tag>
              </button>
            ))}
          </div>
        </>
      )}
    />
  );
}

/** For a quotation somebody already emailed themselves: records it, sends nothing. */
export function MarkSentStep({ request, onDone, onClose }) {
  const once = useOnce();
  const save = () => once(async () => {
    const row = await markQuoteSent(request.id);
    onDone(row, "Marked as sent. Nothing was emailed.", "good");
    return { ok: true };
  });
  return (
    <EditCard
      title="Mark as sent?" subtitle={requestName(request)} className="rq-step" creating canEdit onClose={onClose} onSave={save}
      submitLabel="Yes, I sent it" savingLabel="Saving…" closeLabel="Cancel"
      main={<p className="ec-note ec-wide">Use this only if the quotation has already gone to {request.contact_email}: you emailed it yourself, outside this app, or you can see it in the mailbox's Sent folder. It closes the request. <b>Nothing is sent now.</b></p>}
    />
  );
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error("The PDF could not be read."));
    reader.onload = () => {
      const text = String(reader.result ?? "");
      const at = text.indexOf(",");
      resolve(at >= 0 ? text.slice(at + 1) : "");
    };
    reader.readAsDataURL(file);
  });
}

const MAX_PDF = 400 * 1024;       // what the Worker takes (MAX_PDF_BYTES in worker/lib/outreach/requests.js): the PDF travels as text, and the Worker's time is short
const size = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * The quotation as the PDF its own Download PDF button makes, ready to attach: { status: "building" | "ready" | "error", file, base64, url, quotation, message }.
 * The quotation is read again from the database first, never taken from the page's list: the list can be older than what somebody saved since, and
 * the PDF is what the client is sent. `quotation` (the page's copy) says which one to read, and a newer copy of it builds the PDF again.
 */
function useQuotationPdf(quotation) {
  const [state, setState] = useState({ status: "building" });
  const [attempt, setAttempt] = useState(0);
  const quotationId = quotation.id;
  const version = `${quotationId}:${quotation.updatedAt ?? ""}`;
  useEffect(() => {
    let on = true;
    let url = "";
    setState({ status: "building" });
    (async () => {
      try {
        const fresh = await fetchOne("quotations", quotationId);
        if (!fresh) throw new Error("The linked quotation can't be found any more. It may have been deleted. Close this and link another one.");
        if (["Cancelled", "Rejected"].includes(fresh.status)) throw new Error(`${fresh.quotationNumber || "The linked quotation"} is ${String(fresh.status).toLowerCase()} now. Close this and link another quotation.`);
        const { default: adapter } = await import("../../../lib/share/document.jsx");
        const file = await adapter.build({ data: fresh, docType: "quotation" });
        if (file.size > MAX_PDF) throw new Error("The quotation PDF is too large to email (limit 400 KB).");
        const base64 = await fileToBase64(file);
        url = URL.createObjectURL(file);
        if (on) setState({ status: "ready", file, base64, url, quotation: fresh });
        else URL.revokeObjectURL(url);
      } catch (error) {
        if (on) setState({ status: "error", message: error?.message || "The PDF could not be made." });
      }
    })();
    return () => { on = false; if (url) URL.revokeObjectURL(url); };
  }, [quotationId, version, attempt]);
  return [state, () => setAttempt((n) => n + 1)];
}

/** Email the quotation. The text is a starting point the person can change; the recipient and the mailbox are not theirs to change. */
export function SendStep({ request, quotation, onDone, onClose, onRefresh }) {
  const once = useOnce();
  const uid = useId();
  const mailbox = useMailbox(request.id);
  const [pdf, retry] = useQuotationPdf(quotation);
  // the number the PDF itself carries (it was read fresh), so the text and the attachment never name two different quotations
  const number = (pdf.status === "ready" && pdf.quotation?.quotationNumber) || quotation.quotationNumber;
  const [subject, setSubject] = useState(() => requestEmailSubject(request.thread_subject, "Your quotation"));
  const [body, setBody] = useState(null);                      // the starting text needs the mailbox's name and signature, so it waits for them
  const [edited, setEdited] = useState(false);
  useEffect(() => {
    if (mailbox.status === "loading" || edited) return;
    setBody(quoteEmailBody({ contactName: request.contact_name, senderName: mailbox.data?.from_name, signature: mailbox.data?.signature, quotationNumber: number }));
  }, [mailbox.status, mailbox.data, request.contact_name, number, edited]);

  const to = `${request.contact_name ? `${request.contact_name} ` : ""}<${request.contact_email}>`;
  const save = () => once(async () => {
    if (mailbox.status === "loading") return { ok: false, message: "Still looking up the mailbox. Wait a moment, then press Send again." };
    if (!usable(mailbox.data)) return { ok: false, message: mailbox.data ? `${mailbox.data.email} needs reconnecting before it can send.` : "There is no mailbox to send this from." };
    if (pdf.status !== "ready") return { ok: false, message: pdf.status === "error" ? pdf.message : "The PDF is still being made. Wait a moment, then press Send again." };
    if (!subject.trim()) return { ok: false, message: "The email needs a subject." };
    if (!(body ?? "").trim()) return { ok: false, message: "The email needs some text." };
    try {
      // `quotationId`: the quotation this PDF was made from, so the Worker can refuse it if the request has been linked to another one meanwhile
      const res = await sendQuoteEmail({ requestId: request.id, quotationId: pdf.quotation.id, subject: subject.trim(), body, pdfBase64: pdf.base64 });
      onDone(null, res.recorded === false ? res.warning : `Quotation ${res.quotation || number} was emailed to ${res.to || request.contact_email}.`, res.recorded === false ? "warn" : "good");
      return { ok: true };
    } catch (error) {
      onRefresh?.();                    // it may have changed what the request says (a failed send puts it back; a send with no answer locks it)
      throw error;
    }
  });
  return (
    <EditCard
      title="Email the quotation" subtitle={`${number || "Quotation"} to ${requestName(request)}`} className="rq-step rq-send" creating canEdit dirty={edited} onClose={onClose} onSave={save}
      submitLabel="Send the email" savingLabel="Sending…" closeLabel="Cancel"
      main={(
        <>
          <p className="ec-strip is-warn ec-wide" role="note">
            <span><b>This sends a real email.</b><small>From {mailbox.data?.email ?? "the mailbox the reply came in on"} to {request.contact_email}, in their conversation, with the quotation attached. Nothing is sent until you press the button.</small></span>
          </p>
          <MailboxNote mailbox={mailbox} what="this email" />
          <dl className="rq-mail-h ec-wide rq-mail-fixed">
            <div><dt>From</dt><dd>{mailbox.data ? `${mailbox.data.from_name ? `${mailbox.data.from_name} ` : ""}<${mailbox.data.email}>` : "…"}</dd></div>
            <div><dt>To</dt><dd>{to}</dd></div>
          </dl>
          <Field label="Subject" htmlFor={`${uid}-subject`} wide>
            <input id={`${uid}-subject`} type="text" maxLength={200} value={subject} onKeyDown={notOnEnter} onChange={(e) => { setSubject(e.target.value); setEdited(true); }} />
          </Field>
          <Field label="Message" htmlFor={`${uid}-body`} wide>
            <textarea id={`${uid}-body`} className="rq-body" rows={11} maxLength={8000} disabled={body === null} value={body ?? "Loading…"} onChange={(e) => { setBody(e.target.value); setEdited(true); }} />
          </Field>
          <div className="rq-attach ec-wide" aria-live="polite">
            {pdf.status === "building" && <span className="rq-attach-s">Making the PDF…</span>}
            {pdf.status === "ready" && (
              <>
                <span className="rq-attach-s"><b>{pdf.file.name}</b> · {size(pdf.file.size)} attached</span>
                <a href={pdf.url} target="_blank" rel="noopener noreferrer">Check the PDF</a>
              </>
            )}
            {pdf.status === "error" && (
              <>
                <span className="rq-attach-s is-bad">{pdf.message}</span>
                <button type="button" className="ghost-button" onClick={retry}>Try again</button>
              </>
            )}
          </div>
        </>
      )}
    />
  );
}
