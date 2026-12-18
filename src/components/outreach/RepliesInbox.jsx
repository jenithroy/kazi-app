/**
 * Marketing › Outreach › Replies: everything prospects sent back, in four views: replies still to handle, all replies, automatic
 * out-of-office replies, and bounces.
 *
 * People answer in Gmail as usual; this page is where the outcome gets recorded so the pipeline stays accurate. "Interested", "Meeting booked"
 * and "Not interested" set the prospect's status (and "Not interested" also puts the address on the do-not-contact list); "Done" only marks
 * the reply as handled, which is what takes it off the "To handle" view and off the count in the sub-navigation.
 *
 * Recording an outcome writes, so those buttons are only offered with Edit on the Outreach tab (`canEdit`); reading and the link to Gmail
 * work for everyone with the tab.
 */
import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { Ico, Icons, cn } from "../ui";
import { PAGE_SIZE, addSuppressions, listInbound, markHandled, setProspectStatus } from "../../lib/outreach/api";
import { Button, EmptyState, Notice, PageHeader, Spinner, relativeTime } from "./ui";
import { Pagination, ProspectStatus, formatDateTime, gmailThreadUrl, prospectName } from "./parts";
import { outreachPath, useOutreach } from "./OutreachShell";
import "./overview.css";

const ArrowUpRight = (p) => <Ico {...p} d="M7 17L17 7M8 7h9v9" />;

const VIEWS = [
  { id: "todo", label: "To handle" },
  { id: "replies", label: "All replies" },
  { id: "auto", label: "Auto-replies" },
  { id: "bounces", label: "Bounces" },
];

const OUTCOMES = [
  { status: "interested", label: "Interested" },
  { status: "meeting", label: "Meeting booked" },
  { status: "not_interested", label: "Not interested" },
];

export default function RepliesInbox() {
  const { personId, canEdit, now, notify, refreshReplyCount } = useOutreach();
  const id = useId();
  const [view, setView] = useState("todo");
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    listInbound({ view, page }).then(
      (data) => {
        if (!active) return;
        setResult(data);
        setError(null);
      },
      (loadError) => active && setError(loadError.message),
    );
    return () => {
      active = false;
    };
  }, [view, page, version]);

  async function resolve(message, status) {
    try {
      if (status) {
        await setProspectStatus([message.prospect.id], status);
        if (status === "not_interested") await addSuppressions([message.prospect.email], "not_interested", `Replied: ${message.snippet?.slice(0, 120) ?? ""}`);
      }
      if (!message.handled_at) await markHandled([message.id], personId);
      notify(
        status === "not_interested"
          ? `${prospectName(message.prospect)} won't be emailed again.`
          : status
            ? `Marked ${prospectName(message.prospect)} as ${OUTCOMES.find((outcome) => outcome.status === status).label.toLowerCase()}.`
            : "Marked as handled.",
      );
      setVersion((value) => value + 1);
      refreshReplyCount();
    } catch (resolveError) {
      notify(resolveError.message, "error");
    }
  }

  return (
    <>
      <PageHeader
        title="Replies"
        description="Everything prospects sent back. Answer in Gmail as usual — then record the outcome here so the pipeline stays accurate."
      />
      <div role="tablist" aria-label="Show" className="otr-tabs">
        {VIEWS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`${id}-tab-${item.id}`}
            aria-selected={view === item.id}
            aria-controls={`${id}-panel`}
            onClick={() => {
              setView(item.id);
              setPage(0);
              setResult(null);
            }}
            className={cn(view === item.id && "is-on")}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${view}`} className="otr-stack">
        {error && <Notice tone="error">{error}</Notice>}
        {!error && !result && <Spinner label="Loading replies" />}
        {result && result.rows.length === 0 && (
          <EmptyState title={view === "todo" ? "All caught up" : "Nothing here yet"}>
            {view === "todo" ? "New replies appear here within a minute of arriving in Gmail." : "Messages will appear as they arrive."}
          </EmptyState>
        )}
        {result && result.rows.length > 0 && (
          <ul className="otr-list">
            {result.rows.map((message) => {
              const showActions = message.kind === "reply" && Boolean(message.prospect) && Boolean(canEdit || message.handled_at);
              return (
                <li key={message.id} className="otr-reply">
                  <div className="otr-row otr-row--between otr-row--top">
                    <div className="otr-grow">
                      {message.prospect ? (
                        <Link to={`${outreachPath("prospect")}?id=${message.prospect.id}`} className="otr-plain otr-strong">
                          {prospectName(message.prospect)}
                        </Link>
                      ) : (
                        <span className="otr-strong">{prospectName(null)}</span>
                      )}
                      {message.prospect?.company && <span className="otr-muted"> · {message.prospect.company}</span>}
                      <span className="otr-reply-status">{message.prospect && <ProspectStatus status={message.prospect.status} />}</span>
                      <p className="otr-note">
                        {message.from_email !== message.prospect?.email && `${message.from_email} · `}
                        {message.sequence?.name ? `${message.sequence.name} · ` : ""}
                        <time dateTime={message.occurred_at} title={formatDateTime(message.occurred_at)}>
                          {relativeTime(message.occurred_at, now)}
                        </time>
                      </p>
                    </div>
                    {message.gmail_thread_id && (
                      <a href={gmailThreadUrl(message.mailbox?.email, message.gmail_thread_id)} target="_blank" rel="noopener" className="otr-link otr-link--ext">
                        Open in Gmail <span className="sr-only">(opens in a new tab)</span> <ArrowUpRight size={12} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  <p className="otr-p0 otr-mt-sm otr-small otr-strong">{message.subject}</p>
                  <blockquote className="otr-quote">{message.snippet || "(no preview)"}</blockquote>
                  {showActions && (
                    <div className="otr-row otr-mt">
                      {canEdit &&
                        OUTCOMES.map((outcome) => (
                          <Button key={outcome.status} variant={outcome.status === "not_interested" ? "ghost" : "outline"} size="sm" onClick={() => resolve(message, outcome.status)}>
                            {outcome.label}
                          </Button>
                        ))}
                      {!message.handled_at ? (
                        <Button variant="ghost" size="sm" onClick={() => resolve(message, null)}>
                          <Icons.Check size={14} aria-hidden="true" /> Done
                        </Button>
                      ) : (
                        <span className="otr-tiny otr-muted">Handled {relativeTime(message.handled_at, now)}</span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {result && <Pagination page={page} total={result.total} pageSize={PAGE_SIZE} onPage={setPage} label="messages" />}
      </div>
    </>
  );
}
