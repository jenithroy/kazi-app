// Shown when there are no letters at all: either no prospect has a website (so none can be started, and the way forward is the prospects
// list) or some do (and the way forward is to start them).
import { Link } from "react-router-dom";
import { Button, EmptyState, buttonClass } from "../ui";
import { outreachPath } from "../OutreachShell";

export default function EmptyLetters({ prospectsWithWebsite, canEdit, starting, onStart }) {
  if (prospectsWithWebsite > 0) {
    return (
      <EmptyState
        title="No letters yet"
        action={
          canEdit && (
            <Button variant="primary" busy={starting} onClick={onStart}>
              Start letters for new prospects
            </Button>
          )
        }
      >
        A letter is started for each prospect that has a website.{canEdit ? "" : " Someone with Edit access on the Outreach tab needs to start them."}
      </EmptyState>
    );
  }
  return (
    <EmptyState
      title="No prospects with a website yet"
      action={
        <Link to={outreachPath("prospects")} className={buttonClass("primary")}>
          Go to prospects
        </Link>
      }
    >
      A letter is started for each prospect that has a website. Add a website when you add or import prospects, then come back here.
    </EmptyState>
  );
}
