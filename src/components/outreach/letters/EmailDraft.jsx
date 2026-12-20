// The email written from the same facts as the letter. Staff can edit it, and "Use in emails" copies it into the prospect's details so a
// follow up email written with {{ai_subject}} and {{ai_body}} sends it. Once the letter is posted the draft can't be edited any more (the
// Worker refuses it), but it can still be copied.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { editLetter, useLetterEmail as copyEmailToProspect } from "../../../lib/outreach/lettersApi";
import { emailProblems, wordCount } from "../../../../worker/lib/outreach/letters/rules.js";
import { Badge, Button, Field, Notice, inputClass } from "../ui";
import { formatDateTime } from "../parts";
import { outreachPath } from "../OutreachShell";
import { ProblemNotice, WordCount } from "./bits";

export default function EmailDraft({ letter, settings, canEdit, locked, drafts, notify, onPatch, onRefresh }) {
  const id = useId();
  const savedSubject = letter.email_subject ?? "";
  const savedBody = letter.email_body ?? "";
  const posted = letter.status === "posted";
  const editable = canEdit && !posted;
  // What was typed and not saved is kept on the board, so it is still here when this card is opened again.
  const kept = drafts.get(letter.id, "email");
  const [subject, setSubject] = useState(kept?.subject ?? savedSubject);
  const [body, setBody] = useState(kept?.body ?? savedBody);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [changedAfterUse, setChangedAfterUse] = useState(false);
  const dirty = editable && (subject !== savedSubject || body !== savedBody);
  // While the text is being changed, the house rules are checked as it is typed; the Worker checks the same rules when it is saved.
  const live = useMemo(
    () => (dirty ? emailProblems(subject, body, { facts: letter.facts, senderName: settings.sender_name, senderCompany: settings.sender_company }) : []),
    [dirty, subject, body, letter.facts, settings.sender_name, settings.sender_company],
  );

  // A rewrite brings a new draft; someone in the middle of typing keeps what they typed. "In the middle of typing" means the boxes differ
  // from the draft as it was before this change, so the check is against the last saved text, not the new one.
  const lastSaved = useRef({ subject: savedSubject, body: savedBody });
  useEffect(() => {
    const before = lastSaved.current;
    lastSaved.current = { subject: savedSubject, body: savedBody };
    if (subject === before.subject && body === before.body) {
      setSubject(savedSubject);
      setBody(savedBody);
    }
    // Only a new saved draft should reset the boxes, not every keystroke, so the typed text is read here but not watched.
  }, [savedSubject, savedBody]);

  // The board keeps the text for as long as it differs from what is saved; closing the card does not forget it, saving it does.
  useEffect(() => {
    drafts.set(letter.id, "email", dirty ? { subject, body } : null);
    // `drafts.set` is the same function on every render.
  }, [dirty, subject, body, letter.id]);

  const hasDraft = Boolean(savedSubject.trim() && savedBody.trim());
  const inUse = Boolean(letter.email_used_at);
  const disabled = locked || Boolean(busy);

  async function act(name, task) {
    setBusy(name);
    setError(null);
    try {
      await task();
    } catch (taskError) {
      setError(taskError.message);
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    act("save", async () => {
      const answer = await editLetter(letter.id, { email_subject: subject.trim(), email_body: body.trim() });
      if (answer.letter) {
        onPatch(answer.letter);
        // The boxes show what is now saved (trimmed, and checked by the Worker).
        setSubject(answer.letter.email_subject ?? subject.trim());
        setBody(answer.letter.email_body ?? body.trim());
      } else {
        await onRefresh([letter.id]);
      }
      if (inUse) setChangedAfterUse(true);
      notify("Email draft saved.");
    });

  const use = () =>
    act("use", async () => {
      const copied = await copyEmailToProspect(letter.id);
      if (!copied) throw new Error("There was nothing clean to copy. The draft needs a subject and text, and no problems.");
      await onRefresh([letter.id]);
      setChangedAfterUse(false);
      notify("Copied to the prospect. A follow up email can now use it.");
    });

  const problems = dirty ? live : letter.email_problems;

  return (
    <section className="otr-let-email" aria-labelledby={`${id}-title`}>
      <div className="otr-let-email-top">
        <h3 id={`${id}-title`} className="otr-let-h">
          Email draft
        </h3>
        {inUse && (
          <Badge tone="green">
            In use{letter.email_used_at ? `, copied ${formatDateTime(letter.email_used_at)}` : ""}
          </Badge>
        )}
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {editable ? (
        <div className="otr-let-fields">
          <Field id={`${id}-subject`} label="Subject">
            <input id={`${id}-subject`} className={inputClass} value={subject} onChange={(event) => setSubject(event.target.value)} disabled={disabled} maxLength={200} />
          </Field>
          <Field id={`${id}-body`} label="Email" counter={<WordCount words={wordCount(body)} />}>
            <textarea id={`${id}-body`} className={inputClass} rows={8} value={body} onChange={(event) => setBody(event.target.value)} disabled={disabled} maxLength={3000} />
          </Field>
        </div>
      ) : (
        <div className="otr-let-fields">
          <p className="otr-let-p">
            <strong>{savedSubject || "No subject"}</strong>
          </p>
          <p className="otr-let-words otr-let-words--plain">{savedBody || "No email text."}</p>
          {posted && <p className="otr-let-faint">{"A posted letter can't be edited."}</p>}
        </div>
      )}

      <ProblemNotice problems={problems} title={dirty ? "Fix these before it can be used" : "Needs an edit before it can be used"} />
      {changedAfterUse && (
        <p className="otr-let-faint">You changed the draft after copying it. Choose Use in emails again to update the prospect.</p>
      )}

      {canEdit && (
        <div className="otr-let-actions">
          {editable && (
            <Button size="sm" variant="outline" onClick={save} busy={busy === "save"} disabled={!dirty || disabled || !subject.trim() || !body.trim()}>
              Save email
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            onClick={use}
            busy={busy === "use"}
            disabled={dirty || disabled || !hasDraft || problems.length > 0}
          >
            Use in emails
          </Button>
          {dirty && <span className="otr-let-faint">Save your changes first.</span>}
        </div>
      )}

      <p className="otr-let-faint">
        To send it as an email, write a follow up email with <code>{"{{ai_subject}}"}</code> as its subject and <code>{"{{ai_body}}"}</code> as its text. Use in
        emails copies this draft into the prospect&rsquo;s details, so those two fill in with it. <Link className="otr-link" to={outreachPath("follow-ups")}>Go to follow ups</Link>
      </p>
    </section>
  );
}
