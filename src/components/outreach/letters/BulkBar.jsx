// What can be done to the ticked letters. Each button says how many of the ticked letters it applies to and is left out when it applies to
// none, so what is on the bar is what will happen. It acts only on ticked letters that are in the list on screen.
import { Icons } from "../../ui";
import { Button } from "../ui";

export default function BulkBar({ selected, targets, busy, note, running, includeAddress, onIncludeAddress, on }) {
  const working = Boolean(busy);
  const anything = Object.values(targets).some((list) => list.length > 0);

  return (
    <div className="otr-bulk otr-let-bulk" role="group" aria-label="Actions for the ticked letters">
      <span className="otr-strong otr-num">{selected} selected</span>

      {targets.approve.length > 0 && (
        <Button variant="primary" size="sm" busy={busy === "approve"} disabled={working} onClick={on.approve}>
          <Icons.Check size={14} aria-hidden="true" /> Approve {targets.approve.length}
        </Button>
      )}
      {targets.reject.length > 0 && (
        <Button variant="danger" size="sm" busy={busy === "reject"} disabled={working} onClick={on.reject}>
          <Icons.X size={14} aria-hidden="true" /> Reject {targets.reject.length}
        </Button>
      )}
      {targets.run.length > 0 && (
        <Button variant="outline" size="sm" disabled={working || running} onClick={on.run}>
          <Icons.Search size={14} aria-hidden="true" /> Research and write {targets.run.length}
        </Button>
      )}
      {targets.print.length > 0 && (
        <>
          <Button variant="outline" size="sm" busy={busy === "print"} disabled={working} onClick={on.print}>
            <Icons.Download size={14} aria-hidden="true" /> Download print pack ({targets.print.length})
          </Button>
          <label className="otr-check otr-let-inline">
            <input type="checkbox" checked={includeAddress} onChange={(event) => onIncludeAddress(event.target.checked)} disabled={working} />
            Include an envelope address page
          </label>
        </>
      )}
      {targets.post.length > 0 && (
        <Button variant="primary" size="sm" busy={busy === "post"} disabled={working} onClick={on.post}>
          <Icons.CheckAll size={14} aria-hidden="true" /> Mark {targets.post.length} as posted
        </Button>
      )}
      {targets.undo.length > 0 && (
        <Button variant="outline" size="sm" busy={busy === "unpost"} disabled={working} onClick={on.undo}>
          <Icons.Reply size={14} aria-hidden="true" /> Undo posted for {targets.undo.length}
        </Button>
      )}
      {!anything && <span className="otr-small otr-muted">None of these can be approved, rejected, written or posted from here.</span>}

      <Button variant="ghost" size="sm" className="otr-let-push" disabled={working} onClick={on.clear}>
        Clear selection
      </Button>
      {note && (
        <p className="otr-let-bulk-note" role="status" aria-live="polite">
          {note}
        </p>
      )}
    </div>
  );
}
