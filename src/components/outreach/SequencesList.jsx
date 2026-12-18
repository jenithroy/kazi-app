/**
 * Marketing › Outreach › Sequences: every sequence with where it stands (its status, how many prospects are in it, how many are still being
 * emailed, and how many replied or bounced out of those who were contacted). A row opens the sequence in the editor; "New sequence" starts a
 * blank one from the built-in template.
 *
 * Archived sequences are left out until the box under the table is ticked. "New sequence" is only offered to someone who may change
 * Outreach (the database refuses a save from anyone else); looking at the list and opening a sequence is open to everyone with the tab.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icons } from "../ui";
import { listSequences } from "../../lib/outreach/api";
import { Card, EmptyState, Notice, PageHeader, Spinner, buttonClass } from "./ui";
import { SEQUENCE_STATUS, StatusBadge, percent } from "./parts";
import { outreachPath, useOutreach } from "./OutreachShell";
import "./sequences.css";

export default function SequencesList() {
  const { canEdit } = useOutreach();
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

  const newSequence = canEdit ? (
    <Link to={outreachPath("sequence")} className={buttonClass("primary")}>
      <Icons.Plus size={16} aria-hidden="true" /> New sequence
    </Link>
  ) : undefined;

  return (
    <>
      <PageHeader
        title="Sequences"
        description="A sequence is a first email plus a few follow-ups, sent days apart until the prospect replies."
        actions={newSequence}
      />
      {error && <Notice tone="error">{error}</Notice>}
      {!error && !sequences && <Spinner label="Loading sequences" />}
      {sequences && sequences.length === 0 && !showArchived && (
        <EmptyState title="No sequences yet" action={newSequence}>
          Start from the built-in template — a short introduction and two gentle follow-ups — and make it your own.
        </EmptyState>
      )}
      {sequences && (sequences.length > 0 || showArchived) && (
        <>
          <Card flush className="otr-seq-clip">
            <div className="otr-table-wrap">
              <table className="otr-table otr-seq-list">
                <caption className="sr-only">Sequences</caption>
                <thead>
                  <tr>
                    <th scope="col">Sequence</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="otr-num">Prospects</th>
                    <th scope="col" className="otr-num">In progress</th>
                    <th scope="col" className="otr-num">Replied</th>
                    <th scope="col" className="otr-num">Bounced</th>
                  </tr>
                </thead>
                <tbody>
                  {sequences.map((sequence) => {
                    const stats = sequence.stats ?? {};
                    return (
                      <tr key={sequence.id}>
                        <td>
                          <Link to={`${outreachPath("sequence")}?id=${sequence.id}`} className="otr-trunc otr-seq-line otr-plain otr-strong">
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
                      </tr>
                    );
                  })}
                  {sequences.length === 0 && (
                    <tr>
                      <td colSpan={6} className="otr-seq-empty">
                        No sequences.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
          <label className="otr-check otr-seq-archived">
            <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
            Show archived sequences
          </label>
        </>
      )}
    </>
  );
}
