/**
 * Settings for the Outreach page, in a panel from the right: Mailboxes (connect, limits, warm-up: MailboxesManager.jsx), Sending (who approves, the
 * follow-ups), Sender and AI, and the way to the screens that are only needed now and then. Sender and AI are for directors and system admins, as in the database.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import Modal from "../Modal";
import { saveLetterSettings } from "../../lib/outreach/lettersApi";
import { setAutopilot } from "../../lib/outreach/pipelineApi";
import { cn } from "../ui";
import { Button, Field, Notice, inputClass } from "./ui";
import { outreachPath, useOutreach } from "./OutreachShell";
import MailboxesPanel from "./MailboxesManager";
import { capacity } from "./boardModel";

const TABS = [
  { id: "mailboxes", label: "Mailboxes" },
  { id: "sending", label: "Sending" },
  { id: "ai", label: "Sender and AI" },
  { id: "more", label: "More" },
];

function useSave(onChanged) {
  const { notify } = useOutreach();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async (task) => {
    setBusy(true);
    setError(null);
    try {
      await task();
      notify("Saved.");
      await onChanged();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, save };
}

function Sending({ data, onChanged }) {
  const { canEdit } = useOutreach();
  const { busy, error, save } = useSave(onChanged);
  const [all, setAll] = useState(data.autopilot.review_all);
  const [first, setFirst] = useState(String(data.autopilot.review_first));
  const count = Number(first);
  const valid = first.trim() !== "" && Number.isInteger(count) && count >= 0 && count <= 1000;
  const room = capacity(data.mailboxes);
  return (
    <form className="otr-stack" onSubmit={(event) => { event.preventDefault(); if (valid) save(() => setAutopilot({ reviewFirst: count, reviewAll: all })); }}>
      {error && <Notice tone="error">{error}</Notice>}
      <fieldset className="otr-bd-plain" disabled={!canEdit}>
        <legend className="otr-label">Who approves emails</legend>
        <label className="otr-check"><input type="radio" name="review" checked={!all} onChange={() => setAll(false)} /><span>Me at first, then automatically<small>Drafts that break a rule always wait for you.</small></span></label>
        <label className="otr-check"><input type="radio" name="review" checked={all} onChange={() => setAll(true)} /><span>Me, every time</span></label>
      </fieldset>
      {!all && (
        <Field id="bd-first" label="Emails I approve before it goes on by itself" error={valid ? null : "Use a whole number from 0 to 1,000."}>
          <input id="bd-first" type="number" min="0" max="1000" className={inputClass} value={first} onChange={(event) => setFirst(event.target.value)} disabled={!canEdit} />
        </Field>
      )}
      {canEdit && <div><Button type="submit" variant="primary" busy={busy} disabled={!valid}>Save</Button></div>}
      {room.perDay > 0 && <p className="otr-p0 otr-small otr-muted">Your mailboxes can send {room.perDay} emails a day at full limit. With two follow-ups each, that is about {room.brandsPerDay} new brands a day. Connect more mailboxes to do more.</p>}
      {data.autopilot.sequence_id && <Link className="otr-link" to={`${outreachPath("follow-up")}?id=${data.autopilot.sequence_id}`}>Edit the follow-ups and sending hours</Link>}
    </form>
  );
}

function SenderAndAi({ data, onChanged }) {
  const { isAdmin } = useOutreach();
  const { busy, error, save } = useSave(onChanged);
  const { settings } = data;
  const [form, setForm] = useState({ sender_name: settings.sender_name ?? "", sender_company: settings.sender_company ?? "", model: settings.model ?? "", daily_ai_limit: String(settings.daily_ai_limit), write_letters: Boolean(settings.write_letters) });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const limit = Number(form.daily_ai_limit);
  const valid = form.sender_name.trim() !== "" && Number.isInteger(limit) && limit >= 1 && limit <= 20000;
  const first = form.sender_name.trim().split(/\s+/)[0].toLowerCase();
  const others = data.mailboxes.filter((mailbox) => mailbox.status === "active" && first && mailbox.from_name.trim().split(/\s+/)[0].toLowerCase() !== first);
  return (
    <form className="otr-stack" onSubmit={(event) => { event.preventDefault(); if (valid) save(() => saveLetterSettings({ ...form, sender_name: form.sender_name.trim(), sender_company: form.sender_company.trim(), model: form.model.trim(), daily_ai_limit: limit })); }}>
      {error && <Notice tone="error">{error}</Notice>}
      {!isAdmin && <Notice>Only directors and system admins can change these.</Notice>}
      <Field id="bd-sender" label="Emails are signed by"><input id="bd-sender" className={inputClass} value={form.sender_name} maxLength={80} onChange={set("sender_name")} disabled={!isAdmin} /></Field>
      {others.length > 0 && <Notice tone="warn">{others.map((mailbox) => mailbox.email).join(", ")} {others.length === 1 ? "has" : "have"} a different sender name. Set it to match in Mailboxes, or the name on the email won&rsquo;t be the name at the bottom of it.</Notice>}
      <Field id="bd-company" label="Company"><input id="bd-company" className={inputClass} value={form.sender_company} maxLength={80} onChange={set("sender_company")} disabled={!isAdmin} /></Field>
      <Field id="bd-limit" label="Most AI requests a day" hint={`Used today: ${data.aiCalls.toLocaleString("en-GB")}. OpenRouter's free models allow 50 a day, or 1,000 once you have bought $10 of credit. Paid models have no daily cap. An email takes about 2 or 3.`}>
        <input id="bd-limit" type="number" min="1" max="20000" className={inputClass} value={form.daily_ai_limit} onChange={set("daily_ai_limit")} disabled={!isAdmin} />
      </Field>
      <Field id="bd-model" label="AI model" hint="An OpenRouter model id. If it is busy, the fallback models are tried."><input id="bd-model" className={cn(inputClass, "otr-input--mono")} value={form.model} onChange={set("model")} disabled={!isAdmin} /></Field>
      <label className="otr-check"><input type="checkbox" checked={form.write_letters} onChange={set("write_letters")} disabled={!isAdmin} /><span>Also write a printed letter<small>For brands with a postal address. You print and post them from Printed letters.</small></span></label>
      {isAdmin && <div><Button type="submit" variant="primary" busy={busy} disabled={!valid}>Save</Button></div>}
    </form>
  );
}

const MORE = [
  { to: "mail", label: "Mail", hint: "Every conversation, with filters" },
  { to: "prospects", label: "All brands as a table", hint: "Tags, bulk changes, delete" },
  { to: "follow-ups", label: "Follow ups", hint: "The autopilot's emails, and any you run by hand" },
  { to: "do-not-contact", label: "Do not contact", hint: "Addresses and domains that are never emailed" },
  { to: "letters", label: "Printed letters", hint: "Handwriting, QR code and print pack" },
];

export default function BoardSettings({ tab, data, onTab, onClose, onChanged }) {
  const chosen = TABS.some((item) => item.id === tab) ? tab : "mailboxes";
  return (
    <Modal glass size="drawer" title="Outreach settings" onClose={onClose}>
      <div className="otr-dialog otr-bd-panel">
        <div className="otr-chips" role="group" aria-label="Settings">
          {TABS.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.id === chosen} className={cn("otr-chip", item.id === chosen && "is-on")} onClick={() => onTab(item.id)}>{item.label}</button>
          ))}
        </div>
        {chosen === "mailboxes" && <MailboxesPanel mailboxes={data.mailboxes} sent={data.sent} error={null} onSaved={onChanged} onReload={onChanged} />}
        {chosen === "sending" && <Sending data={data} onChanged={onChanged} />}
        {chosen === "ai" && <SenderAndAi data={data} onChanged={onChanged} />}
        {chosen === "more" && (
          <ul className="otr-bd-links">
            {MORE.map((item) => <li key={item.to}><Link className="otr-link" to={outreachPath(item.to)}>{item.label}</Link><span className="otr-small otr-muted">{item.hint}</span></li>)}
          </ul>
        )}
      </div>
    </Modal>
  );
}
