import { useState } from "react";
import PersonLink from "../profile/PersonLink";
import { Icons, cn } from "../ui";
import { logLine, nprText, payOf, stepSummary, stepWord, whenText } from "../../lib/pieceWork";
import "./piecework.css";

/**
 * Piece work on one step of an order, in the order card under the stage dots: who has the step, what each piece pays, how many pieces are
 * done out of the order's quantity, what that has cost so far, and who changed what.
 *
 * It follows the stage whose dot is pressed (Cutting, Stitching and Finishing & Pressing are the only ones with piece work; the card
 * does not draw it for any other). `piece` is usePieceWork(order.id). It only draws and asks: "Hand over" and "Update" go back to the page
 * (`onHandOver(stage)`, `onEdit(work)`), which opens the card for it and does every write.
 *
 * "Who changed what" is the database's own log (order_piece_log), the way "All moves" is the order's own stage history: each line says
 * what changed, by whom and when. The latest change to a worker's row is on the row itself.
 */
export default function PieceWorkSection({ order, stage, piece, canEdit, atStage, onHandOver, onEdit }) {
  const [all, setAll] = useState(false);
  const step = stepWord(stage);
  const quantity = Number(order.quantity || 0);

  if (piece.state === "idle") return null;
  if (piece.state === "missing") {
    // the database has no piece-work tables yet: say so only where somebody could have acted on the step
    return atStage && canEdit ? (
      <section className="pw" aria-label="Piece work">
        <p className="pw-none">Piece work is not switched on in the database yet, so a step cannot be handed to a worker. The update 0085_piece_workers.sql has to be applied first.</p>
      </section>
    ) : null;
  }
  if (piece.state === "loading") {
    return (
      <section className="pw" aria-label="Piece work" aria-busy="true">
        <h3 className="pw-t">Piece work</h3>
        <p className="pw-none">Loading…</p>
      </section>
    );
  }
  if (piece.state === "error") {
    return (
      <section className="pw" aria-label="Piece work">
        <h3 className="pw-t">Piece work</h3>
        <p className="pw-none" role="alert">{piece.error}</p>
        <button type="button" className="pr-link pw-retry" onClick={piece.reload}>Try again</button>
      </section>
    );
  }

  const s = stepSummary(piece.rows, stage, quantity);
  const events = piece.log.filter((e) => e.stage === stage);
  const shown = all ? events : events.slice(0, 4);
  const nobody = s.list.length === 0;

  return (
    <section className={cn("pw", nobody && atStage && "pw--empty")} aria-label={`${stage}: piece work`}>
      <header className="pw-h">
        <h3 className="pw-t">Piece work</h3>
        {s.total > 0 && (
          <span className={cn("pr-tag", s.complete ? "pr-tag--good" : s.done > 0 ? "pr-tag--info" : "")}>
            {s.complete ? `All ${s.total.toLocaleString()} done` : `${s.done.toLocaleString()} of ${s.total.toLocaleString()} pieces`}
          </span>
        )}
        {!nobody && <span className="pw-pay">{nprText(s.pay)} so far</span>}
      </header>

      {s.total > 0 && !nobody && (
        <div className="pw-bar" role="img" aria-label={`${s.pct}% of the pieces are done`}><i style={{ "--p": `${s.pct}%` }} /></div>
      )}

      {nobody ? (
        <p className="pw-none">
          {atStage
            ? `Nobody has the ${step} yet. Hand it to a worker so the pieces can be counted and paid.`
            : `Nobody was given the ${step} on this order.`}
        </p>
      ) : (
        <ul className="pw-list">
          {s.list.map((w) => (
            <li key={w.id} className="pw-row">
              <div className="pw-who">
                <span className="pw-name">{w.workerName}</span>
                <span className="pw-meta">{nprText(w.ratePerPiece)} a piece</span>
              </div>
              <div className="pw-nums">
                <span><b>{Number(w.piecesDone).toLocaleString()}</b> {Number(w.piecesDone) === 1 ? "piece" : "pieces"}</span>
                <span className="pw-amt">{nprText(payOf(w))}</span>
              </div>
              {canEdit && (
                <button type="button" className="pr-link pw-edit" onClick={() => onEdit(w)} aria-label={`Update ${w.workerName}'s pieces and price`}>Update</button>
              )}
              {w.updatedBy && (
                <div className="pw-by">
                  Last changed by <PersonLink name={w.updatedBy} />{w.updatedAt ? ` · ${whenText(w.updatedAt)}` : ""}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <button type="button" className={cn("pw-add", nobody ? "primary-button" : "ghost-button")} onClick={() => onHandOver(stage)}>
          <Icons.Plus size={13} sw={2.2} aria-hidden="true" /> {nobody ? `Hand over ${step}` : "Another worker"}
        </button>
      )}
      {piece.error && <p className="pw-none" role="status">{piece.error}</p>}

      {events.length > 0 && (
        <div className="pw-log">
          <div className="pw-log-h">
            <h4>Who changed what</h4>
            {events.length > 4 && (
              <button type="button" className="pr-link" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `All ${events.length}`}</button>
            )}
          </div>
          <ul>
            {shown.map((e) => {
              const line = logLine(e);
              return (
                <li key={e.id} className={cn(line.tone && `is-${line.tone}`)}>
                  <span className="pw-log-t">{line.text}</span>
                  <span className="pw-log-b">
                    {e.personName ? <PersonLink personId={e.personId || undefined} name={e.personName} /> : e.via === "server" ? "the system" : "the database"}
                    {e.at ? ` · ${whenText(e.at)}` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
