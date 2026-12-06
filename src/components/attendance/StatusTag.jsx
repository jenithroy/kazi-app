import { STATE_TONE, labelOf } from "../../lib/attendance";
import { cn } from "../ui";

/** How a day went, in a word and a colour (the page's own words: lib/attendance.js). `date` says which era's word: "Hours complete" from the hours era, else "Present". */
export default function StatusTag({ state, date, children, className }) {
  const tone = STATE_TONE[state];
  return (
    <span className={cn("kb-tag", tone && tone !== "mute" && `kb-tag--${tone}`, className)}>
      {children ?? labelOf(state, date)}
    </span>
  );
}
