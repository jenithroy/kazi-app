/**
 * "Prospects in this follow up", under the editor: who is in it, how far each one has got, how many follow-ups are left and when the next goes
 * out, and the buttons to pause, resume, retry or stop one.
 *
 * Filtered by status with the row of tabs, more loading as it is scrolled. The first fifty of the unfiltered list is also handed up to the editor
 * (`onEnrolledLoaded`): the preview offers those prospects, and "Send me a test" fills the test in for the first of them. Adding prospects
 * happens on the Prospects page (the link at the top). Everything here that changes an enrolment, and the link that adds, is left out for
 * someone who may look but not change (the database refuses it anyway).
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Ico, cn } from "../ui";
import { PAGE_SIZE, listEnrollments, updateEnrollments } from "../../lib/outreach/api";
import { Button, Card, Notice, Spinner, buttonClass } from "./ui";
import { ENROLLMENT_STATUS, LoadMore, StatusBadge, prospectName } from "./parts";
import { outreachPath, useOutreach } from "./OutreachShell";
import { formatShortDate } from "./mailModel";
import "./sequences.css";

const UserPlus = (p) => <Ico {...p} s={<><circle cx="8.5" cy="7" r="4" /><path d="M16 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" /><path d="M20 8v6M23 11h-6" /></>} />;

const ENROLLMENT_FILTERS = [
  { id: "", label: "All" },
  { id: "active", label: "In progress" },
  { id: "error", label: "Needs attention" },
  { id: "replied", label: "Replied" },
  { id: "completed", label: "Finished" },
  { id: "paused", label: "Paused" },
  { id: "bounced,unsubscribed,stopped", label: "Stopped" },
];

/** What an enrolment is waiting for: the first email, or the day its next follow-up goes out (picked when the email before it was sent). */
function nextLine(enrollment, stepCount, now) {
  const sent = enrollment.last_step_position;
  if (sent === 0) return "first email goes out in the next sending window";
  if (sent >= stepCount) return null;
  const left = stepCount - sent;
  const due = new Date(enrollment.next_send_at).getTime() <= now;
  return `${due ? "next follow-up is due" : `next follow-up on ${formatShortDate(enrollment.next_send_at)}`} · ${left} ${left === 1 ? "follow-up email" : "follow-up emails"} left`;
}

export default function SequenceProspects({ sequenceId, stepCount, onEnrolledLoaded }) {
  const { canEdit, now, notify } = useOutreach();
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    listEnrollments(sequenceId, { status: filter, limit }).then(
      (data) => {
        if (!active) return;
        setResult(data);
        setError(null);
        // Each prospect carries where it stands in this follow up, so the preview can say when its next email is due.
        if (!filter) {
          onEnrolledLoaded(
            data.rows
              .slice(0, PAGE_SIZE)
              .filter((row) => row.prospect)
              .map((row) => ({ ...row.prospect, enrollment: { status: row.status, last_step_position: row.last_step_position, next_send_at: row.next_send_at } })),
          );
        }
      },
      (loadError) => active && setError(loadError.message),
    );
    return () => {
      active = false;
    };
  }, [sequenceId, filter, limit, version, onEnrolledLoaded]);

  async function change(enrollment, status) {
    try {
      const values = { status };
      if (status === "active" && enrollment.status === "error") Object.assign(values, { status_detail: null, next_send_at: new Date().toISOString() });
      if (status === "stopped") values.status_detail = "Stopped by hand";
      await updateEnrollments([enrollment.id], values);
      setVersion((value) => value + 1);
    } catch (changeError) {
      notify(changeError.message, "error");
    }
  }

  return (
    <Card
      flush
      className="otr-mt otr-seq-clip"
      title="Prospects in this follow up"
      actions={
        canEdit ? (
          <Link to={`${outreachPath("prospects")}?sequence=${sequenceId}`} className={buttonClass("outline", "sm")}>
            <UserPlus size={14} aria-hidden="true" /> Add prospects
          </Link>
        ) : undefined
      }
    >
      <div className="otr-toolbar">
        <div className="otr-tabs" role="tablist" aria-label="Filter by status">
          {ENROLLMENT_FILTERS.map((item, i) => (
            <button
              key={item.id || "all"}
              type="button"
              role="tab"
              id={`enrolment-tab-${i}`}
              aria-selected={filter === item.id}
              aria-controls="sequence-enrolments"
              className={cn(filter === item.id && "is-on")}
              onClick={() => {
                setFilter(item.id);
                setLimit(PAGE_SIZE);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div id="sequence-enrolments" role="tabpanel" aria-labelledby={`enrolment-tab-${ENROLLMENT_FILTERS.findIndex((item) => item.id === filter)}`}>
        {error && (
          <div className="otr-seq-pad">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
        {!error && !result && (
          <div className="otr-seq-pad">
            <Spinner label="Loading" />
          </div>
        )}
        {result && result.rows.length === 0 && (
          <p className="otr-seq-pad otr-small otr-muted otr-p0">{filter ? "Nobody here." : "No prospects yet — add some from the Prospects page."}</p>
        )}
        {result && result.rows.length > 0 && (
          <div className="otr-table-wrap">
            <table className="otr-table otr-seq-people">
              <caption className="sr-only">Prospects in this follow up</caption>
              <thead>
                <tr>
                  <th scope="col">Prospect</th>
                  <th scope="col">Status</th>
                  <th scope="col">Progress</th>
                  {canEdit && (
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((enrollment) => (
                  <tr key={enrollment.id}>
                    <td>
                      {enrollment.prospect ? (
                        <Link to={`${outreachPath("prospect")}?id=${enrollment.prospect.id}`} className="otr-trunc otr-seq-line otr-seq-line--narrow otr-plain otr-strong">
                          {prospectName(enrollment.prospect)}
                        </Link>
                      ) : (
                        <span className="otr-trunc otr-seq-line otr-seq-line--narrow otr-strong">{prospectName(enrollment.prospect)}</span>
                      )}
                      <span className="otr-trunc otr-seq-line otr-seq-line--narrow otr-tiny otr-muted">{enrollment.prospect?.company || enrollment.prospect?.email}</span>
                    </td>
                    <td>
                      <StatusBadge map={ENROLLMENT_STATUS} status={enrollment.status} />
                      {enrollment.status_detail && enrollment.status !== "completed" && (
                        <span className={cn("otr-seq-detail", enrollment.status === "error" && "is-error")}>{enrollment.status_detail}</span>
                      )}
                    </td>
                    <td className="otr-seq-quiet otr-seq-nowrap">
                      {enrollment.last_step_position} of {stepCount} sent
                      {enrollment.status === "active" && nextLine(enrollment, stepCount, now) && (
                        <span className="otr-seq-line">{nextLine(enrollment, stepCount, now)}</span>
                      )}
                    </td>
                    {canEdit && (
                      <td className="otr-seq-actions">
                        <div className="otr-row otr-seq-rowbtns">
                          {enrollment.status === "active" && (
                            <Button variant="ghost" size="sm" onClick={() => change(enrollment, "paused")}>
                              Pause
                            </Button>
                          )}
                          {["paused", "error"].includes(enrollment.status) && (
                            <Button variant="ghost" size="sm" onClick={() => change(enrollment, "active")}>
                              {enrollment.status === "error" ? "Retry" : "Resume"}
                            </Button>
                          )}
                          {["active", "paused", "error"].includes(enrollment.status) && (
                            <Button variant="ghost" size="sm" onClick={() => change(enrollment, "stopped")}>
                              Stop
                            </Button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {result && <LoadMore shown={result.rows.length} total={result.total} onMore={() => setLimit(result.rows.length + PAGE_SIZE)} label="prospects" />}
    </Card>
  );
}
