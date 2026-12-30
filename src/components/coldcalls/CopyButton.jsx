import { useEffect, useRef, useState } from "react";
import { Icons, cn } from "../ui";

/** Copies `text`, and says so for a moment. Safe inside a table row: the press does not open the row. */
export default function CopyButton({ text, label, className }) {
  const [said, setSaid] = useState("");
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(e) {
    e.stopPropagation();
    let next = "Copied";
    try { await navigator.clipboard.writeText(text); }
    catch { next = "Couldn't copy"; }
    setSaid(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaid(""), 1500);
  }

  return (
    <button type="button" className={cn("cc-copy", className, said === "Copied" && "is-done")} onClick={copy} aria-label={label || `Copy ${text}`}>
      {said === "Copied" ? <Icons.Check size={13} sw={2.4} aria-hidden="true" /> : <Icons.Copy size={13} sw={1.9} aria-hidden="true" />}
      <span aria-live="polite">{said || "Copy"}</span>
    </button>
  );
}
