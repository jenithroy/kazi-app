/**
 * The bar above the list of conversations, like Gmail's: a tick box that selects everything on the page (with a small menu for the other
 * ways of selecting), refresh, the actions for what is ticked, the search box with its filter (follow up, mailbox, dates), and the pager
 * ("1–50 of 312", newer, older).
 *
 * It holds no mail of its own: the screen passes the page in and takes back what the person asked for. The search text is the screen's too,
 * which waits 300 ms after the last key before it asks the database.
 */
import { useEffect, useRef, useState } from "react";
import { Icons, cn } from "../ui";
import { Button, Field, inputClass } from "./ui";
import { PAGE_SIZE, canStop, folderFlags, hasUnhandledReply, pagerLabel } from "./mailModel";
import { BanIcon, SlidersIcon, StopIcon } from "./mailIcons";

/**
 * An open/closed state for a small panel under a button: it closes on a press outside it and on Escape. That Escape is the panel's alone: it is
 * taken on the way down (before the screen's own Escape, which clears the ticks and closes the conversation, ever sees it) and stopped, so one
 * press closes the panel and the next one does the screen's work.
 */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      ref.current?.querySelector("button")?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  return [open, setOpen, ref];
}

function SelectMenu({ rows, selected, onSelectAll, onSelectWhere }) {
  const [open, setOpen, ref] = usePopover();
  const checkbox = useRef(null);
  const ticked = rows.filter((row) => selected.has(row.conversation_id)).length;
  const all = rows.length > 0 && ticked === rows.length;
  useEffect(() => {
    if (checkbox.current) checkbox.current.indeterminate = ticked > 0 && !all;
  }, [ticked, all]);

  const pick = (action) => {
    action();
    setOpen(false);
  };
  return (
    <div className="otr-mail-selectall" ref={ref}>
      <input
        ref={checkbox}
        type="checkbox"
        checked={all}
        disabled={rows.length === 0}
        onChange={(event) => onSelectAll(event.target.checked)}
        aria-label="Select all conversations on this page"
      />
      <button type="button" className="otr-icon-btn otr-icon-btn--tiny" aria-haspopup="menu" aria-expanded={open} aria-label="More ways to select" onClick={() => setOpen(!open)}>
        <Icons.ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="otr-mail-menu" role="menu" aria-label="Select">
          <button type="button" role="menuitem" onClick={() => pick(() => onSelectAll(true))}>All on this page</button>
          <button type="button" role="menuitem" onClick={() => pick(() => onSelectAll(false))}>None</button>
          <button type="button" role="menuitem" onClick={() => pick(() => onSelectWhere(hasUnhandledReply))}>Replies to handle</button>
          <button type="button" role="menuitem" onClick={() => pick(() => onSelectWhere((row) => folderFlags(row).waiting))}>Still waiting</button>
        </div>
      )}
    </div>
  );
}

/** The search box and its filter menu. `filters` is what is applied now: { followup, mailbox, from, to }. */
function SearchBox({ value, onChange, searchRef, filters, followUps, mailboxes, onApply, onClear }) {
  const [open, setOpen, ref] = usePopover();
  const [draft, setDraft] = useState(filters);
  const active = [filters.followup, filters.mailbox, filters.from, filters.to].filter(Boolean).length;
  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));
  const toggle = () => {
    if (!open) setDraft(filters);
    setOpen(!open);
  };
  return (
    <div className="otr-mail-search" ref={ref} role="search">
      <Icons.Search size={16} aria-hidden="true" className="otr-mail-search-ico" />
      <input
        ref={searchRef}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search mail"
        aria-label="Search mail"
        aria-keyshortcuts="/"
        className={cn(inputClass, "otr-mail-search-input")}
        autoComplete="off"
      />
      <button
        type="button"
        className={cn("otr-icon-btn", active > 0 && "is-on")}
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={active ? `Search filters, ${active} on` : "Search filters"}
        title="Filter by follow up, mailbox or date"
      >
        <SlidersIcon size={16} aria-hidden="true" />
        {active > 0 && <span className="otr-mail-filter-n">{active}</span>}
      </button>
      {open && (
        <form
          className="otr-mail-filterpop"
          role="dialog"
          aria-label="Search filters"
          onSubmit={(event) => {
            event.preventDefault();
            onApply(draft);
            setOpen(false);
          }}
        >
          <Field id="mail-filter-followup" label="Follow up">
            <select id="mail-filter-followup" className={inputClass} value={draft.followup} onChange={set("followup")}>
              <option value="">Any follow up</option>
              {followUps.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="mail-filter-mailbox" label="Mailbox">
            <select id="mail-filter-mailbox" className={inputClass} value={draft.mailbox} onChange={set("mailbox")}>
              <option value="">Any mailbox</option>
              {mailboxes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.email}
                </option>
              ))}
            </select>
          </Field>
          <div className="otr-grid2">
            <Field id="mail-filter-from" label="From">
              <input id="mail-filter-from" type="date" className={inputClass} value={draft.from} max={draft.to || undefined} onChange={set("from")} />
            </Field>
            <Field id="mail-filter-to" label="To">
              <input id="mail-filter-to" type="date" className={inputClass} value={draft.to} min={draft.from || undefined} onChange={set("to")} />
            </Field>
          </div>
          <p className="otr-hint otr-p0">Dates are the day of the latest email or reply in a conversation.</p>
          <div className="otr-row otr-row--end">
            <Button variant="ghost" size="sm" onClick={() => { onClear(); setOpen(false); }}>
              Clear filters
            </Button>
            <Button variant="primary" size="sm" type="submit">
              Apply
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function MailToolbar({
  rows,
  selected,
  canEdit,
  onSelectAll,
  onSelectWhere,
  onRefresh,
  refreshing,
  bulk,
  searchInput,
  onSearchInput,
  searchRef,
  filters,
  followUps,
  mailboxes,
  onApplyFilters,
  onClearFilters,
  page,
  total,
  onPage,
  onSettings,
  wide,
}) {
  const picked = rows.filter((row) => selected.has(row.conversation_id));
  const toHandle = picked.filter(hasUnhandledReply);
  const toStop = picked.filter(canStop);
  const toBlock = picked.filter((row) => row.prospect_email && !row.suppressed);
  const lastPageReached = (page + 1) * PAGE_SIZE >= total;

  return (
    <div className="otr-mail-toolbar">
      <SearchBox
        value={searchInput}
        onChange={onSearchInput}
        searchRef={searchRef}
        filters={filters}
        followUps={followUps}
        mailboxes={mailboxes}
        onApply={onApplyFilters}
        onClear={onClearFilters}
      />
      <div className="otr-mail-toolbar-row">
        <SelectMenu rows={rows} selected={selected} onSelectAll={onSelectAll} onSelectWhere={onSelectWhere} />
        <button type="button" className="otr-icon-btn" onClick={onRefresh} disabled={refreshing} aria-label="Refresh" title="Refresh">
          <Icons.RefreshCw size={16} aria-hidden="true" className={refreshing ? "otr-spin" : undefined} />
        </button>
        {!wide && (
          <button type="button" className="otr-icon-btn" onClick={() => onSettings("open")} aria-label="Mailbox settings" title="Mailbox settings">
            <Icons.Settings size={16} aria-hidden="true" />
          </button>
        )}
        {picked.length > 0 && (
          <div className="otr-mail-bulk" role="group" aria-label={`${picked.length} selected`}>
            <span className="otr-mail-bulk-n">{picked.length} selected</span>
            {canEdit && (
              <>
                <Button variant="outline" size="sm" disabled={toHandle.length === 0} onClick={() => bulk.handled(toHandle)} title={toHandle.length ? undefined : "None of these has a reply to handle"}>
                  <Icons.Check size={14} aria-hidden="true" /> Mark as handled
                </Button>
                <Button variant="outline" size="sm" disabled={toStop.length === 0} onClick={() => bulk.stop(toStop)} title={toStop.length ? undefined : "None of these has follow-up emails still to go"}>
                  <StopIcon size={14} aria-hidden="true" /> Stop follow ups
                </Button>
                <Button variant="outline" size="sm" disabled={toBlock.length === 0} onClick={() => bulk.block(toBlock)}>
                  <BanIcon size={14} aria-hidden="true" /> Do not contact
                </Button>
              </>
            )}
          </div>
        )}
        <span className="otr-grow" />
        <div className="otr-mail-pager" role="group" aria-label="Pages">
          <span className="otr-num">{pagerLabel(page, PAGE_SIZE, total)}</span>
          <button type="button" className="otr-icon-btn" onClick={() => onPage(page - 1)} disabled={page === 0} aria-label="Newer conversations" title="Newer">
            <Icons.ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button type="button" className="otr-icon-btn" onClick={() => onPage(page + 1)} disabled={lastPageReached} aria-label="Older conversations" title="Older">
            <Icons.ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
