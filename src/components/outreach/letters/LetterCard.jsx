// One letter in the list: a row that says who it is for and where it stands, and opens into the letter itself, the facts it rests on,
// the QR code details and the email draft, with the buttons for what can be done to it next.
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { Icons, cn } from "../../ui";
import {
  editLetter,
  letterQrUrl,
  markLettersPosted,
  qrModeOf,
  researchLetter,
  reviewLetters,
  writeLetter,
} from "../../../lib/outreach/lettersApi";
import { wordCount } from "../../../../worker/lib/outreach/letters/rules.js";
import { Badge, Notice, relativeTime } from "../ui";
import { StatusBadge, formatDateTime } from "../parts";
import { outreachPath } from "../OutreachShell";
import { ExtLink } from "./bits";
import EmailDraft from "./EmailDraft";
import LetterActions from "./LetterActions";
import LetterEvidence from "./LetterEvidence";
import LetterText from "./LetterText";
import { LETTER_STATUS, STATUS_HELP, companyOf, hostPath, outcomeMessage, plural, recipientName, websiteUrl } from "./lettersMeta";

// Scans are only counted when each letter has its own QR code, so they are only mentioned then.
function rowSummary(letter, perLetter) {
  const bits = [];
  if (letter.recipient?.firstName) bits.push(recipientName(letter));
  if (letter.address?.postalCode) bits.push(letter.address.postalCode);
  if (letter.body) bits.push(plural(wordCount(letter.body), "word"));
  if (perLetter && letter.scan_count > 0) bits.push(plural(letter.scan_count, "scan"));
  return bits.join(" · ") || (letter.status === "new" ? "Not researched yet" : "Nothing found");
}

function QrInfo({ letter, settings, now }) {
  const scanUrl = letterQrUrl(letter, settings);
  if (qrModeOf(settings) === "single") {
    return (
      <section aria-labelledby={`${letter.id}-qr`}>
        <h3 id={`${letter.id}-qr`} className="otr-let-h">
          QR code
        </h3>
        <p className="otr-let-p">Same QR code on every letter</p>
        <p className="otr-let-p">
          <ExtLink href={scanUrl} className="otr-mono otr-let-ext--wrap">
            {scanUrl}
          </ExtLink>
        </p>
      </section>
    );
  }
  const counted = letter.status === "approved" || letter.status === "posted";
  return (
    <section aria-labelledby={`${letter.id}-qr`}>
      <h3 id={`${letter.id}-qr`} className="otr-let-h">
        QR code
      </h3>
      <dl className="otr-dl otr-let-dl">
        <dt>Scan address</dt>
        <dd className="otr-mono">{scanUrl || "Not set"}</dd>
        <dt>Then goes to</dt>
        <dd>{letter.landing_url ? <ExtLink href={letter.landing_url}>{hostPath(letter.landing_url)}</ExtLink> : "Set when the letter is written"}</dd>
        <dt>Scans</dt>
        <dd>
          {counted
            ? letter.scan_count > 0
              ? `${plural(letter.scan_count, "scan")}${letter.last_scan_at ? `, the last ${relativeTime(letter.last_scan_at, now)}` : ""}`
              : "None yet"
            : "Counted once the letter is approved"}
        </dd>
      </dl>
    </section>
  );
}

export default function LetterCard({
  letter,
  settings,
  now,
  open,
  onToggle,
  selectable,
  selected,
  onSelect,
  canEdit,
  runState,
  ask,
  notify,
  drafts,
  onPatch,
  onRefresh,
  onPreview,
  onDownload,
}) {
  const panelId = useId();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  // What was typed and not saved is kept on the board, so it is still here when this row comes back (another chip, another page).
  const kept = drafts.get(letter.id, "text");
  const [editing, setEditing] = useState(kept !== undefined);
  const [draft, setDraft] = useState(kept ?? "");
  const company = companyOf(letter);
  const status = letter.status;
  const website = letter.prospect?.website;
  const perLetter = qrModeOf(settings) === "per_letter";
  const hasEmailDraft = Boolean(letter.email_subject || letter.email_body);
  const detail = letter.status_detail || (open && ["failed", "no_facts", "no_address", "inactive", "rejected"].includes(status) ? STATUS_HELP[status] : "");

  async function act(name, task) {
    setBusy(name);
    setError(null);
    try {
      await task();
    } catch (taskError) {
      setError(taskError.message);
      // The Worker may have changed the letter before it failed (it marks a failed research), so look again.
      onRefresh([letter.id]);
    } finally {
      setBusy(null);
    }
  }

  async function applyAnswer(answer, action) {
    if (answer.letter) onPatch(answer.letter);
    else await onRefresh([letter.id]);
    notify(outcomeMessage(action, answer.letter), answer.letter?.status === "failed" ? "error" : "success");
  }

  async function review(approve) {
    const count = await reviewLetters([letter.id], approve);
    await onRefresh([letter.id]);
    if (!count) throw new Error(approve ? "That letter can't be approved yet. It needs to be written, with no problems, a postal address and a landing page." : "That letter can't be rejected now.");
    notify(approve ? "Approved." : "Rejected.");
  }

  async function post(posted) {
    const count = await markLettersPosted([letter.id], posted);
    await onRefresh([letter.id]);
    if (!count) throw new Error(posted ? "Only an approved letter can be marked as posted." : "Only a posted letter can be taken back.");
    notify(posted ? "Marked as posted." : "Taken back to approved.");
  }

  function handleAction(name) {
    if (name === "research") return act(name, async () => applyAnswer(await researchLetter(letter.id), "research"));
    if (name === "write") return act(name, async () => applyAnswer(await writeLetter(letter.id, "letter"), "write"));
    if (name === "approve") return act(name, () => review(true));
    if (name === "reject") return act(name, () => review(false));
    if (name === "post") return act(name, () => post(true));
    return act(name, () => post(false));
  }

  function startEdit() {
    setError(null);
    setDraft(letter.body ?? "");
    setEditing(true);
  }

  function changeDraft(value) {
    setDraft(value);
    drafts.set(letter.id, "text", value.trim() !== (letter.body ?? "").trim() ? value : null);
  }

  function closeEditor() {
    drafts.set(letter.id, "text", null);
    setEditing(false);
  }

  async function cancelEdit() {
    if (draft.trim() !== (letter.body ?? "").trim()) {
      const yes = await ask({
        title: "Throw away your changes?",
        body: <p>What you typed in this letter hasn&rsquo;t been saved.</p>,
        confirmLabel: "Throw away",
        danger: true,
      });
      if (!yes) return;
    }
    closeEditor();
  }

  function saveEdit() {
    const text = draft.trim();
    if (!text) return setError("The letter can't be empty.");
    if (text === (letter.body ?? "").trim()) return closeEditor();
    const before = status;
    return act("save", async () => {
      const answer = await editLetter(letter.id, { body: text });
      if (answer.letter) onPatch(answer.letter);
      else await onRefresh([letter.id]);
      closeEditor();
      const after = answer.letter?.status;
      notify(after && after !== before ? `Saved. The letter is now “${LETTER_STATUS[after]?.label ?? after}”.` : "Saved.");
    });
  }

  return (
    <li className={cn("otr-let-item", open && "is-open", selected && "is-selected")}>
      <div className="otr-let-head">
        {selectable && (
          <input type="checkbox" className="otr-let-check" checked={selected} onChange={() => onSelect(letter.id)} aria-label={`Select ${company}`} />
        )}
        <button type="button" className="otr-let-toggle" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
          <span className="otr-let-main">
            <span className="otr-let-company">{company}</span>
            <span className="otr-let-sub">{rowSummary(letter, perLetter)}</span>
          </span>
          <span className="otr-let-tags">
            {letter.problems.length > 0 && <Badge tone="red">{plural(letter.problems.length, "problem")}</Badge>}
            {letter.email_used_at && <Badge tone="blue">Email in use</Badge>}
            <StatusBadge map={LETTER_STATUS} status={status} />
          </span>
          <Icons.ChevronDown size={16} className="otr-let-chev" aria-hidden="true" />
        </button>
      </div>

      {open && (
        <div id={panelId} className="otr-let-detail" role="group" aria-label={`${company}: the letter`}>
          <p className="otr-let-links">
            <Link className="otr-link" to={`${outreachPath("prospect")}?id=${letter.prospect_id}`}>
              Open prospect
            </Link>
            {websiteUrl(website) && <ExtLink href={websiteUrl(website)}>{hostPath(websiteUrl(website))}</ExtLink>}
            {letter.posted_at && <span className="otr-let-faint">Posted {formatDateTime(letter.posted_at)}</span>}
            {!letter.posted_at && letter.reviewed_at && <span className="otr-let-faint">Reviewed {formatDateTime(letter.reviewed_at)}</span>}
          </p>

          {error && <Notice tone="error">{error}</Notice>}
          {detail && <Notice tone={status === "failed" ? "error" : "info"}>{detail}</Notice>}

          <div className="otr-let-cols">
            <div className="otr-let-col">
              <LetterText letter={letter} senderName={settings.sender_name} editing={editing} draft={draft} onDraft={changeDraft} disabled={busy === "save"} />
              <LetterActions
                letter={letter}
                canEdit={canEdit}
                editing={editing}
                busy={busy}
                runState={runState}
                onAction={handleAction}
                onPreview={onPreview}
                onDownload={() => act("download", () => onDownload(letter))}
                onEditStart={startEdit}
                onEditSave={saveEdit}
                onEditCancel={cancelEdit}
              />
            </div>
            <div className="otr-let-col">
              <LetterEvidence letter={letter} />
              <QrInfo letter={letter} settings={settings} now={now} />
            </div>
          </div>

          {hasEmailDraft ? (
            <EmailDraft letter={letter} settings={settings} canEdit={canEdit} locked={runState === "this"} drafts={drafts} notify={notify} onPatch={onPatch} onRefresh={onRefresh} />
          ) : (
            settings.write_emails &&
            ["written", "needs_edit", "approved", "rejected", "posted"].includes(status) && (
              <p className="otr-let-faint">No email draft was written for this letter.</p>
            )
          )}
        </div>
      )}
    </li>
  );
}
