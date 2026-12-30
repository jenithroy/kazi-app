/**
 * One brand: the numbers to ring and the calls so far on the left, what this call ended in on the right.
 */
import { useState } from "react";
import EditCard, { Field } from "../EditCard";
import { cn } from "../ui";
import CopyButton from "./CopyButton";
import { OUTCOMES, STATUS_LABEL, callDay, siteName, telHref } from "../../lib/coldCalls";

export default function CallDialog({ row, canEdit, onSave, onClose }) {
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const [callbackOn, setCallbackOn] = useState("");
  const dirty = Boolean(outcome || note.trim() || callbackOn);

  const main = (
    <>
      <ul className="ec-wide cc-numbers">
        {row.phones.map((n) => (
          <li key={n}>
            <strong>{n}</strong>
            {!n.startsWith("+") && <small>no country code</small>}
            <span className="cc-acts">
              <CopyButton text={n} />
              <a className="ghost-button" href={telHref(n)}>Call</a>
              {n.startsWith("+") && <a className="ghost-button" href={`https://wa.me/${telHref(n).replace(/\D/g, "")}`} target="_blank" rel="noreferrer">WhatsApp</a>}
            </span>
          </li>
        ))}
      </ul>
      <dl className="ec-kv ec-wide cc-kv">
        {row.website && <div><dt>Website</dt><dd><a href={row.website} target="_blank" rel="noreferrer">{siteName(row.website)}</a></dd></div>}
        {row.email && <div><dt>E-mail</dt><dd>{row.email} <CopyButton text={row.email} /></dd></div>}
        {row.place && <div><dt>Place</dt><dd>{row.place}</dd></div>}
      </dl>
      <div className="ec-wide">
        <p className="cc-label">Calls so far</p>
        {row.history.length === 0 ? <p className="cc-none">None yet.</p> : (
          <ul className="cc-history">
            {row.history.map((c) => (
              <li key={c.id}>
                <b>{STATUS_LABEL[c.outcome]}</b>
                <span>{[callDay(c.created_at), c.caller?.full_name].filter(Boolean).join(" · ")}</span>
                {c.note && <p>{c.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );

  const side = (
    <>
      <Field label="What happened" wide>
        <div className="cc-outcomes" role="group" aria-label="What happened">
          {OUTCOMES.map(([id, text]) => (
            <button key={id} type="button" className={cn("cc-outcome", outcome === id && "is-on")} aria-pressed={outcome === id} disabled={!canEdit} onClick={() => setOutcome(id)}>
              {text}
            </button>
          ))}
        </div>
      </Field>
      {outcome === "call_back" && (
        <Field label="Call back on" htmlFor="cc-back" wide>
          <input id="cc-back" type="date" value={callbackOn} onChange={(e) => setCallbackOn(e.target.value)} disabled={!canEdit} />
        </Field>
      )}
      <Field label="Note" htmlFor="cc-note" wide hint={outcome === "not_interested" ? "Saving also stops emails to this brand." : undefined}>
        <textarea id="cc-note" rows={5} value={note} onChange={(e) => setNote(e.target.value)} disabled={!canEdit} maxLength={2000} />
      </Field>
    </>
  );

  return (
    <EditCard
      title={row.name}
      subtitle={[STATUS_LABEL[row.status], row.place].filter(Boolean).join(" · ")}
      main={main} side={side} mainLabel="Brand" sideLabel="This call"
      canEdit={canEdit} dirty={dirty} submitLabel="Save call"
      onSave={async () => (outcome ? onSave(row, { outcome, note, callbackOn }) : { ok: false, message: "Choose what happened first." })}
      onClose={onClose}
    />
  );
}
