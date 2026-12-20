/**
 * The mailbox settings, in a panel that slides in from the right of the Mail screen (a bottom sheet on a phone): connect a Google account,
 * and for each mailbox its sender name, signature, daily limit, warm-up, gaps, pause and disconnect. What is inside is MailboxesManager.jsx;
 * who may change which mailbox is its rule (your own, or any if you are a director or system admin), mirrored from the database.
 *
 * It is the app's own glass Modal, so it brings Escape to close, a trapped Tab and the way back to what opened it. The Modal sits outside the
 * page, where the `--kb-*` colours do not reach, so everything inside carries `.otr-dialog` (outreach.css draws it from `--ink-*`).
 */
import Modal from "../Modal";
import MailboxesPanel from "./MailboxesManager";

export default function MailboxDrawer({ onClose, mailboxes, sent, error, onSaved, onReload, focusId }) {
  return (
    <Modal
      glass
      size="drawer"
      title="Mailboxes"
      subtitle="The Google Workspace accounts Outreach sends from. Emails sit in your Sent folder and replies arrive in your inbox as usual."
      onClose={onClose}
    >
      <div className="otr-dialog">
        <MailboxesPanel mailboxes={mailboxes} sent={sent} error={error} onSaved={onSaved} onReload={onReload} focusId={focusId} />
      </div>
    </Modal>
  );
}
