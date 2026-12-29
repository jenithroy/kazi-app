/**
 * One lead: who they are and what they asked for on the left, what the team is doing about it on the right.
 * A request from a website form shows what the website sent (items, artwork, design), the same panel an order shows.
 */
import { useState } from "react";
import EditCard, { Field, Seg } from "../EditCard";
import WebOrderPanel from "../production/WebOrderPanel";
import { phoneLinks } from "../../lib/metaCalc";
import { mailtoHref } from "../../lib/webOrders";
import { SITE_LABEL, SOURCE_LABEL, STATUSES, leadName, when } from "../../lib/leads";

const nice = (key) => String(key).replace(/_/g, " ");

export default function LeadDialog({ lead, canEdit, canOrder, onSave, onDelete, onOrder, onOpenSales, onClose }) {
  const [status, setStatus] = useState(lead.status);
  const [notes, setNotes] = useState(lead.notes);
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState("");

  const mail = mailtoHref(lead.email);
  const { wa, tel } = phoneLinks(lead.phone);
  const sent = lead.web && (lead.web.items?.length || lead.web.files?.length) ? lead.web : null;
  const answers = Object.entries(lead.answers || {});
  // the website's own panel already says who they are and what they want, so those rows are not said twice
  const facts = [
    ...(sent ? [] : [["Name", lead.name], ["Company", lead.company], ["E-mail", lead.email], ["Phone", lead.phone], ["City", lead.city], ["Wants", lead.summary], ["Pieces", lead.quantity]]),
    ["Page", lead.web?.page], ["Campaign", lead.campaign], ["Ad", lead.ad],
  ].filter(([, value]) => value);
  const changed = status !== lead.status || notes !== lead.notes;

  async function makeOrder() {
    setMaking(true);
    setFailed("");
    // a note typed just now is kept: it is saved before the order is made
    const saved = notes !== lead.notes ? await onSave(lead, { status: lead.status, notes }) : { ok: true };
    const res = saved.ok ? await onOrder(lead) : saved;
    if (res.ok) onClose();
    else { setFailed(res.message); setMaking(false); }
  }

  const main = (
    <>
      {(mail || tel) && (
        <div className="ec-wide ld-links">
          {mail && <a className="ghost-button" href={mail}>E-mail</a>}
          {tel && <a className="ghost-button" href={`tel:${tel}`}>Call</a>}
          {wa && <a className="ghost-button" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">WhatsApp</a>}
        </div>
      )}
      {facts.length > 0 && (
        <dl className="ec-kv ec-wide ld-kv">
          {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
      {lead.message && !sent && (
        <div className="ec-wide">
          <p className="ld-label">Message</p>
          <p className="ld-msg">{lead.message}</p>
        </div>
      )}
      {sent && <div className="ec-wide pr-dlg"><WebOrderPanel order={{ web: sent }} /></div>}
      {answers.length > 0 && (
        <div className="ec-wide">
          <p className="ld-label">Form answers</p>
          <dl className="ec-kv ld-kv">
            {answers.map(([k, v]) => <div key={k}><dt>{nice(k)}</dt><dd>{typeof v === "object" ? JSON.stringify(v) : String(v || "—")}</dd></div>)}
          </dl>
        </div>
      )}
    </>
  );

  const side = (
    <>
      <Field label="Status" wide>
        <Seg value={status} onChange={setStatus} options={STATUSES} label="Lead status" disabled={!canEdit} />
      </Field>
      <Field label="Notes" htmlFor="ld-notes" wide hint={lead.table === "leads" && !lead.orderId ? "Create order puts it on the Sales page, waiting to be sent to production." : undefined}>
        <textarea id="ld-notes" rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canEdit} maxLength={4000} />
      </Field>
      {failed && <p className="ec-wide kmodal-msg kmodal-msg--err" role="alert">{failed}</p>}
    </>
  );

  const extra = lead.orderId ? (
    <button type="button" className="ghost-button" onClick={onOpenSales}>Open Sales</button>
  ) : lead.table === "leads" && canOrder ? (
    <button type="button" className="ghost-button" onClick={makeOrder} disabled={making}>{making ? "Creating…" : "Create order"}</button>
  ) : null;

  return (
    <EditCard
      title={leadName(lead)}
      subtitle={[lead.ref, SITE_LABEL[lead.site], SOURCE_LABEL[lead.source], when(lead.at)].filter(Boolean).join(" · ")}
      main={main} side={side} mainLabel="Lead" sideLabel="Follow up"
      canEdit={canEdit} dirty={changed}
      footerExtra={extra}
      onSave={() => onSave(lead, { status, notes })}
      onDelete={lead.table === "leads" ? () => onDelete(lead) : undefined}
      deleteName={leadName(lead)}
      onClose={onClose}
    />
  );
}
