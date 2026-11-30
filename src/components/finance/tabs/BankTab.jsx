/**
 * Bank: the bank's own record of what went in and out (most lines arrive from its statement), newest first. A row opens the
 * transaction; "Log transaction" adds one by hand. The strip under the table is the old page's In / Out / Net.
 *
 * A payment out that nothing in Finance accounts for says "Add reason" (lib/bankReasons.js). Pressing it asks only what it was for:
 * the amount and the date are the bank's. "Needs a reason" shows just those, and saving one opens the next.
 */
import { useEffect, useMemo, useState } from "react";
import DataTable from "../../table/DataTable";
import { FindBar } from "../FilterMenu";
import useTabFilters from "../useTabFilters";
import { EmptyNote } from "../../bento/Bento";
import { Icons } from "../../ui";
import FinPane from "../FinPane";
import BankCard from "../cards/BankCard";
import ExplainCard from "../cards/ExplainCard";
import { Seg } from "../../EditCard";
import { kindLabel } from "../../../lib/bankReasons";
import BankEntry, { BANK_NEEDS } from "../entry/BankEntry";
import { fits } from "../entry/EntryRow";
import useFlash, { useHiddenNote } from "../entry/useFlash";
import { useFin, emptyWords } from "../FinanceContext";
import { Chip, ExportButton, Foot, FootSum, NameCell, plural, useMoney, usePhoneRows } from "../parts";
import { bankText, isBankCredit } from "../../../lib/finance";

const has = (hay, q) => String(hay || "").toLowerCase().includes(q);

export default function BankTab() {
  const f = useFin();
  const { bankTxns, regionBankTxns, canEditTab, show, loading, newRef, fyActive, fy, pending, answerOf, bankView, setBankView } = f;
  const money = useMoney();
  const canEdit = canEditTab("bank");
  const [query, setQuery] = useState("");
  const [card, setCard] = useState(null);
  const [fresh, flash] = useFlash();                        // the transaction just typed into the row at the top

  useEffect(() => {
    newRef.current = canEdit ? () => setCard({ id: null }) : null;
    return () => { newRef.current = null; };
  }, [newRef, canEdit]);

  const q = query.trim().toLowerCase();
  const needIds = useMemo(() => new Set(pending.map((t) => t.id)), [pending]);
  const onlyNeed = bankView === "need";
  const listed = onlyNeed ? pending : bankTxns;
  const found = useMemo(() => listed.filter((t) => !q || has(bankText(t), q) || has(t.remarks, q) || has(t.amount, q) || has(answerOf(t).text, q)), [listed, q, answerOf]);
  const pendingSum = pending.reduce((s, t) => s + Number(t.amount || 0), 0);
  // What the Filters panel offers for this list: money in or out, and how much.
  const defs = useMemo(() => [
    {
      id: "dir", label: "Money", kind: "chips",
      options: [{ value: "all", label: "All" }, { value: "in", label: "Money in" }, { value: "out", label: "Money out" }],
      test: (t, v) => (v === "in" ? isBankCredit(t) : !isBankCredit(t)),
    },
    { id: "amount", label: "Amount", kind: "range", get: (t) => Number(t.amount), unit: "NPR" },
  ], []);
  const tf = useTabFilters(defs, found);
  const shown = tf.rows;
  useHiddenNote(fresh, bankTxns, shown);                    // a record just typed in that the search or a filter hides is said so
  const sum = (list) => list.reduce((s, t) => s + Number(t.amount ?? 0), 0);
  const totalIn = sum(shown.filter(isBankCredit));
  const totalOut = sum(shown.filter((t) => !isBankCredit(t)));
  const [capped, more] = usePhoneRows(shown);

  const open = card?.id ? regionBankTxns.find((t) => t.id === card.id) || null : null;
  useEffect(() => { if (card?.id && !loading && !open) setCard(null); }, [card, loading, open]);

  // Which card a line opens is settled when it is opened: answering it must not swap the card under the person's hands.
  const openLine = (t) => setCard({ id: t.id, ask: needIds.has(t.id) });
  // the line to go on to after answering this one: the next one down the list that still asks, else the first of the others
  const nextAsking = (id) => {
    const asking = [...pending].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const at = asking.findIndex((t) => t.id === id);
    return (asking[at + 1] || asking.find((t) => t.id !== id))?.id || null;
  };

  const reasonCell = (t) => {
    const a = answerOf(t);
    if (a.state === "need") return <Chip tone="warn">Add reason</Chip>;
    if (a.state === "given") return <span className="fn-why-cell" title={`${kindLabel(a.kind)} · ${a.text}`}><Chip tone="good">{kindLabel(a.kind)}</Chip><span>{a.text}</span></span>;
    if (a.state === "matched") return <span className="fn-why-cell" title={a.text}><Chip>Matched</Chip><span>{a.text}</span></span>;
    return <span className="dt-dim">—</span>;
  };

  const columns = useMemo(() => [
    {
      id: "when", label: "Date", width: 150, drop: 1, first: "desc", sort: (t) => t.date || "",
      render: (t) => <span className="fn-when"><span className="dt-num">{show(t.date)}</span><i>{String(t.date || "").slice(11)}</i></span>,
    },
    {
      // a narrow table has no room for the date: it goes under the description
      id: "what", label: "Description", grow: true, min: 240, max: 480, sort: (t) => bankText(t).toLowerCase(),
      render: (t, { dropped }) => (
        <NameCell
          main={bankText(t) || "Bank transaction"}
          rest={t.description && t.remarks && t.description !== t.remarks ? String(t.remarks).replace(/\s+/g, " ").trim() : ""}
          extra={[dropped.has("when") && show(t.date), dropped.has("why") && needIds.has(t.id) && "Add reason"]}
        />
      ),
    },
    {
      id: "why", label: "Reason", width: 220, drop: 2, sort: (t) => (needIds.has(t.id) ? "" : answerOf(t).text || "~"),
      render: reasonCell,
    },
    {
      id: "type", label: "Type", width: 104, drop: 5, sort: (t) => (isBankCredit(t) ? 1 : 0),
      render: (t) => <Chip tone={isBankCredit(t) ? "good" : undefined}>{isBankCredit(t) ? "Money in" : "Money out"}</Chip>,
    },
    {
      id: "amt", label: "Amount", width: 132, align: "end", first: "desc", sort: (t) => Number(t.amount) || 0,
      render: (t) => <span className={`dt-num dt-strong ${isBankCredit(t) ? "dt-good" : "dt-bad"}`}>{isBankCredit(t) ? "+" : "−"} {money(Number(t.amount) || 0)}</span>,
    },
    {
      id: "bal", label: "Balance", width: 132, align: "end", drop: 4,
      render: (t) => (t.balance != null ? <span className="dt-num dt-dim">{money(Number(t.balance) || 0)}</span> : <span className="dt-dim">—</span>),
    },
  ], [show, money, answerOf, needIds]);                     // eslint-disable-line react-hooks/exhaustive-deps

  const csv = useMemo(() => [
    { label: "Date", value: (t) => t.date }, { label: "Description", value: bankText }, { label: "Type", value: (t) => (isBankCredit(t) ? "Credit" : "Debit") },
    { label: "Amount NPR", value: (t) => t.amount }, { label: "Balance NPR", value: (t) => t.balance },
    {
      label: "Reason", value: (t) => {
        const a = answerOf(t);
        return a.state === "need" ? "Needs a reason" : a.state === "given" ? `${kindLabel(a.kind)}: ${a.text}` : a.text || "";
      },
    },
  ], [answerOf]);

  const empty = emptyWords({ fyActive, fy, noun: "transactions", regionCount: regionBankTxns.length, fallback: "No bank transactions yet." });

  return (
    <>
      <FinPane
        title="Bank" note={q || tf.count > 0 ? `${shown.length} of ${listed.length}` : `${listed.length} ${plural(listed.length, "transaction")}`}
        id="fin-pane" labelledBy="fin-tab-bank"
        tools={(
          <>
            <Seg
              className="fn-needseg" label="Which payments" value={bankView} onChange={setBankView}
              options={[["all", "All"], ["need", `Needs a reason (${pending.length})`]]}
            />
            <FindBar value={query} onChange={setQuery} placeholder="Search the bank" label="Search bank transactions by description, reason or amount" filters={tf} />
          </>
        )}
        actions={(
          <>
            <ExportButton name="bank" columns={csv} rows={shown} />
            {canEdit && (
              <button type="button" className="kb-btn kb-btn--primary" onClick={() => setCard({ id: null })} title="Shift + N">
                <Icons.Plus size={13} sw={2.2} aria-hidden="true" /> Log transaction
              </button>
            )}
          </>
        )}
        foot={(
          <Foot>
            <FootSum count label={plural(shown.length, "transaction")} value={shown.length} />
            <FootSum label="In" value={money(totalIn)} tone="good" />
            <FootSum label="Out" value={money(totalOut)} tone="bad" />
            <FootSum label="Net" value={money(totalIn - totalOut)} tone={totalIn - totalOut >= 0 ? "good" : "bad"} />
          </Foot>
        )}
      >
        {!canEdit && <p className="fn-viewonly">View only. You do not have permission to log or change bank transactions.</p>}
        {pending.length > 0 && (
          <div className="fn-note" role="status">
            <Icons.Alert size={15} sw={1.9} aria-hidden="true" />
            <span>
              <b>{pending.length} {plural(pending.length, "payment")}</b> out {pending.length === 1 ? "needs" : "need"} a reason, <b>{money(pendingSum)}</b> in all.
              {" "}Profit &amp; loss counts {pending.length === 1 ? "it" : "them"} as “Not yet explained”.
            </span>
            {canEdit && <button type="button" onClick={() => openLine([...pending].sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0])}>Start adding</button>}
          </div>
        )}
        <DataTable
          className="fn-dense" label="Bank transactions" rows={capped} rowKey={(t) => t.id} columns={columns}
          defaultSort={{ id: "when", dir: "desc" }} onOpen={openLine}
          rowLabel={(t) => `${needIds.has(t.id) ? "Add the reason for" : "Open"} the ${isBankCredit(t) ? "money in" : "money out"} of ${money(Number(t.amount) || 0)} on ${show(t.date)}`}
          activeKey={card?.id || undefined} loading={loading} flashKey={fresh}
          entry={canEdit ? (c) => (fits(c, BANK_NEEDS) ? <BankEntry ctx={c} onSaved={flash} /> : null) : undefined}
          empty={(
            <EmptyNote icon={<Icons.Wallet size={22} sw={1.5} />}>
              {bankTxns.length === 0 ? empty : onlyNeed && pending.length === 0 ? "Every payment has a reason." : "Nothing matches that."}
            </EmptyNote>
          )}
        />
        {more}
      </FinPane>

      {card && open && card.ask && (
        <ExplainCard
          key={card.id} txn={open} waiting={pending.length} nextId={nextAsking(card.id)}
          onNext={(id) => setCard(id ? { id, ask: true } : null)} onClose={() => setCard(null)}
        />
      )}
      {card && (!card.id || (open && !card.ask)) && <BankCard key={card.id || "new"} txn={open} onClose={() => setCard(null)} />}
    </>
  );
}
