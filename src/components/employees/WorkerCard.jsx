import { useEffect, useId, useRef, useState } from "react";
import EditCard, { Field, KV, Seg, Tag } from "../EditCard";
import useCardForm from "../finance/cards/useCardForm";
import { enterAdvance, focusFirst } from "../finance/flow";
import { Avatar, cn, hueFromName } from "../ui";
import {
  PIECE_STAGES, dayText, nameTaken, nprText, payOf, totalPay, usualWork, workerForm,
} from "../../lib/pieceWork";
import { stageShort } from "../../lib/production";
import { createWorker, fetchWorkerWork, removeWorker, saveWorker } from "../../lib/pieceWorkWrites";
import "./employees.css";

const STATUS = [["Active", "Active"], ["Inactive", "Inactive"]];
const clean = (v) => String(v ?? "").trim();

/** What a worker has been handed so far, read when the card opens: order, step, pieces × price, and what it comes to. */
function WorkOnRecord({ workerId }) {
  const [state, setState] = useState({ loading: true, rows: [], error: "" });
  useEffect(() => {
    let live = true;
    fetchWorkerWork(workerId)
      .then((rows) => { if (live) setState({ loading: false, rows, error: "" }); })
      .catch((err) => {
        console.error("Failed to load a worker's work:", err);
        if (live) setState({ loading: false, rows: [], error: "Could not load their work. Close the card and open it again." });
      });
    return () => { live = false; };
  }, [workerId]);

  if (state.loading) return <p className="ec-note ec-wide">Loading their work…</p>;
  if (state.error) return <p className="ec-note ec-wide em-warn" role="alert">{state.error}</p>;
  if (!state.rows.length) return <p className="ec-note ec-wide">No work has been handed to them yet. It is handed over from an order's card in Production.</p>;
  return (
    <div className="ec-block ec-wide em-work">
      <span className="ec-cap">Work on record · {state.rows.length}</span>
      <ul className="em-work-list">
        {state.rows.map((w) => (
          <li key={w.id}>
            <span className="em-work-o"><b>{w.orderNo || "Order"}</b>{w.customerName ? ` · ${w.customerName}` : ""}</span>
            <span className="em-work-s">{stageShort(w.stage)}: {Number(w.piecesDone).toLocaleString()} × {nprText(w.ratePerPiece)} = <b>{nprText(payOf(w))}</b></span>
          </li>
        ))}
      </ul>
      <p className="em-work-total">In all, at the prices set on each order: <b>{nprText(totalPay(state.rows))}</b></p>
    </div>
  );
}

/**
 * One worker, in the card in the middle of the screen (EditCard): who they are, which steps they usually do, and, once they have been
 * handed work, what that comes to. With edit rights the same card saves a change, and a new worker is this card opened empty
 * (`row` is null). Workers are paid per piece and do not sign in, so there is nothing here about pay rates or logins: the price of a
 * piece is set per order, when the work is handed over in Production.
 *
 * Saving writes only what was changed (lib/pieceWorkWrites.js). A worker who has been handed work cannot be deleted (the database
 * refuses, and the card says why): they are made Inactive, which keeps their record and takes them out of the lists to choose from.
 *
 * `onSaved(res)`, `onCreated(res)` and `onRemoved(row)` are the page's, to look again and say what happened. `canSeeWork` is whether the
 * viewer may read piece work at all (Production or Orders): without it the card does not ask for it.
 */
export default function WorkerCard({ row, workers, canEdit, canSeeWork, onSaved, onCreated, onRemoved, onClose }) {
  const uid = useId();
  const id = (k) => `${uid}-${k}`;
  const root = useRef(null);
  const creating = !row;
  const ro = !canEdit;

  // the form as the card opened: a save writes what differs from it, so a field somebody else changed meanwhile is not put back
  const [first] = useState(() => workerForm(row));
  const { form, set, dirty } = useCardForm(first);
  const type = (k) => (e) => set({ [k]: e.target.value });

  useEffect(() => { if (creating) focusFirst(root.current?.closest("form"), "[data-first]"); }, [creating]);

  const toggleStep = (stage) => set((f) => ({ stages: f.stages.includes(stage) ? f.stages.filter((s) => s !== stage) : [...f.stages, stage] }));

  async function save() {
    if (!canEdit) return { ok: false, message: "You can look at this, but changing it is for people who can edit Employees or Production." };
    if (nameTaken(workers, form.name, row?.id)) {
      return { ok: false, message: `There is already a worker called ${clean(form.name)}. If this is a different person, add something to tell them apart, like “Ram (cutter)”.` };
    }
    const res = creating ? await createWorker(form) : await saveWorker(row, first, form);
    if (!res.ok) return res;
    if (creating) await onCreated(res);
    else await onSaved(res);
    return { ok: true };
  }

  async function remove() {
    if (!canEdit) return { ok: false, message: "You can look at this, but changing it is for people who can edit Employees or Production." };
    const res = await removeWorker(row);
    if (!res.ok) return res;
    await onRemoved(row);
    return { ok: true };
  }

  // Enter moves to the next field and Enter in the last one saves
  const flow = { onKeyDown: (e) => enterAdvance(e, () => e.target.closest("form")?.requestSubmit()) };

  const main = (
    <div className="em-flow" ref={root} {...flow}>
      <Field label="Full name *" htmlFor={id("name")} wide hint={creating ? "Two people with the same name need something to tell them apart, like “Ram (cutter)”." : undefined}>
        <input id={id("name")} data-first type="text" autoComplete="off" value={form.name} placeholder="Worker's full name" disabled={ro} maxLength={120} onChange={type("name")} />
      </Field>
      <Field label="Phone" htmlFor={id("phone")}>
        <input id={id("phone")} type="text" inputMode="tel" autoComplete="off" value={form.phone} placeholder="98…" disabled={ro} maxLength={40} onChange={type("phone")} />
      </Field>
      <Field label="Status" labelId={id("status")} hint={form.status === "Inactive" ? <span role="status">They are not offered when work is handed over. Their record stays.</span> : undefined}>
        <Seg label="Status" value={form.status} onChange={(v) => set({ status: v })} options={STATUS} disabled={ro} />
      </Field>
      <Field label="Usually works at" labelId={id("steps")} wide hint={form.stages.length ? undefined : "None chosen: they are offered for every step."}>
        <div className="em-days" role="group" aria-labelledby={id("steps")}>
          {PIECE_STAGES.map((s) => (
            <button
              key={s} type="button" className={cn(form.stages.includes(s) && "is-on")} aria-pressed={form.stages.includes(s)}
              disabled={ro} onClick={() => toggleStep(s)}
            >
              {stageShort(s)}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Notes" htmlFor={id("notes")} wide>
        <textarea id={id("notes")} rows={3} value={form.notes} placeholder="Anything worth knowing: skills, machine, how they are paid…" disabled={ro} maxLength={1000} onChange={type("notes")} />
      </Field>
    </div>
  );

  const side = creating ? (
    <>
      <p className="ec-note ec-wide">
        <b>Paid per piece.</b> A worker does not sign in. They are handed a step of an order from its card in Production (Cutting, Stitching or Finishing &amp; Pressing), where the price of a piece for that order is set and the pieces done are counted.
      </p>
      <p className="ec-note ec-wide">Everyone who can edit Employees or Production can add and change workers.</p>
    </>
  ) : (
    <>
      <div className="em-id ec-wide">
        <Avatar name={row.name} src={null} hue={hueFromName(row.name)} size={52} />
        <span>
          <b>{row.name}</b>
          <small>{usualWork(row)}</small>
        </span>
      </div>
      <KV
        rows={[
          ["Status", <Tag key="s" tone={row.status === "Inactive" ? "bad" : "good"}>{row.status === "Inactive" ? "Inactive" : "Active"}</Tag>],
          ["Phone", row.phone || "—"],
          ["Added", row.createdAt ? <>{dayText(row.createdAt)}{row.createdBy ? <small> · by {row.createdBy}</small> : null}</> : "—"],
          ["Last changed", row.updatedAt ? <>{dayText(row.updatedAt)}{row.updatedBy ? <small> · by {row.updatedBy}</small> : null}</> : "—"],
        ]}
      />
      {canSeeWork && <WorkOnRecord workerId={row.id} />}
    </>
  );

  return (
    <EditCard
      className="em-card"
      title={creating ? "New worker" : row.name}
      subtitle={creating ? "Paid per piece" : `Paid per piece · ${usualWork(row)}`}
      canEdit={canEdit}
      creating={creating}
      main={main}
      side={side}
      mainLabel="Details"
      sideLabel={creating ? "About" : "Work"}
      dirty={dirty}
      submitLabel={creating ? "Add worker" : "Save changes"}
      savingLabel={creating ? "Adding…" : "Saving…"}
      onSave={save}
      onDelete={creating ? undefined : remove}
      deleteName={creating ? undefined : row.name}
      deleteNote="A worker who has been handed work cannot be deleted: make them Inactive instead, which keeps their record."
      onClose={onClose}
    />
  );
}
