/**
 * One email of a follow up, as a card in the editor: for a follow-up email, how many days it waits ("send if there's no reply after 3 to 5 days"),
 * its subject, its message with the "insert a variable" buttons, the notes on how it will land in an inbox (lib/outreach/checks.js), and "Send me a test".
 *
 * The card holds no state of its own. Every change goes up to the editor (`onChange`, `onMove`, `onRemove`), which owns the form. An email that
 * has already gone to prospects still in the follow up is `locked`: its text can be changed but it cannot be moved or removed, because the
 * prospects' progress is counted in emails. `readOnly` is for someone who may look but not change (the database refuses the write anyway;
 * this keeps the card from offering it): the fields stay readable and selectable, and everything that changes or sends is left out.
 */
import { useMemo } from "react";
import { Ico, Icons, cn } from "../ui";
import { checkStep } from "../../lib/outreach/checks";
import { TEMPLATE_FIELDS } from "../../../worker/lib/outreach/template.js";
import { checkWait, describeWait } from "../../../worker/lib/outreach/schedule.js";
import { Button, Card, CheckList, Field, inputClass } from "./ui";
import { percent } from "./parts";
import { waitProblem } from "./sequenceForm";
import "./sequences.css";

const ArrowUp = (p) => <Ico {...p} d="M12 19V5M6 11l6-6 6 6" />;
const ArrowDown = (p) => <Ico {...p} d="M12 5v14M6 13l6 6 6-6" />;

/** Buttons that put a {{variable}} where the cursor is. They do not take focus, so the cursor stays where it was in the field. */
function VariableButtons({ onInsert }) {
  const keepFocus = (event) => event.preventDefault();
  return (
    <div className="otr-chips otr-seq-vars" role="group" aria-label="Insert a variable">
      <span className="otr-tiny otr-muted">Insert:</span>
      {TEMPLATE_FIELDS.map((field) => (
        <button
          key={field.key}
          type="button"
          className="otr-chip"
          onMouseDown={keepFocus}
          onClick={() => onInsert(field.key === "first_name" ? "{{first_name|there}}" : `{{${field.key}}}`)}
        >
          {field.label}
        </button>
      ))}
      <button
        type="button"
        className="otr-chip"
        onMouseDown={keepFocus}
        onClick={() => onInsert("{{random: Hi|Hello}}")}
        title="Picks one option per prospect, so emails aren't identical"
      >
        Random choice
      </button>
    </div>
  );
}

export default function SequenceStepCard({
  step,
  index,
  locked,
  canMoveUp,
  canMoveDown,
  canRemove,
  stats,
  unsubscribeLink,
  canTest,
  readOnly,
  onChange,
  onMove,
  onRemove,
  onTest,
  registerField,
}) {
  const checks = useMemo(
    () => checkStep({ subject: step.subject, body: step.body, position: index + 1, unsubscribeLink }),
    [step.subject, step.body, index, unsubscribeLink],
  );
  const title = index === 0 ? "Email 1" : `Email ${index + 1} — follow-up`;
  const wait = index > 0 ? checkWait(step.wait_days, step.wait_days_max) : null;
  const problem = waitProblem(step, index);
  const description =
    index === 0
      ? "Sent as soon as a prospect starts this follow up, inside its sending hours."
      : wait.ok
        ? `Goes out ${describeWait(wait.min, wait.max)} after email ${index}, if they haven't replied.`
        : `Goes out after email ${index}, if they haven't replied.`;
  const waitId = `wait-${step.key}`;

  return (
    <Card
      title={title}
      description={description}
      actions={
        readOnly ? undefined : (
          <div className="otr-row otr-seq-tools">
            <Button variant="ghost" size="sm" className="otr-seq-icon" onClick={() => onMove(index, -1)} disabled={!canMoveUp} aria-label={`Move email ${index + 1} up`}>
              <ArrowUp size={14} aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" className="otr-seq-icon" onClick={() => onMove(index, 1)} disabled={!canMoveDown} aria-label={`Move email ${index + 1} down`}>
              <ArrowDown size={14} aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" className="otr-seq-icon" onClick={() => onRemove(index)} disabled={!canRemove} aria-label={`Remove email ${index + 1}`}>
              <Icons.Trash size={14} aria-hidden="true" />
            </Button>
          </div>
        )
      }
    >
      {stats && stats.sent > 0 && (
        <p className="otr-small otr-muted otr-p0 otr-mb">
          Sent {stats.sent.toLocaleString("en-GB")} · {stats.replied} {stats.replied === 1 ? "reply" : "replies"} after this email ({percent(stats.replied, stats.sent)})
          {locked && " · already sent to prospects still in the follow up, so it can be edited but not moved or removed"}
        </p>
      )}
      <div className="otr-stack">
        {index > 0 && (
          <div className="otr-seq-range" role="group" aria-labelledby={`${waitId}-label`} aria-describedby={`${waitId}-note`}>
            <div className="otr-seq-range-row">
              <span id={`${waitId}-label`} className="otr-label">
                Send if there&rsquo;s no reply after
              </span>
              <input
                id={`${waitId}-min`}
                type="number"
                inputMode="numeric"
                min="0"
                max="60"
                step="1"
                value={step.wait_days}
                onChange={(event) => onChange(index, "wait_days", event.target.value)}
                readOnly={readOnly}
                aria-label="Fewest days to wait"
                aria-invalid={problem?.field === "min" || undefined}
                className={cn(inputClass, "otr-seq-wait", problem?.field === "min" && "is-bad")}
              />
              <span aria-hidden="true">to</span>
              <input
                id={`${waitId}-max`}
                type="number"
                inputMode="numeric"
                min="0"
                max="60"
                step="1"
                value={step.wait_days_max}
                onChange={(event) => onChange(index, "wait_days_max", event.target.value)}
                readOnly={readOnly}
                aria-label="Most days to wait"
                aria-invalid={problem?.field === "max" || undefined}
                className={cn(inputClass, "otr-seq-wait", problem?.field === "max" && "is-bad")}
              />
              <span>days</span>
            </div>
            {problem ? (
              <p id={`${waitId}-note`} role="alert" className="otr-error">
                {problem.message}
              </p>
            ) : (
              <p id={`${waitId}-note`} className="otr-hint">
                {wait.min === wait.max
                  ? `Always ${describeWait(wait.min, wait.max)} after email ${index}.`
                  : `Counted from when email ${index} goes out. The exact day is picked once for each prospect, somewhere from ${wait.min} to ${wait.max} days.`}
              </p>
            )}
          </div>
        )}
        <Field
          id={`subject-${step.key}`}
          label="Subject"
          hint={index > 0 ? "Leave empty to reply in the same thread (“Re: …”) — usually the best choice for follow-up emails." : undefined}
        >
          <input
            id={`subject-${step.key}`}
            ref={(element) => registerField(`${step.key}:subject`, element)}
            value={step.subject}
            onChange={(event) => onChange(index, "subject", event.target.value)}
            readOnly={readOnly}
            placeholder={index > 0 ? "Re: (same thread)" : ""}
            aria-describedby={index > 0 ? `subject-${step.key}-hint` : undefined}
            className={inputClass}
          />
        </Field>
        <Field id={`body-${step.key}`} label="Message" hint="Your mailbox signature is added underneath.">
          <textarea
            id={`body-${step.key}`}
            ref={(element) => registerField(`${step.key}:body`, element)}
            rows={index === 0 ? 11 : 6}
            value={step.body}
            onChange={(event) => onChange(index, "body", event.target.value)}
            readOnly={readOnly}
            aria-describedby={`body-${step.key}-hint`}
            className={inputClass}
          />
          {!readOnly && <VariableButtons onInsert={(text) => onChange(index, "insert", text)} />}
        </Field>
        {checks.length > 0 && (
          <div className="otr-seq-checks">
            <CheckList checks={checks} />
          </div>
        )}
        {!readOnly && (
          <div>
            <Button variant="outline" size="sm" onClick={() => onTest(index + 1)} disabled={!canTest} title={canTest ? undefined : "Save the follow up and choose a mailbox first"}>
              <Icons.Send size={14} aria-hidden="true" /> Send me a test
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
