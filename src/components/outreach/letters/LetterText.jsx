// The letter as plain text, on a sheet that shows who it goes to, with the count of words and the problems the checks found. While
// someone edits, the sheet becomes a text box with a live word count and the house rules checked as they type (the Worker checks the
// same rules again on save). What the letter looks like handwritten is the preview.
import { useId, useMemo } from "react";
import { inputClass } from "../ui";
import { MAX_WORDS, MIN_WORDS, letterProblems, wordCount } from "../../../../worker/lib/outreach/letters/rules.js";
import { ProblemNotice, WordCount } from "./bits";
import { addressLines, companyOf, recipientName } from "./lettersMeta";

export default function LetterText({ letter, senderName, editing, draft, onDraft, disabled }) {
  const id = useId();
  const text = editing ? draft : letter.body ?? "";
  const lines = addressLines(letter.address);
  const live = useMemo(() => (editing ? letterProblems(draft, { facts: letter.facts, senderName }) : []), [editing, draft, letter.facts, senderName]);

  return (
    <div className="otr-let-text">
      <div className="otr-let-paper">
        <address className="otr-let-to">
          <strong>{recipientName(letter)}</strong>
          <span>{companyOf(letter)}</span>
          {lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
          {lines.length === 0 && <span className="otr-let-faint">No postal address yet</span>}
        </address>

        {editing ? (
          <>
            <label htmlFor={`${id}-body`} className="sr-only">
              Letter text
            </label>
            <textarea
              id={`${id}-body`}
              className={`${inputClass} otr-let-editor`}
              rows={12}
              value={draft}
              onChange={(event) => onDraft(event.target.value)}
              disabled={disabled}
              spellCheck
            />
          </>
        ) : letter.body ? (
          <p className="otr-let-words">{letter.body}</p>
        ) : (
          <p className="otr-let-faint">Not written yet.</p>
        )}
      </div>

      {(editing || letter.body) && (
        <p className="otr-let-count">
          <WordCount words={wordCount(text)} min={MIN_WORDS} max={MAX_WORDS} />
        </p>
      )}

      {editing && letter.status === "approved" && (
        <p className="otr-let-faint">Saving sends this letter back to &ldquo;To review&rdquo;. It has to be approved again.</p>
      )}

      {editing ? (
        live.length > 0 ? (
          <ProblemNotice problems={live} title="Fix these before it can be approved" />
        ) : (
          <p className="otr-let-faint">No problems found. The checks run again when you save.</p>
        )
      ) : (
        <ProblemNotice problems={letter.problems} title="Needs an edit before it can be approved" />
      )}
    </div>
  );
}
