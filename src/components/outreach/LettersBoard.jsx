/**
 * Marketing › Outreach › Letters (/marketing/outreach/letters): short personal letters to prospects, researched from the prospect's own
 * website, written from facts that can be quoted word for word, read and approved by a person, then printed in a handwriting style with a
 * QR code and posted by hand.
 *
 * The page is a list of letters with a row of chips above it that filter by where a letter stands (to research, to write, to review, ready
 * to post, posted, stopped). A row opens into the letter, the facts and quotes it rests on, the QR code details and the email draft, with the
 * buttons for what can be done next. Tick letters to approve or reject them together, to research and write them (one at a time, with a
 * Stop button), to download the print pack (a PDF of the approved letters) and to mark them as posted once they are in the post.
 *
 * Everything that changes something is only offered with Edit on the Outreach tab (`canEdit`); the settings are read-only unless the person
 * is an admin (`isAdmin`). The database refuses anyone else anyway: this is so the page does not offer what would fail. The reads, the four
 * small changes and the settings are src/lib/outreach/lettersApi.js; the model calls run in the Worker. The letters are drawn in the browser
 * by src/lib/outreach/letters/handwriting, which is loaded only when a letter is previewed or downloaded.
 *
 * The pieces are in ./letters: a row (LetterCard), the dialogs (LetterPreview, LetterSettings), the bar and the run's panel, and the hooks
 * that run the one-at-a-time research and write (useLetterRun, whose run lives in runStore and so carries on when this page is left) and
 * the actions on several letters at once (useBulkActions).
 *
 * The screen holds a copy of the database that several things change at once (the person's own clicks, the run, a reload that was asked
 * for a while ago). Every letter has `updated_at`, and whatever comes in never replaces a row that is newer than it (see mergeSnapshot).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icons, cn } from "../ui";
import {
  addLetters,
  applyPatches,
  isNewer,
  loadLetterSettings,
  loadLetters,
  loadLettersByIds,
  mergeRows,
  mergeSnapshot,
  patchRows,
} from "../../lib/outreach/lettersApi";
import { Button, Card, Notice, PageHeader, Spinner, inputClass } from "./ui";
import { Pagination } from "./parts";
import useAsk from "../billing/useAsk";
import { useOutreach } from "./OutreachShell";
import BulkBar from "./letters/BulkBar";
import EmptyLetters from "./letters/EmptyLetters";
import LetterCard from "./letters/LetterCard";
import LetterPreview from "./letters/LetterPreview";
import LetterSettings from "./letters/LetterSettings";
import RunPanel from "./letters/RunPanel";
import StatusLine from "./letters/StatusLine";
import useBulkActions from "./letters/useBulkActions";
import useDrafts from "./letters/useDrafts";
import useLetterRun from "./letters/useLetterRun";
import { runPatches } from "./letters/runStore";
import { downloadLetterPdf } from "./letters/drawing";
import { BULK_RUNNABLE, GROUPS, GROUP_OF, REJECTABLE, WAITING, byCompany, companyOf, plural, recipientName } from "./letters/lettersMeta";
import "./letters/letters.css";

const PAGE_SIZE = 20;
// Coming back to the tab after at least this long reads the letters again.
const REFRESH_AFTER_AWAY_MS = 60_000;

const NOTHING_TO_START =
  "No new letters to start. A prospect needs a website, and must not be a customer, not interested, bounced, unsubscribed or on the do-not-contact list.";

const searchText = (letter) =>
  [companyOf(letter), recipientName(letter), letter.prospect?.email, letter.prospect?.website, letter.slug, letter.address?.postalCode, letter.address?.city]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

function countGroups(letters) {
  const counts = { all: letters.length };
  for (const group of GROUPS) counts[group.id] = 0;
  for (const letter of letters) {
    const id = GROUP_OF[letter.status];
    if (id) counts[id] += 1;
  }
  return counts;
}

/** The chip a person lands on: what needs reading first, else the first chip that has anything in it. */
const firstGroup = (counts) => (counts.to_review ? "to_review" : GROUPS.find((group) => counts[group.id])?.id ?? "all");

/** The browser's own "leave this page?" question, for a tab closed while something typed is not saved. */
function askBeforeLeaving(event) {
  event.preventDefault();
  event.returnValue = "";
}

export default function LettersBoard() {
  const { canEdit, isAdmin, now, notify } = useOutreach();
  const [asking, ask] = useAsk();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [group, setGroup] = useState(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(() => new Set());
  const [openIds, setOpenIds] = useState(() => new Set());
  const [previewId, setPreviewId] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [includeAddress, setIncludeAddress] = useState(false);
  const [starting, setStarting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const drafts = useDrafts();
  const alive = useRef(true);
  const allBox = useRef(null);
  const listRef = useRef(null);
  const focusedRow = useRef(null);
  // Which full read was asked for last, and which one is on screen: a read that is slow can land after a later one and must not undo it.
  const asked = useRef(0);
  const landed = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // `quiet`: the screen already has letters, so a reload that fails says so in a message instead of replacing them with an error.
  const load = useCallback(
    async ({ quiet = false } = {}) => {
      asked.current += 1;
      const ticket = asked.current;
      try {
        const next = await loadLetters();
        if (!alive.current || ticket < landed.current) return;
        landed.current = ticket;
        // What the run changed while this page was closed (or while this read was on its way) goes over any row that is older than it.
        const patches = runPatches();
        setData((current) => {
          const merged = mergeSnapshot(current, next);
          return { ...merged, letters: applyPatches(merged.letters, patches) };
        });
        setLoadError(null);
        setGroup((current) => current ?? firstGroup(countGroups(next.letters)));
      } catch (error) {
        if (!alive.current) return;
        if (quiet) notify(error.message, "error");
        else setLoadError(error.message);
      }
    },
    [notify],
  );
  useEffect(() => {
    load();
  }, [load]);

  const patchLetter = useCallback((update) => {
    setData((current) => current && { ...current, letters: patchRows(current.letters, update) });
  }, []);

  // Reads these letters again after the database changed them (an approval, a post, a failed model call).
  const refreshLetters = useCallback(async (ids) => {
    try {
      const rows = await loadLettersByIds(ids);
      if (!alive.current) return;
      setData((current) => current && { ...current, letters: mergeRows(current.letters, rows) });
    } catch {
      // What the person just did is already on screen; the next full load catches up.
    }
  }, []);

  // Reads these letters and the settings from the database, puts them on the screen and hands them back. Used right before something is drawn
  // for print, so a letter someone changed since the page opened is not printed as it was, and a changed QR code address is not missed.
  const readFresh = useCallback(async (ids) => {
    const [rows, current] = await Promise.all([loadLettersByIds(ids), loadLetterSettings()]);
    if (alive.current) {
      setData((state) => state && { ...state, letters: mergeRows(state.letters, rows), settings: isNewer(state.settings, current) ? state.settings : current });
    }
    return { letters: rows, settings: current };
  }, []);

  const run = useLetterRun({
    onLetter: patchLetter,
    onFailed: (id) => refreshLetters([id]),
    onFinished: () => load({ quiet: true }),
  });
  const running = Boolean(run.progress);

  const letters = useMemo(() => data?.letters ?? [], [data]);
  const counts = useMemo(() => countGroups(letters), [letters]);
  const activeGroup = group ?? "all";
  const needle = search.trim().toLowerCase();

  const inView = useMemo(() => {
    const statuses = GROUPS.find((item) => item.id === activeGroup)?.statuses;
    return letters.filter((letter) => (!statuses || statuses.includes(letter.status)) && (!needle || searchText(letter).includes(needle))).sort(byCompany);
  }, [letters, activeGroup, needle]);

  const pageCount = Math.max(1, Math.ceil(inView.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = useMemo(() => inView.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE), [inView, safePage]);

  // What is ticked can only be what is in the list on screen: an action must never reach a letter the person can't see.
  useEffect(() => {
    setSelected(new Set());
    setPage(0);
  }, [activeGroup, needle]);
  const selectedLetters = useMemo(() => inView.filter((letter) => selected.has(letter.id)), [inView, selected]);

  // Which of the ticked letters each action applies to (the database is the judge; this decides what the bar offers).
  const targets = useMemo(
    () => ({
      approve: selectedLetters.filter((l) => (l.status === "written" || l.status === "rejected") && l.problems.length === 0 && l.body),
      reject: selectedLetters.filter((l) => REJECTABLE.includes(l.status)),
      run: selectedLetters.filter((l) => BULK_RUNNABLE.includes(l.status)),
      print: selectedLetters.filter((l) => l.status === "approved" && l.body),
      post: selectedLetters.filter((l) => l.status === "approved"),
      undo: selectedLetters.filter((l) => l.status === "posted"),
    }),
    [selectedLetters],
  );

  const settings = data?.settings;
  const senderMissing = Boolean(settings && (!settings.sender_name?.trim() || !settings.sender_company?.trim()));
  const clearSelection = useCallback(() => setSelected(new Set()), []);
  const actions = useBulkActions({
    settings,
    aiToday: data?.aiToday,
    selectedLetters,
    targets,
    includeAddress,
    senderMissing,
    ask,
    notify,
    refreshLetters,
    readFresh,
    clearSelection,
    run,
  });

  // The Download button on a card draws the letter as the database holds it now, not as the page held it when it opened.
  const downloadOne = useCallback(
    async (letter) => {
      const { letters: rows, settings: current } = await readFresh([letter.id]);
      const fresh = rows[0];
      if (!fresh || !["approved", "posted"].includes(fresh.status) || !fresh.body) {
        // The fresh read may already have moved the row out of this list, and a message kept in the row would go with it: so a toast.
        notify("This letter was changed or un-approved since you opened the page, so it wasn't downloaded. It is shown as it is now.", "error");
        return;
      }
      await downloadLetterPdf(fresh, current);
    },
    [readFresh, notify],
  );

  // Reads everything again, keeping any row that is newer than what comes back (see mergeSnapshot).
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load({ quiet: true });
    } finally {
      if (alive.current) setRefreshing(false);
    }
  }, [load]);

  // Coming back to the tab after a while reads the letters again, so a page left open all morning doesn't show yesterday's list. Never in
  // the middle of something typed and not saved, or of the run (which puts its own results on the screen).
  const mayRefresh = useRef(() => false);
  mayRefresh.current = () => Boolean(data) && !drafts.any() && !running && !starting && !actions.bulk.busy;
  useEffect(() => {
    let leftAt = null;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        leftAt = Date.now();
        return;
      }
      const away = leftAt === null ? 0 : Date.now() - leftAt;
      leftAt = null;
      if (away >= REFRESH_AFTER_AWAY_MS && mayRefresh.current()) load({ quiet: true });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [load]);

  // Closing the tab with a letter or an email draft half typed asks first.
  useEffect(() => {
    if (!drafts.dirty) return undefined;
    window.addEventListener("beforeunload", askBeforeLeaving);
    return () => window.removeEventListener("beforeunload", askBeforeLeaving);
  }, [drafts.dirty]);

  // A button the person pressed can disappear with its row (an approved letter leaves the "To review" list), and the browser then drops the
  // cursor on the page. A keyboard user would lose their place, so it goes to the row that took the place of the one that went.
  useEffect(() => {
    const index = focusedRow.current;
    if (index === null || (document.activeElement && document.activeElement !== document.body)) return;
    focusedRow.current = null;
    const rows = listRef.current?.children;
    if (rows?.length) rows[Math.min(index, rows.length - 1)].querySelector(".otr-let-toggle")?.focus();
  }, [visible]);
  const rememberRow = (event) => {
    const item = event.target.closest?.(".otr-let-item");
    focusedRow.current = item && listRef.current ? [...listRef.current.children].indexOf(item) : null;
  };
  const forgetRow = (event) => {
    // A button that is disabled while it works loses the cursor too, and its row is still where it was.
    if (event.target.disabled || event.currentTarget.contains(event.relatedTarget)) return;
    focusedRow.current = null;
  };

  const allOnPage = visible.length > 0 && visible.every((letter) => selected.has(letter.id));
  const someOnPage = visible.some((letter) => selected.has(letter.id));
  useEffect(() => {
    if (allBox.current) allBox.current.indeterminate = someOnPage && !allOnPage;
  }, [someOnPage, allOnPage]);

  const toggleIn = (setter) => (id) =>
    setter((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleSelect = toggleIn(setSelected);
  const toggleOpen = toggleIn(setOpenIds);
  const toggleAllOnPage = () =>
    setSelected((current) => {
      const next = new Set(current);
      for (const letter of visible) {
        if (allOnPage) next.delete(letter.id);
        else next.add(letter.id);
      }
      return next;
    });

  const waiting = useMemo(() => letters.filter((letter) => WAITING.includes(letter.status)), [letters]);
  const previewLetter = previewId ? letters.find((letter) => letter.id === previewId) : null;

  async function startLetters() {
    setStarting(true);
    actions.reset();
    try {
      const added = await addLetters(null);
      await load({ quiet: true });
      if (!alive.current) return;
      if (added > 0) setGroup("to_research");
      notify(added === 0 ? NOTHING_TO_START : `Started ${plural(added, "letter")}.`);
    } catch (error) {
      actions.fail(error.message);
    } finally {
      if (alive.current) setStarting(false);
    }
  }

  // --- the page --------------------------------------------------------------------------------

  // The page can't see the do-not-contact list, so it can't say how many letters this will start: it offers the button whenever the person
  // may edit, and says afterwards what happened.
  const header = (
    <PageHeader
      title="Letters"
      description="Personal letters to prospects that have a website. Research and write each one here, read it beside the facts it rests on, approve it, then print the approved letters, post them and mark them as posted."
      actions={
        <>
          <Button variant="outline" onClick={() => setSettingsOpen(true)} disabled={!data}>
            <Icons.Settings size={16} aria-hidden="true" /> Settings
          </Button>
          {canEdit && letters.length > 0 && (
            <Button variant="outline" onClick={startLetters} busy={starting} disabled={running}>
              <Icons.Plus size={16} aria-hidden="true" /> Start letters for new prospects
            </Button>
          )}
          {canEdit && letters.length > 0 && (
            <Button variant="primary" onClick={() => actions.startRun(waiting)} disabled={running || starting || waiting.length === 0}>
              <Icons.Search size={16} aria-hidden="true" /> {waiting.length > 0 ? `Research and write ${waiting.length} waiting` : "Research and write"}
            </Button>
          )}
        </>
      }
    />
  );

  if (!data) {
    return (
      <>
        {header}
        {loadError ? (
          <Notice tone="error" title="Couldn't load the letters">
            <p>{loadError}</p>
            <Button
              className="otr-mt-sm"
              size="sm"
              variant="outline"
              onClick={() => {
                setLoadError(null);
                load();
              }}
            >
              <Icons.RefreshCw size={14} aria-hidden="true" /> Try again
            </Button>
          </Notice>
        ) : (
          <Spinner label="Loading letters" />
        )}
      </>
    );
  }

  const groupEmpty = GROUPS.find((item) => item.id === activeGroup)?.empty ?? "No letters yet.";

  return (
    <>
      {asking}
      {header}

      {senderMissing && (
        <Notice tone="warn">
          {isAdmin ? (
            <>
              Add the sender&rsquo;s name and company in{" "}
              <button type="button" className="otr-link otr-let-linkbtn" onClick={() => setSettingsOpen(true)}>
                Settings
              </button>{" "}
              before letters can be written.
            </>
          ) : (
            "The sender's name and company aren't set yet, so letters can't be written. An admin sets them in Settings."
          )}
        </Notice>
      )}

      {letters.length === 0 ? (
        <EmptyLetters prospectsWithWebsite={data.prospectsWithWebsite} canEdit={canEdit} starting={starting} onStart={startLetters} />
      ) : (
        <>
          <div className="otr-let-chiprow">
            <div className="otr-chips otr-let-groups" role="group" aria-label="Show letters that are">
              {[{ id: "all", label: "All" }, ...GROUPS].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={cn("otr-chip", activeGroup === item.id && "is-on")}
                  aria-pressed={activeGroup === item.id}
                  onClick={() => setGroup(item.id)}
                >
                  {item.label} <span className="otr-num">{counts[item.id]}</span>
                </button>
              ))}
            </div>
            <Button variant="ghost" size="sm" className="otr-let-refresh" onClick={refresh} busy={refreshing}>
              <Icons.RefreshCw size={14} aria-hidden="true" /> Refresh
            </Button>
          </div>

          <StatusLine settings={settings} aiToday={data.aiToday} state={data.state} now={now} />

          {canEdit && <RunPanel run={run} />}
          {actions.bulk.error && (
            <Notice tone="error">
              <div className="otr-let-run-top">
                <span>{actions.bulk.error}</span>
                <Button size="sm" variant="ghost" onClick={actions.dismissError}>
                  Dismiss
                </Button>
              </div>
            </Notice>
          )}

          <Card flush className="otr-let-card">
            <div className="otr-toolbar otr-let-toolbar">
              <label className="otr-search otr-let-find">
                <span className="sr-only">Search letters</span>
                <Icons.Search size={14} sw={1.9} aria-hidden="true" />
                <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search letters" className={inputClass} />
              </label>
              {canEdit && visible.length > 0 && (
                <label className="otr-check otr-let-all">
                  <input ref={allBox} type="checkbox" checked={allOnPage} onChange={toggleAllOnPage} />
                  Select all {visible.length} on this page
                </label>
              )}
              {canEdit && allOnPage && inView.length > visible.length && selectedLetters.length < inView.length && (
                <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(inView.map((letter) => letter.id)))}>
                  Select all {inView.length} in this view
                </Button>
              )}
            </div>

            {canEdit && selectedLetters.length > 0 && (
              <BulkBar
                selected={selectedLetters.length}
                targets={targets}
                busy={actions.bulk.busy}
                note={actions.bulk.note}
                running={running}
                includeAddress={includeAddress}
                onIncludeAddress={setIncludeAddress}
                on={{
                  approve: actions.approve,
                  reject: actions.reject,
                  run: () => actions.startRun(targets.run),
                  print: actions.print,
                  post: actions.post,
                  undo: actions.unpost,
                  clear: clearSelection,
                }}
              />
            )}

            {inView.length === 0 ? (
              <div className="otr-let-none">{needle ? "No letters match that search." : groupEmpty}</div>
            ) : (
              <ul ref={listRef} className="otr-let-list" aria-label="Letters" onFocus={rememberRow} onBlur={forgetRow}>
                {visible.map((letter) => (
                  <LetterCard
                    key={letter.id}
                    letter={letter}
                    settings={settings}
                    now={now}
                    open={openIds.has(letter.id)}
                    onToggle={() => toggleOpen(letter.id)}
                    selectable={canEdit}
                    selected={selected.has(letter.id)}
                    onSelect={toggleSelect}
                    canEdit={canEdit}
                    runState={run.progress ? (run.progress.id === letter.id ? "this" : "other") : null}
                    ask={ask}
                    notify={notify}
                    drafts={drafts}
                    onPatch={patchLetter}
                    onRefresh={refreshLetters}
                    onPreview={() => setPreviewId(letter.id)}
                    onDownload={downloadOne}
                  />
                ))}
              </ul>
            )}
            <Pagination page={safePage} total={inView.length} pageSize={PAGE_SIZE} onPage={setPage} label="letters" />
          </Card>
        </>
      )}

      {previewLetter && <LetterPreview letter={previewLetter} settings={settings} readFresh={readFresh} onClose={() => setPreviewId(null)} />}
      {settingsOpen && (
        <LetterSettings
          settings={settings}
          aiToday={data.aiToday}
          state={data.state}
          now={now}
          canChange={isAdmin}
          ask={ask}
          notify={notify}
          onClose={() => setSettingsOpen(false)}
          onSaved={(row) => {
            setData((current) => current && { ...current, settings: row });
            setSettingsOpen(false);
          }}
          onRan={() => load({ quiet: true })}
        />
      )}
    </>
  );
}
