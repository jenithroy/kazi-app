/**
 * The left of the Mail screen, like Gmail's: the folders with their counts, then the mailboxes (each with its colour, whether it is connected,
 * and how many it has sent against its limit; pressing one shows only its mail), a button to connect another and a gear for their settings.
 *
 * Below 1100px wide the folders become a row of chips along the top of the screen (FolderChips) and the mailboxes are chosen in the search
 * filter; their settings still open from the gear there.
 */
import { Icons, cn } from "../ui";
import { effectiveDailyLimit } from "../../../worker/lib/outreach/schedule.js";
import { FOLDERS } from "./mailModel";
import { FolderIcon, PlugIcon } from "./mailIcons";
import { MAILBOX_STATUS } from "./parts";

const STATUS_TONE = { active: "good", paused: "warn", error: "bad", disconnected: "mute" };

/** "Connected · 3 of 40 sent today" (the count is the last 24 hours, which is what the limit counts). */
export function mailboxLine(mailbox, sent, now) {
  const label = MAILBOX_STATUS[mailbox.status]?.label ?? mailbox.status;
  if (!["active", "paused"].includes(mailbox.status)) return label;
  return `${label} · ${sent[mailbox.id] ?? 0} of ${effectiveDailyLimit(mailbox, now)} sent today`;
}

const countOf = (counts, id) => (counts ? counts[id] ?? 0 : null);

function Count({ counts, id }) {
  const value = countOf(counts, id);
  return <span className="otr-mail-count otr-num">{value === null ? "" : value > 0 ? value.toLocaleString("en-GB") : ""}</span>;
}

/** The accent number on the Replied folder: replies nobody has dealt with, the same number as the badge on Mail. */
function Unhandled({ counts }) {
  const value = counts?.replied_unhandled ?? 0;
  if (!value) return null;
  return (
    <span className="otr-mail-new">
      {value.toLocaleString("en-GB")}
      <span className="sr-only"> to handle</span>
    </span>
  );
}

export function FolderChips({ folder, onFolder, counts, onSettings }) {
  return (
    <nav className="otr-mail-chips-bar" aria-label="Mail folders">
      {FOLDERS.map((item) => (
        <button
          key={item.id}
          type="button"
          className={cn("otr-mail-fchip", folder === item.id && "is-on")}
          aria-current={folder === item.id ? "page" : undefined}
          onClick={() => onFolder(item.id)}
        >
          {item.label}
          {item.id === "replied" ? <Unhandled counts={counts} /> : <Count counts={counts} id={item.id} />}
        </button>
      ))}
      <button type="button" className="otr-mail-fchip otr-mail-fchip--gear" onClick={() => onSettings("open")} aria-label="Mailbox settings">
        <Icons.Settings size={15} aria-hidden="true" /> Mailboxes
      </button>
    </nav>
  );
}

export default function MailSidebar({ folder, onFolder, counts, mailboxes, mailboxError, sent, colors, activeMailbox, onMailbox, onSettings, onConnect, canEdit, now }) {
  return (
    <aside className="otr-mail-side" aria-label="Mail">
      <h2 className="otr-mail-title">Mail</h2>
      <nav aria-label="Folders">
        <ul className="otr-mail-folders">
          {FOLDERS.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={cn("otr-mail-folder", folder === item.id && "is-on")}
                aria-current={folder === item.id ? "page" : undefined}
                title={item.help}
                onClick={() => onFolder(item.id)}
              >
                <FolderIcon id={item.id} size={16} aria-hidden="true" />
                <span className="otr-mail-folder-name">{item.label}</span>
                {item.id === "replied" && <Unhandled counts={counts} />}
                <Count counts={counts} id={item.id} />
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="otr-mail-side-h">
        <h3>Mailboxes</h3>
        <button type="button" className="otr-icon-btn" onClick={() => onSettings("open")} aria-label="Mailbox settings" title="Mailbox settings">
          <Icons.Settings size={16} aria-hidden="true" />
        </button>
      </div>
      {mailboxes === null ? (
        <p className="otr-mail-side-note">{mailboxError ? "Couldn't load the mailboxes." : "Loading…"}</p>
      ) : mailboxes.length === 0 ? (
        <p className="otr-mail-side-note">No mailbox is connected yet.</p>
      ) : (
        <ul className="otr-mail-mbxs">
          {mailboxes.map((mailbox) => {
            const active = activeMailbox === mailbox.id;
            return (
              <li key={mailbox.id} className={cn("otr-mail-mbx", active && "is-on")}>
                <button
                  type="button"
                  className="otr-mail-mbx-main"
                  aria-pressed={active}
                  onClick={() => onMailbox(active ? "" : mailbox.id)}
                  title={active ? "Showing only this mailbox. Press to show all." : "Show only the mail from this mailbox"}
                >
                  <span className="otr-mail-mbx-dot" style={{ background: colors.get(mailbox.id) }} aria-hidden="true" />
                  <span className="otr-mail-mbx-text">
                    <span className="otr-mail-mbx-email otr-trunc">{mailbox.email}</span>
                    <span className="otr-mail-mbx-sub" title="Emails sent in the last 24 hours, against the daily limit">
                      <span className={cn("otr-status-dot", `is-${STATUS_TONE[mailbox.status] ?? "mute"}`)} aria-hidden="true" />
                      {mailboxLine(mailbox, sent, now)}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="otr-icon-btn otr-mail-mbx-gear"
                  onClick={() => onSettings(mailbox.id)}
                  aria-label={`Settings for ${mailbox.email}`}
                  title="Settings"
                >
                  <Icons.Settings size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && (
        <button type="button" className="otr-mail-connect" onClick={onConnect}>
          <PlugIcon size={15} aria-hidden="true" /> Connect a mailbox
        </button>
      )}
    </aside>
  );
}
