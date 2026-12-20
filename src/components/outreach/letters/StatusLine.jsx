// One quiet block under the summary chips: how many model calls today's allowance has left, and, when automatic writing is on, when it
// last ran and how that went.
import { describeSummary } from "./lettersMeta";
import { relativeTime } from "../ui";

export default function StatusLine({ settings, aiToday, state, now }) {
  const limit = settings.daily_ai_limit ?? 0;
  const calls = aiToday?.calls ?? 0;
  const used = limit > 0 && calls >= limit;
  const lastRun = state?.last_run_at ?? null;
  const summary = describeSummary(state?.last_run_summary);

  return (
    <div className="otr-let-status">
      <p className="otr-let-line">
        <span>
          AI calls today: <strong className="otr-num">{calls.toLocaleString("en-GB")}</strong> of <span className="otr-num">{limit.toLocaleString("en-GB")}</span>
        </span>
        {used && <span className="otr-let-warn"> The daily limit is used up. The automatic run stops for today at the limit; researching and writing by hand still works.</span>}
      </p>
      {settings.auto_write && (
        <p className="otr-let-line">
          Automatic writing is on.{" "}
          {lastRun ? (
            <>
              It last ran <time dateTime={lastRun}>{relativeTime(lastRun, now)}</time>
              {summary ? `: ${summary}.` : "."}
            </>
          ) : (
            "It hasn't run yet."
          )}
        </p>
      )}
      {settings.auto_write && state?.last_error && <p className="otr-let-line otr-let-bad">The last automatic run reported: {state.last_error}</p>}
    </div>
  );
}
