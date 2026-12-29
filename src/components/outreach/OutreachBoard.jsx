/**
 * Marketing › Outreach: the one page. A brand moves along one line (New, Researched, To approve, Sending, Replied, Interested) and everything done to it is
 * done here: the switch that runs it all, the account whose brands are shown (or all of them), the line with its counts, the brands in the chosen
 * stage, and a side panel for one brand (BrandPanel.jsx). Mailboxes, the sender and the AI are in Settings (BoardSettings.jsx). On the computer that runs the AI,
 * this page also writes the drafts while it is open (useLocalWriter.js).
 *
 * The address holds the account, the stage and the open brand (?from=&stage=&brand=), so a link, a reload and Back work. It reads again every 30 seconds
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
import { LoadMore, prospectName } from "./parts";
import { outreachPath, useOutreach } from "./OutreachShell";
import { STAGE, STAGES, accountList, canApprove, landingStage, lineFor, stageCounts } from "./boardModel";
import BrandPanel from "./BrandPanel";
import BoardSettings from "./BoardSettings";
import useLocalWriter from "./useLocalWriter";
import "./board.css";

const STALE_MS = 10 * 60_000;

function Setup({ data, onSettings }) {
  const steps = [
    { done: data.mailboxes.some((mailbox) => mailbox.status === "active"), label: "Connect a mailbox", tab: "mailboxes" },
    { done: Boolean(data.settings.sender_name?.trim()), label: "Say who the emails are from", tab: "ai" },
    { done: data.countRows.length > 0, label: "Import a list of brands", to: outreachPath("prospects/import") },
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
    </>
  );
}

/** Which account's brands are shown, and what it (or all of them together) has sent in the last 24 hours. */
function Accounts({ data, accounts, account, now, onPick, onSettings }) {
  if (!accounts.length) return <p className="otr-p0 otr-muted otr-small">No mailbox connected.</p>;
  const picked = accounts.find((mailbox) => mailbox.id === account);
  const shown = picked ? [picked] : accounts.filter((mailbox) => mailbox.status === "active");
  const total = (of) => shown.reduce((sum, mailbox) => sum + of(mailbox), 0);
  const sent = total((mailbox) => data.sent[mailbox.id] ?? 0);
  const limit = total((mailbox) => effectiveDailyLimit(mailbox, now));
  const full = total((mailbox) => mailbox.daily_limit);
  const held = picked && picked.status !== "active";
  return (
    <div className="otr-bd-account">
      <select className={inputClass} aria-label="Account" value={account} onChange={(event) => onPick(event.target.value)}>
        <option value="">All accounts</option>
        {accounts.map((mailbox) => <option key={mailbox.id} value={mailbox.id}>{mailbox.label}</option>)}
      </select>
      <button type="button" className="otr-bd-box" onClick={() => onSettings("mailboxes")} title="Mailbox settings">
        <span className="otr-trunc">{picked || shown.length === 1 ? "Sent in the last 24 hours" : `Sent by ${shown.length} accounts in the last 24 hours`}</span>
        <span className="otr-num otr-bd-boxn">{held ? "Not sending" : `${sent} of ${limit}`}</span>
        <span className="otr-progress" aria-hidden="true"><span style={{ width: `${!held && limit ? Math.min(100, (sent / limit) * 100) : 0}%` }} /></span>
        {!held && limit < full && <span className="otr-tiny otr-muted otr-bd-warm">Warming up to {full}</span>}
      </button>
    </div>
  );
}

/** Where the drafting stands, in a line: nothing to say when this computer doesn't write and no brand is waiting. */
function draftingLine({ on, state }, waiting) {
  if (!on) return waiting ? `${waiting} ${waiting === 1 ? "brand waits" : "brands wait"} to be drafted on the computer that runs the AI.` : null;
  return state?.writing ? `Writing the draft for ${state.writing} on this computer.` : "This computer writes the drafts while Outreach is open.";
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
  const [limit, setLimit] = useState(PIPELINE_PAGE);
  const [busy, setBusy] = useState(null);
  const ticket = useRef(0);

  const brandId = params.get("brand");
  const settingsTab = params.get("settings");
  const asked = params.get("stage");
  // An account in the address that is no longer offered shows everything.
  const accounts = data ? accountList(data.mailboxes, data.countRows) : [];
  const from = params.get("from") ?? "";
  const account = !data || accounts.some((mailbox) => mailbox.id === from) ? from : "";
  const counts = stageCounts(data?.countRows ?? [], account);
  const stage = STAGE[asked] ? asked : data ? landingStage(counts) : null;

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
      const next = await listStage(stage, { search: term, limit, account });
      // A slow answer for a stage that is no longer the chosen one is dropped.
      if (mine === ticket.current) setList({ ...next, key: `${account}|${stage}|${term}` });
    } catch (loadError) {
      if (mine === ticket.current) setError(loadError.message);
    }
  }, [stage, term, limit, account]);

  // `now` moves every 30 seconds.
  useEffect(() => { load(); }, [load, now]);
  useEffect(() => { loadList(); }, [loadList, now]);
  useEffect(() => {
    const id = setTimeout(() => { setTerm(search.trim()); setLimit(PIPELINE_PAGE); }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const refresh = useCallback(() => Promise.all([load(), loadList()]), [load, loadList]);
  const writer = useLocalWriter(canEdit && Boolean(data?.autopilot.enabled), refresh);

  const openSettings = (tab) => go({ settings: tab });

  async function toggle() {
    const on = !data.autopilot.enabled;
    if (on) {
      const waiting = stageCounts(data.countRows).sending ?? 0;
      const yes = await ask({
        title: "Turn the autopilot on?",
        confirmLabel: "Turn it on",
        body: (
          <p>
            It drafts an email for each new brand, and sends approved emails and follow-ups from your connected mailboxes, on weekdays from 9 to 5 UK time unless you changed the hours.{" "}
            Drafts are written by the computer that runs the AI, while Outreach is open there. You approve every email.
            {waiting > 0 && ` ${waiting} approved ${waiting === 1 ? "brand is" : "brands are"} ready to go.`}
          </p>
        ),
      });
      if (!yes) return;
    }
    setBusy("toggle");
    try {
      await setAutopilot({ enabled: on, reviewAll: on ? true : null });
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

  const live = data.autopilot.enabled;
  const rows = list?.rows ?? [];
  // The autopilot and the drafting go over every account, whichever is shown.
  const everyone = stageCounts(data.countRows);
  const drafting = live && canEdit ? draftingLine(writer, (everyone.new ?? 0) + (everyone.researched ?? 0)) : null;
  const current = list?.key === `${account}|${stage}|${term}`;
  const boxes = Object.fromEntries(data.mailboxes.map((mailbox) => [mailbox.id, mailbox]));
  const picked = boxes[account];
  // After one is dealt with, the panel goes on to the next one waiting.
  const nextToApprove = (id) => rows.find((row) => row.stage === "to_approve" && row.prospect_id !== id)?.prospect_id ?? "";

  return (
    <div className="otr-stack">
      {asking}
      {error && <Notice tone="error">{error}</Notice>}
      <Setup data={data} onSettings={openSettings} />
      <Problems data={data} now={now} onSettings={openSettings} />
      {writer.state?.problem && <Notice tone="warn">This computer&rsquo;s AI: {writer.state.problem} It tries again by itself.</Notice>}
      {picked && ["paused", "disconnected"].includes(picked.status) && (
        <Notice tone="warn">
          {picked.email} is {picked.status}: its emails wait until it is {picked.status === "paused" ? "resumed" : "reconnected"}. A brand that hasn&rsquo;t been emailed can be moved to another account: open it.
        </Notice>
      )}

      <section className="otr-card otr-bd-top" aria-label="Autopilot">
        <div className="otr-bd-pilot">
          <button type="button" role="switch" aria-checked={live} aria-label="Autopilot" className="otr-bd-switch" onClick={toggle} disabled={!canEdit || busy === "toggle"}>
            <span aria-hidden="true" />
          </button>
          <div className="otr-grow">
            <p className="otr-p0 otr-strong">Autopilot is {live ? "on" : "off"}</p>
            <p className="otr-p0 otr-small otr-muted">{live ? "You approve every email." : "Nothing is drafted or sent by itself."}</p>
            {drafting && <p className="otr-p0 otr-small otr-muted" aria-live="polite">{drafting}</p>}
          </div>
        </div>
        <Accounts data={data} accounts={accounts} account={account} now={now} onPick={(id) => { setLimit(PIPELINE_PAGE); go({ from: id }); }} onSettings={openSettings} />
        <div className="otr-row otr-bd-actions">
          {canEdit && (
            <Link to={`${outreachPath("prospects/import")}${account ? `?from=${account}` : ""}`} className={buttonClass("primary")}>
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
            onClick={() => { setLimit(PIPELINE_PAGE); setSearch(""); setTerm(""); go({ stage: item.id }); }}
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
          <ul className={cn("otr-bd-rows", !account && "is-all", !current && "is-old")} aria-busy={!current}>
            {rows.map((row) => (
              <li key={row.prospect_id} className="otr-bd-row">
                <button type="button" className="otr-bd-open" onClick={() => go({ brand: row.prospect_id })}>
                  <span className="otr-bd-brand otr-trunc">{row.company || row.email}</span>
                  <span className="otr-bd-who otr-trunc">{prospectName(row)}</span>
                  <span className={cn("otr-bd-say otr-trunc", (row.enrollment_status === "error" || (row.stage === "to_approve" && row.email_problems?.length > 0)) && "is-bad")}>
                    {lineFor(row, { live, now, account: boxes[row.mailbox_id] })}
                  </span>
                  {!account && <span className="otr-bd-from otr-trunc" title={boxes[row.mailbox_id]?.email}>{boxes[row.mailbox_id]?.email ?? "No account"}</span>}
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
        {current && <LoadMore shown={rows.length} total={list.total} onMore={() => setLimit(rows.length + PIPELINE_PAGE)} label="brands" />}
      </section>

      {brandId && (
        <BrandPanel
          key={brandId}
          prospectId={brandId}
          settings={data.settings}
          live={live}
          mailboxes={data.mailboxes}
          onClose={() => go({ brand: "" })}
          onChanged={refresh}
          onDone={() => go({ brand: nextToApprove(brandId) }, { replace: true })}
        />
      )}
      {settingsTab && <BoardSettings tab={settingsTab} data={data} onTab={(tab) => go({ settings: tab }, { replace: true })} onClose={() => go({ settings: "" })} onChanged={refresh} />}
    </div>
  );
}
