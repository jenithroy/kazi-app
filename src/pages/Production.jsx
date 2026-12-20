/**
 * Production, on the same frosted-glass bento frame as the Dashboard, Tasks and Attendance: one
 * screen, no page scroll, the list scrolls inside its tile. The old page was four tabs (Pipeline,
 * Order Management, Timeline & Calendar, Batch Tracking); it is one screen now:
 *
 *   pipeline strip   the ten stages with their counts; press one to filter the list
 *   at a glance      open orders, pieces, due this week, what they are worth
 *   orders           the list, or the same orders on a calendar by delivery date
 *   needs attention  late, on hold, or waiting on stock
 *
 * Everything that narrows the list is one Filters button beside the search box (components/filters;
 * what it offers is components/production/filters.jsx): the side of the business, the stage, the
 * quick views the tiles start ("Due this week", "See in list"), "This month", and a customer, a
 * style, a fabric, a day range and the like. The strip and the two tiles stay as they were and the
 * panel shows what they have set, so the two can never disagree.
 *
 * An order opens in a card (OrderCard) where it is moved on, held, edited and annotated. The sums
 * live in lib/production.js, the reading in hooks/useProductionData.js; this file keeps what is
 * selected and does every write (the same writes the old page did, in the same order).
 *
 * Cutting, Stitching and Finishing & Pressing are paid by the piece. Moving an order into one of them stops first, from the list or the
 * card, to say who is doing it, what each piece pays and how many are done (PieceWorkDialog), and the card shows who has the step and
 * who changed what (lib/pieceWork.js has the rules, lib/pieceWorkWrites.js the writes; the workers themselves are on the Employees page).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getFunctions, httpsCallable } from "firebase/functions";
import { useAuth } from "../context/AuthContext";
import { useRegion } from "../context/RegionContext";
import { useReward } from "../context/RewardContext";
import { sectionCanEdit } from "../utils/permissions";
import { deleteRow, insertRow, updateRow } from "../lib/db";
import { archiveOrders } from "../lib/orderArchive";
import { kathmanduDate, todayDate } from "../utils/date";
import { tsMillis } from "../utils/date";
import { clientsFromDocuments } from "../utils/billingClients";
import { notifyStageChange } from "../utils/telegram";
import { awardPoints, resolveUidByName } from "../utils/rewardService";
import { orderRefOf } from "../utils/productionConsumption";
import { countUntagged, filterByRegion, filterByRegionField } from "../utils/region";
import { Icons } from "../components/ui";
import useFilters from "../components/filters/useFilters";
import { BentoGrid, BentoPage } from "../components/bento/Bento";
import ConfirmDialog from "../components/tasks/ConfirmDialog";
import MaterialsUsedModal from "../components/MaterialsUsedModal";
import PipelineTile from "../components/production/PipelineTile";
import GlanceTile from "../components/production/GlanceTile";
import OrdersTile from "../components/production/OrdersTile";
import AttentionTile from "../components/production/AttentionTile";
import OrderCard from "../components/production/OrderCard";
import OrderFormDialog, { emptyInvFields } from "../components/production/OrderFormDialog";
import InvoiceDialog from "../components/production/InvoiceDialog";
import { useTechPack } from "../components/techpack/TechPackProvider";
import { ARCHIVED, DONE, orderFilters } from "../components/production/filters";
import PieceWorkDialog from "../components/production/PieceWorkDialog";
import useProductionData from "../hooks/useProductionData";
import usePieceWork from "../hooks/usePieceWork";
import useWebOrderSeen from "../hooks/useWebOrderSeen";
import {
  LAST_STAGE, MATERIALS_STAGE, STAGES, STAGES_AWAITING_STOCK_DEDUCTION, attention, dueIn30, glance, inMonth,
  invoiceOf, isOpen, nextInvoiceNumber, nextOrderNumber, nextStageOf, pipelineCounts, selectOrders, stageIndex,
} from "../lib/production";
import { isPieceStage, needsHandover } from "../lib/pieceWork";
import { createWorker, fetchPieceWork, handOver, isMissing, removeWork, updateWork } from "../lib/pieceWorkWrites";
import { bySource, isUnseenWebsite, isWebsiteOrder, sourceCounts } from "../lib/webOrders";
import "../components/production/production.css";
import "../components/production/production-dialogs.css";

const VAT_RATE = 0.13;
const NOTICE_MS = 9000;

/** The office's today, kept current so "late" flips at midnight without a reload. */
function useToday() {
  const [today, setToday] = useState(() => kathmanduDate());
  useEffect(() => {
    const id = setInterval(() => setToday(kathmanduDate()), 60000);
    return () => clearInterval(id);
  }, []);
  return today;
}

const findFabric = (fabrics, name) => {
  const n = (name || "").trim().toLowerCase();
  return n ? fabrics.find((f) => (f.name || "").trim().toLowerCase() === n) || null : null;
};

export default function Production() {
  const { profile } = useAuth();
  const canEdit = sectionCanEdit(profile, "production");
  // Stock rows are gated on the inventory section by the database, so deducting
  // materials needs inventory edit rights on top of production edit rights.
  const canDeductStock = canEdit && sectionCanEdit(profile, "inventory");
  const { showPointsToast } = useReward();
  const { region, label: regionLabel } = useRegion();
  const today = useToday();
  const monthKey = today.slice(0, 7);

  const data = useProductionData({ canDeductStock });
  const { status, error: loadError, reload, reloadOrders, addCustomer, addPattern } = data;
  const allOrders = data.orders;

  // An order is made from a tech pack. The picker only appears once the database has the column (`fs_orders` carries `patternId`):
  // a form that asked for a tech pack and then could not save it would lose what was typed.
  const packLink = allOrders.length === 0 || "patternId" in allOrders[0];
  // Finished orders can be put away once the database knows how (migration 0067: `fs_orders` carries `archivedAt`).
  const canArchive = canEdit && (allOrders.length === 0 || "archivedAt" in allOrders[0]);
  const { openEditor } = useTechPack();
  // "Create a new tech pack" in the order form: the editor opens over the form, and the pack that is saved is chosen in it
  const createPack = useCallback((presetCustomerId, onCreated) => {
    openEditor?.({ id: null, presetCustomerId, onSaved: (row) => { addPattern(row); onCreated(row); } });
  }, [openEditor, addPattern]);
  // "Finish it" on a tech pack the order form has chosen but that still lacks something
  const finishPack = useCallback((id, onDone) => {
    openEditor?.({ id, onSaved: (row) => { addPattern(row); onDone(row); } });
  }, [openEditor, addPattern]);

  /* ── what is on screen ─────────────────────────────────── */

  const [view, setView] = useState("open");            // "open" | "closed" (finished, still listed) | "archived" (put away)
  const [stage, setStage] = useState("");              // one stage of the working list, or ""
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("list");            // "list" | "calendar"
  const [monthOnly, setMonthOnly] = useState(false);
  // The quick views (overdue, due this week, no delivery date, on hold, stock not deducted) are the "Focus on" choice of the
  // Filters panel, which keeps it with the other filters; the two tiles beside the list set it through `focusOn` below.

  // Where an order came from (lib/webOrders.js): "team" (the orders entered here: the default), "website" or "all". Like "This month" it
  // scopes the whole page, so the strip, the four numbers and the lists never disagree; the Filters panel mirrors it and the bar draws its pill.
  const [source, setSource] = useState("team");
  const { seen, markSeen } = useWebOrderSeen();      // the website orders this browser has opened
  const wroteSeen = useRef(new Set());               // the ones whose "opened" mark this page has written to the database
  const [listFocus, setListFocus] = useState(0);     // changes when the "new from the website" button is pressed: the list takes the cursor

  /* ── dialogs, and what is being done ───────────────────── */

  const [cardId, setCardId] = useState(null);
  // Who has each step of the open order, at what price a piece, and the log of who changed what (Cutting, Stitching and Finishing &
  // Pressing are paid by the piece: migration 0085). `handover` is the card that hands a step to a worker or updates the pieces:
  // { order, stage, mode: "new" | "edit", work, advancing, rows }; `advancing` is the stop on the way into one of those three steps.
  const piece = usePieceWork(cardId);
  const [handover, setHandover] = useState(null);
  const [form, setForm] = useState(null);              // { order: the one being edited or null, back: reopen its card after }
  const [invoiceFor, setInvoiceFor] = useState(null);
  const [materials, setMaterials] = useState(null);    // { order, advancing }
  const [confirm, setConfirm] = useState(null);
  // One calendar for every date in the order form (A.D. or B.S.). It lives here rather than in the
  // form so the choice survives closing and reopening it.
  const [dateMode, setDateMode] = useState("ad");
  const [busy, setBusy] = useState(() => new Map());   // order id -> how many changes to it are in flight
  const [notice, setNotice] = useState(null);          // { text, bad, undo }: what just happened
  const [actionError, setActionError] = useState("");
  const noticeTimer = useRef(0);
  const ordersRef = useRef(allOrders);
  ordersRef.current = allOrders;

  useEffect(() => () => clearTimeout(noticeTimer.current), []);
  const say = useCallback((next) => {
    clearTimeout(noticeTimer.current);
    setNotice(next);
    if (next) noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);
  const working = (id, on) => setBusy((m) => {
    const n = new Map(m);
    const count = (n.get(id) || 0) + (on ? 1 : -1);
    if (count > 0) n.set(id, count); else n.delete(id);
    return n;
  });

  /* ── region-scoped views of everything ─────────────────────
     The switch in the header is the only thing between the raw rows and the page, so every tile,
     count and dropdown narrows to one arm of the business without any of them having to know that.
     Rows with no region set appear on both sides (see utils/region.js). The unfiltered rows stay in
     scope for the two jobs that must span both: numbering the next order and invoice, which has to
     be unique across the company, and counting what is still untagged (the team's own: the website's
     orders carry no side until somebody gives them one, and are not what that hint is about).
     The "Where from" choice narrows the same way, after the side: `regional` is this side's orders from
     every source, and what the choice would show is counted from it. */

  const regional = useMemo(() => filterByRegion(allOrders, region), [allOrders, region]);
  const sources = useMemo(() => sourceCounts(regional), [regional]);
  const orders = useMemo(() => bySource(regional, source), [regional, source]);
  const untaggedCount = useMemo(() => countUntagged(allOrders.filter((o) => !isWebsiteOrder(o))), [allOrders]);
  // website orders nobody has opened yet, that are still open: what the "new from the website" button counts
  const webNew = useMemo(() => regional.filter((o) => isOpen(o) && isUnseenWebsite(o, seen)).length, [regional, seen]);
  const isNewWeb = useCallback((o) => isUnseenWebsite(o, seen), [seen]);
  const invoices = useMemo(() => filterByRegion(data.invoices, region), [data.invoices, region]);
  const challans = useMemo(() => filterByRegion(data.challans, region), [data.challans, region]);
  const quotations = useMemo(() => filterByRegion(data.quotations, region), [data.quotations, region]);
  const samples = useMemo(() => filterByRegion(data.samples, region), [data.samples, region]);
  const fabrics = useMemo(() => filterByRegion(data.fabrics, region), [data.fabrics, region]);
  const customers = useMemo(() => filterByRegion(data.customers, region), [data.customers, region]);
  // the tech packs of the side being worked on (a pack carries a `market`, as on the Inventory page; one with none shows on both)
  const patterns = useMemo(() => filterByRegionField(data.patterns, region, "market"), [data.patterns, region]);
  // Clients who have been invoiced, sent a challan or quoted in Billing but were never added to
  // Customers, so the customer picker offers them too. Checked against every customer, not just this
  // region's, so one filed on the other side is not offered again as new.
  const billingClients = useMemo(
    () => clientsFromDocuments([...invoices, ...challans, ...quotations], data.customers),
    [invoices, challans, quotations, data.customers],
  );
  const latestInvoice = useMemo(() => {
    if (!invoices.length) return null;
    const stamp = (i) => tsMillis(i.createdAt) || (i.date ? new Date(i.date).getTime() : 0);
    return [...invoices].sort((a, b) => stamp(b) - stamp(a))[0];
  }, [invoices]);

  // "deducted" once any production stock-out exists for the order; "pending" for an active order that
  // is past Quality Check with nothing deducted yet (the usual cause is an order entered late).
  const stockStateFor = useCallback((order) => {
    if (!canDeductStock) return null;
    if (data.deductedRefs.has(orderRefOf(order))) return "deducted";
    if (order.status === "Active" && STAGES_AWAITING_STOCK_DEDUCTION.includes(order.stage)) return "pending";
    return null;
  }, [canDeductStock, data.deductedRefs]);

  const scoped = useMemo(() => (monthOnly ? orders.filter((o) => inMonth(o, monthKey)) : orders), [orders, monthOnly, monthKey]);
  const stockPending = useMemo(() => new Set(scoped.filter((o) => stockStateFor(o) === "pending").map((o) => o.id)), [scoped, stockStateFor]);
  const counts = useMemo(() => pipelineCounts(scoped), [scoped]);
  const stats = useMemo(() => glance(scoped, today), [scoped, today]);
  const attn = useMemo(() => attention(scoped, today, stockPending), [scoped, today, stockPending]);
  // what the strip's choice and the search leave (the same selection the page always made); the Filters panel narrows it from there
  const searched = useMemo(
    () => selectOrders(scoped, { view, stage, query, today, stockPending }),
    [scoped, view, stage, query, today, stockPending],
  );
  // how many the list would hold before the search box and the filters narrowed it
  const base = useMemo(
    () => selectOrders(scoped, { view, stage, today, stockPending }).length,
    [scoped, view, stage, today, stockPending],
  );

  // The Filters panel (components/filters). The stage and "This month" are the page's own, mirrored there; the rest is the engine's.
  const chooseStage = useCallback((value) => {
    if (value === DONE) { setView("closed"); setStage(""); } else if (value === ARCHIVED) { setView("archived"); setStage(""); } else { setView("open"); setStage(value); }
  }, []);
  const filterDefs = useMemo(
    () => orderFilters({
      orders, invoices: data.invoices, today, monthKey, canDeductStock, stockPending, counts,
      view, stage, onStage: chooseStage, monthOnly, onMonthOnly: setMonthOnly, source, onSource: setSource, sources,
    }),
    [orders, data.invoices, today, monthKey, canDeductStock, stockPending, counts, view, stage, chooseStage, monthOnly, source, sources],
  );
  const tf = useFilters(filterDefs, searched);
  const rows = tf.rows;
  // "This month" and "Where from" scope the whole page (the tiles follow them), so the page keeps them; the bar still shows each as a pill and
  // clears it with the rest. The default of "Where from" (the team's own orders) is no filter: it is no pill and does not count.
  const barFilters = useMemo(() => {
    const own = [
      ...(source !== "team" ? [{ id: "source", text: source === "website" ? "Website orders" : "All orders", clear: () => setSource("team") }] : []),
      ...(monthOnly ? [{ id: "month", text: "This month", clear: () => setMonthOnly(false) }] : []),
    ];
    if (!own.length) return tf;
    return {
      ...tf,
      active: [...tf.active, ...own],
      count: tf.count + own.length,
      clear: () => { tf.clear(); setMonthOnly(false); setSource("team"); },
    };
  }, [tf, monthOnly, source]);
  const filtered = Boolean(query) || tf.count > 0;           // the list is narrower than the strip's choice ("This month" is not counted: the numbers beside the list follow it too)

  const cardOrder = cardId ? allOrders.find((o) => o.id === cardId) || null : null;

  // The strip and the two tiles start a fresh list, as they always did: the quick view they set replaces the one before it.
  const focusOn = (key) => tf.set("focus", key);
  const pickStage = (nextView, nextStage) => { setView(nextView); setStage(nextStage); focusOn(""); };
  const showQuick = (key) => { setView("open"); setStage(""); focusOn(key); setMode("list"); };
  const clearAll = () => { setQuery(""); tf.clear(); setMonthOnly(false); setSource("team"); };
  // The "new from the website" button: show the website's orders, every open one (so none hides behind a stage, a search or a filter the
  // person had set), and give the list the cursor.
  const showWebsite = () => {
    setQuery(""); tf.clear(); setMonthOnly(false);
    setSource("website"); setView("open"); setStage(""); setMode("list");
    setListFocus((n) => n + 1);
  };

  /* ── writes ────────────────────────────────────────────── */

  /** Runs one change to one order with its row marked busy; a failure is said, not swallowed. */
  async function runOn(order, fn, failText) {
    working(order.id, true);
    setActionError("");
    try {
      await fn();
      return true;
    } catch (err) {
      console.error(failText, err);
      setActionError(`${failText} ${err?.message || "Check your connection and try again."}`);
      return false;
    } finally {
      working(order.id, false);
    }
  }

  async function performAdvance(order) {
    const curIdx = stageIndex(order.stage);
    if (curIdx >= LAST_STAGE) return null;
    const newStage = STAGES[curIdx + 1];
    const newStatus = newStage === "Delivered" ? "Completed" : order.status;
    const history = [...(order.stageHistory || []), { stage: newStage, date: todayDate(), by: profile?.name || "Unknown" }];
    await updateRow("orders", order.id, { stage: newStage, status: newStatus, stageHistory: history });
    notifyStageChange({ orderId: order.orderId, customerName: order.customerName, stage: newStage, quantity: order.quantity, updatedBy: profile?.name || "Unknown" });
    // Asks the Telegram worker-assignment function ("dispatchStage": give this stage to the least-loaded free
    // worker and message them) to do that for the new stage. It is not delivery, and it has never assigned
    // anyone (order_assignments is empty), so a move does not wait for it.
    try {
      httpsCallable(getFunctions(), "dispatchStage")({ orderId: order.id, stage: newStage })
        .catch((err) => console.warn("Dispatch skipped:", err?.message || err));
    } catch (err) {
      console.warn("Dispatch skipped:", err?.message || err);
    }
    await reloadOrders();
    // The move has happened; a hiccup awarding points must not make it look as if it had not.
    try {
      if (profile?.name) {
        const uid = await resolveUidByName(profile.name);
        if (uid) {
          if (newStage === "Delivered") {
            const day = new Date(); day.setHours(0, 0, 0, 0);
            const isOnTime = order.deliveryDate && day <= new Date(order.deliveryDate);
            const pts = await awardPoints({
              uid, displayName: profile.name, eventType: "order_delivered", sourceId: `${order.id}_delivered`,
              reason: order.orderId || order.id, bonusPoints: isOnTime ? 20 : 0,
            });
            if (pts) showPointsToast(pts, `Order ${order.orderId || order.id} delivered`);
          } else {
            const pts = await awardPoints({
              uid, displayName: profile.name, eventType: "order_stage_advanced", sourceId: `${order.id}_${newStage}`,
              reason: `${order.orderId || order.id} → ${newStage}`,
            });
            if (pts) showPointsToast(pts, `${order.orderId || order.id} → ${newStage}`);
          }
        }
      }
    } catch (err) {
      console.warn("Could not award points:", err?.message || err);
    }
    return newStage;
  }

  async function moveOn(order) {
    let to = null;
    const ok = await runOn(order, async () => { to = await performAdvance(order); }, `Could not move ${order.orderId} on.`);
    if (ok && to) say({ text: `${order.orderId}: ${order.stage} → ${to}`, undo: () => undoMove(order.id, to) });
  }

  // Moving on is stopped twice, for two different reasons:
  //  - Into Cutting, Stitching or Finishing & Pressing (paid by the piece): say who is doing the step, what each piece pays and how
  //    many are done, before the order moves. A step that already has somebody on it (an order stepped back and moved on again) is
  //    not asked twice. Looked up fresh, not from the card, because the move can be made from the list with no card open.
  //  - Coming out of Quality Check is when materials leave stock: ask which ones were used. Orders whose materials were already
  //    deducted, and people without inventory access, go straight through.
  async function advance(order) {
    const into = nextStageOf(order.stage);
    if (canEdit && isPieceStage(into)) {
      let rows = null;
      working(order.id, true);
      try {
        rows = await fetchPieceWork(order.id);
      } catch (err) {
        // A database that does not have piece work yet (migration 0085 not applied) moves the order as it always did.
        if (!isMissing(err)) {
          console.error("Could not check the piece work:", err);
          setActionError(`Could not check who has ${into} on ${order.orderId}. ${err?.message || "Check your connection and try again."}`);
          return undefined;
        }
      } finally {
        working(order.id, false);
      }
      if (rows && needsHandover(rows, into)) {
        setActionError("");
        setHandover({ order, stage: into, mode: "new", work: null, advancing: true, rows });
        return undefined;
      }
    }
    if (canDeductStock && order.stage === MATERIALS_STAGE && !data.deductedRefs.has(orderRefOf(order))) {
      setMaterials({ order, advancing: true });
      return undefined;
    }
    return moveOn(order);
  }

  async function reverseStage(order) {
    const curIdx = stageIndex(order.stage);
    if (curIdx <= 0) return;
    const newStage = STAGES[curIdx - 1];
    const history = [...(order.stageHistory || []), { stage: `↩ Reverted to ${newStage}`, date: todayDate(), by: profile?.name || "Unknown" }];
    await updateRow("orders", order.id, { stage: newStage, status: "Active", stageHistory: history });
    await reloadOrders();
  }

  const stepBack = (order) => runOn(order, () => reverseStage(order), `Could not move ${order.orderId} back.`);

  // Undo of a move on: only while the order is still where the move left it, or it would drag back
  // somebody else's later move.
  async function undoMove(id, expected) {
    say(null);
    const cur = ordersRef.current.find((o) => o.id === id);
    // Moving on to Delivered also completed the order, so that is the one status Undo may find besides Active.
    const stillRunning = cur && (cur.status === "Active" || (expected === "Delivered" && cur.status === "Completed"));
    if (!cur || cur.stage !== expected || !stillRunning) {
      say({ text: `Can't undo: ${cur?.orderId || "that order"} has changed since.`, bad: true });
      return;
    }
    const ok = await runOn(cur, () => reverseStage(cur), `Could not undo the move of ${cur.orderId}.`);
    if (ok) say({ text: `${cur.orderId}: back to ${STAGES[stageIndex(expected) - 1]}` });
  }

  const setStatus = (order, next) => {
    if (next === "Cancelled") {
      setConfirm({
        title: `Cancel ${order.orderId}?`,
        label: "Cancel order",
        busyLabel: "Cancelling…",
        text: `${order.customerName || "This order"} stays on the books as cancelled. You can reactivate it later.`,
        run: async () => {
          try {
            await updateRow("orders", order.id, { status: "Cancelled" });
            await reloadOrders();
            return true;
          } catch (err) {
            console.error("Failed to cancel order:", err);
            return { ok: false, message: err?.message || "Could not cancel the order." };
          }
        },
      });
      return undefined;
    }
    return runOn(order, async () => {
      await updateRow("orders", order.id, { status: next });
      await reloadOrders();
    }, `Could not change ${order.orderId}.`);
  };

  const askDelete = (order) => setConfirm({
    title: `Delete ${order.orderId}?`,
    label: "Delete order",
    busyLabel: "Deleting…",
    text: `This removes ${order.orderId}${order.customerName ? ` (${order.customerName})` : ""} for good, with its notes and history. It cannot be undone. To keep it on the books, cancel it instead.`,
    run: async () => {
      try {
        await deleteRow("orders", order.id);
        setCardId(null);
        await reload();
        return true;
      } catch (err) {
        console.error("Failed to delete order:", err);
        return { ok: false, message: err?.message || "Could not delete the order." };
      }
    },
  });

  /* ── piece work: the three steps that are paid by the piece ─ */

  const openHandOver = (stage) => {
    if (!cardOrder) return;
    setActionError("");
    setHandover({ order: cardOrder, stage, mode: "new", work: null, advancing: false, rows: piece.rows });
  };
  const openEditWork = (work) => {
    if (!cardOrder) return;
    setActionError("");
    setHandover({ order: cardOrder, stage: work.stage, mode: "edit", work, advancing: false, rows: piece.rows });
  };

  /**
   * The hand-over card's Save. `values`: { workerId, newWorker: { name, phone } | null, ratePerPiece, piecesDone }. Resolves { ok, message }.
   * Writes in this order, each only if the one before worked: the new worker (when one was typed), the work, and for the stop on the
   * way into a step the move itself. If the move fails the work is taken off again, so an order is never left holding a step it has not
   * reached. Who did it is not written from here: the database stamps it and keeps the log.
   */
  async function submitPieceWork(values) {
    const { order, stage, mode, work, advancing } = handover;
    if (mode === "edit") {
      const res = await updateWork(work, values);
      if (res.ok) await piece.reload();
      return res;
    }
    // The card may have been open a while: if somebody else moved the order meanwhile, moving it from what it was then would write a stale history.
    const latest = ordersRef.current.find((o) => o.id === order.id);
    if (advancing && (!latest || latest.stage !== order.stage || latest.status === "On Hold")) {
      const now = latest ? `${latest.stage}${latest.status === "On Hold" ? ", on hold" : ""}` : "gone";
      return { ok: false, message: `${order.orderId} has changed since you started (it is now ${now}). Close this and look at it again.` };
    }

    let workerId = values.workerId;
    if (values.newWorker) {
      const made = await createWorker({ name: values.newWorker.name, phone: values.newWorker.phone, stages: [stage], notes: "", status: "Active" });
      if (!made.ok) return made;
      workerId = made.row.id;
      data.addWorker(made.row);                  // on the list from now on, even if what follows fails
    }
    const given = await handOver({ orderId: order.id, stage, workerId, ratePerPiece: values.ratePerPiece, piecesDone: values.piecesDone });
    if (!given.ok) return given;

    if (advancing) {
      working(order.id, true);
      let to = null;
      try {
        to = await performAdvance(latest);
      } catch (err) {
        console.error("Could not move the order on after handing the work over:", err);
        const undone = given.row ? await removeWork(given.row) : { ok: false };
        const what = undone.ok ? "so the work was not handed over" : "but the work was handed over";
        return { ok: false, message: `${order.orderId} could not be moved on, ${what}: ${err?.message || "check your connection and try again"}.` };
      } finally {
        working(order.id, false);
      }
      if (to) say({ text: `${order.orderId}: ${order.stage} → ${to}`, undo: () => undoMove(order.id, to) });
    }
    await piece.reload();
    return { ok: true };
  }

  async function removePieceWork(work) {
    const res = await removeWork(work);
    if (res.ok) await piece.reload();
    return res;
  }

  /* ── putting finished orders away ──────────────────────── */

  /** Archive one order (`on` true) or bring it back; the notice offers the other way as Undo. */
  async function setArchived(order, on) {
    const ok = await runOn(order, async () => {
      await archiveOrders([order.id], on);
      await reloadOrders();
    }, on ? `Could not archive ${order.orderId}.` : `Could not bring ${order.orderId} back.`);
    if (ok) say({ text: on ? `${order.orderId} archived.` : `${order.orderId} is back in Finished.`, undo: () => setArchived(order, !on) });
  }

  /** "Archive all": every finished order the list is showing (what the search and the filters have left), after a word of warning. */
  const askArchiveAll = () => {
    const ids = rows.map((o) => o.id);
    const n = ids.length;
    if (!n) return;
    setConfirm({
      title: `Archive ${n} finished ${n === 1 ? "order" : "orders"}?`,
      label: "Archive",
      busyLabel: "Archiving…",
      tone: "plain",
      text: `${n === 1 ? "It leaves" : "They leave"} the Finished list but ${n === 1 ? "stays" : "stay"} on the books: the Dashboard, Sales and the customers' cards keep counting ${n === 1 ? "it" : "them"}, and anything archived can be brought back from the Archived list.`,
      run: async () => {
        try {
          const changed = await archiveOrders(ids, true);
          await reloadOrders();
          say({ text: `${changed} ${changed === 1 ? "order" : "orders"} archived.`, undo: changed ? () => undoArchiveAll(ids) : undefined });
          return true;
        } catch (err) {
          console.error("Failed to archive orders:", err);
          return { ok: false, message: err?.message || "Could not archive the orders." };
        }
      },
    });
  };

  async function undoArchiveAll(ids) {
    say(null);
    setActionError("");
    try {
      const changed = await archiveOrders(ids, false);
      await reloadOrders();
      say({ text: `${changed} ${changed === 1 ? "order is" : "orders are"} back in Finished.` });
    } catch (err) {
      console.error("Failed to bring the orders back:", err);
      setActionError(`Could not bring the orders back. ${err?.message || "Check your connection and try again."}`);
    }
  }

  const saveEmbellishments = (order, next) => runOn(order, async () => {
    await updateRow("orders", order.id, { embellishments: next });
    await reloadOrders();
  }, `Could not save the embellishments of ${order.orderId}.`);

  async function reschedule(order, { date, deliveryDate }) {
    try {
      // A blank delivery date is written as null: "" is not a date, and the column refuses it.
      await updateRow("orders", order.id, { date, deliveryDate: deliveryDate || null, updatedAt: new Date().toISOString() });
      await reloadOrders();
      return { ok: true };
    } catch (err) {
      console.error("Failed to reschedule order:", err);
      return { ok: false, message: `Could not save the new dates: ${err?.message || "try again"}` };
    }
  }

  function buildInvoiceDoc(order, fields, invNumber, orderId) {
    const qty = Number(order.quantity || 0);
    const rate = Number(order.pricePerPcNPR || 0);
    const subtotal = qty * rate;
    const vatAmt = fields.applyVAT ? subtotal * VAT_RATE : 0;
    return {
      invoiceNumber:  invNumber,
      date:           order.date || todayDate(),
      dueDate:        fields.dueDate || dueIn30(order.date, today),
      fiscalYear:     "",
      paymentTerms:   fields.paymentTerms || "Net 30",
      clientName:     order.customerName || "",
      // The order already knows which customer it is for (orders read it as customer_id, the form as
      // customerId); carry it so the invoice is not the one record of that sale left unlinked.
      customerId:     order.customerId || order.customer_id || null,
      clientPAN:      fields.clientPAN || "",
      clientAddress:  fields.clientAddress || "",
      clientPhone:    fields.clientPhone || "",
      challanNumber:  order.invoiceRef || "",
      status:         "Draft",
      applyVAT:       !!fields.applyVAT,
      paymentType:    fields.paymentType || "CASH",
      note:           order.notes || "",
      items: [{
        description: `${order.styleName || ""}${order.fabricType ? " — " + order.fabricType : ""}${order.colorway ? " (" + order.colorway + ")" : ""}`,
        qty,
        unit: "Pcs",
        rate,
      }],
      subtotalNPR:    subtotal,
      vatAmountNPR:   vatAmt,
      totalNPR:       subtotal + vatAmt,
      linkedOrderId:  orderId || null,
      createdBy:      profile?.name || "Unknown",
    };
  }

  /** Issue an invoice for an order that exists already. */
  async function issueInvoice(order, fields) {
    try {
      const invNum = nextInvoiceNumber(data.invoices);   // company-wide, for the same reason as order numbers
      const invDoc = buildInvoiceDoc(order, fields, invNum, order.id);
      await insertRow("invoices", { ...invDoc, region: order.region || null });
      await updateRow("orders", order.id, { invoiceRef: invNum });
      await reload();
      return { ok: true };
    } catch (err) {
      console.error("Failed to issue invoice:", err);
      return { ok: false, message: `Could not issue the invoice: ${err?.message || "try again"}` };
    }
  }

  /** The new / edit order form's save. Resolves to `{ ok, message }`. */
  async function saveOrder({ form: f, issueInvoice: withInvoice, invFields, editing }) {
    if (status !== "ready") return { ok: false, message: "The page has not finished loading, so the next order number is not known yet. Try again in a moment." };
    const total = Number(f.quantity || 0) * Number(f.pricePerPcNPR || 0);
    const materialCostTotalNPR = Number(f.quantity || 0) * Number(f.fabricCostPerPcNPR || 0);
    try {
      // A fabric type typed here that isn't in the priced Fabrics library yet gets saved there (no
      // price set) so it's available, and priceable, next time, instead of being a one-off value
      // disconnected from Inventory.
      const typedFabricName = (f.fabricType || "").trim();
      if (typedFabricName && !findFabric(fabrics, typedFabricName)) {
        await insertRow("fabrics", {
          name: typedFabricName, pricePerKg: null, composition: "", gsm: null,
          weight: "", status: "In Stock", swatchImageUrl: "",
          region: f.region || region,
        });
      }

      if (editing) {
        await updateRow("orders", editing.id, {
          customerName:  f.customerName,
          customer_id:   f.customerId || null,
          styleName:     f.styleName,
          fabricType:    f.fabricType,
          colorway:      f.colorway,
          quantity:      Number(f.quantity || 0),
          pricePerPcNPR: Number(f.pricePerPcNPR || 0),
          totalValueNPR: total,
          deliveryDate:  f.deliveryDate || null,       // "" is not a date: a blank one is written as null
          // assigned_to is a foreign key into people; the view exposes the joined name as
          // assignedTo, which is read-only.
          assigned_to:   f.assignedTo || null,
          invoiceRef:    f.invoiceRef,
          notes:         f.notes,
          sampleId:            f.sampleId || null,
          sampleName:          f.sampleName,
          ...(packLink ? { patternId: f.patternId || null } : {}),
          fabricGramsUsed:     Number(f.fabricGramsUsed || 0),
          fabricCostPerPcNPR:  Number(f.fabricCostPerPcNPR || 0),
          materialCostTotalNPR,
          region:              f.region || null,
        });
      } else {
        const orderId = nextOrderNumber(allOrders);        // across both regions: two arms must not both mint ORD-060
        const invNum = withInvoice ? nextInvoiceNumber(data.invoices) : null;
        const orderDoc = {
          ...f,
          orderId,
          // Defaults to the side you are looking at, which is nearly always the answer; the form
          // field is there for when it is not.
          region:        f.region || region,
          deliveryDate:  f.deliveryDate || null,       // "" is not a date: a blank one is written as null
          quantity:      Number(f.quantity || 0),
          pricePerPcNPR: Number(f.pricePerPcNPR || 0),
          totalValueNPR: total,
          fabricGramsUsed:    Number(f.fabricGramsUsed || 0),
          fabricCostPerPcNPR: Number(f.fabricCostPerPcNPR || 0),
          materialCostTotalNPR,
          stageHistory:  [{ stage: "Order Received", date: todayDate(), by: profile?.name || "Unknown" }],
          createdBy:     profile?.name || "Unknown",
          // The order carries the invoice NUMBER as invoiceRef; invoiceNumber is the invoice
          // document's own field, not the order's.
          ...(invNum ? { invoiceRef: invNum } : {}),
        };
        delete orderDoc.assignedTo;
        orderDoc.assigned_to = f.assignedTo || null;
        orderDoc.sampleId = f.sampleId || null;
        if (packLink) orderDoc.patternId = f.patternId || null; else delete orderDoc.patternId;
        // customerId is the form's own key; the column is customer_id, and toRow() drops anything it
        // cannot map rather than erroring, so the link has to be spelled out here or it silently
        // never persists.
        delete orderDoc.customerId;
        orderDoc.customer_id = f.customerId || null;
        const orderRef = await insertRow("orders", orderDoc);
        if (withInvoice && invNum) {
          const invDoc = buildInvoiceDoc({ ...f, quantity: orderDoc.quantity }, invFields, invNum, orderRef.id);
          await insertRow("invoices", { ...invDoc, region: orderDoc.region || null });
        }
      }
      await reload();
      return { ok: true };
    } catch (err) {
      console.error("Failed to save order:", err);
      return { ok: false, message: "Failed to save the order. Please check your connection and try again." };
    }
  }

  /* ── opening and closing things ────────────────────────── */

  // Opening a website order is how it stops being new: at once for this browser, and for everyone once the mark is written (only a person who
  // may edit writes it, and once per order; a write that fails is not a failure of opening the card, and the browser's own mark holds).
  function markWebSeen(order) {
    if (!isWebsiteOrder(order)) return;
    markSeen(order.id);
    if (!canEdit || order.webSeenAt || wroteSeen.current.has(order.id)) return;
    wroteSeen.current.add(order.id);
    updateRow("orders", order.id, { webSeenAt: new Date().toISOString(), webSeenBy: profile?.name || "Unknown" })
      .catch((err) => { wroteSeen.current.delete(order.id); console.warn("Could not mark the website order as opened:", err?.message || err); });
  }

  const openCard = (order) => { setActionError(""); setCardId(order.id); markWebSeen(order); };
  const closeCard = () => setCardId(null);
  const openNew = () => { if (status === "ready") setForm({ order: null, back: false }); };
  const openEdit = (order) => { setCardId(null); setForm({ order, back: true }); };
  const closeForm = (saved) => {
    const back = form?.back && form.order;
    setForm(null);
    if (back) setCardId(form.order.id);
    if (saved && !back) say({ text: "Order added." });
  };

  /* ── the page ──────────────────────────────────────────── */

  const ready = status === "ready";
  // what is on screen, in words: the side of the business (and the month, when the page is scoped to it); their switches are in the Filters panel
  const sub = ready ? (
    <>
      <span>{regionLabel}{source === "website" ? " · Website orders" : source === "all" ? " · All orders" : ""}{monthOnly ? " · This month" : ""}</span>
      <span>{stats.open} open</span>
      {stats.units > 0 && <span>{stats.units.toLocaleString()} pcs</span>}
      {stats.overdue > 0 && <span className="kb-bad">{stats.overdue} late</span>}
      {!canEdit && <span>View only</span>}
    </>
  ) : status === "error" ? null : <span>Loading…</span>;
  const title = view === "archived" ? "Archived" : view === "closed" ? "Finished and cancelled" : stage || "Open orders";

  return (
    <BentoPage className="pr-page">
      <header className="kb-head kb-head--stack">
        <div className="kb-head-l">
          <h1>Production</h1>
          <p className="kb-head-sub">{sub}</p>
        </div>
        <div className="kb-head-r">
          {canEdit && (
            <button type="button" className="kb-btn kb-btn--primary pr-newbtn kb-head-act" data-tour="new-order" onClick={openNew} disabled={!ready}>
              <Icons.Plus size={14} sw={2.2} aria-hidden="true" /> New order
            </button>
          )}
        </div>
      </header>

      {loadError && ready && (
        <div className="pr-banner" role="status">
          <Icons.Alert size={16} sw={1.9} aria-hidden="true" />
          <span>{loadError}</span>
          <button type="button" className="kb-btn kb-btn--ghost" onClick={() => reload()}>Try again</button>
        </div>
      )}
      {actionError && (
        <div className="pr-banner is-bad" role="alert">
          <Icons.Alert size={16} sw={1.9} aria-hidden="true" />
          <span>{actionError}</span>
          <button type="button" className="kb-btn kb-btn--ghost" onClick={() => setActionError("")}>Dismiss</button>
        </div>
      )}

      {status === "error" ? (
        <div className="kb-error" role="alert">
          <p>Production could not load: {loadError}</p>
          <button type="button" className="kb-btn kb-btn--ghost" onClick={() => reload()}>Try again</button>
        </div>
      ) : (
        <BentoGrid layout="prod">
          <PipelineTile counts={counts} view={view} stage={stage} onPick={pickStage} loading={!ready} />
          <GlanceTile stats={stats} onQuick={showQuick} loading={!ready} />
          <OrdersTile
            rows={rows} base={base} title={title} view={view} mode={mode} query={query} filters={barFilters} filtered={filtered}
            untagged={untaggedCount} today={today} canEdit={canEdit} canArchive={canArchive} busyIds={busy} hasOrders={scoped.length > 0}
            loading={!ready} notice={notice}
            source={source} webNew={webNew} isNewWeb={isNewWeb} listFocus={listFocus}
            onQuery={setQuery} onMode={setMode} onView={(next) => pickStage(next, "")}
            onOpen={openCard} onAdvance={advance} onClearAll={clearAll} onNoDate={() => showQuick("nodate")} onWebNew={showWebsite}
            onArchiveAll={askArchiveAll}
          />
          <AttentionTile items={attn} today={today} showStock={canDeductStock} onOpen={openCard} onQuick={showQuick} loading={!ready} />
        </BentoGrid>
      )}

      {cardOrder && (
        <OrderCard
          order={cardOrder}
          today={today}
          canEdit={canEdit}
          canArchive={canArchive}
          canDeductStock={canDeductStock}
          stockState={stockStateFor(cardOrder)}
          costs={data.orderCosts[cardOrder.orderId || cardOrder.id]}
          labourRatePerUnit={data.labourRatePerUnit}
          invoice={invoiceOf(cardOrder, data.invoices)}
          busy={busy.has(cardOrder.id)}
          error={actionError}
          profile={profile}
          piece={piece}
          onHandOver={openHandOver}
          onEditWork={openEditWork}
          onClose={closeCard}
          onAdvance={advance}
          onReverse={stepBack}
          onStatus={setStatus}
          onEdit={openEdit}
          onDelete={askDelete}
          onArchive={setArchived}
          onMaterials={(order) => setMaterials({ order, advancing: false })}
          onInvoice={(order) => setInvoiceFor(order)}
          onReschedule={(dates) => reschedule(cardOrder, dates)}
          onEmbellishments={(next) => saveEmbellishments(cardOrder, next)}
          onNotesChanged={reloadOrders}
        />
      )}

      {form && canEdit && (
        <OrderFormDialog
          order={form.order}
          today={today}
          samples={samples}
          fabrics={fabrics}
          employees={data.employees}
          customers={customers}
          billingClients={billingClients}
          invoices={invoices}
          challans={challans}
          latestInvoice={latestInvoice}
          patterns={patterns}
          packLink={packLink}
          canCreatePack={Boolean(openEditor)}
          onCreatePack={createPack}
          onEditPack={finishPack}
          canCreateCustomer={sectionCanEdit(profile, "customers")}
          dateMode={dateMode}
          onDateMode={setDateMode}
          onCustomerCreated={addCustomer}
          onSave={saveOrder}
          onClose={closeForm}
        />
      )}

      {invoiceFor && (
        <InvoiceDialog
          order={invoiceFor}
          initial={{ ...emptyInvFields(today), dueDate: dueIn30(invoiceFor.date, today) }}
          today={today}
          onSubmit={(fields) => issueInvoice(invoiceFor, fields)}
          onClose={() => setInvoiceFor(null)}
        />
      )}

      {materials && (
        <MaterialsUsedModal
          order={materials.order}
          advancing={materials.advancing}
          onClose={() => { setMaterials(null); reload(); }}
          onDone={async ({ deducted } = {}) => {
            const { order, advancing } = materials;
            setMaterials(null);
            if (advancing) await moveOn(order);
            // a deduction is in the stock ledger now: read it back, or the order keeps saying "not deducted"
            if (deducted || !advancing) await reload();
          }}
        />
      )}

      {handover && canEdit && (
        <PieceWorkDialog
          order={handover.order}
          stage={handover.stage}
          mode={handover.mode}
          work={handover.work}
          rows={handover.rows}
          workers={data.workers}
          advancing={handover.advancing}
          canAddWorker
          onSubmit={submitPieceWork}
          onRemove={handover.mode === "edit" ? removePieceWork : undefined}
          onClose={() => setHandover(null)}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          confirmLabel={confirm.label}
          busyLabel={confirm.busyLabel}
          tone={confirm.tone}
          onConfirm={confirm.run}
          onClose={() => setConfirm(null)}
        >
          {confirm.text}
        </ConfirmDialog>
      )}
    </BentoPage>
  );
}
