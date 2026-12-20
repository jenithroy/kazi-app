/**
 * The right of the Mail screen: one conversation, like Gmail's reading pane. At the top the subject, who it is with (their page, their company,
 * their address and website) and which mailbox it was sent from, with its labels. Then how far the follow up has got ("Email 2 of 3 sent. Next
 * follow-up on Thu 8 Jan.") with Pause, Resume and Stop, and the buttons to record what came of it (Interested, Meeting booked, Not interested,
 * Do not contact, Mark as handled). Then the messages, oldest first, in a stack: our emails in full, their replies with the subject and the short
 * preview Gmail gave us, bounces and automatic replies labelled. The newest and any reply not handled yet start open; the rest are folded to one
 * line and open on a press. "Open in Gmail" goes to the thread to read the whole reply and answer it there.
 *
 * It loads the messages of the conversation it is given (and again when the screen refreshes). Everything that changes something is done by the
 * screen (`actions`), which also reloads the list; buttons that write are only drawn with Edit on the Outreach tab (`canEdit`).
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Icons, cn } from "../ui";
import { getConversationMessages } from "../../lib/outreach/api";
import { Badge, Button, Notice, Spinner } from "./ui";
import { ProspectStatus, gmailThreadUrl } from "./parts";
import { outreachPath } from "./OutreachShell";
import {
  IN_FLIGHT,
  NO_MAILBOX_COLOR,
  canStop,
  formatMessageShort,
  formatMessageTime,
  hasUnhandledReply,
  messageLabel,
  messageScope,
  openByDefault,
  progressLine,
  recipientName,
  rowChips,
  safeWebsiteUrl,
} from "./mailModel";
import { ArrowLeftIcon, ArrowUpRightIcon, BanIcon, StopIcon } from "./mailIcons";

const KIND_TONE = { sequence: "blue", reply: "green", auto_reply: "neutral", bounce: "red" };
const OUTCOMES = [
  { status: "interested", label: "Interested" },
  { status: "meeting", label: "Meeting booked" },
  { status: "not_interested", label: "Not interested" },
];

const hasText = (value) => typeof value === "string" && value.trim() !== "";

/** The one line shown for a folded message. A reply carries its full text when it was kept (`body`), and Gmail's short preview (`snippet`) otherwise. */
const peek = (message) => {
  const text = message.direction === "inbound" ? (hasText(message.body) ? message.body : message.snippet) : message.body;
  return text?.replace(/\s+/g, " ").trim().slice(0, 140) ?? "";
};

function Pips({ sent, total }) {
  if (!total) return null;
  return (
    <ol className="otr-pips" aria-hidden="true">
      {Array.from({ length: total }, (_, index) => (
        <li key={index} className={cn(index < sent && "is-sent", index === sent && "is-next")} />
      ))}
    </ol>
  );
}

function Messages({ row, messages, openIds, setOpenIds, now }) {
  const toggle = (id) =>
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const everyOpen = messages.every((message) => openIds.has(message.id));
  return (
    <div className="otr-mailmsgs">
      {messages.length > 1 && (
        <div className="otr-mailmsgs-bar">
          <span className="otr-tiny otr-muted">{messages.length} messages, oldest first</span>
          <button type="button" className="otr-mail-linkbtn" onClick={() => setOpenIds(everyOpen ? new Set() : new Set(messages.map((message) => message.id)))}>
            {everyOpen ? "Collapse all" : "Expand all"}
          </button>
        </div>
      )}
      <ol className="otr-mailmsgs-list">
        {messages.map((message) => {
          const open = openIds.has(message.id);
          const inbound = message.direction === "inbound";
          const bodyId = `msg-${message.id}`;
          const who = inbound ? (message.from_email === row.prospect_email ? recipientName(row) : message.from_email) : "You";
          return (
            <li key={message.id} className={cn("otr-mailmsg", inbound ? "is-in" : "is-out", `kind-${message.kind}`, open && "is-open")}>
              <button type="button" className="otr-mailmsg-head" aria-expanded={open} aria-controls={bodyId} onClick={() => toggle(message.id)}>
                <span className="otr-mailmsg-who">{who}</span>
                <Badge tone={KIND_TONE[message.kind] ?? "neutral"}>{messageLabel(message)}</Badge>
                {message.kind === "reply" && !message.handled_at && <Badge tone="amber">To handle</Badge>}
                {!open && <span className="otr-mailmsg-peek">{peek(message)}</span>}
                <time className="otr-mailmsg-time otr-num" dateTime={message.occurred_at} title={formatMessageTime(message.occurred_at)}>
                  {formatMessageShort(message.occurred_at, now)}
                </time>
              </button>
              {open && (
                <div className="otr-mailmsg-body" id={bodyId}>
                  <p className="otr-mailmsg-meta">
                    {formatMessageTime(message.occurred_at)} · From {message.from_email ?? "unknown"} to {message.to_email ?? "unknown"}
                  </p>
                  {message.subject && <p className="otr-mailmsg-subject">{message.subject}</p>}
                  {inbound && !hasText(message.body) ? (
                    <>
                      <blockquote className="otr-quote">{message.snippet || "(no preview)"}</blockquote>
                      <p className="otr-note">That is Gmail&rsquo;s short preview of it. Open the conversation in Gmail to read all of it and to answer.</p>
                    </>
                  ) : (
                    // Plain text, line breaks kept (`white-space: pre-wrap`); whatever it contains is shown as typed, never as HTML.
                    <pre className="otr-pre otr-mailmsg-text">{message.body || "(no text was kept)"}</pre>
                  )}
                  {message.kind === "reply" && message.handled_at && <p className="otr-tiny otr-muted otr-p0">Handled</p>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default function MailThread({ row, color, onBack, canEdit, now, refreshKey, actions, headingRef }) {
  const [loaded, setLoaded] = useState({ id: null, messages: null, error: null });
  const [openIds, setOpenIds] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const shown = useRef(null);

  useEffect(() => {
    let active = true;
    getConversationMessages(messageScope(row)).then(
      (messages) => {
        if (!active) return;
        setLoaded({ id: row.conversation_id, messages, error: null });
        // A different conversation starts with its own defaults; the same one (after a refresh) keeps what was opened, and opens what is new.
        setOpenIds((current) => {
          const fresh = openByDefault(messages);
          if (shown.current !== row.conversation_id) return fresh;
          const next = new Set([...current].filter((id) => messages.some((message) => message.id === id)));
          for (const id of fresh) if (!current.has(id) && !next.has(id)) next.add(id);
          return next;
        });
        shown.current = row.conversation_id;
      },
      (error) => active && setLoaded({ id: row.conversation_id, messages: null, error: error.message }),
    );
    return () => {
      active = false;
    };
    // `row` itself is a new object after every refresh; the conversation is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.conversation_id, refreshKey]);

  const run = async (action) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const name = recipientName(row);
  const line = progressLine(row, now);
  const chips = rowChips(row);
  const website = safeWebsiteUrl(row.prospect_website);
  const inFlight = row.enrollment_id && IN_FLIGHT.includes(row.status);
  const mine = loaded.id === row.conversation_id;
  const gmail = row.gmail_thread_id && row.mailbox_email ? gmailThreadUrl(row.mailbox_email, row.gmail_thread_id) : null;

  return (
    <section className="otr-thread" aria-label={`Conversation with ${name}`}>
      <header className="otr-thread-head">
        <div className="otr-thread-top">
          {onBack && (
            <button type="button" className="otr-icon-btn otr-thread-back" onClick={onBack} aria-label="Back to the list" title="Back to the list">
              <ArrowLeftIcon size={18} aria-hidden="true" />
            </button>
          )}
          <h2 className="otr-thread-title" tabIndex={-1} ref={headingRef}>
            {row.subject || (row.emails_sent ? "(no subject)" : "Not sent yet")}
          </h2>
          {gmail ? (
            <a className="otr-btn otr-btn--outline otr-btn--sm" href={gmail} target="_blank" rel="noopener noreferrer">
              Open in Gmail <span className="sr-only">(opens in a new tab)</span> <ArrowUpRightIcon size={13} aria-hidden="true" />
            </a>
          ) : (
            row.gmail_thread_id && <span className="otr-tiny otr-muted">The mailbox it was sent from is gone, so it can&rsquo;t be opened in Gmail.</span>
          )}
        </div>

        <p className="otr-thread-who">
          <Link to={`${outreachPath("prospect")}?id=${row.prospect_id}`} className="otr-plain otr-strong">
            {name}
          </Link>
          {row.prospect_company && <span> · {row.prospect_company}</span>}
          <span className="otr-thread-addr"> · {row.prospect_email}</span>
          {website && (
            <>
              {" · "}
              <a href={website} target="_blank" rel="noopener noreferrer" className="otr-link otr-link--ext">
                {row.prospect_website} <span className="sr-only">(opens in a new tab)</span> <ArrowUpRightIcon size={12} aria-hidden="true" />
              </a>
            </>
          )}
        </p>
        <p className="otr-thread-meta">
          <span className="otr-mail-dot" style={{ background: color ?? NO_MAILBOX_COLOR }} aria-hidden="true" />
          {row.mailbox_email ? `Sent from ${row.mailbox_email}` : "Sent from a mailbox that has been removed"}
          {row.sequence_id && (
            <>
              {" · Follow up "}
              <Link to={`${outreachPath("follow-up")}?id=${row.sequence_id}`} className="otr-plain otr-strong">
                {row.sequence_name}
              </Link>
            </>
          )}
        </p>
        <div className="otr-thread-chips">
          {["interested", "meeting", "customer", "not_interested"].includes(row.prospect_status) && <ProspectStatus status={row.prospect_status} />}
          {chips.map((chip) => (
            <Badge key={chip.id} tone={chip.tone}>
              {chip.label}
            </Badge>
          ))}
        </div>
      </header>

      {line && (
        <div className={cn("otr-thread-progress", `is-${line.tone}`)}>
          <Pips sent={row.last_step_position} total={row.steps_total} />
          <div className="otr-grow">
            <p className="otr-p0 otr-strong">{line.text}</p>
            {line.note && <p className="otr-p0 otr-tiny otr-muted">{line.note}</p>}
          </div>
          {canEdit && inFlight && (
            <div className="otr-row otr-thread-ctl">
              {row.status === "active" && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => run(() => actions.pause(row))}>
                  <Icons.Pause size={13} aria-hidden="true" /> Pause
                </Button>
              )}
              {row.status !== "active" && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => run(() => actions.resume(row))}>
                  <Icons.Play size={13} aria-hidden="true" /> {row.status === "error" ? "Retry" : "Resume"}
                </Button>
              )}
              {canStop(row) && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => actions.stop([row]))}>
                  <StopIcon size={14} aria-hidden="true" /> Stop
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {canEdit && (
        <div className="otr-thread-actions" role="group" aria-label="What came of it">
          {row.replied &&
            OUTCOMES.map((outcome) => (
              <Button
                key={outcome.status}
                variant={outcome.status === row.prospect_status ? "accent" : "outline"}
                size="sm"
                disabled={busy}
                aria-pressed={outcome.status === row.prospect_status}
                onClick={() => run(() => actions.outcome(row, outcome.status))}
              >
                {outcome.label}
              </Button>
            ))}
          {row.prospect_email && !row.suppressed && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => run(() => actions.block([row]))}>
              <BanIcon size={14} aria-hidden="true" /> Do not contact
            </Button>
          )}
          {hasUnhandledReply(row) && (
            <Button variant="primary" size="sm" disabled={busy} onClick={() => run(() => actions.handled([row]))}>
              <Icons.Check size={14} aria-hidden="true" /> Mark as handled
            </Button>
          )}
        </div>
      )}

      {!mine && !loaded.error && <Spinner label="Loading the conversation" />}
      {mine && loaded.error && (
        <Notice tone="error">
          {loaded.error}{" "}
          <button type="button" className="otr-mail-linkbtn" onClick={() => actions.reload()}>
            Try again
          </button>
        </Notice>
      )}
      {mine && loaded.messages && loaded.messages.length === 0 && <p className="otr-muted otr-small">Nothing has been sent or received in this conversation yet.</p>}
      {mine && loaded.messages && loaded.messages.length > 0 && <Messages row={row} messages={loaded.messages} openIds={openIds} setOpenIds={setOpenIds} now={now} />}
    </section>
  );
}
