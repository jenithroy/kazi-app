/**
 * Why a payment went out. The bank has already said how much and when, so this card asks only what it was for: pick one of five
 * answers, say why, save. An expense also takes its category. What the answer does to the books is said before it is saved
 * (lib/bankReasons.js), and records of the same amount already in Finance are shown so one is not entered twice.
 *
 * "Save and next" goes straight on to the next payment still waiting, so a stack of them is cleared without closing the card.
 */
import { useEffect, useId, useRef, useState } from "react";
import EditCard, { Field, KV } from "../../EditCard";
import Select from "../../Select";
import { useFin } from "../FinanceContext";
import { useMoney } from "../parts";
import useCardForm from "./useCardForm";
import { enterAdvance, focusFirst, thenAdvance } from "../flow";
import { explainBankPayment } from "../../../lib/financeWrites";
import { EXPENSE_CATEGORIES, bankText } from "../../../lib/finance";
import { REASON_KINDS, reasonEffect, sameAmountRecords } from "../../../lib/bankReasons";

const CATEGORIES = EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }));

export default function ExplainCard({ txn, waiting, nextId, onNext, onClose }) {
  const { profile, canEditTab, reload, show, allMatch, allExpenses, allPurchases } = useFin();
  const money = useMoney();
  const uid = useId();
  const root = useRef(null);
  const next = useRef(true);                                    // go on to the next one after saving
  const allowed = REASON_KINDS.filter((k) => canEditTab(k.tab));
  const editable = canEditTab("bank") && allowed.length > 0;
  const { form, set, dirty } = useCardForm(() => ({ kind: allowed[0]?.id || "expense", category: "", reason: "" }));
  const [busy, setBusy] = useState(false);
  useEffect(() => { focusFirst(root.current?.closest("form")); }, []);

  const [day, time] = String(txn.date || "").split(" ");
  const amount = Number(txn.amount) || 0;
  const words = bankText(txn);
  const alike = sameAmountRecords(txn, { match: allMatch, expenses: allExpenses, purchases: allPurchases });

  async function save() {
    const goOn = next.current;
    next.current = true;
    if (busy) return { ok: true, keepOpen: true };
    if (form.kind === "expense" && !form.category) return { ok: false, message: "Pick a category." };
    if (!form.reason.trim()) return { ok: false, message: "Say why the payment was made." };
    setBusy(true);
    const res = await explainBankPayment({ txn, kind: form.kind, category: form.category, reason: form.reason, profile });
    if (!res.ok) { setBusy(false); return res; }
    await reload();
    if (goOn && nextId) onNext(nextId);
    else onClose();
    return { ok: true, keepOpen: true };
  }

  const submitAndClose = () => { next.current = false; };
  const flow = { onKeyDown: (e) => enterAdvance(e, () => e.target.closest("form")?.requestSubmit()) };

  // the five answers are one radio group: Tab stops on the chosen one, the arrow keys change it, Enter moves on
  function arrows(e) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = allowed.findIndex((k) => k.id === form.kind);
    const to = allowed[(at + step + allowed.length) % allowed.length].id;
    set({ kind: to });
    e.currentTarget.querySelector(`[data-kind="${to}"]`)?.focus();
  }

  const main = (
    <div className="fn-flow" ref={root} {...flow}>
      <div className="ec-f ec-wide">
        <span className="ec-lbl" id={`${uid}-what`}>What was it?</span>
        <div className="fn-kinds" role="radiogroup" aria-labelledby={`${uid}-what`} onKeyDown={arrows}>
          {REASON_KINDS.map((k) => {
            const can = allowed.includes(k);
            const on = form.kind === k.id;
            return (
              <button
                key={k.id} type="button" role="radio" aria-checked={on} data-kind={k.id} data-flow={on ? "" : undefined}
                tabIndex={on ? 0 : -1} className={`fn-kind${on ? " is-on" : ""}`} disabled={!editable || !can}
                title={can ? undefined : "Your position may not add this kind of record."}
                onClick={() => set({ kind: k.id })}
              >
                <b>{k.label}</b><small>{k.hint}</small>
              </button>
            );
          })}
        </div>
      </div>
      {form.kind === "expense" && (
        <Field label="Category" htmlFor={`${uid}-cat`} wide>
          <Select id={`${uid}-cat`} label="Category" value={form.category} placeholder="Pick a category" onChange={thenAdvance((v) => set({ category: v }))} options={CATEGORIES} disabled={!editable} />
        </Field>
      )}
      <Field label="Why was it made?" htmlFor={`${uid}-why`} wide>
        <input id={`${uid}-why`} type="text" value={form.reason} placeholder="e.g. Taxi to the dyer with the fabric rolls" disabled={!editable} maxLength={300} onChange={(e) => set({ reason: e.target.value })} />
      </Field>
    </div>
  );

  const side = (
    <div className="fn-flow" {...flow}>
      <div className="ec-block ec-wide">
        <span className="ec-cap">Money out, from the bank</span>
        <div className="ec-fig ec-bad">− {money(amount)}</div>
      </div>
      <KV rows={[
        ["Date", show(day)],
        ...(time ? [["Time", time]] : []),
        ["Balance after it", money(Number(txn.balance) || 0)],
      ]} />
      {words && <div className="ec-block ec-wide fn-given"><span className="ec-cap">The bank’s note</span><p>{words}</p></div>}
      <p className="ec-note ec-wide" role="status">{reasonEffect(form.kind, form.category)}</p>
      {alike.length > 0 && (
        <div className="ec-block ec-wide fn-alike">
          <span className="ec-cap">Same amount already entered</span>
          <ul>{alike.map((r) => <li key={r.id}><b>{r.what}</b><small>{show(r.date)} · paid by {r.paid}</small></li>)}</ul>
          <p className="ec-note">If one of these is this payment, don’t add it again: set it to Paid by Bank and it matches by itself, or choose Supplier bill.</p>
        </div>
      )}
    </div>
  );

  return (
    <EditCard
      title="Why was this paid?"
      subtitle={`${show(day)} · out ${money(amount)}${waiting > 1 ? ` · ${waiting} waiting` : ""}`}
      main={main} side={side} canEdit={editable} dirty={dirty && !busy} sideLabel="The payment"
      onClose={onClose} onSave={save}
      submitLabel={nextId ? "Save and next" : "Save"}
      footerExtra={editable && nextId ? <button type="submit" className="ghost-button" onClick={submitAndClose}>Save and close</button> : null}
    />
  );
}
