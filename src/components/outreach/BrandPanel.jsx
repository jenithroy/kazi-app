/**
 * One brand, in a panel from the right of the Outreach page: what was found on its website, the email (edit, rewrite, approve, skip, take back),
 * how far the follow-ups are, every email and reply, and what came of it. Approve and Skip go on to the next brand waiting (`onDone`).
 *
 * It sits outside the page (Modal), so it is drawn with the dialog's `--ink-*` colours. What is being typed is only in this panel: the page
 * behind it reads itself again every 30 seconds and does not touch it.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Modal from "../Modal";
import useAsk from "../billing/useAsk";
import { Icons, cn } from "../ui";
import { addSuppressions, markConversationHandled, setProspectStatus, updateEnrollments } from "../../lib/outreach/api";
import { addLetters, editLetter, researchLetter, writeLetter } from "../../lib/outreach/lettersApi";
import { loadBrand, reviewEmails } from "../../lib/outreach/pipelineApi";
import { emailProblems, wordCount } from "../../../worker/lib/outreach/letters/rules.js";
import { Badge, Button, Field, Notice, Spinner, inputClass } from "./ui";
import { formatDateTime, gmailThreadUrl, prospectName } from "./parts";
import { hostPath, safeHttpUrl, websiteUrl } from "./letters/lettersMeta";
import { outreachPath, useOutreach } from "./OutreachShell";
import { STAGE, lineFor } from "./boardModel";

const OUTCOMES = [
  { status: "interested", label: "Interested" },
  { status: "meeting", label: "Meeting booked" },
  { status: "not_interested", label: "Not interested" },
];
const MESSAGE = { sequence: "You wrote", reply: "They replied", auto_reply: "Automatic reply", bounce: "Bounced" };

function Outside({ href, children }) {
  const safe = safeHttpUrl(href);
  if (!safe) return <span>{children}</span>;
  return <a className="otr-link" href={safe} target="_blank" rel="noopener noreferrer">{children}<span className="sr-only"> (opens in a new tab)</span></a>;
}

export default function BrandPanel({ prospectId, settings, live, onClose, onChanged, onDone }) {
  const { canEdit, personId, now, notify } = useOutreach();
  const [asking, ask] = useAsk();
  const [brand, setBrand] = useState(null);
  const [error, setError] = useState(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(null);

  // Puts what the database has into the boxes too: called on opening, and after an action, when nothing typed is left unsaved.
  const load = useCallback(async () => {
    try {
      const next = await loadBrand(prospectId);
      if (!next) throw new Error("This brand no longer exists.");
      setBrand(next);
      setSubject(next.letter?.email_subject ?? "");
      setBody(next.letter?.email_body ?? "");
      setError(null);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [prospectId]);
  useEffect(() => { load(); }, [load]);

  const letter = brand?.letter ?? null;
  const dirty = Boolean(letter) && (subject !== (letter.email_subject ?? "") || body !== (letter.email_body ?? ""));
  const problems = useMemo(
    () => (dirty ? emailProblems(subject, body, { facts: letter.facts, senderName: settings.sender_name, senderCompany: settings.sender_company }) : letter?.email_problems ?? []),
    [dirty, subject, body, letter, settings.sender_name, settings.sender_company],
  );

  async function act(name, task, { then = "stay" } = {}) {
    setBusy(name);
    setError(null);
    try {
      const said = await task();
      if (said) notify(said);
      if (then === "next") onDone();
      else await load();
      await onChanged();
    } catch (taskError) {
      setError(taskError.message);
    } finally {
      setBusy(null);
    }
  }

  async function close() {
    if (dirty && !(await ask({ title: "Leave without saving?", body: <p>Your changes to this email will be lost.</p>, confirmLabel: "Leave", danger: true }))) return;
    onClose();
  }

  const save = async () => {
    await editLetter(letter.id, { email_subject: subject.trim(), email_body: body.trim() });
  };
  const approve = () =>
    act("approve", async () => {
      if (dirty) await save();
      if (!(await reviewEmails([letter.id], "approve"))) throw new Error("It couldn't be approved. Check what is listed under the email.");
      return live ? "Approved. It goes out when its turn comes." : "Approved. It goes out once the autopilot is on.";
    }, { then: "next" });

  const draft = () =>
    act("draft", async () => {
      let id = letter?.id;
      let status = letter?.status;
      if (!id) {
        if (!(await addLetters([prospectId]))) throw new Error("This brand can't be emailed: it has no website, or it is on the do-not-contact list.");
        const fresh = await loadBrand(prospectId);
        id = fresh.letter.id;
        status = fresh.letter.status;
      }
      if (["new", "failed", "no_facts", "no_address"].includes(status)) {
        const { letter: found } = await researchLetter(id);
        if (found.status !== "researched") return found.status_detail || "Nothing usable was found on the website.";
      }
      await writeLetter(id, "email");
      return "Drafted. Read it before approving.";
    });

  const { prospect, line } = brand ?? {};
  const enrollment = prospect?.enrollments.find((row) => row.id === line.enrollment_id);
  const messages = (prospect?.messages ?? []).filter((message) => message.kind !== "test");
  const threadBox = messages.find((message) => message.gmail_thread_id && message.mailbox?.email);
  const approved = letter?.email_review === "approved";
  const started = Boolean(line?.last_step_position);
  const waiting = line?.stage === "to_approve";
  const canRedraft = letter && !approved && letter.facts.length > 0;
  const unfinished = brand && ["new", "researched"].includes(line.stage);
  const retryResearch = brand && line.stage === "stopped" && ["failed", "no_facts", "no_address"].includes(letter?.status);

  const outcome = (status, label) =>
    act(status, async () => {
      await setProspectStatus([prospectId], status);
      if (enrollment && ["active", "paused", "error"].includes(enrollment.status)) {
        await updateEnrollments([enrollment.id], { status: "stopped", status_detail: `Marked “${label.toLowerCase()}”` });
      }
      await markConversationHandled({ enrollmentId: enrollment?.id ?? null, prospectId, withUnmatched: true }, personId);
      return `Marked as ${label.toLowerCase()}.`;
    });

  async function block() {
    const yes = await ask({ title: `Never contact ${prospect.email} again?`, body: <p>Any emails still to go are stopped.</p>, confirmLabel: "Do not contact", danger: true });
    if (yes) await act("block", async () => { await addSuppressions([prospect.email]); return "Added to the do-not-contact list."; });
  }

  // The panel draws a bar for whatever it is given, so nothing is handed over when there is no button to show.
  const hasActions = brand && canEdit && (
    waiting || unfinished || retryResearch || (approved && !started) || letter?.email_review === "skipped" ||
    enrollment?.status === "error" || (started && enrollment?.status === "active")
  );
  const footer = hasActions && (
    <div className="otr-dialog otr-row otr-bd-foot">
      {waiting && letter?.email_body != null && (
        <>
          <Button variant="primary" onClick={approve} busy={busy === "approve"} disabled={Boolean(busy) || problems.length > 0 || !subject.trim() || !body.trim()}>
            {dirty ? "Save and approve" : "Approve"}
          </Button>
          {dirty && <Button onClick={() => act("save", async () => { await save(); return "Saved."; })} busy={busy === "save"} disabled={Boolean(busy)}>Save</Button>}
          <Button variant="ghost" onClick={() => act("skip", async () => { await reviewEmails([letter.id], "skip"); return "Skipped."; }, { then: "next" })} busy={busy === "skip"} disabled={Boolean(busy)}>Skip</Button>
        </>
      )}
      {(unfinished || retryResearch || (waiting && !letter?.email_body)) && (
        <Button variant="primary" onClick={draft} busy={busy === "draft"} disabled={Boolean(busy)}>
          {busy === "draft" ? "Reading the site and writing" : line.stage === "researched" || waiting ? "Write the email" : "Research and write now"}
        </Button>
      )}
      {approved && !started && (
        <Button onClick={() => act("reset", async () => { if (!(await reviewEmails([letter.id], "reset"))) throw new Error("It is being sent right now, so it can't be taken back."); return "Taken back."; })} busy={busy === "reset"} disabled={Boolean(busy)}>Take back</Button>
      )}
      {letter?.email_review === "skipped" && (
        <Button onClick={() => act("reset", async () => { await reviewEmails([letter.id], "reset"); return "Back in To approve."; })} busy={busy === "reset"} disabled={Boolean(busy)}>Put back</Button>
      )}
      {enrollment?.status === "error" && (
        <Button variant="primary" onClick={() => act("retry", async () => { await updateEnrollments([enrollment.id], { status: "active", status_detail: null, next_send_at: new Date().toISOString() }); return "It will be tried again in a minute."; })} busy={busy === "retry"} disabled={Boolean(busy)}>Try again</Button>
      )}
      {started && ["active", "error"].includes(enrollment?.status) && (
        <Button onClick={() => act("stop", async () => { await updateEnrollments([enrollment.id], { status: "stopped", status_detail: "Stopped by hand" }); return "No more emails will go to them."; })} busy={busy === "stop"} disabled={Boolean(busy)}>Stop follow-ups</Button>
      )}
    </div>
  );

  return (
    <Modal glass size="drawer" title={prospect ? prospect.company || prospect.email : "Brand"} subtitle={prospect ? `${prospectName(prospect)} · ${prospect.email}` : undefined} onClose={close} footer={footer || undefined}>
      <div className="otr-dialog otr-bd-panel">
        {asking}
        {error && <Notice tone="error">{error}</Notice>}
        {!brand ? (
          !error && <Spinner label="Loading" />
        ) : (
          <>
            <div className="otr-row">
              <Badge tone={line.stage === "stopped" ? "neutral" : ["replied", "interested"].includes(line.stage) ? "green" : "blue"}>{STAGE[line.stage]?.label}</Badge>
              {line.stage !== "to_approve" && <span className="otr-small">{lineFor(line, { live, now })}</span>}
            </div>

            {line.stage === "replied" && canEdit && (
              <section>
                <h3>What came of it?</h3>
                <div className="otr-row">
                  {OUTCOMES.map((item) => (
                    <Button key={item.status} size="sm" onClick={() => outcome(item.status, item.label)} busy={busy === item.status} disabled={Boolean(busy)}>{item.label}</Button>
                  ))}
                </div>
              </section>
            )}

            {messages.length > 0 && (
              <section>
                <div className="otr-row otr-row--between">
                  <h3>Emails</h3>
                  {threadBox && <Outside href={gmailThreadUrl(threadBox.mailbox.email, threadBox.gmail_thread_id)}>Open in Gmail</Outside>}
                </div>
                <ol className="otr-bd-msgs">
                  {messages.map((message, index) => (
                    <li key={message.id} className={cn(message.direction === "inbound" && "is-in")}>
                      <details open={index === 0 || message.kind === "reply"}>
                        <summary>
                          <b>{MESSAGE[message.kind] ?? "Email"}</b> <span className="otr-muted">{formatDateTime(message.occurred_at)}</span>
                        </summary>
                        {message.subject && <p className="otr-strong otr-p0">{message.subject}</p>}
                        <p className="otr-pre">{message.body?.trim() || message.snippet || "(no text was kept)"}</p>
                      </details>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {letter?.email_body != null && !started && (
              <section>
                <div className="otr-row otr-row--between">
                  <h3>{approved ? "Approved email" : "Email draft"}</h3>
                  {canEdit && canRedraft && (
                    <Button size="sm" variant="ghost" onClick={() => act("rewrite", async () => { await writeLetter(letter.id, "email"); return "Rewritten."; })} busy={busy === "rewrite"} disabled={Boolean(busy) || dirty} title={dirty ? "Save your changes first" : undefined}>
                      {busy !== "rewrite" && <Icons.RefreshCw size={13} aria-hidden="true" />} Rewrite
                    </Button>
                  )}
                </div>
                {canEdit && waiting ? (
                  <div className="otr-stack">
                    <Field id="bd-subject" label="Subject">
                      <input id="bd-subject" className={inputClass} value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} disabled={Boolean(busy)} />
                    </Field>
                    <Field id="bd-body" label="Email" counter={<span className="otr-count">{wordCount(body)} words</span>}>
                      <textarea id="bd-body" className={inputClass} rows={13} value={body} maxLength={3000} onChange={(event) => setBody(event.target.value)} disabled={Boolean(busy)} />
                    </Field>
                  </div>
                ) : (
                  <div className="otr-bd-mail"><p className="otr-strong otr-p0">{letter.email_subject}</p><p className="otr-pre">{letter.email_body}</p></div>
                )}
                {problems.length > 0 && !approved && (
                  <Notice tone="warn" title="Fix before it can be approved" className="otr-mt-sm">
                    <ul className="otr-bd-probs">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
                  </Notice>
                )}
              </section>
            )}

            <section>
              <h3>What we found on their website</h3>
              {letter?.facts.length ? (
                <ul className="otr-bd-facts">
                  {letter.facts.map((fact, index) => (
                    <li key={index}>
                      {fact.fact}
                      {fact.quote && <q>{fact.quote}</q>}
                      {fact.url && <Outside href={fact.url}>{hostPath(fact.url)}</Outside>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="otr-p0 otr-muted otr-small">{letter && letter.status !== "new" ? "Nothing that could be checked word for word." : "Not read yet."}</p>
              )}
              {prospect.website && <p className="otr-p0 otr-small otr-mt-sm"><Outside href={websiteUrl(prospect.website)}>Visit {hostPath(websiteUrl(prospect.website) ?? prospect.website)}</Outside></p>}
            </section>

            <div className="otr-row otr-bd-more">
              <Link className="otr-link" to={`${outreachPath("prospect")}?id=${prospectId}`}>Edit contact details</Link>
              {canEdit && letter?.address && <Link className="otr-link" to={outreachPath("letters")}>Printed letter</Link>}
              {canEdit && line.stage !== "stopped" && <button type="button" className="otr-link otr-bd-textbtn" onClick={block} disabled={Boolean(busy)}>Do not contact</button>}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
