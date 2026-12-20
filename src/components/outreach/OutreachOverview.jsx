/**
 * Marketing › Outreach › Overview: the first screen of Outreach. It answers "is it working, and does anything need me?".
 *
 * Top to bottom: a setup checklist until the first mailbox, prospects and follow up are in place; four number tiles (emails sent and replies in
 * 7 days, reply rate and bounce rate in 30 days); what needs attention (replies to answer, mailboxes to reconnect, prospects whose email
 * failed); recent activity; each mailbox's use of its daily limit; and the state of the worker.
 *
 * The worker is the Cloudflare Worker's every-minute cron trigger (wrangler.jsonc, worker/lib/outreach/). Every run writes
 * `outreach_worker_state`, which is how this page tells "running" from "stopped": no run in the last 10 minutes counts as stopped.
 *
 * "Run now", "Retry" and "New follow up" write or start writing, so they are only offered with Edit on the Outreach tab (`canEdit`). The
 * database refuses them for everyone else anyway; this only keeps the page from offering what would fail.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Ico, Icons, cn } from "../ui";
import {
  getWorkerState,
  listMailboxes,
  listProblemEnrollments,
  mailboxSentCounts,
  overviewNumbers,
  recentActivity,
  runWorkerNow,
  updateEnrollments,
} from "../../lib/outreach/api";
import { effectiveDailyLimit } from "../../../worker/lib/outreach/schedule.js";
import { Button, Card, Notice, PageHeader, Spinner, buttonClass, relativeTime } from "./ui";
import { MAILBOX_STATUS, StatusBadge, percent, prospectName } from "./parts";
import { outreachPath, useOutreach } from "./OutreachShell";
import "./overview.css";

const SCHEDULER_STALE_MS = 10 * 60 * 1000;

// Icons this app's set does not have, drawn the same way (components/ui.jsx `Ico`).
const MAIL_OUTLINE = (
  <>
    <path d="M21 12.5V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2h8" />
    <path d="M3 7l9 6 9-6" />
  </>
);
const MailCheck = (p) => <Ico {...p} s={<>{MAIL_OUTLINE}<path d="M16 19l2 2 4-4" /></>} />;
const MailX = (p) => <Ico {...p} s={<>{MAIL_OUTLINE}<path d="M17 16.5l4.5 4.5M21.5 16.5L17 21" /></>} />;
const Circle = (p) => <Ico {...p} s={<circle cx="12" cy="12" r="9" />} />;
const CircleCheck = (p) => <Ico {...p} s={<><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></>} />;

const prospectUrl = (id) => `${outreachPath("prospect")}?id=${id}`;
// Mail replaced the Replies and Mailboxes tabs: replies are its Replied folder, and the mailboxes open in a panel on it.
const REPLIES = `${outreachPath("mail")}?folder=replied`;
const MAILBOXES = `${outreachPath("mail")}?mailboxes=open`;

function Tile({ label, value, note, warn = false }) {
  return (
    <div className={cn("otr-tile", warn && "is-warn")}>
      <span className="otr-tile-label">{label}</span>
      <span className="otr-tile-value">{value}</span>
      {note && <span className="otr-tile-note">{note}</span>}
    </div>
  );
}

const ACTIVITY = {
  sequence: { icon: Icons.Send, verb: (m) => `Email ${m.step_position} sent to` },
  reply: { icon: Icons.Reply, verb: () => "Reply from" },
  auto_reply: { icon: MailCheck, verb: () => "Auto-reply from" },
  bounce: { icon: MailX, verb: () => "Bounce for" },
};

function summarise(result) {
  if (result?.skipped) return result.skipped;
  const parts = [
    `${result.sent} sent`,
    result.replies && `${result.replies} new ${result.replies === 1 ? "reply" : "replies"}`,
    result.bounces && `${result.bounces} ${result.bounces === 1 ? "bounce" : "bounces"}`,
  ].filter(Boolean);
  const checked = `Checked ${result.mailboxes} ${result.mailboxes === 1 ? "mailbox" : "mailboxes"}: ${parts.join(", ")}.`;
  return result.errors?.length ? `${checked} ${result.errors.join(" ")}` : checked;
}

export default function OutreachOverview() {
  const { now, notify, canEdit } = useOutreach();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [running, setRunning] = useState(false);

  const load = useCallback(
    () =>
      Promise.all([overviewNumbers(), listMailboxes(), mailboxSentCounts(), listProblemEnrollments(), recentActivity(12), getWorkerState()]).then(
        ([numbers, mailboxes, sentCounts, problems, activity, worker]) => setData({ numbers, mailboxes, sentCounts, problems, activity, worker }),
        (loadError) => setError(loadError.message),
      ),
    [],
  );

  useEffect(() => {
    load();
  }, [load]);

  async function runNow() {
    setRunning(true);
    try {
      const result = await runWorkerNow();
      notify(summarise(result), result.errors?.length ? "error" : "success");
      await load();
    } catch (runError) {
      notify(runError.message, "error");
    } finally {
      setRunning(false);
    }
  }

  async function retry(enrollment) {
    try {
      await updateEnrollments([enrollment.id], { status: "active", status_detail: null, next_send_at: new Date().toISOString() });
      notify(`${prospectName(enrollment.prospect)} will be retried on the next run.`);
      await load();
    } catch (retryError) {
      notify(retryError.message, "error");
    }
  }

  const header = (
    <PageHeader
      title="Overview"
      description="Personal emails to brands, sent from your own Google Workspace mailboxes a few minutes apart. When someone replies, their follow up stops and the reply lands in Mail and in Gmail."
      actions={
        canEdit && (
          <>
            <Button variant="outline" onClick={runNow} busy={running} title="Check for replies and send anything due now, instead of waiting for the next minute">
              {!running && <Icons.Play size={14} aria-hidden="true" />} Run now
            </Button>
            <Link to={outreachPath("follow-up")} className={buttonClass("primary")}>
              <Icons.Plus size={16} aria-hidden="true" /> New follow up
            </Link>
          </>
        )
      }
    />
  );

  if (error) {
    return (
      <>
        {header}
        <Notice tone="error" title="Couldn't load outreach">
          <p>{error}</p>
          <p>If this mentions a missing table, run supabase/migrations/0084_outreach.sql, then 0087_outreach_followups.sql (see OUTREACH.md).</p>
        </Notice>
      </>
    );
  }
  if (!data) {
    return (
      <>
        {header}
        <Spinner label="Loading outreach" />
      </>
    );
  }

  const { numbers, mailboxes, sentCounts, problems, activity, worker } = data;
  const connected = mailboxes.filter((mailbox) => ["active", "paused"].includes(mailbox.status));
  const lastRun = worker?.last_run_at ? new Date(worker.last_run_at).getTime() : null;
  const schedulerOk = lastRun && now - lastRun < SCHEDULER_STALE_MS;
  const checklist = [
    { done: connected.length > 0, label: "Connect a Google Workspace mailbox", to: MAILBOXES },
    { done: numbers.prospects > 0, label: "Import the brands you want to reach", to: outreachPath("prospects/import") },
    { done: numbers.sequences.some((sequence) => sequence.steps?.[0]?.count > 0), label: "Write a follow up", to: outreachPath("follow-up") },
    {
      done: numbers.sequences.some((sequence) => sequence.status === "active") && (numbers.active > 0 || numbers.sent7 > 0),
      label: "Activate it and add prospects",
      to: outreachPath("follow-ups"),
    },
    { done: Boolean(schedulerOk), label: "The worker is running (its schedule is set in wrangler.jsonc; OUTREACH.md)", to: null },
  ];
  const setupDone = checklist.every((item) => item.done);
  const bounceRate = numbers.contacted30 ? numbers.bounces30 / numbers.contacted30 : 0;
  const attention = numbers.toHandle + problems.length + mailboxes.filter((mailbox) => mailbox.status === "error").length;

  return (
    <>
      {header}

      {!setupDone && (
        <Card title="Getting set up" description="Outreach starts sending once every step is ticked.">
          <ol className="otr-setup">
            {checklist.map((item) => (
              <li key={item.label} className={cn("otr-setup-item", item.done && "is-done")}>
                {item.done ? <CircleCheck size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
                <span className="sr-only">{item.done ? "Done: " : "To do: "}</span>
                {item.to && !item.done && canEdit ? (
                  <Link to={item.to} className="otr-link">
                    {item.label}
                  </Link>
                ) : (
                  <span className="otr-setup-label">{item.label}</span>
                )}
              </li>
            ))}
          </ol>
        </Card>
      )}

      {setupDone && !schedulerOk && (
        <Notice tone="warn">
          The worker hasn&rsquo;t run {lastRun ? `since ${relativeTime(worker.last_run_at, now)}` : "yet"}, so nothing is being sent or
          read. Check the Worker&rsquo;s every-minute cron trigger (wrangler.jsonc; OUTREACH.md).
        </Notice>
      )}

      <section aria-label="Results" className="otr-tiles">
        <Tile label="Emails sent · 7 days" value={numbers.sent7.toLocaleString("en-GB")} note={`${numbers.active.toLocaleString("en-GB")} prospects in progress`} />
        <Tile label="Replies · 7 days" value={numbers.replies7.toLocaleString("en-GB")} />
        <Tile
          label="Reply rate · 30 days"
          value={percent(numbers.replied30, numbers.contacted30)}
          note={`${numbers.replied30} of ${numbers.contacted30} prospects contacted`}
        />
        <Tile
          label="Bounce rate · 30 days"
          value={percent(numbers.bounces30, numbers.contacted30)}
          warn={numbers.contacted30 >= 20 && bounceRate > 0.03}
          note={numbers.contacted30 >= 20 && bounceRate > 0.03 ? "Over 3% — clean the list before sending more" : "Keep it under 3%"}
        />
      </section>

      <div className="otr-cols">
        <div className="otr-stack">
          <Card title={attention ? `Needs attention (${attention})` : "Needs attention"}>
            {attention === 0 ? (
              <p className="otr-p0 otr-muted">Nothing right now.</p>
            ) : (
              <ul className="otr-list">
                {numbers.toHandle > 0 && (
                  <li className="otr-attn-row">
                    <span className="otr-attn-text">
                      <Icons.Reply size={14} className="otr-tone-good" aria-hidden="true" />
                      <span>
                        {numbers.toHandle} {numbers.toHandle === 1 ? "reply" : "replies"} to answer
                      </span>
                    </span>
                    <Link to={REPLIES} className={buttonClass("outline", "sm")}>
                      Open replies <Icons.ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </li>
                )}
                {mailboxes
                  .filter((mailbox) => mailbox.status === "error")
                  .map((mailbox) => (
                    <li key={mailbox.id} className="otr-attn-row">
                      <span className="otr-attn-text">
                        <Icons.AlertTriangle size={14} className="otr-tone-bad" aria-hidden="true" />
                        <span>{mailbox.email} needs reconnecting</span>
                      </span>
                      <Link to={`${MAILBOXES.replace("open", mailbox.id)}`} className={buttonClass("outline", "sm")}>
                        Reconnect
                      </Link>
                    </li>
                  ))}
                {problems.map((enrollment) => (
                  <li key={enrollment.id} className="otr-attn-row otr-attn-row--problem">
                    <span className="otr-attn-main">
                      <Link to={prospectUrl(enrollment.prospect?.id)} className="otr-plain otr-strong">
                        {prospectName(enrollment.prospect)}
                      </Link>
                      <span className="otr-muted"> · {enrollment.sequence?.name}</span>
                      <span className="otr-attn-detail">{enrollment.status_detail}</span>
                    </span>
                    {canEdit && (
                      <Button variant="outline" size="sm" onClick={() => retry(enrollment)}>
                        Retry
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Recent activity">
            {activity.length === 0 ? (
              <p className="otr-p0 otr-muted">No emails yet.</p>
            ) : (
              <ul className="otr-list">
                {activity.map((message) => {
                  const meta = ACTIVITY[message.kind] ?? ACTIVITY.sequence;
                  const Icon = meta.icon;
                  return (
                    <li key={message.id} className="otr-act">
                      <Icon size={14} className={cn("otr-act-ico", message.kind === "bounce" && "is-bad", message.kind === "reply" && "is-good")} aria-hidden="true" />
                      <span className="otr-act-main">
                        <span className="otr-muted">{meta.verb(message)} </span>
                        {message.prospect ? (
                          <Link to={prospectUrl(message.prospect.id)} className="otr-plain otr-strong">
                            {prospectName(message.prospect)}
                          </Link>
                        ) : (
                          <span>{message.to_email}</span>
                        )}
                        {message.prospect?.company && <span className="otr-muted"> · {message.prospect.company}</span>}
                        <span className="otr-act-sub">{message.kind === "reply" ? message.snippet : message.subject}</span>
                      </span>
                      <span className="otr-act-time">{relativeTime(message.occurred_at, now)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="otr-stack">
          <Card
            title="Mailboxes"
            actions={
              <Link to={MAILBOXES} className={buttonClass("ghost", "sm")}>
                Manage
              </Link>
            }
          >
            {connected.length === 0 ? (
              <p className="otr-p0 otr-muted">
                None connected yet.{" "}
                {canEdit && (
                  <>
                    <Link to={MAILBOXES} className="otr-link">
                      Connect one
                    </Link>
                    .
                  </>
                )}
              </p>
            ) : (
              <ul className="otr-list">
                {connected.map((mailbox) => {
                  const limit = effectiveDailyLimit(mailbox, now);
                  const used = sentCounts[mailbox.id] ?? 0;
                  const nextSend = new Date(mailbox.next_send_at).getTime();
                  return (
                    <li key={mailbox.id}>
                      <div className="otr-mbx-top">
                        <span className="otr-strong otr-trunc">{mailbox.email}</span>
                        <StatusBadge map={MAILBOX_STATUS} status={mailbox.status} />
                      </div>
                      <div className="otr-progress otr-mt-sm" aria-hidden="true">
                        <div style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
                      </div>
                      <p className="otr-note">
                        {used} of {limit} sent in the last 24 hours
                        {mailbox.warmup_enabled && limit < mailbox.daily_limit ? " (warming up)" : ""}
                        {mailbox.status === "active" && nextSend > now ? ` · next send ${relativeTime(mailbox.next_send_at, now)}` : ""}
                      </p>
                      {mailbox.last_error && <p className="otr-note otr-note--warn">{mailbox.last_error}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title="Worker">
            <p className="otr-p0">
              {lastRun ? `Last ran ${relativeTime(worker.last_run_at, now)}` : "Hasn't run yet"}
              {worker?.last_run_summary && !worker.last_run_summary.skipped && lastRun
                ? ` — ${worker.last_run_summary.sent ?? 0} sent, ${worker.last_run_summary.replies ?? 0} new replies.`
                : "."}
            </p>
            {worker?.last_error && <p className="otr-note otr-note--bad">{worker.last_error}</p>}
            <p className="otr-note">
              It runs every minute: it reads new mail first, then sends at most one email per mailbox, inside each follow up&rsquo;s sending
              hours.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
