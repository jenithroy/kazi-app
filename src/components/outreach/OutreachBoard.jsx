/**
 * Marketing › Outreach: the one page. A brand moves along one line (New, Researched, To approve, Sending, Replied, Interested) and everything done to it is
 * done here: the switch that runs it all, what each mailbox sent, the line with its counts, the brands in the chosen stage, and a side panel
 * for one brand (BrandPanel.jsx). Mailboxes, the review rule, the sender and the AI are in Settings (BoardSettings.jsx).
 *
 * The address holds the stage and the open brand (?stage=&brand=), so a link, a reload and Back work. It reads again every 30 seconds
 * (the shell's clock), because the autopilot changes things while nobody presses anything. `canEdit` only decides what is offered: the
 * database refuses the rest.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import useAsk from "../billing/useAsk";
import { Icons, cn } from "../ui";
import { effectiveDailyLimit } from "../../../worker/lib/outreach/schedule.js";
import { PIPELINE_PAGE, listStage, loadBoard, reviewEmails, setAutopilot } from "../../lib/outreach/pipelineApi";
import { Badge, Button, Notice, Spinner, buttonClass, inputClass, relativeTime } from "./ui";
import { Pagination, prospectName } from "./parts";
import { outreachPath, useOutreach } from "./OutreachShell";
import { STAGE, STAGES, canApprove, landingStage, lineFor } from "./boardModel";
import BrandPanel from "./BrandPanel";
import BoardSettings from "./BoardSettings";
import "./board.css";

const STALE_MS = 10 * 60_000;

function Setup({ data, onSettings }) {
  const steps = [
    { done: data.mailboxes.some((mailbox) => mailbox.status === "active"), label: "Connect a mailbox", tab: "mailboxes" },
    { done: Boolean(data.settings.sender_name?.trim()), label: "Say who the emails are from", tab: "ai" },
    { done: Object.values(data.counts).some(Boolean), label: "Import a list of brands", to: outreachPath("prospects/import") },
  ];
  if (steps.every((step) => step.done)) return null;
  return (
    <ol className="otr-bd-setup" aria-label="Getting set up">
      {steps.map((step) => (
        <li key={step.label} className={cn(step.done && "is-done")}>
          {step.done && <Icons.Check size={14} aria-hidden="true" />}
          {step.done ? <span><span className="sr-only">Done: </span>{step.label}</span>
            : step.to ? <Link className="otr-link" to={step.to}>{step.label}</Link>
            : <button type="button" className="otr-link otr-bd-textbtn" onClick={() => onSettings(step.tab)}>{step.label}</button>}
        </li>
      ))}
    </ol>
  );
}

/** What is wrong right now, if anything is: each one says what to do about it. */
function Problems({ data, now, onSettings }) {
  const stale = (iso) => !iso || now - Date.parse(iso) > STALE_MS;
  const broken = data.mailboxes.filter((mailbox) => mailbox.status === "error");
  const usedUp = data.aiCalls >= data.settings.daily_ai_limit;
  return (
    <>
      {broken.map((mailbox) => (
        <Notice key={mailbox.id} tone="error">
          {mailbox.email} stopped sending: {mailbox.last_error || "Google no longer accepts it."}{" "}
          <button type="button" className="otr-link otr-bd-textbtn" onClick={() => onSettings("mailboxes")}>Reconnect it</button>
        </Notice>
      ))}
      {data.autopilot.enabled && stale(data.worker?.last_run_at) && (
        <Notice tone="error">Nothing has been sent or read {data.worker?.last_run_at ? `since ${relativeTime(data.worker.last_run_at, now)}` : "yet"}: the schedule on the server isn&rsquo;t running.</Notice>
      )}
      {data.autopilot.enabled && data.writer?.last_error && <Notice tone="warn">The last draft failed: {data.writer.last_error} It tries again by itself.</Notice>}
      {data.autopilot.enabled && usedUp && Boolean(data.counts.new || data.counts.researched) && (
        <Notice tone="warn">
          Today&rsquo;s {data.settings.daily_ai_limit.toLocaleString("en-GB")} AI requests are used up, so drafting carries on tomorrow. Sending isn&rsquo;t affected.{" "}
          <button type="button" className="otr-link otr-bd-textbtn" onClick={() => onSettings("ai")}>Change the limit</button>
        </Notice>
      )}
    </>
  );
}

function Mailboxes({ data, now, onSettings }) {
  const boxes = data.mailboxes.filter((mailbox) => ["active", "paused"].includes(mailbox.status));
  if (!boxes.length) return <p className="otr-p0 otr-muted otr-small">No mailbox connected.</p>;
  return (
    <ul className="otr-bd-boxes">
      {boxes.map((mailbox) => {
        const limit = effectiveDailyLimit(mailbox, now);
        const sent = data.sent[mailbox.id] ?? 0;
        return (
          <li key={mailbox.id}>
            <button type="button" className="otr-bd-box" onClick={() => onSettings("mailboxes")} title="Mailbox settings">
              <span className="otr-trunc">{mailbox.email}</span>
              <span className="otr-num otr-bd-boxn">{mailbox.status === "paused" ? "Paused" : `${sent} of ${limit}`}</span>
              <span className="otr-progress" aria-hidden="true"><span style={{ width: `${Math.min(100, (sent / limit) * 100)}%` }} /></span>
              {limit < mailbox.daily_limit && <span className="otr-tiny otr-muted otr-bd-warm">Warming up to {mailbox.daily_limit}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function OutreachBoard() {
  const { canEdit, now, notify } = useOutreach();
  const [params, setParams] = useSearchParams();
  const [asking, ask] = useAsk();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [list, setList] = useState(null);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(null);
  const ticket = useRef(0);

  const brandId = params.get("brand");
  const settingsTab = params.get("settings");
  const asked = params.get("stage");
  const stage = STAGE[asked] ? asked : data ? landingStage(data.counts) : null;

  const go = useCallback(
    (changes, options) =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      }, options),
    [setParams],
  );

  const load = useCallback(() => loadBoard().then((next) => { setData(next); setError(null); }, (loadError) => setError(loadError.message)), []);
  const loadList = useCallback(async () => {
    if (!stage) return;
    const mine = ++ticket.current;
    try {
      const next = await listStage(stage, { search: term, page });
      // A slow answer for a stage that is no longer the chosen one is dropped.
      if (mine === ticket.current) setList({ ...next, key: `${stage}|${term}|${page}` });
    } catch (loadError) {
      if (mine === ticket.current) setError(loadError.message);
    }
  }, [stage, term, page]);

  // `now` moves every 30 seconds.
  useEffect(() => { load(); }, [load, now]);
  useEffect(() => { loadList(); }, [loadList, now]);
  useEffect(() => {
    const id = setTimeout(() => { setTerm(search.trim()); setPage(0); }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const refresh = useCallback(() => Promise.all([load(), loadList()]), [load, loadList]);

  const openSettings = (tab) => go({ settings: tab });

  async function toggle() {
    const on = !data.autopilot.enabled;
    if (on) {
      const { review_all: all, review_first: first } = data.autopilot;
      const waiting = data.counts.sending ?? 0;
      const yes = await ask({
        title: "Turn the autopilot on?",
        confirmLabel: "Turn it on",
        body: (
          <p>
            It reads each new brand&rsquo;s website, drafts an email, and sends approved emails and follow-ups from your connected mailboxes, on weekdays from 9 to 5 UK time unless you changed the hours.{" "}
            {all ? "You approve every email." : first ? `You approve the first ${first}. After that, drafts that pass every check go out by themselves.` : "Drafts that pass every check go out by themselves."}
            {waiting > 0 && ` ${waiting} approved ${waiting === 1 ? "brand is" : "brands are"} ready to go.`}
          </p>
        ),
      });
      if (!yes) return;
    }
    setBusy("toggle");
    try {
      await setAutopilot({ enabled: on });
      notify(on ? "The autopilot is on." : "The autopilot is off. Nothing more goes out; replies are still read.");
      await refresh();
    } catch (toggleError) {
      notify(toggleError.message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function approve(row) {
    setBusy(row.prospect_id);
    try {
      const changed = await reviewEmails([row.letter_id], "approve");
      notify(changed ? `Approved the email to ${row.company || row.email}.` : "That email has changed since. Open it to have a look.", changed ? "success" : "error");
      await refresh();
    } catch (approveError) {
      notify(approveError.message, "error");
    } finally {
      setBusy(null);
    }
  }

  if (!data) return error ? <Notice tone="error" title="Couldn't load Outreach">{error}</Notice> : <Spinner label="Loading outreach" />;

  const { autopilot, counts } = data;
  const live = autopilot.enabled;
  const rows = list?.rows ?? [];
  const current = list?.key === `${stage}|${term}|${page}`;
  // After one is dealt with, the panel goes on to the next one waiting.
  const nextToApprove = (id) => rows.find((row) => row.stage === "to_approve" && row.prospect_id !== id)?.prospect_id ?? "";

  return (
    <div className="otr-stack">
      {asking}
      {error && <Notice tone="error">{error}</Notice>}
      <Setup data={data} onSettings={openSettings} />
      <Problems data={data} now={now} onSettings={openSettings} />

      <section className="otr-card otr-bd-top" aria-label="Autopilot">
        <div className="otr-bd-pilot">
          <button type="button" role="switch" aria-checked={live} aria-label="Autopilot" className="otr-bd-switch" onClick={toggle} disabled={!canEdit || busy === "toggle"}>
            <span aria-hidden="true" />
          </button>
          <div className="otr-grow">
            <p className="otr-p0 otr-strong">Autopilot is {live ? "on" : "off"}</p>
            <p className="otr-p0 otr-small otr-muted">
              {!live ? "Nothing is drafted or sent by itself."
                : autopilot.review_all ? "You approve every email."
                : autopilot.review_first ? `You approve the first ${autopilot.review_first}, then clean drafts go out by themselves.`
                : "Drafts that pass every check go out by themselves."}
            </p>
          </div>
        </div>
        <Mailboxes data={data} now={now} onSettings={openSettings} />
        <div className="otr-row otr-bd-actions">
          {canEdit && (
            <Link to={outreachPath("prospects/import")} className={buttonClass("primary")}>
              <Icons.Plus size={15} aria-hidden="true" /> Import brands
            </Link>
          )}
          <Button onClick={() => openSettings("mailboxes")}>
            <Icons.Settings size={15} aria-hidden="true" /> Settings
          </Button>
        </div>
      </section>

      <nav className="otr-bd-line" aria-label="Stages">
        {STAGES.map((item) => (
          <button
            key={item.id}
            type="button"
            className={cn("otr-bd-stage", `is-${item.id}`, item.id === stage && !term && "is-on", ["to_approve", "replied"].includes(item.id) && counts[item.id] > 0 && "is-you")}
            aria-current={item.id === stage && !term ? "true" : undefined}
            onClick={() => { setPage(0); setSearch(""); setTerm(""); go({ stage: item.id }); }}
          >
            <span className="otr-bd-n otr-num">{(counts[item.id] ?? 0).toLocaleString("en-GB")}</span>
            <span className="otr-bd-l">{item.label}</span>
          </button>
        ))}
      </nav>

      <section className="otr-card otr-card--flush" aria-label={term ? "Search results" : STAGE[stage].label}>
        <div className="otr-toolbar">
          <h2 className="otr-bd-h">{term ? `Matching “${term}”` : STAGE[stage].label}</h2>
          <div className="otr-search otr-bd-search">
            <Icons.Search size={15} aria-hidden="true" />
            <input type="search" className={inputClass} placeholder="Find a brand" aria-label="Find a brand in any stage" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
        </div>
        {!list ? (
          <div className="otr-bd-pad"><Spinner label="Loading" /></div>
        ) : rows.length === 0 && current ? (
          <p className="otr-bd-pad otr-muted otr-p0">{term ? "No brand matches that." : STAGE[stage].empty}</p>
        ) : (
          <ul className={cn("otr-bd-rows", !current && "is-old")} aria-busy={!current}>
            {rows.map((row) => (
              <li key={row.prospect_id} className="otr-bd-row">
                <button type="button" className="otr-bd-open" onClick={() => go({ brand: row.prospect_id })}>
                  <span className="otr-bd-brand otr-trunc">{row.company || row.email}</span>
                  <span className="otr-bd-who otr-trunc">{prospectName(row)}</span>
                  <span className={cn("otr-bd-say otr-trunc", (row.enrollment_status === "error" || (row.stage === "to_approve" && row.email_problems?.length > 0)) && "is-bad")}>
                    {lineFor(row, { live, now })}
                  </span>
                </button>
                {term && <Badge>{STAGE[row.stage]?.label}</Badge>}
                {canEdit && row.stage === "to_approve" && (
                  <span className="otr-bd-act">
                    {canApprove(row) && (
                      <Button size="sm" variant="accent" onClick={() => approve(row)} busy={busy === row.prospect_id} disabled={Boolean(busy)}>
                        Approve
                      </Button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <Pagination page={page} total={list?.total ?? 0} pageSize={PIPELINE_PAGE} onPage={setPage} label="brands" />
      </section>

      {brandId && (
        <BrandPanel
          key={brandId}
          prospectId={brandId}
          settings={data.settings}
          live={live}
          onClose={() => go({ brand: "" })}
          onChanged={refresh}
          onDone={() => go({ brand: nextToApprove(brandId) }, { replace: true })}
        />
      )}
      {settingsTab && <BoardSettings tab={settingsTab} data={data} onTab={(tab) => go({ settings: tab }, { replace: true })} onClose={() => go({ settings: "" })} onChanged={refresh} />}
    </div>
  );
}
