/**
 * Small building blocks the Outreach screens share, drawn by outreach.css (`.otr-*`).
 *
 * The names and props are the ones the website's /admin screens used (Button, Card, Field, Notice, Badge, EmptyState, ...), so the screens that
 * came across from there read the same; only the look is this app's. Icons are this app's own `Icons` (components/ui.jsx).
 */
import { Icons, cn } from "../ui";

export const inputClass = "otr-input";

/** Class names for a link that should look like a button. `variant`: primary, accent, outline, ghost, danger. `size`: sm, md. */
export function buttonClass(variant = "outline", size = "md") {
  return cn("otr-btn", `otr-btn--${variant}`, size === "sm" && "otr-btn--sm");
}

export function Button({ variant = "outline", size = "md", busy = false, disabled = false, type = "button", className, children, ...props }) {
  return (
    <button {...props} type={type} className={cn(buttonClass(variant, size), className)} disabled={busy || disabled} aria-busy={busy || undefined}>
      {busy && <Icons.RefreshCw size={14} className="otr-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Spinner({ label = "Loading" }) {
  return (
    <span role="status" className="otr-spinner">
      <Icons.RefreshCw size={16} className="otr-spin" aria-hidden="true" />
      {label}…
    </span>
  );
}

/** The title of a screen, with its one-line description and its actions on the right. */
export function PageHeader({ title, description, actions }) {
  return (
    <div className="otr-title">
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="otr-title-actions">{actions}</div>}
    </div>
  );
}

export function Card({ title, description, actions, children, className, flush = false }) {
  return (
    <section className={cn("otr-card", flush && "otr-card--flush", className)}>
      {(title || actions) && (
        <div className="otr-card-h">
          <div className="otr-grow">
            {title && <h3>{title}</h3>}
            {description && <p>{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className="otr-card-b">{children}</div>
    </section>
  );
}

/** `tone`: neutral, green, amber, red, blue. */
export function Badge({ tone = "neutral", children }) {
  return <span className={cn("otr-badge", tone !== "neutral" && `otr-badge--${tone}`)}>{children}</span>;
}

/** `tone`: info, warn, error, success. */
export function Notice({ tone = "info", title, children, className }) {
  return (
    <div role={tone === "error" ? "alert" : undefined} className={cn("otr-notice", tone !== "info" && `otr-notice--${tone}`, className)}>
      {title && <p className="otr-notice-title">{title}</p>}
      <div>{children}</div>
    </div>
  );
}

export function Field({ id, label, hint, error, counter, children }) {
  return (
    <div className="otr-field">
      <div className="otr-field-top">
        <label htmlFor={id}>{label}</label>
        {counter}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="otr-error">{error}</p>
      ) : (
        hint && <p id={`${id}-hint`} className="otr-hint">{hint}</p>
      )}
    </div>
  );
}

/** "52 / 30–60": amber outside the range. */
export function CharCount({ length, min, max }) {
  const ok = length >= min && length <= max;
  return <span className={cn("otr-count", length > 0 && (ok ? "is-ok" : "is-warn"))}>{length} / {min}–{max}</span>;
}

const CHECK_ICONS = {
  pass: <Icons.Check size={14} className="otr-pass" aria-hidden="true" />,
  warn: <Icons.AlertTriangle size={14} className="otr-warnc" aria-hidden="true" />,
  fail: <Icons.X size={14} className="otr-failc" aria-hidden="true" />,
};
const CHECK_LABELS = { pass: "Passed", warn: "Needs attention", fail: "Problem" };

export function CheckList({ checks }) {
  return (
    <ul className="otr-checks">
      {checks.map((check) => (
        <li key={check.id}>
          {CHECK_ICONS[check.status]}
          <span>
            <span className="sr-only">{CHECK_LABELS[check.status]}: </span>
            <b>{check.label}</b>
            {check.status !== "pass" && <span>{check.hint}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function EmptyState({ title, children, action }) {
  return (
    <div className="otr-empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action && <div className="otr-row">{action}</div>}
    </div>
  );
}

const RELATIVE = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });
const STEPS = [[60, "second"], [60, "minute"], [24, "hour"], [7, "day"], [4.35, "week"], [12, "month"], [Infinity, "year"]];

/** "3 hours ago" / "in 2 days". `now` is passed in so renders stay pure. */
export function relativeTime(iso, now) {
  if (!iso) return "";
  let value = (new Date(iso).getTime() - now) / 1000;
  for (const [size, unit] of STEPS) {
    if (Math.abs(value) < size) return RELATIVE.format(Math.round(value), unit);
    value /= size;
  }
  return "";
}
