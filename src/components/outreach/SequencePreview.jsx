/**
 * The preview beside the editor: one email of the follow up, filled in for a prospect exactly as it will be sent (the same composeEmail the
 * Worker uses, worker/lib/outreach/template.js), with the mailbox's name and signature added. Under a follow-up email it says when it goes out:
 * a range of days after the email before it, until a day has been picked for a prospect, and then the exact date.
 *
 * It starts with a made-up prospect. The prospects already in the follow up are offered too, and "Find another" searches all prospects, so
 * the person can see what a real record will do to the text, and which variables a prospect is missing (their email will not send until
 * those are filled in or given a fallback). Previewing changes nothing, so it works for someone who may look but not edit.
 */
import { useEffect, useMemo, useState } from "react";
import { cn } from "../ui";
import { listProspects } from "../../lib/outreach/api";
import { composeEmail } from "../../../worker/lib/outreach/template.js";
import { checkWait, describeWait } from "../../../worker/lib/outreach/schedule.js";
import { Card, Field, Notice, inputClass } from "./ui";
import { prospectName } from "./parts";
import { SAMPLE } from "./sequenceForm";
import { formatShortDate } from "./mailModel";
import "./sequences.css";

// The real link carries a signed token and is made by the Worker when the email goes out (worker/lib/outreach/worker.js).
const SAMPLE_UNSUBSCRIBE_URL = "https://kazimfg.com.np/api/outreach/unsubscribe?t=…";

export default function SequencePreview({ form, mailbox, enrolled }) {
  const [stepIndex, setStepIndex] = useState(0);
  const [prospectId, setProspectId] = useState("sample");
  const [search, setSearch] = useState("");
  const [found, setFound] = useState([]);

  useEffect(() => {
    if (search.trim().length < 2) return;
    let active = true;
    const timeout = setTimeout(() => {
      listProspects({ search }).then(
        (result) => active && setFound(result.rows.slice(0, 10)),
        () => undefined,
      );
    }, 300);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [search]);

  const options = useMemo(() => {
    const seen = new Map([["sample", SAMPLE]]);
    for (const prospect of [...enrolled, ...found]) if (prospect && !seen.has(prospect.id)) seen.set(prospect.id, prospect);
    return [...seen.values()];
  }, [enrolled, found]);
  const prospect = options.find((option) => option.id === prospectId) ?? SAMPLE;
  const index = Math.min(stepIndex, form.steps.length - 1);
  const step = form.steps[index];
  const sender = { name: mailbox?.from_name || "Your name", email: mailbox?.email || "you@kazimanufacturing.com" };
  // When this email goes out: a range until a day has been picked for the prospect (it is picked when the email before it is sent), then the date.
  const wait = index > 0 ? checkWait(step.wait_days, step.wait_days_max) : null;
  const progress = prospect.enrollment;
  const dueDate = progress && progress.status === "active" && progress.last_step_position === index && progress.next_send_at ? progress.next_send_at : null;
  const threadSubject = index > 0 ? composeEmail({ subjectTemplate: form.steps[0].subject, bodyTemplate: "", prospect, sender, seed: `preview:${prospect.id}:1` }).subject : null;
  const email = composeEmail({
    subjectTemplate: step.subject,
    bodyTemplate: step.body,
    threadSubject,
    inThread: true,
    prospect,
    sender,
    signature: mailbox?.signature ?? "",
    unsubscribeUrl: form.unsubscribe_link ? SAMPLE_UNSUBSCRIBE_URL : null,
    seed: `preview:${prospect.id}:${index + 1}`,
  });

  return (
    <Card title="Preview" description="Exactly what a prospect receives, including your mailbox signature.">
      <div className="otr-stack">
        <div className="otr-tabs" role="tablist" aria-label="Email to preview">
          {form.steps.map((item, i) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              id={`preview-tab-${i}`}
              aria-selected={i === index}
              aria-controls="preview-panel"
              className={cn(i === index && "is-on")}
              onClick={() => setStepIndex(i)}
            >
              Email {i + 1}
            </button>
          ))}
        </div>
        <div className="otr-grid2">
          <Field id="preview-prospect" label="Prospect">
            <select id="preview-prospect" value={prospect.id} onChange={(event) => setProspectId(event.target.value)} className={inputClass}>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.id === "sample" ? "Sample prospect" : `${prospectName(option)}${option.company ? ` · ${option.company}` : ""}`}
                </option>
              ))}
            </select>
          </Field>
          <Field id="preview-search" label="Find another">
            <input id="preview-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or company" className={inputClass} />
          </Field>
        </div>
        <div className="otr-seq-mail" id="preview-panel" role="tabpanel" aria-labelledby={`preview-tab-${index}`}>
          <dl className="otr-dl otr-seq-mail-head">
            <dt>From</dt>
            <dd className="otr-trunc">
              {sender.name} &lt;{sender.email}&gt;
            </dd>
            <dt>To</dt>
            <dd className="otr-trunc">{prospect.email}</dd>
            <dt>Subject</dt>
            <dd className="otr-strong">{email.subject || <em className="otr-seq-nosubject">No subject</em>}</dd>
          </dl>
          <pre className="otr-pre otr-seq-mail-body">{email.body}</pre>
        </div>
        {wait?.ok && (
          <p className="otr-small otr-muted otr-p0">
            {dueDate
              ? `Due ${formatShortDate(dueDate)} for ${prospectName(prospect)}.`
              : `Goes out ${describeWait(wait.min, wait.max)} after email ${index}, if they haven't replied.`}
          </p>
        )}
        {email.missing.length > 0 && (
          <Notice tone="warn">
            This prospect has nothing for {email.missing.map((key) => `{{${key}}}`).join(", ")}. Their email won&rsquo;t send until it&rsquo;s filled in —
            or give the variable a fallback, like {`{{${email.missing[0]}|there}}`}.
          </Notice>
        )}
        {!mailbox && <p className="otr-small otr-muted otr-p0">Choose a mailbox to preview its sender name and signature.</p>}
      </div>
    </Card>
  );
}
