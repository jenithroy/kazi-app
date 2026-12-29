/**
 * The conversations, one row each, like Gmail's list: a tick box, a dot in the colour of the mailbox it was sent from, who it went to and their
 * company, the subject with the start of the latest message in grey, small labels (Replied, Followed up ×2, Bounced, Opted out, Waiting…) and
 * the time (clock time today, "8 Jan" this year, with the year before that). A reply nobody has handled yet is bold, like an unread email.
 *
 * Pointing at a row shows three quick actions (Mark as handled, Stop follow ups, Do not contact) in place of the time. On a touch screen
 * they are left out and the same things are on the conversation.
 *
 * Keyboard: the row that has the focus ("active") is the one tab stop of the list; the screen moves it with the arrow keys and j / k, opens it
 * with Enter, ticks it with x. Each row's open button is a real button, so a screen reader reads the whole row as its name.
 */
import { Icons, cn } from "../ui";
import { Badge } from "./ui";
import { BanIcon, StopIcon } from "./mailIcons";
import { NO_MAILBOX_COLOR, canStop, formatMailTime, hasUnhandledReply, recipientName, rowChips } from "./mailModel";

const SKELETON_ROWS = 7;

function Row({ row, selected, current, active, color, now, canEdit, onToggle, onOpen, onActive, registerRow, actions }) {
  const unhandled = hasUnhandledReply(row);
  const name = recipientName(row);
  const chips = rowChips(row).slice(0, 3);
  const subject = row.subject || (row.emails_sent ? "(no subject)" : "Not sent yet");
  const showHandled = canEdit && unhandled;
  const showStop = canEdit && canStop(row);
  const showBlock = canEdit && row.prospect_email && !row.suppressed;
  const tab = active ? 0 : -1;

  return (
    <li className={cn("otr-mail-row", unhandled && "is-unread", selected && "is-selected", current && "is-current")} data-conversation={row.conversation_id}>
      <label className="otr-mail-check">
        <input type="checkbox" checked={selected} onChange={() => onToggle(row.conversation_id)} aria-label={`Select the conversation with ${name}`} tabIndex={tab} />
      </label>
      <button
        type="button"
        className="otr-mail-main"
        ref={(element) => registerRow(row.conversation_id, element)}
        tabIndex={tab}
        aria-current={current ? "true" : undefined}
        onClick={() => onOpen(row)}
        onFocus={() => onActive(row.conversation_id)}
      >
        <span className="otr-mail-dot" style={{ background: color ?? NO_MAILBOX_COLOR }} title={row.mailbox_email ?? "A mailbox that has been removed"} aria-hidden="true" />
        <span className="otr-mail-who">
          {unhandled && <span className="sr-only">Reply to handle. </span>}
          <span className="otr-mail-name">{name}</span>
          {row.prospect_company && <span className="otr-mail-company"> · {row.prospect_company}</span>}
        </span>
        <span className="otr-mail-text">
          <span className="otr-mail-subject">{subject}</span>
          {row.snippet && <span className="otr-mail-snippet"> — {row.snippet}</span>}
        </span>
        <span className="otr-mail-chips">
          {chips.map((chip) => (
            <Badge key={chip.id} tone={chip.tone}>
              {chip.label}
            </Badge>
          ))}
        </span>
        <time className="otr-mail-time otr-num" dateTime={row.activity_at}>
          {formatMailTime(row.activity_at, now)}
        </time>
      </button>
      {(showHandled || showStop || showBlock) && (
        <span className="otr-mail-actions" role="group" aria-label={`Quick actions for ${name}`}>
          {showHandled && (
            <button type="button" className="otr-icon-btn" tabIndex={tab} onClick={() => actions.handled([row])} aria-label="Mark as handled" title="Mark as handled">
              <Icons.Check size={16} aria-hidden="true" />
            </button>
          )}
          {showStop && (
            <button type="button" className="otr-icon-btn" tabIndex={tab} onClick={() => actions.stop([row])} aria-label="Stop follow ups" title="Stop follow ups">
              <StopIcon size={16} aria-hidden="true" />
            </button>
          )}
          {showBlock && (
            <button type="button" className="otr-icon-btn" tabIndex={tab} onClick={() => actions.block([row])} aria-label="Do not contact" title="Do not contact">
              <BanIcon size={16} aria-hidden="true" />
            </button>
          )}
        </span>
      )}
    </li>
  );
}

function SkeletonRows() {
  return (
    <ul className="otr-mail-rows" aria-hidden="true">
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <li key={index} className="otr-mail-row otr-skel-row">
          <span className="otr-skel otr-skel--box" />
          <span className="otr-skel otr-skel--dot" />
          <span className="otr-skel otr-skel--who" />
          <span className="otr-skel otr-skel--text" style={{ width: `${48 + ((index * 17) % 40)}%` }} />
          <span className="otr-skel otr-skel--time" />
        </li>
      ))}
    </ul>
  );
}

export default function MailList({ rows, loading, error, onRetry, selected, onToggle, activeId, onActive, openId, onOpen, colors, now, canEdit, actions, registerRow, empty, label, foot }) {
  if (!rows && !error) {
    return (
      <div className="otr-mail-listbody" aria-busy="true">
        <p className="sr-only" role="status">Loading your mail</p>
        <SkeletonRows />
      </div>
    );
  }
  if (error && !rows) {
    return (
      <div className="otr-mail-listbody">
        <div className="otr-mail-state" role="alert">
          <strong>Couldn&rsquo;t load your mail</strong>
          <p>{error}</p>
          <button type="button" className="otr-btn otr-btn--outline otr-btn--sm" onClick={onRetry}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className={cn("otr-mail-listbody", loading && "is-loading")} aria-busy={loading || undefined}>
      {error && (
        <div className="otr-mail-banner" role="alert">
          {error}{" "}
          <button type="button" className="otr-mail-linkbtn" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
      {rows.length === 0 ? (
        empty
      ) : (
        <ul className="otr-mail-rows" aria-label={label}>
          {rows.map((row) => (
            <Row
              key={row.conversation_id}
              row={row}
              selected={selected.has(row.conversation_id)}
              current={openId === row.conversation_id}
              active={activeId === row.conversation_id}
              color={colors.get(row.mailbox_id)}
              now={now}
              canEdit={canEdit}
              onToggle={onToggle}
              onOpen={onOpen}
              onActive={onActive}
              registerRow={registerRow}
              actions={actions}
            />
          ))}
        </ul>
      )}
      {foot}
    </div>
  );
}
