/**
 * Settings for the Outreach page, in a panel from the right: Mailboxes (connect, limits, warm-up: MailboxesManager.jsx), Sending (approval, the
 * follow-ups), Sender and AI, and the way to the screens that are only needed now and then. The sender is for directors and system admins, as in
 * the database. The AI is this computer's own, and anyone who can edit Outreach may turn it on (LocalAiPanel.jsx).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import Modal from "../Modal";
import { saveLetterSettings } from "../../lib/outreach/lettersApi";
import { cn } from "../ui";
import { Button, Field, Notice, inputClass } from "./ui";
import { outreachPath, useOutreach } from "./OutreachShell";
import MailboxesPanel from "./MailboxesManager";
import LocalAiPanel from "./LocalAiPanel";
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

function Sending({ data }) {
  const room = capacity(data.mailboxes);
  return (
    <div className="otr-stack">
      <p className="otr-p0"><span className="otr-strong">You approve every email.</span> The AI that writes them is small and can get things wrong, so no draft goes out unread.</p>
      {room.perDay > 0 && <p className="otr-p0 otr-small otr-muted">Your mailboxes can send {room.perDay} emails a day at full limit. With two follow-ups each, that is about {room.brandsPerDay} new brands a day. Connect more mailboxes to do more.</p>}
      {data.autopilot.sequence_id && <Link className="otr-link" to={`${outreachPath("follow-up")}?id=${data.autopilot.sequence_id}`}>Edit the follow-ups and sending hours</Link>}
    </div>
  );
}

function SenderAndAi({ data, onChanged }) {
  const { isAdmin, canEdit } = useOutreach();
  const { busy, error, save } = useSave(onChanged);
  const { settings } = data;
  const [form, setForm] = useState({ sender_name: settings.sender_name ?? "", sender_company: settings.sender_company ?? "", write_letters: Boolean(settings.write_letters) });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const valid = form.sender_name.trim() !== "";
  const first = form.sender_name.trim().split(/\s+/)[0].toLowerCase();
  const others = data.mailboxes.filter((mailbox) => mailbox.status === "active" && first && mailbox.from_name.trim().split(/\s+/)[0].toLowerCase() !== first);
  return (
    <div className="otr-stack">
    <form className="otr-stack" onSubmit={(event) => { event.preventDefault(); if (valid) save(() => saveLetterSettings({ ...form, sender_name: form.sender_name.trim(), sender_company: form.sender_company.trim() })); }}>
      {error && <Notice tone="error">{error}</Notice>}
      {!isAdmin && <Notice>Only directors and system admins can change these.</Notice>}
      <Field id="bd-sender" label="Emails are signed by"><input id="bd-sender" className={inputClass} value={form.sender_name} maxLength={80} onChange={set("sender_name")} disabled={!isAdmin} /></Field>
      {others.length > 0 && <Notice tone="warn">{others.map((mailbox) => mailbox.email).join(", ")} {others.length === 1 ? "has" : "have"} a different sender name. Set it to match in Mailboxes, or the name on the email won&rsquo;t be the name at the bottom of it.</Notice>}
      <Field id="bd-company" label="Company"><input id="bd-company" className={inputClass} value={form.sender_company} maxLength={80} onChange={set("sender_company")} disabled={!isAdmin} /></Field>
      <label className="otr-check"><input type="checkbox" checked={form.write_letters} onChange={set("write_letters")} disabled={!isAdmin} /><span>Also write a printed letter<small>For brands with a postal address. You print and post them from Printed letters.</small></span></label>
      {isAdmin && <div><Button type="submit" variant="primary" busy={busy} disabled={!valid}>Save</Button></div>}
    </form>
    {canEdit && <LocalAiPanel />}
    </div>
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
        {chosen === "sending" && <Sending data={data} />}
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
