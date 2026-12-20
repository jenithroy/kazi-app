/**
 * Marketing › Outreach › Follow ups: every follow up with where it stands (its status, how many prospects are in it, how many are still in
 * progress, how many replied or bounced out of those who were contacted, how many follow-up emails are still to go and when the next one is
 * due). A row opens the follow up in the editor; "New follow up" starts a blank one from the built-in template. (A follow up is a "sequence"
 * in the database and in the names of these files.)
 *
 * Archived follow ups are left out until the box under the table is ticked. "New follow up" is only offered to someone who may change
 * Outreach (the database refuses a save from anyone else); looking at the list and opening a follow up is open to everyone with the tab.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icons } from "../ui";
import { listSequences } from "../../lib/outreach/api";
import { Card, EmptyState, Notice, PageHeader, Spinner, buttonClass } from "./ui";
import { SEQUENCE_STATUS, StatusBadge, percent } from "./parts";
import { outreachPath, useOutreach } from "./OutreachShell";
import { formatShortDate } from "./mailModel";
import "./sequences.css";

/** "Thu 8 Jan" for the earliest follow-up still to go out, "due now" once its day has come, and a dash when nothing is waiting. */
function nextFollowUp(progress, now) {
  if (!progress?.next_followup_at) return "—";
  return new Date(progress.next_followup_at).getTime() <= now ? "Due now" : formatShortDate(progress.next_followup_at);
}

export default function SequencesList() {
  const { canEdit, now } = useOutreach();
  const [showArchived, setShowArchived] = useState(false);
  const [sequences, setSequences] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    listSequences({ includeArchived: showArchived }).then(
      (rows) => {
        if (!active) return;
        setSequences(rows);
        setError(null);
      },
      (loadError) => active && setError(loadError.message),
    );
    return () => {
      active = false;
    };
  }, [showArchived]);

  const newFollowUp = canEdit ? (
    <Link to={outreachPath("follow-up")} className={buttonClass("primary")}>
      <Icons.Plus size={16} aria-hidden="true" /> New follow up
    </Link>
  ) : undefined;

  return (
    <>
      <PageHeader
        title="Follow ups"
        description="A follow up is a first email plus follow-up emails that go out by themselves when nobody replies. Each follow-up waits a range of days after the email before it, and the exact day is picked once for each prospect."
        actions={newFollowUp}
      />
      {error && <Notice tone="error">{error}</Notice>}
      {!error && !sequences && <Spinner label="Loading follow ups" />}
      {sequences && sequences.length === 0 && !showArchived && (
        <EmptyState title="No follow ups yet" action={newFollowUp}>
          Start from the built-in template — a short introduction and two gentle follow-up emails — and make it your own.
        </EmptyState>
      )}
      {sequences && (sequences.length > 0 || showArchived) && (
        <>
          <Card flush className="otr-seq-clip">
            <div className="otr-table-wrap">
              <table className="otr-table otr-seq-list">
                <caption className="sr-only">Follow ups</caption>
                <thead>
                  <tr>
                    <th scope="col">Follow up</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="otr-num">Prospects</th>
                    <th scope="col" className="otr-num">In progress</th>
                    <th scope="col" className="otr-num">Replied</th>
                    <th scope="col" className="otr-num">Bounced</th>
                    <th scope="col">Next follow-up</th>
                  </tr>
                </thead>
                <tbody>
                  {sequences.map((sequence) => {
                    const stats = sequence.stats ?? {};
                    const left = sequence.progress?.followups_left;
                    return (
                      <tr key={sequence.id}>
                        <td>
                          <Link to={`${outreachPath("follow-up")}?id=${sequence.id}`} className="otr-trunc otr-seq-line otr-plain otr-strong">
                            {sequence.name}
                          </Link>
                          <span className="otr-trunc otr-seq-line otr-tiny otr-muted">
                            {sequence.stepCount} {sequence.stepCount === 1 ? "email" : "emails"} · {sequence.mailbox?.email ?? "no mailbox chosen"}
                          </span>
                        </td>
                        <td>
                          <StatusBadge map={SEQUENCE_STATUS} status={sequence.status} />
                        </td>
                        <td className="otr-num">{(stats.enrolled ?? 0).toLocaleString("en-GB")}</td>
                        <td className="otr-num">{(stats.active ?? 0).toLocaleString("en-GB")}</td>
                        <td className="otr-num">
                          {stats.replied ?? 0} <span className="otr-tiny otr-muted">({percent(stats.replied ?? 0, stats.contacted ?? 0)})</span>
                        </td>
                        <td className="otr-num">
                          {stats.bounced ?? 0} <span className="otr-tiny otr-muted">({percent(stats.bounced ?? 0, stats.contacted ?? 0)})</span>
                        </td>
                        <td className="otr-seq-nowrap">
                          {nextFollowUp(sequence.progress, now)}
                          {typeof left === "number" && (
                            <span className="otr-seq-line otr-tiny otr-muted">
                              {left.toLocaleString("en-GB")} {left === 1 ? "follow-up email" : "follow-up emails"} left
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {sequences.length === 0 && (
                    <tr>
                      <td colSpan={7} className="otr-seq-empty">
                        No follow ups.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
          <label className="otr-check otr-seq-archived">
            <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
            Show archived follow ups
          </label>
        </>
      )}
    </>
  );
}
