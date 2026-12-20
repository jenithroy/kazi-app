import { useId, useMemo, useState } from "react";
import Modal from "../Modal";
import Select from "../Select";
import { Icons, cn } from "../ui";
import {
  checkWork, nameTaken, nprText, parsePieces, parseRate, payOf, roomLeft, stepWord, suggestedRate, workerOptions,
} from "../../lib/pieceWork";
import "./piecework.css";

const plural = (n, one, many) => (n === 1 ? one : many);

/**
 * Who gets one step of an order, at what price a piece, and how many pieces are done. One card for the three things people do with it:
 *
 *   mode "new"   hand the step to a worker (from the order card, "Hand over"), or, with `advancing`, the stop on the way into
 *                Cutting, Stitching or Finishing & Pressing: the order does not move until this is filled in and saved
 *   mode "edit"  change the pieces done and the price of work already handed over; the worker cannot be swapped (take them off and hand
 *                over again, so the log says so), and "Take off" removes them
 *
 * The worker is chosen from the list (those who usually do this step first), or added right here when they are not on it yet.
 * `onSubmit({ workerId, newWorker, ratePerPiece, piecesDone })` and `onRemove(work)` resolve to `{ ok, message }`; the card closes on ok.
 * It only checks what it can (lib/pieceWork.js `checkWork`): the database has the last word, and says so in `message` when it refuses.
 */
export default function PieceWorkDialog({
  order, stage, mode, work, rows, workers, advancing = false, canAddWorker = false, onSubmit, onRemove, onClose,
}) {
  const uid = useId();
  const fid = (name) => `${uid}-${name}`;
  const editing = mode === "edit";
  const step = stepWord(stage);
  const quantity = Number(order.quantity || 0);

  const [workerId, setWorkerId] = useState("");
  const [adding, setAdding] = useState(false);              // a new worker is typed here instead of chosen
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [rate, setRate] = useState(() => (editing ? String(Number(work.ratePerPiece)) : suggestedRate(rows, stage)));
  const [pieces, setPieces] = useState(() => (editing ? String(Number(work.piecesDone)) : "0"));
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);              // "Take off?" is on screen
  const [problem, setProblem] = useState({ field: "", message: "" });

  const taken = useMemo(() => rows.filter((w) => w.stage === stage).map((w) => w.workerId), [rows, stage]);
  const options = useMemo(() => workerOptions(workers, stage, taken), [workers, stage, taken]);
  const { total, others, room, limited } = roomLeft(rows, stage, quantity, editing ? work.id : "");

  const price = parseRate(rate);
  const done = parsePieces(pieces);
  const earned = price != null && done != null ? nprText(payOf({ piecesDone: done, ratePerPiece: price })) : "";

  const touch = (fn) => (value) => { fn(value); setProblem({ field: "", message: "" }); };
  const say = (field, message) => { setProblem({ field, message }); setSaving(false); };

  async function submit(e) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem({ field: "", message: "" });

    let who = workerId;
    let newWorker = null;
    if (!editing && adding) {
      const name = newName.trim();
      if (!name) return say("name", "Enter the new worker's name.");
      if (nameTaken(workers, name)) return say("name", `There is already a worker called ${name}. Choose them from the list.`);
      newWorker = { name, phone: newPhone.trim() };
      who = "new";
    }
    const checked = checkWork({ workerId: editing ? work.workerId : who, rate, pieces, rows, stage, quantity, exceptId: editing ? work.id : "", needWorker: !editing });
    if (!checked.ok) return say(checked.field, checked.message);

    const res = await onSubmit({ workerId: editing ? work.workerId : who === "new" ? "" : who, newWorker, ratePerPiece: checked.value.ratePerPiece, piecesDone: checked.value.piecesDone });
    if (res?.ok) { onClose(); return; }
    say("", res?.message || "Could not save. Try again.");
  }

  async function takeOff() {
    if (saving) return;
    setSaving(true);
    const res = await onRemove(work);
    if (res?.ok) { onClose(); return; }
    setAsking(false);
    say("", res?.message || "Could not take them off. Try again.");
  }

  const title = advancing ? `Move to ${stage}` : editing ? work.workerName : `Hand over ${step}`;
  const subtitle = editing
    ? `${stage} · ${order.orderId}`
    : [order.orderId, order.customerName, `${quantity.toLocaleString()} pcs`].filter(Boolean).join(" · ");
  const submitText = advancing ? "Hand over and move on" : editing ? "Save" : "Hand over";
  const busyText = advancing ? "Moving on…" : "Saving…";
  const bad = (field) => problem.field === field;

  const footer = asking ? (
    <>
      <p className="pw-ask" role="alert">
        <b>Take {work.workerName} off {step}?</b> Their {Number(work.piecesDone).toLocaleString()} {plural(Number(work.piecesDone), "piece", "pieces")} stop counting for this order. The record of who did what stays.
      </p>
      <button type="button" className="ghost-button" onClick={() => setAsking(false)} disabled={saving}>Keep them</button>
      <button type="button" className="primary-button pw-danger" onClick={takeOff} disabled={saving}>{saving ? "Taking off…" : "Yes, take off"}</button>
    </>
  ) : (
    <>
      {editing && onRemove && (
        <div className="pr-ft-l">
          <button type="button" className="ghost-button pr-danger" onClick={() => setAsking(true)} disabled={saving}>Take off</button>
        </div>
      )}
      {problem.message && <p className="kmodal-msg kmodal-msg--err" role="alert">{problem.message}</p>}
      <button type="button" className="ghost-button" onClick={onClose} disabled={saving}>Cancel</button>
      <button type="submit" className="primary-button" disabled={saving}>{saving ? busyText : submitText}</button>
    </>
  );

  return (
    <Modal
      size="sm"
      className="pr-dlg pw-dlg"
      glass
      title={title}
      subtitle={subtitle}
      onClose={saving ? undefined : onClose}
      onSubmit={submit}
      footer={footer}
    >
      {advancing && (
        <p className="pw-intro">
          Before this order moves into {stage}, say who is doing the {step}, what each piece pays and how many are done so far. It does not move until this is saved.
        </p>
      )}

      <div className="kof">
        {!editing && (
          <div className="kof-f">
            {adding ? (
              <>
                <span className="kof-l">New worker<span className="kof-req" aria-hidden="true">*</span></span>
                <div className="pw-new">
                  <input
                    type="text" autoComplete="off" placeholder="Full name" aria-label="New worker's name" aria-invalid={bad("name") || undefined}
                    value={newName} onChange={(e) => touch(setNewName)(e.target.value)} maxLength={120}
                  />
                  <input
                    type="tel" autoComplete="off" placeholder="Phone (optional)" aria-label="New worker's phone"
                    value={newPhone} onChange={(e) => touch(setNewPhone)(e.target.value)} maxLength={40}
                  />
                </div>
                <button type="button" className="pr-link pw-swap" onClick={() => { setAdding(false); setProblem({ field: "", message: "" }); }}>Choose from the list instead</button>
              </>
            ) : (
              <>
                <label className="kof-l" htmlFor={fid("worker")}>Worker<span className="kof-req" aria-hidden="true">*</span></label>
                <Select
                  id={fid("worker")} label="Worker" value={workerId} onChange={touch(setWorkerId)}
                  options={options} placeholder={options.length ? "Choose a worker" : "Nobody on the list yet"} searchPlaceholder="Search workers"
                />
                {canAddWorker && (
                  <button type="button" className="pr-link pw-swap" onClick={() => { setAdding(true); setWorkerId(""); setProblem({ field: "", message: "" }); }}>
                    <Icons.Plus size={12} sw={2.2} aria-hidden="true" /> Not on the list? Add a new worker
                  </button>
                )}
              </>
            )}
            {!adding && options.length === 0 && !canAddWorker && (
              <span className="kfield-hint">No worker is free for this step. Workers are added on the Employees page.</span>
            )}
          </div>
        )}

        <label className="kof-f kof-c6 kof-h">
          <span className="kof-l">Price per piece (NPR)<span className="kof-req" aria-hidden="true">*</span></span>
          <input
            type="text" inputMode="decimal" autoComplete="off" placeholder="8.50" aria-invalid={bad("rate") || undefined}
            value={rate} onChange={(e) => touch(setRate)(e.target.value)}
          />
          <span className="kfield-hint">Set for this order. It can differ on the next one.</span>
        </label>
        <label className="kof-f kof-c6 kof-h">
          <span className="kof-l">Pieces done so far<span className="kof-req" aria-hidden="true">*</span></span>
          <input
            type="text" inputMode="numeric" autoComplete="off" placeholder="0" aria-invalid={bad("pieces") || undefined}
            value={pieces} onChange={(e) => touch(setPieces)(e.target.value)}
          />
          <span className="kfield-hint">
            {limited
              ? <>Out of {total.toLocaleString()} on the order{others > 0 ? ` · ${others.toLocaleString()} counted for the others` : ""} · room for {room.toLocaleString()}</>
              : "This order has no quantity set."}
          </span>
        </label>
      </div>

      <dl className={cn("pw-earn", !earned && "is-off")} aria-live="polite">
        <dt>Earned so far</dt>
        <dd>{earned || "—"}</dd>
        {earned && done != null && price != null && <dd className="pw-earn-sum">{done.toLocaleString()} × {nprText(price)}</dd>}
      </dl>
    </Modal>
  );
}
