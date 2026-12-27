// What the bulk "Research and write" run shows: a progress line with a Stop button while it works, then a summary of how it went. The run
// lives in runStore.js, so this is the same when the page is left and opened again.
import { Button, Notice } from "../ui";
import { plural } from "./lettersMeta";

function Progress({ progress, onStop }) {
  const verb = progress.step === "research" ? "Researching" : "Writing";
  const done = progress.index;
  const percent = Math.round((done / progress.total) * 100);
  return (
    <Notice tone="info" className="otr-let-run">
      <div className="otr-let-run-top">
        {/* Read out as it changes, so a screen reader follows the run without hunting for it. */}
        <p className="otr-let-run-line" role="status" aria-live="polite">
          {verb} {progress.index + 1} of {progress.total}: <strong>{progress.company}</strong>
        </p>
        <Button size="sm" variant="outline" onClick={onStop} disabled={progress.stopping}>
          {progress.stopping ? "Stopping after this one…" : "Stop after this one"}
        </Button>
      </div>
      <div className="otr-progress otr-let-bar" role="progressbar" aria-label="Letters done" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={done}>
        <div style={{ width: `${percent}%` }} />
      </div>
      <p className="otr-let-run-note">
        One letter at a time, written by this computer&rsquo;s AI. Keep this tab open. You can keep reviewing other letters while it works.
      </p>
    </Notice>
  );
}

/** What to say about a finished run: the tone, the title and the sentences. */
function describe(summary) {
  const problems = summary.failed.length > 0 || summary.aborted;
  const tone = problems ? "error" : summary.stopped.length > 0 || summary.notStarted > 0 ? "warn" : "success";
  const lines = [
    summary.written > 0 && `${plural(summary.written, "letter")} written${summary.needsEdit ? `, ${summary.needsEdit} of them need an edit` : ""}.`,
    summary.stopped.length > 0 && `${plural(summary.stopped.length, "letter")} stopped (nothing to write about, no address, or the company isn't active).`,
    summary.failed.length > 0 && `${plural(summary.failed.length, "letter")} failed (the reasons are below). You can try ${summary.failed.length === 1 ? "it" : "them"} again.`,
    summary.notStarted > 0 && `${plural(summary.notStarted, "letter")} not started.`,
  ].filter(Boolean);
  const title = summary.aborted ? "The run stopped early" : summary.notStarted > 0 ? "Stopped" : "Finished";
  return { tone, title, lines };
}

function Summary({ summary, tone, title, lines, onDismiss }) {
  const details = [
    ...summary.failed.map((item) => `${item.company}: ${item.message}`),
    ...summary.stopped.map((item) => `${item.company}: ${item.detail || "stopped"}`),
  ];

  return (
    <Notice tone={tone} title={title} className="otr-let-run">
      {summary.aborted && <p>{summary.aborted}</p>}
      {lines.length === 0 && !summary.aborted && <p>Nothing was written.</p>}
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {details.length > 0 && (
        <details className="otr-let-details">
          <summary>What happened to each one</summary>
          <ul className="otr-let-problems">
            {details.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="otr-let-run-end">
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </Notice>
  );
}

export default function RunPanel({ run }) {
  const finished = !run.progress && run.summary ? describe(run.summary) : null;
  // A live region that is there before its words are, so a screen reader reads the summary out when it appears. It is out of the layout (the
  // page spaces its children), and a summary with problems is already read out as an alert, so it is left empty then.
  const announcement = finished && finished.tone !== "error" ? [`${finished.title}.`, ...finished.lines].join(" ") : "";
  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
      {run.progress && <Progress progress={run.progress} onStop={run.stop} />}
      {finished && <Summary summary={run.summary} {...finished} onDismiss={run.dismiss} />}
    </>
  );
}
