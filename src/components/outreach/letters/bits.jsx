// Small pieces the Letters screens share: an outside link, the word counter, the list of problems and a page drawn on a canvas.
import { useEffect, useRef } from "react";
import { Ico, cn } from "../../ui";
import { Notice } from "../ui";
import { safeHttpUrl } from "./lettersMeta";

const ArrowUpRight = (p) => <Ico {...p} d="M7 17L17 7M8 7h9v9" />;

/** A link to another site, opened in a new tab and said so for a screen reader. Not a link at all when the address isn't a web address. */
export function ExtLink({ href, children, className }) {
  const safe = safeHttpUrl(href);
  if (!safe) return <span className={className}>{children}</span>;
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" className={cn("otr-link otr-let-ext", className)}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
      <ArrowUpRight size={12} sw={1.9} aria-hidden="true" />
    </a>
  );
}

/** "62 words (40 to 110)": green inside the range, amber outside it. Pass no range for a plain count. */
export function WordCount({ words, min, max, className }) {
  const ranged = typeof min === "number" && typeof max === "number";
  const ok = !ranged || (words >= min && words <= max);
  return (
    <span className={cn("otr-let-wc", words > 0 && ranged && (ok ? "is-ok" : "is-warn"), className)}>
      {words.toLocaleString("en-GB")} {words === 1 ? "word" : "words"}
      {ranged && ` (${min} to ${max})`}
    </span>
  );
}

/** The house-rule problems found in a letter or an email draft. */
export function ProblemNotice({ problems, title }) {
  if (!problems?.length) return null;
  return (
    <Notice tone="warn" title={title}>
      <ul className="otr-let-problems">
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </Notice>
  );
}

/** A canvas the drawing code made, put on the page (React can't render a DOM node it didn't create). */
export function CanvasPage({ canvas, label, className }) {
  const host = useRef(null);
  useEffect(() => {
    const node = host.current;
    if (!node || !canvas) return undefined;
    canvas.style.display = "block";
    canvas.style.maxWidth = "100%";
    canvas.style.height = "auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    node.replaceChildren(canvas);
    return () => node.replaceChildren();
  }, [canvas, label]);
  return <div ref={host} className={cn("otr-let-page", className)} />;
}
