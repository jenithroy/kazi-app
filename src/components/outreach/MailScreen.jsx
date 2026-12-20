/**
 * Marketing › Outreach › Mail (/marketing/outreach/mail): every email that has gone out and every answer, in one Gmail-style screen. It replaces
 * the separate Replies and Mailboxes tabs.
 *
 *   wide (1100px and up)  the folders and mailboxes on the left, the list of conversations in the middle, the open conversation on the right
 *   tablet (700–1099)     the folders become a row of chips on top; the list and the conversation are two views, a back arrow returns
 *   phone (under 700)     the same, in one column
 *
 * A conversation is one enrolment of one prospect: the first email, its follow-ups and any reply (the database's `outreach_conversations` view,
 * migration 0087). The folders are labels, so a conversation can be in several: All sent, No reply yet, Replied, Followed up, Needs attention,
 * Bounced and opted out, Auto replies. Everything the old Replies tab did is here (record Interested / Meeting booked / Not interested, mark a
 * reply as handled), with Pause / Resume / Stop for the follow-ups still to go and Do not contact.
 *
 * Where it is: the address says it (?folder=&mailbox=&followup=&q=&from=&to=&page=&c=&mailboxes=), so a link, a reload and the Back button all
 * work, and the old /replies and /mailboxes addresses land on the right folder and with the settings open. The list is asked for 50 at a time,
 * the counts in one call, the search 300 ms after the last key; the page that was on screen stays until the next has arrived.
 *
 * Keyboard: j / k or the arrow keys move along the list, Enter opens, x ticks, / searches, Escape goes back. What changes is announced politely.
 * Anything that writes is only offered with Edit on the Outreach tab (`canEdit`); the database refuses it for everyone else anyway.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import useAsk from "../billing/useAsk";
import { Icons, cn } from "../ui";
import {
  addSuppressions,
  connectUrl,
  listFollowUpNames,
  listMail,
  listMailboxes,
  mailCounts,
  mailboxSentCounts,
  markConversationHandled,
  setProspectStatus,
  updateEnrollments,
} from "../../lib/outreach/api";
import { Button } from "./ui";
import { outreachPath, useOutreach } from "./OutreachShell";
import MailSidebar, { FolderChips } from "./MailSidebar";
import MailToolbar from "./MailToolbar";
import MailList from "./MailList";
import MailThread from "./MailThread";
import MailboxDrawer from "./MailboxDrawer";
import {
  DEFAULT_FOLDER,
  PAGE_SIZE,
  dateBounds,
  folderLabel,
  hasUnhandledReply,
  lastPage,
  mailboxColors,
  messageScope,
  pagerLabel,
  readMailQuery,
  recipientName,
  writeMailQuery,
  FOLDERS,
} from "./mailModel";
import "./mail.css";

const WIDE = "(min-width: 1100px)";

/** Whether the window matches a media query, kept up to date. */
function useMedia(queryText) {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(queryText).matches);
  useEffect(() => {
    const list = window.matchMedia(queryText);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [queryText]);
  return matches;
}

const typingIn = (target) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || (target.tagName === "INPUT" && !["checkbox", "radio", "button", "submit"].includes(target.type)));

function EmptyMail({ query, counts, filtersOn, canEdit, onConnect, onClear }) {
  if (filtersOn || query.q) {
    return (
      <div className="otr-mail-state">
        <strong>Nothing matches</strong>
        <p>No conversation here has those words or filters. Try other words, or start again from everything.</p>
        <Button variant="outline" size="sm" onClick={onClear}>
          Clear search and filters
        </Button>
      </div>
    );
  }
  if (query.folder === DEFAULT_FOLDER && counts && !counts.all && !counts.replied && !counts.attention) {
    return (
      <div className="otr-mail-state otr-mail-first">
        <strong>No mail yet</strong>
        <p>Every email that goes out, and every answer, shows up here, like the Sent folder in Gmail. To get going:</p>
        <ol>
          <li>
            Connect the Google account the emails are sent from.
            {canEdit && (
              <>
                {" "}
                <button type="button" className="otr-mail-linkbtn" onClick={onConnect}>
                  Connect a mailbox
                </button>
              </>
            )}
          </li>
          <li>
            Write a follow up: a first email and the follow-up emails that go out if nobody replies.
            {canEdit && (
              <>
                {" "}
                <Link className="otr-link" to={outreachPath("follow-up")}>
                  Write a follow up
                </Link>
              </>
            )}
          </li>
          <li>
            Add prospects to it.{" "}
            <Link className="otr-link" to={outreachPath("prospects")}>
              Prospects
            </Link>
          </li>
        </ol>
        {!canEdit && <p>Someone with Edit on the Outreach tab does these three things; the mail appears here as it goes out.</p>}
      </div>
    );
  }
  const folder = FOLDERS.find((item) => item.id === query.folder);
  return (
    <div className="otr-mail-state">
      <strong>{query.folder === DEFAULT_FOLDER ? "No mail here" : `Nothing in ${folder?.label ?? "this folder"}`}</strong>
      <p>
        {folder?.help}
        {query.folder === "replied" && " New replies appear here within a minute of arriving in Gmail."}
      </p>
    </div>
  );
}

export default function MailScreen() {
  const { canEdit, personId, profile, now, notify, refreshReplyCount } = useOutreach();
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => readMailQuery(params), [params]);
  const wide = useMedia(WIDE);
  const [asking, ask] = useAsk();
  const navigate = useNavigate();
  const location = useLocation();

  /**
   * Changes part of the address. A filter, folder or page change goes in place; opening a conversation (on a narrow screen) and the mailbox settings add a
   * step, so Back closes them. `state` is kept with that step. It never changes identity (the router's own setter does, with every address), so effects that
   * use it don't run again for nothing.
   */
  const setParamsRef = useRef(setParams);
  setParamsRef.current = setParams;
  const go = useCallback((patch, { replace = true, state } = {}) => setParamsRef.current((current) => writeMailQuery({ ...readMailQuery(current), ...patch }), { replace, state }), []);

  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [counts, setCounts] = useState(null);
  const [mailboxes, setMailboxes] = useState(null);
  const [mailboxError, setMailboxError] = useState(null);
  const [sent, setSent] = useState({});
  const [followUps, setFollowUps] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [activeId, setActiveId] = useState(null);
  const [searchInput, setSearchInput] = useState(query.q);
  const [announce, setAnnounce] = useState("");
  const pushedSearch = useRef(query.q);
  const rowRefs = useRef(new Map());
  const headingRef = useRef(null);
  const searchRef = useRef(null);
  const lastOpened = useRef(null);
  const registerRow = useCallback((id, element) => {
    if (element) rowRefs.current.set(id, element);
    else rowRefs.current.delete(id);
  }, []);

  // --- loading -------------------------------------------------------------------------------------------
  const { folder, mailbox, followup, q, from, to, page } = query;

  useEffect(() => {
    let active = true;
    setLoading(true);
    const bounds = dateBounds({ from, to });
    listMail({ folder, mailbox, followup, from: bounds.from, to: bounds.to, search: q, page }).then(
      (data) => {
        if (!active) return;
        // The page asked for is past the end (what was on it has been dealt with): go to the last one.
        if (data.rows.length === 0 && data.total > 0 && page > 0) {
          go({ page: lastPage(PAGE_SIZE, data.total) });
          return;
        }
        setResult(data);
        setError(null);
        setLoading(false);
        setAnnounce(`${folderLabel(folder)}: ${pagerLabel(page, PAGE_SIZE, data.total)}`);
      },
      (loadError) => {
        if (!active) return;
        setError(loadError.message);
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [folder, mailbox, followup, from, to, q, page, version, go]);

  useEffect(() => {
    let active = true;
    mailCounts({ mailbox, followup }).then(
      (data) => active && setCounts(data),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [mailbox, followup, version]);

  const loadMailboxes = useCallback(
    () =>
      Promise.all([listMailboxes(), mailboxSentCounts()]).then(
        ([rows, sentCounts]) => {
          setMailboxes(rows);
          setSent(sentCounts);
          setMailboxError(null);
        },
        (loadError) => setMailboxError(loadError.message),
      ),
    [],
  );
  useEffect(() => {
    loadMailboxes();
  }, [loadMailboxes, version]);

  useEffect(() => {
    let active = true;
    listFollowUpNames().then(
      (rows) => active && setFollowUps(rows),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);

  // Coming back to the tab (or the window) brings the list up to date, the way Gmail does.
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const rows = result?.rows ?? null;
  const total = result?.total ?? 0;
  const colors = useMemo(() => mailboxColors(mailboxes ?? []), [mailboxes]);
  const openRow = rows?.find((row) => row.conversation_id === query.open) ?? null;

  // A conversation that is not on this page any more (it was dealt with, or the address is old): close it.
  useEffect(() => {
    if (query.open && rows && !loading && !openRow) go({ open: "" });
  }, [query.open, rows, loading, openRow, go]);

  // Keep the one tab stop of the list on a row that exists.
  useEffect(() => {
    if (!rows?.length) return;
    if (!activeId || !rows.some((row) => row.conversation_id === activeId)) setActiveId(openRow?.conversation_id ?? rows[0].conversation_id);
  }, [rows, activeId, openRow]);

  // What was ticked stays ticked only while it is on the page.
  useEffect(() => {
    if (!rows) return;
    setSelected((current) => {
      const keep = new Set(rows.map((row) => row.conversation_id));
      const next = new Set([...current].filter((id) => keep.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [rows]);

  // The search box is the screen's own until 300 ms after the last key; then it goes into the address (and so to the database).
  useEffect(() => {
    if (searchInput.trim() === q) return undefined;
    const timer = setTimeout(() => {
      pushedSearch.current = searchInput.trim();
      go({ q: searchInput.trim(), page: 0, open: "" });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, q, go]);
  // The address changed by itself (Back, a link): show it in the box.
  useEffect(() => {
    if (q === pushedSearch.current) return;
    pushedSearch.current = q;
    setSearchInput(q);
  }, [q]);

  // On a narrow screen opening a conversation replaces the list: put the focus on it, and back on the row when it is closed. It runs when the
  // conversation opened or closed, and when its row first turns up (an address that names one, before the list has loaded): never again for a refresh
  // of the same list, which would take the focus away from whatever the person had moved to.
  const paneReady = Boolean(openRow);
  useEffect(() => {
    if (wide) return;
    if (query.open) {
      lastOpened.current = query.open;
      headingRef.current?.focus({ preventScroll: true });
    } else if (lastOpened.current) {
      rowRefs.current.get(lastOpened.current)?.focus({ preventScroll: true });
      lastOpened.current = null;
    }
  }, [query.open, wide, paneReady]);

  // --- changing what is shown -------------------------------------------------------------------------------
  const setFolder = (id) => {
    setSelected(new Set());
    go({ folder: id, page: 0, open: "" });
  };
  const setMailbox = (id) => {
    setSelected(new Set());
    go({ mailbox: id, page: 0, open: "" });
  };
  const setPage = (next) => {
    setSelected(new Set());
    go({ page: Math.max(0, next), open: "" });
  };
  const applyFilters = (draft) => go({ followup: draft.followup, mailbox: draft.mailbox, from: draft.from, to: draft.to, page: 0, open: "" });
  const clearFilters = () => {
    setSearchInput("");
    go({ followup: "", mailbox: "", from: "", to: "", q: "", page: 0, open: "" });
  };
  const open = useCallback(
    (row) => {
      setActiveId(row.conversation_id);
      // On a narrow screen this is a step of its own (the list is replaced by the conversation); the step says so, so closing it can go back one.
      go({ open: row.conversation_id }, { replace: wide, state: wide ? undefined : { mailOpened: true } });
    },
    [go, wide],
  );
  // Closing a conversation that was opened as a step is Back, so the phone's own Back button is not left with the same list to go back to (it would
  // take two presses to leave). Opened any other way (a link, a reload, a wide screen) there is no such step, and the address is changed in place.
  const openedAsStep = !wide && Boolean(query.open) && location.state?.mailOpened === true;
  const closeConversation = useCallback(() => (openedAsStep ? navigate(-1) : go({ open: "" })), [openedAsStep, navigate, go]);
  const openSettings = (value = "open") => go({ mailboxes: value }, { replace: false });
  const closeSettings = () => go({ mailboxes: "" });

  // --- selecting -----------------------------------------------------------------------------------------------
  const toggle = useCallback((id) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setAnnounce(`${next.size} selected`);
      return next;
    });
  }, []);
  const selectAll = (on) => setSelected(on && rows ? new Set(rows.map((row) => row.conversation_id)) : new Set());
  const selectWhere = (test) => setSelected(new Set((rows ?? []).filter(test).map((row) => row.conversation_id)));

  // --- what a person can do to mail -----------------------------------------------------------------------------
  const patchRows = useCallback((ids, patch) => {
    setResult((current) => (current ? { ...current, rows: current.rows.map((row) => (ids.includes(row.conversation_id) ? { ...row, ...(typeof patch === "function" ? patch(row) : patch) } : row)) } : current));
  }, []);

  const done = useCallback(
    (message) => {
      notify(message);
      refreshReplyCount();
      refresh();
    },
    [notify, refreshReplyCount, refresh],
  );
  const failed = useCallback((problem) => notify(problem.message ?? String(problem), "error"), [notify]);
  const who = profile?.name || profile?.email || "someone";

  const actions = useMemo(
    () => ({
      reload: refresh,
      async handled(list) {
        try {
          await Promise.all(list.map((row) => markConversationHandled(messageScope(row), personId)));
          patchRows(list.map((row) => row.conversation_id), { unhandled_replies: 0 });
          done(list.length === 1 ? "Marked as handled." : `Marked ${list.length} conversations as handled.`);
        } catch (problem) {
          failed(problem);
        }
      },
      async stop(list) {
        const one = list.length === 1;
        const yes = await ask({
          title: one ? `Stop the follow ups for ${recipientName(list[0])}?` : `Stop the follow ups for ${list.length} people?`,
          body: <p>The follow-up emails that haven&rsquo;t gone out yet won&rsquo;t be sent. A follow up that is stopped can&rsquo;t be started again for the same person.</p>,
          confirmLabel: "Stop follow ups",
          danger: true,
        });
        if (!yes) return;
        try {
          await updateEnrollments(list.map((row) => row.enrollment_id), { status: "stopped", status_detail: `Stopped by ${who}` });
          patchRows(list.map((row) => row.conversation_id), { status: "stopped", status_detail: `Stopped by ${who}`, followups_left: 0 });
          done(one ? `Stopped the follow ups for ${recipientName(list[0])}.` : `Stopped the follow ups for ${list.length} people.`);
        } catch (problem) {
          failed(problem);
        }
      },
      async block(list) {
        const one = list.length === 1;
        const yes = await ask({
          title: one ? "Never email them again?" : `Never email these ${list.length} people again?`,
          body: <p>{one ? list[0].prospect_email : `${list.length} addresses`} go on the do-not-contact list, and any follow up they&rsquo;re in stops now.</p>,
          confirmLabel: "Never email",
          danger: true,
        });
        if (!yes) return;
        try {
          await addSuppressions(list.map((row) => row.prospect_email), "manual", `Added by ${profile?.email ?? who}`);
          done(one ? `${recipientName(list[0])} won't be emailed again.` : `${list.length} people won't be emailed again.`);
        } catch (problem) {
          failed(problem);
        }
      },
      async outcome(row, status) {
        try {
          await setProspectStatus([row.prospect_id], status);
          if (status === "not_interested") await addSuppressions([row.prospect_email], "not_interested", `Replied: ${row.snippet?.slice(0, 120) ?? ""}`);
          if (hasUnhandledReply(row)) await markConversationHandled(messageScope(row), personId);
          const label = { interested: "interested", meeting: "meeting booked" }[status];
          done(status === "not_interested" ? `${recipientName(row)} won't be emailed again.` : `Marked ${recipientName(row)} as ${label}.`);
        } catch (problem) {
          failed(problem);
        }
      },
      async pause(row) {
        try {
          await updateEnrollments([row.enrollment_id], { status: "paused" });
          patchRows([row.conversation_id], { status: "paused" });
          done(`Paused the follow ups for ${recipientName(row)}.`);
        } catch (problem) {
          failed(problem);
        }
      },
      async resume(row) {
        try {
          const retry = row.status === "error";
          await updateEnrollments([row.enrollment_id], { status: "active", status_detail: null, next_send_at: retry ? new Date().toISOString() : row.next_send_at });
          patchRows([row.conversation_id], { status: "active", status_detail: null });
          done(retry ? `${recipientName(row)} will be retried on the next run.` : `The follow ups for ${recipientName(row)} are going again.`);
        } catch (problem) {
          failed(problem);
        }
      },
    }),
    [ask, done, failed, patchRows, personId, profile, refresh, who],
  );

  async function connect() {
    try {
      window.location.assign(await connectUrl());
    } catch (problem) {
      failed(problem);
    }
  }

  // --- keyboard ------------------------------------------------------------------------------------------------
  const keys = useRef({});
  keys.current = { rows, activeId, selected, query, closeConversation };
  useEffect(() => {
    const onKey = (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector(".kmodal-overlay")) return;
      const { rows: list, activeId, selected: ticked, query: shown, closeConversation: close } = keys.current;
      // The row the keys act on is the one that has the focus (the screen's own record of it can be a render behind a key held down).
      const current = event.target.closest?.("[data-conversation]")?.dataset.conversation ?? activeId;
      const typing = typingIn(event.target);
      if (event.key === "Escape") {
        if (typing) {
          event.target.blur();
          return;
        }
        if (ticked.size) {
          event.preventDefault();
          setSelected(new Set());
        } else if (shown.open) {
          event.preventDefault();
          close();
        }
        return;
      }
      if (typing || !list?.length) return;
      const inList = event.target.closest?.(".otr-mail-rows");
      const step = event.key === "j" || (inList && event.key === "ArrowDown") ? 1 : event.key === "k" || (inList && event.key === "ArrowUp") ? -1 : 0;
      if (step) {
        event.preventDefault();
        const index = Math.max(0, list.findIndex((row) => row.conversation_id === current));
        const next = list[Math.min(list.length - 1, Math.max(0, index + step))];
        setActiveId(next.conversation_id);
        rowRefs.current.get(next.conversation_id)?.focus();
        return;
      }
      if (event.key === "x" && current) {
        event.preventDefault();
        toggle(current);
      } else if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggle]);

  const filtersOn = Boolean(followup || mailbox || from || to);
  const filterChips = [
    followup && { id: "followup", label: `Follow up: ${followUps.find((item) => item.id === followup)?.name ?? "…"}`, clear: { followup: "" } },
    mailbox && { id: "mailbox", label: `Mailbox: ${mailboxes?.find((item) => item.id === mailbox)?.email ?? "…"}`, clear: { mailbox: "" } },
    from && { id: "from", label: `From ${from}`, clear: { from: "" } },
    to && { id: "to", label: `To ${to}`, clear: { to: "" } },
  ].filter(Boolean);

  const showPane = Boolean(query.open && openRow);
  return (
    <div className={cn("otr-mail", wide && "is-wide")} data-view={showPane ? "thread" : "list"}>
      {asking}
      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>

      {wide ? (
        <MailSidebar
          folder={folder}
          onFolder={setFolder}
          counts={counts}
          mailboxes={mailboxes}
          mailboxError={mailboxError}
          sent={sent}
          colors={colors}
          activeMailbox={mailbox}
          onMailbox={setMailbox}
          onSettings={openSettings}
          onConnect={connect}
          canEdit={canEdit}
          now={now}
        />
      ) : (
        <FolderChips folder={folder} onFolder={setFolder} counts={counts} onSettings={openSettings} />
      )}

      <section className="otr-mail-listzone" aria-label={folderLabel(folder)}>
        <MailToolbar
          rows={rows ?? []}
          selected={selected}
          canEdit={canEdit}
          onSelectAll={selectAll}
          onSelectWhere={selectWhere}
          onRefresh={refresh}
          refreshing={loading}
          bulk={actions}
          searchInput={searchInput}
          onSearchInput={setSearchInput}
          searchRef={searchRef}
          filters={{ followup, mailbox, from, to }}
          followUps={followUps}
          mailboxes={mailboxes ?? []}
          onApplyFilters={applyFilters}
          onClearFilters={clearFilters}
          page={page}
          total={total}
          onPage={setPage}
          onSettings={openSettings}
          wide={wide}
        />
        {filterChips.length > 0 && (
          <div className="otr-mail-active" role="group" aria-label="Filters on">
            {filterChips.map((chip) => (
              <span key={chip.id} className="otr-mail-fchip is-on">
                {chip.label}
                <button type="button" onClick={() => go({ ...chip.clear, page: 0, open: "" })} aria-label={`Remove the filter ${chip.label}`}>
                  <Icons.X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
        <MailList
          rows={rows}
          loading={loading}
          error={error}
          onRetry={refresh}
          selected={selected}
          onToggle={toggle}
          activeId={activeId}
          onActive={setActiveId}
          openId={showPane ? query.open : null}
          onOpen={open}
          colors={colors}
          now={now}
          canEdit={canEdit}
          actions={actions}
          registerRow={registerRow}
          label={`${folderLabel(folder)}, ${total} ${total === 1 ? "conversation" : "conversations"}`}
          empty={<EmptyMail query={query} counts={counts} filtersOn={filtersOn} canEdit={canEdit} onConnect={() => openSettings("open")} onClear={clearFilters} />}
        />
        {wide && rows?.length > 0 && (
          <p className="otr-mail-keys">
            <kbd>j</kbd> <kbd>k</kbd> move · <kbd>Enter</kbd> open · <kbd>x</kbd> select · <kbd>/</kbd> search · <kbd>Esc</kbd> back
          </p>
        )}
      </section>

      <div className="otr-mail-pane">
        {showPane ? (
          <MailThread row={openRow} color={colors.get(openRow.mailbox_id)} onBack={wide ? null : closeConversation} canEdit={canEdit} now={now} refreshKey={version} actions={actions} headingRef={headingRef} />
        ) : (
          <div className="otr-mail-pane-empty">
            <p>Select a conversation to read it here.</p>
            <p className="otr-tiny otr-muted">Answer in Gmail as usual. This is where you see how far each follow up has got, and record what came of a reply.</p>
          </div>
        )}
      </div>

      {query.mailboxes && (
        <MailboxDrawer
          onClose={closeSettings}
          mailboxes={mailboxes}
          sent={sent}
          error={mailboxError}
          focusId={query.mailboxes === "open" ? null : query.mailboxes}
          onSaved={(row) => setMailboxes((current) => current?.map((item) => (item.id === row.id ? row : item)) ?? current)}
          onReload={() => {
            loadMailboxes();
            refresh();
          }}
        />
      )}
    </div>
  );
}
