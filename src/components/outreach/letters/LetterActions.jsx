// The buttons under one letter. Which ones show depends on the letter's status and on whether the person may change Outreach.
// Looking at the letter (preview, download) is open to everyone with the tab; everything that changes it needs Edit.
import { Icons } from "../../ui";
import { Button } from "../ui";
import { REJECTABLE, RESEARCHABLE, TEXT_EDITABLE, WRITABLE } from "./lettersMeta";

/**
 * `busy`: the name of the action in flight on this letter, or null. `runState`: "this" when the bulk run is working on this very letter,
 * "other" when it is working on another one, null when there is no run. The run uses the model calls one at a time, so while it works
 * nobody starts another research or write by hand.
 */
export default function LetterActions({ letter, canEdit, editing, busy, runState, onAction, onPreview, onDownload, onEditStart, onEditSave, onEditCancel }) {
  const status = letter.status;
  const hasBody = Boolean(letter.body);
  const frozen = Boolean(busy) || runState === "this";
  const noModel = frozen || runState === "other";
  const clean = letter.problems.length === 0;

  if (editing) {
    return (
      <div className="otr-let-actions">
        <Button variant="primary" size="sm" busy={busy === "save"} disabled={frozen} onClick={onEditSave}>
          <Icons.Check size={14} aria-hidden="true" /> Save
        </Button>
        <Button variant="ghost" size="sm" disabled={busy === "save"} onClick={onEditCancel}>
          Cancel
        </Button>
      </div>
    );
  }

  return (
    <div className="otr-let-actions">
      {canEdit && status === "written" && (
        <Button variant="primary" size="sm" busy={busy === "approve"} disabled={frozen || !clean || !hasBody} onClick={() => onAction("approve")}>
          <Icons.Check size={14} aria-hidden="true" /> Approve
        </Button>
      )}
      {canEdit && status === "rejected" && clean && hasBody && (
        <Button variant="outline" size="sm" busy={busy === "approve"} disabled={frozen} onClick={() => onAction("approve")}>
          <Icons.Check size={14} aria-hidden="true" /> Approve after all
        </Button>
      )}
      {canEdit && status === "approved" && (
        <Button variant="primary" size="sm" busy={busy === "post"} disabled={frozen} onClick={() => onAction("post")}>
          <Icons.CheckAll size={14} aria-hidden="true" /> Mark posted
        </Button>
      )}
      {canEdit && TEXT_EDITABLE.includes(status) && hasBody && (
        <Button variant="outline" size="sm" disabled={frozen} onClick={onEditStart}>
          <Icons.Edit size={14} aria-hidden="true" /> Edit text
        </Button>
      )}
      {canEdit && WRITABLE.includes(status) && (
        <Button variant="outline" size="sm" busy={busy === "write"} disabled={noModel} onClick={() => onAction("write")}>
          <Icons.RefreshCw size={14} aria-hidden="true" /> {hasBody ? "Rewrite" : "Write"}
        </Button>
      )}
      {canEdit && RESEARCHABLE.includes(status) && (
        <Button variant="outline" size="sm" busy={busy === "research"} disabled={noModel} onClick={() => onAction("research")}>
          <Icons.Search size={14} aria-hidden="true" /> {status === "new" ? "Research" : "Research again"}
        </Button>
      )}
      {hasBody && (
        <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={onPreview}>
          <Icons.Image size={14} aria-hidden="true" /> Preview handwriting
        </Button>
      )}
      {hasBody && (status === "approved" || status === "posted") && (
        <Button variant="outline" size="sm" busy={busy === "download"} disabled={Boolean(busy)} onClick={onDownload}>
          <Icons.Download size={14} aria-hidden="true" /> Download PDF
        </Button>
      )}
      {canEdit && REJECTABLE.includes(status) && (
        <Button variant="danger" size="sm" busy={busy === "reject"} disabled={frozen} onClick={() => onAction("reject")}>
          <Icons.X size={14} aria-hidden="true" /> Reject
        </Button>
      )}
      {canEdit && status === "posted" && (
        <Button variant="ghost" size="sm" busy={busy === "unpost"} disabled={frozen} onClick={() => onAction("unpost")}>
          <Icons.Reply size={14} aria-hidden="true" /> Undo posted
        </Button>
      )}
    </div>
  );
}
