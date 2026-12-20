import { useEffect, useRef, useState } from 'react';
import { Dimensions, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { SlideInLeft, SlideInRight } from 'react-native-reanimated';
import { useQueryClient } from '@tanstack/react-query';

import { useAuth } from '@/auth/auth-context';
import { useToast } from '@/components/toast/toast-provider';
import { askConfirm } from '@/components/ui/ask-confirm';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { PermissionNotice } from '@/components/ui/permission-notice';
import { CollapsedSection } from '@/components/ui/collapsed-section';
import { isBlocked, ScreenGate } from '@/components/ui/screen-gate';
import { useModulePresentation } from '@/components/tab-bar/use-own-tab';
import { useBackHandler } from '@/lib/use-back-handler';
import { useScrollTop } from '@/lib/use-scroll-top';
import { ScreenHeader } from '@/components/ui/screen-header';
import { Button } from '@/components/ui/button';
import { StatusPill, type StatusKind } from '@/components/ui/status-pill';
import { useTheme } from '@/theme/theme-provider';
import * as haptics from '@/lib/haptics';
import { fontFamily, radii } from '@/theme';
import {
  useAddOrder,
  useAddOrderNote,
  useArchiveOrders,
  useDeleteOrder,
  useOrders,
  useSetOrderEmbellishments,
  useSetOrderStage,
  useSetOrderStatus,
  useUpdateOrder,
} from '@/data/sales/hooks';
import * as pieceApi from '@/data/piece-work/api';
import { useHandOver, useRemoveWork, useSaveWorker, useUpdateWork, useWorkers } from '@/data/piece-work/hooks';
import { pieceKeys } from '@/data/piece-work/keys';
import { isMissingTable, isPieceStage, needsHandover, stepWord, writeProblem } from '@/data/piece-work/rules';
import type { PieceStageId, PieceWork, UpdateWorkInput } from '@/data/piece-work/types';
import { STAGES, STAGE_IDS, nextOrderRef, shipDays, shipLabel, stageById } from '@/data/sales/mock';
import type { Embellishment, Order, OrderDraft, OrderStatus, OrdersFilter, StageId } from '@/data/sales/types';
import { groupOf, isArchived, isOpen, priorityOf } from '@/data/sales/utils';
import { useMoneySignature } from '@/lib/money';

import { OrderDetail } from './order-detail';
import { OrderListRow } from './order-list-row';
import { OrderSheet } from './order-sheet';
import { PieceWorkSheet, type Handover, type PieceWorkValues } from './piece-work-sheet';
import { PipelineSummary } from './pipeline-summary';
import { StageChips } from './stage-chips';

const toNum = (s: string) => parseInt(s.replace(/[^0-9]/g, ''), 10) || 0;
const today = () => new Date().toISOString().slice(0, 10);

const STATUS_PILL: Record<OrderStatus, { kind: StatusKind; label: string }> = {
  active: { kind: 'on-track', label: 'Active' },
  'on-hold': { kind: 'at-risk', label: 'On Hold' },
  completed: { kind: 'shipped', label: 'Completed' },
  cancelled: { kind: 'blocked', label: 'Cancelled' },
};

function draftFrom(order: Order): OrderDraft {
  return {
    id: order.id,
    ref: order.ref,
    orderDate: order.orderDate,
    deliveryDate: order.deliveryDate,
    customer: order.customer,
    product: order.product,
    fabricType: order.fabricType,
    colorway: order.colorway,
    sampleName: order.sampleName,
    qty: String(order.qty),
    pricePerPc: String(order.pricePerPc),
    fabricGramsUsed: order.fabricGramsUsed ? String(order.fabricGramsUsed) : '',
    fabricCostPerPc: order.fabricCostPerPc ? String(order.fabricCostPerPc) : '',
    invoiceRef: order.invoiceRef,
    assignedTo: order.assignedTo,
    stage: order.stage,
    status: order.status,
  };
}

function emptyDraft(): OrderDraft {
  return {
    id: null, ref: '', orderDate: today(), deliveryDate: '', customer: '', product: '',
    fabricType: 'Terry Cotton', colorway: '', sampleName: '', qty: '', pricePerPc: '',
    fabricGramsUsed: '', fabricCostPerPc: '', invoiceRef: '', assignedTo: '',
    stage: 'received', status: 'active',
  };
}

/**
 * The production pipeline: every order, filtered by the stage it sits at,
 * with a full-screen detail per order.
 *
 * The stage chain, the statuses, the edit form and the move/hold/delete
 * actions all mirror the reference web app's `Production.jsx` — that page, not
 * the unreachable `OrderManagement.jsx`, is the one the business actually uses,
 * and it owns the ten-stage model, so the route is named after it. The
 * *permission* stays `order-management`: that is `sections.id` in Postgres and
 * the key RLS gates the `orders` read on, and renaming a screen is no reason
 * to go rewriting the grants behind it.
 */
export function Production() {
  const theme = useTheme();
  // Money is formatted by plain functions (`@/lib/money`), so this is what
  // re-renders the screen when the currency preference or the rate changes.
  useMoneySignature();
  const toast = useToast();
  const { can, profile } = useAuth();
  const canEdit = can('order-management');
  const { showBack, bottomInset } = useModulePresentation('order-management');

  const ordersQuery = useOrders();
  const { data: orders } = ordersQuery;
  const addOrder = useAddOrder();
  const updateOrder = useUpdateOrder();
  const setStage = useSetOrderStage();
  const setEmbellishments = useSetOrderEmbellishments();
  const addNote = useAddOrderNote();
  const setStatus = useSetOrderStatus();
  const deleteOrder = useDeleteOrder();
  const archiveOrders = useArchiveOrders();
  // Cutting, Stitching and Finishing & Pressing are paid by the piece: moving an order into one stops to say who is doing it, and the
  // order menu lists who has each step (the website's piece work, migration 0085).
  const queryClient = useQueryClient();
  const workersQuery = useWorkers();
  const saveWorker = useSaveWorker();
  const handOver = useHandOver();
  const updateWork = useUpdateWork();
  const removeWork = useRemoveWork();
  const [handover, setHandover] = useState<Handover | null>(null);
  const handoverKey = useRef(0);

  const [filter, setFilter] = useState<OrdersFilter>('all');
  const [sheetMode, setSheetMode] = useState<'new' | 'edit' | null>(null);
  const [draft, setDraft] = useState<OrderDraft | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const scrollRef = useScrollTop('list');
  // The order last open, so the menu keeps its content while it slides away.
  const [lastSelected, setLastSelected] = useState<Order | null>(null);

  // The order menu shows one panel at a time: the details, or the edit form.
  const panel: 'detail' | 'edit' = sheetMode === 'edit' && selectedId ? 'edit' : 'detail';
  const menuScroll = useRef<ScrollView | null>(null);
  // Where the details were scrolled to, so going back lands in the same place.
  const detailOffset = useRef(0);
  const restoreOffset = useRef<number | null>(null);
  const panelRef = useRef<'detail' | 'edit'>('detail');
  // Which way the next panel slides in: from the right going into the form, from the left coming back.
  const [wentDeeper, setWentDeeper] = useState(false);
  if (panel !== 'detail' && !wentDeeper) setWentDeeper(true);
  if (!selectedId && wentDeeper) setWentDeeper(false);
  useEffect(() => {
    panelRef.current = panel;
  });
  useEffect(() => {
    if (panel !== 'detail') {
      restoreOffset.current = detailOffset.current;
      menuScroll.current?.scrollTo({ y: 0, animated: false });
      return;
    }
    if (restoreOffset.current === null) return;
    const timer = setTimeout(() => {
      menuScroll.current?.scrollTo({ y: restoreOffset.current ?? 0, animated: false });
      restoreOffset.current = null;
    }, 120);
    return () => clearTimeout(timer);
  }, [panel]);

  // The order detail is a view inside this route, not a route of its own, so
  // system back has to be told to close it. The sheets are `Modal`s and take
  // their own back press before it ever reaches here.
  useBackHandler(() => {
    if (selectedId) {
      setSelectedId(null);
      return true;
    }
    return false;
  });

  if (isBlocked(ordersQuery) || !orders) return <ScreenGate queries={[ordersQuery]} header={<ScreenHeader title="Production" showBack={showBack} />} />;

  const selected = orders.find((o) => o.id === selectedId) ?? null;

  const patchDraft = (patch: Partial<OrderDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const openOrder = (id: string) => {
    setSelectedId(id);
  };

  const openNew = () => {
    setDraft(emptyDraft());
    setSheetMode('new');
  };
  const openEdit = (order: Order) => {
    setDraft(draftFrom(order));
    setSheetMode('edit');
  };
  const closeSheet = () => {
    setSheetMode(null);
    setDraft(null);
  };

  const handleSave = () => {
    if (!draft) return;
    const qty = toNum(draft.qty);
    const pricePerPc = toNum(draft.pricePerPc);
    const shared = {
      customer: draft.customer.trim(),
      product: draft.product.trim(),
      qty,
      pricePerPc,
      value: qty * pricePerPc,
      orderDate: draft.orderDate.trim(),
      deliveryDate: draft.deliveryDate.trim(),
      ship: shipLabel(draft.deliveryDate.trim()),
      shipDays: shipDays(draft.deliveryDate.trim()),
      fabricType: draft.fabricType.trim(),
      colorway: draft.colorway.trim(),
      fabricGramsUsed: toNum(draft.fabricGramsUsed),
      fabricCostPerPc: toNum(draft.fabricCostPerPc),
      invoiceRef: draft.invoiceRef.trim(),
      sampleName: draft.sampleName.trim(),
      assignedTo: draft.assignedTo.trim() || 'Unassigned',
      stage: draft.stage,
      status: draft.status,
    };

    const complain = (err: unknown) =>
      toast.show({ message: err instanceof Error ? err.message : 'That change could not be saved.', tone: 'bad' });

    if (draft.id) {
      const ref = draft.ref;
      updateOrder.mutate(
        { id: draft.id, updates: shared },
        { onSuccess: () => toast.show({ message: `${ref} updated`, tone: 'ok' }), onError: complain },
      );
    } else {
      const ref = nextOrderRef(orders);
      const order: Order = {
        ...shared,
        id: `o${Date.now()}`,
        ref,
        embellishments: [],
        stageHistory: [{ stage: draft.stage, at: new Date().toISOString(), by: profile?.name || 'Unknown' }],
        notes: [],
        archivedAt: null,
      };
      // Stays on the list: the optimistic row carries a placeholder id, and the
      // refetch that follows replaces it with the real one.
      addOrder.mutate(order, {
        onSuccess: () => toast.show({ message: `${ref} created`, tone: 'ok' }),
        onError: complain,
      });
    }
    closeSheet();
  };

  /**
   * Advancing onto Delivered also completes the order (reference `advanceStage`).
   *
   * Undo is a real inverse write, not a cache rewind — `restoreOrders` never
   * touches Postgres, so a snapshot-based undo would revert on screen and then
   * snap back on the next refetch.
   */
  const moveOrder = (order: Order, dir: -1 | 1) => {
    const idx = STAGE_IDS.indexOf(order.stage);
    const next = STAGE_IDS[idx + dir] as StageId | undefined;
    if (!next) return;
    const from = order.stage;
    setStage.mutate({ id: order.id, stage: next, reverted: dir === -1 });
    toast.show({
      message: dir === 1 ? `${order.ref} → ${stageById(next).label}` : `${order.ref} back to ${stageById(next).label}`,
      tone: 'ok',
      action: {
        label: 'Undo',
        onPress: () => setStage.mutate({ id: order.id, stage: from, reverted: dir === 1 }),
      },
    });
  };

  const openHandover = (h: Omit<Handover, 'key'>) => {
    handoverKey.current += 1;
    setHandover({ ...h, key: handoverKey.current });
  };

  /**
   * Moving on from the order menu. Into Cutting, Stitching or Finishing & Pressing it stops first, to say who is doing the step, what each
   * piece pays and how many are done: the order does not move until that is saved. A step that already has somebody on it (an order
   * stepped back and moved on again) is not asked twice. The work is looked up fresh, not from what the menu drew a minute ago.
   */
  const advanceOrder = async (order: Order) => {
    const next = STAGE_IDS[STAGE_IDS.indexOf(order.stage) + 1] as StageId | undefined;
    if (canEdit && next && isPieceStage(next)) {
      let rows: PieceWork[] | null = null;
      try {
        rows = await queryClient.fetchQuery({ queryKey: pieceKeys.work(order.id), queryFn: () => pieceApi.fetchPieceWork(order.id), staleTime: 0 });
      } catch (err) {
        // A database without piece work yet (migration 0085 not applied) moves the order as it always did.
        if (!isMissingTable(err)) {
          toast.show({ message: `Could not check who has the ${stepWord(next)} on ${order.ref}. Try again.`, tone: 'bad' });
          return;
        }
      }
      if (rows && needsHandover(rows, next)) {
        openHandover({ order, stage: next, mode: 'new', work: null, advancing: true, rows });
        return;
      }
    }
    moveOrder(order, 1);
  };

  const workOf = (orderId: string) => queryClient.getQueryData<PieceWork[]>(pieceKeys.work(orderId)) ?? [];
  const handOverWork = (order: Order, stage: PieceStageId) =>
    openHandover({ order, stage, mode: 'new', work: null, advancing: false, rows: workOf(order.id) });
  const editWork = (order: Order, work: PieceWork) =>
    openHandover({ order, stage: work.stage, mode: 'edit', work, advancing: false, rows: workOf(order.id) });

  /**
   * The sheet's Save. Writes in this order, each only if the one before worked: the new worker (when one was typed), the work, and for the
   * stop on the way into a step the move itself. If the move fails the work is taken off again, so an order is never left holding a step
   * it has not reached. Who did it is not written from here: the database stamps it and keeps the log. Resolves to null, or to the words
   * to show when something was refused.
   */
  const submitHandover = async (h: Handover, v: PieceWorkValues): Promise<string | null> => {
    try {
      if (h.mode === 'edit' && h.work) {
        const patch: UpdateWorkInput = {};
        if (v.rate !== h.work.rate) patch.rate = v.rate;
        if (v.done !== h.work.done) patch.done = v.done;
        if (Object.keys(patch).length > 0) await updateWork.mutateAsync({ id: h.work.id, patch });
        return null;
      }
      // The sheet may have been open a while: if somebody else moved the order meanwhile, do not move it again from what it was.
      const latest = orders?.find((o) => o.id === h.order.id);
      if (h.advancing && (!latest || latest.stage !== h.order.stage || latest.status !== 'active')) {
        return `${h.order.ref} has changed since you started. Close this and look at it again.`;
      }

      let workerId = v.workerId;
      if (v.newWorker) {
        // On the list from now on, even if what follows fails; they do the step they were just given.
        workerId = await saveWorker.mutateAsync({ id: null, name: v.newWorker.name, phone: v.newWorker.phone, stages: [h.stage], notes: '', status: 'active' });
      }
      const workId = await handOver.mutateAsync({
        orderId: h.order.id, stage: h.stage, workerId, rate: v.rate, done: v.done, orderRef: h.order.ref, customer: h.order.customer, orderQty: h.order.qty,
      });

      if (h.advancing) {
        const from = h.order.stage;
        try {
          await setStage.mutateAsync({ id: h.order.id, stage: h.stage, reverted: false });
        } catch (err) {
          await removeWork.mutateAsync(workId).catch(() => undefined);
          return `${h.order.ref} could not be moved on, so the work was not handed over: ${writeProblem(err)}`;
        }
        toast.show({
          message: `${h.order.ref} → ${stageById(h.stage).label}`,
          tone: 'ok',
          action: { label: 'Undo', onPress: () => setStage.mutate({ id: h.order.id, stage: from, reverted: true }) },
        });
      }
      return null;
    } catch (err) {
      return writeProblem(err);
    }
  };

  const removeHandoverWork = async (_h: Handover, work: PieceWork): Promise<string | null> => {
    try {
      await removeWork.mutateAsync(work.id);
      return null;
    } catch (err) {
      return writeProblem(err);
    }
  };

  const changeStatus = (order: Order, status: OrderStatus, message: string) => {
    const from = order.status;
    setStatus.mutate({ id: order.id, status });
    toast.show({
      message,
      tone: status === 'cancelled' ? 'bad' : 'ok',
      action: { label: 'Undo', onPress: () => setStatus.mutate({ id: order.id, status: from }) },
    });
  };

  // Putting a finished order away is a real write with a real inverse, so Undo
  // is honest here. The detail stays open: the order is still on the books.
  const setArchived = (order: Order, archive: boolean) => {
    archiveOrders.mutate({ ids: [order.id], archive });
    toast.show({
      message: archive ? `${order.ref} archived` : `${order.ref} is back in the list`,
      tone: 'ok',
      action: { label: 'Undo', onPress: () => archiveOrders.mutate({ ids: [order.id], archive: !archive }) },
    });
  };

  // No Undo here, unlike the other mutations: `restoreOrders` only rewinds the
  // local cache, and the row is already gone from Postgres. Offering the button
  // would be a lie. The Delete button asks for confirmation first.
  const handleDelete = (order: Order) => {
    haptics.committed();
    deleteOrder.mutate(order.id);
    closeSheet();
    setSelectedId(null);
    toast.show({ message: `${order.ref} deleted`, tone: 'bad' });
  };

  const addOrderNote = (order: Order, body: string) => {
    addNote.mutate({
      id: order.id,
      // The author is stored with the note and shown to everyone, so it has to be the name, not "You".
      note: { id: `n${Date.now()}`, body, at: new Date().toISOString(), who: profile?.name || 'Unknown' },
    });
  };

  // ---- Detail menu -------------------------------------------------------

  // The order opens as a menu over the list, so the list keeps its place behind it.
  if (selected && selected !== lastSelected) setLastSelected(selected);
  const shown = selected ?? lastSelected;
  const pill = shown ? STATUS_PILL[shown.status] : null;
  const closeDetail = () => {
    closeSheet();
    setSelectedId(null);
    detailOffset.current = 0;
    restoreOffset.current = null;
  };
  const backToDetail = () => {
    if (panel === 'edit') closeSheet();
  };
  const entering = panel !== 'detail' ? SlideInRight.duration(240) : wentDeeper ? SlideInLeft.duration(240) : undefined;
  // The buttons float over the content, so each one sits on a solid backing.
  const floating = (label: string, variant: 'secondary' | 'dangerOutline', onPress: () => void) => (
    <View key={label} style={[styles.floatingButton, { backgroundColor: theme.surfaceRaised, boxShadow: theme.shadows.floating }]}>
      <Button label={label} variant={variant} onPress={onPress} fullWidth />
    </View>
  );

  const header =
    !shown || !pill ? null : panel === 'detail' ? (
      <Animated.View key="head-detail" entering={entering} style={styles.sheetHead}>
        <View style={styles.flex1}>
          <Text style={[styles.sheetTitle, { color: theme.textPrimary }]} numberOfLines={1}>
            {shown.customer}
          </Text>
          <Text style={[styles.sheetSubtitle, { color: theme.textSecondary }]} numberOfLines={1}>
            {`${shown.ref} · ${shown.product}`}
          </Text>
        </View>
        <StatusPill status={pill.kind} label={pill.label} />
      </Animated.View>
    ) : (
      <Animated.View key={`head-${panel}`} entering={entering} style={styles.panelHead}>
        <Pressable onPress={backToDetail} accessibilityRole="button" style={styles.backRow} hitSlop={8}>
          <Icon name="chevron-left" size={18} color={theme.textPrimary} />
          <Text style={[styles.backLabel, { color: theme.textPrimary }]}>Order</Text>
        </Pressable>
        <Text style={[styles.sheetTitle, { color: theme.textPrimary }]}>{`Edit ${shown.ref}`}</Text>
      </Animated.View>
    );

  const body = !shown ? null : panel === 'edit' ? (
    <OrderSheet embedded visible mode="edit" draft={draft} onClose={closeSheet} onChange={patchDraft} onSave={handleSave} />
  ) : (
    <View style={[styles.sheetBody, canEdit && styles.clearOfButtons]}>
      <PermissionNotice section="order-management" />
      <OrderDetail
        key={shown.id}
        order={shown}
        canEdit={canEdit}
        onAdvance={() => advanceOrder(shown)}
        onReverse={() => moveOrder(shown, -1)}
        onHold={() => changeStatus(shown, 'on-hold', `${shown.ref} on hold`)}
        onResume={() => changeStatus(shown, 'active', `${shown.ref} resumed`)}
        onEmbellishments={(next: Embellishment[]) => setEmbellishments.mutate({ id: shown.id, embellishments: next })}
        onAddNote={(text) => addOrderNote(shown, text)}
        onHandOverWork={(stage) => handOverWork(shown, stage)}
        onEditWork={(work) => editWork(shown, work)}
      />
    </View>
  );

  const detailMenu = (
    <BottomSheet
      visible={!!selected}
      onClose={closeDetail}
      title={shown ? shown.ref : 'Order'}
      maxHeight={720}
      scrollRef={menuScroll}
      onScrollOffset={(y) => {
        if (panelRef.current === 'detail' && restoreOffset.current === null) detailOffset.current = y;
      }}
      onBackPress={() => {
        if (panel === 'detail') return false;
        backToDetail();
        return true;
      }}
      pinned={header}
      overlay={
        shown && canEdit && panel === 'detail' ? (
          <View style={[styles.sheetActions, { width: Dimensions.get('window').width - 44 }]}>
            {floating('Edit order', 'secondary', () => openEdit(shown))}
            {!isOpen(shown) ? floating(isArchived(shown) ? 'Bring back' : 'Archive', 'secondary', () => setArchived(shown, !isArchived(shown))) : null}
            {floating('Delete', 'dangerOutline', () =>
              askConfirm(
                { title: `Delete ${shown.ref}?`, body: `The order for ${shown.customer} is removed from the web app too. This can't be undone.` },
                () => handleDelete(shown),
              ),
            )}
          </View>
        ) : undefined
      }
    >
      {shown ? (
        <Animated.View key={`body-${panel}`} entering={entering}>
          {body}
        </Animated.View>
      ) : null}
      {/* Opened from the order menu's own content, so it presents above the menu. */}
      <PieceWorkSheet
        handover={handover}
        workers={workersQuery.data ?? []}
        onSubmit={submitHandover}
        onRemove={removeHandoverWork}
        onClose={() => setHandover(null)}
      />
    </BottomSheet>
  );

  // ---- List --------------------------------------------------------------

  // Chip counts include closed orders, so a chip's number always equals what
  // the working list and the two sections under it add up to.
  const filters: { id: OrdersFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: orders.length },
    ...STAGES.map((s) => ({
      id: s.id as OrdersFilter,
      label: s.short,
      count: orders.filter((o) => o.stage === s.id).length,
    })),
  ];

  const PRIORITY_RANK = { urgent: 0, high: 1, normal: 2 } as const;

  // Most urgent first, then furthest along — the order a floor lead reads in.
  const matching = orders
    .filter((o) => filter === 'all' || o.stage === filter)
    .sort(
      (a, b) =>
        PRIORITY_RANK[priorityOf(a)] - PRIORITY_RANK[priorityOf(b)] ||
        STAGE_IDS.indexOf(b.stage) - STAGE_IDS.indexOf(a.stage),
    );

  // Finished and cancelled orders stay on the books but out of the working
  // list — they collapse into their own sections at the bottom, the same way
  // Billing treats cancelled invoices. Ones that have been put away collapse
  // further still, into an Archived section of their own.
  const visible = matching.filter((o) => groupOf(o) === 'open');
  const completed = matching.filter((o) => groupOf(o) === 'completed' && !isArchived(o));
  const cancelled = matching.filter((o) => groupOf(o) === 'cancelled' && !isArchived(o));
  const archived = matching.filter(isArchived);

  return (
    <View style={[styles.flex, { backgroundColor: theme.screen }]}>
      <ScreenHeader
        title="Production"
        showBack={showBack}
      />

      <ScrollView ref={scrollRef} contentContainerStyle={[styles.content, { paddingBottom: 110 + bottomInset }]}>
        <PermissionNotice section="order-management" />
        <PipelineSummary orders={orders} />
        <StageChips filters={filters} active={filter} onChange={setFilter} />
        {visible.length === 0 && completed.length === 0 && cancelled.length === 0 && archived.length === 0 ? (
          <EmptyState icon="inbox" title="Nothing here" message="No orders sitting at this stage right now." />
        ) : (
          visible.map((o, i) => <OrderListRow key={o.id} order={o} index={i} onPress={() => openOrder(o.id)} />)
        )}

        <CollapsedSection label="Completed orders" count={completed.length} tone="muted">
          {completed.map((o, i) => (
            <OrderListRow key={o.id} order={o} index={i} onPress={() => openOrder(o.id)} />
          ))}
        </CollapsedSection>

        <CollapsedSection label="Cancelled orders" count={cancelled.length}>
          {cancelled.map((o, i) => (
            <OrderListRow key={o.id} order={o} index={i} onPress={() => openOrder(o.id)} />
          ))}
        </CollapsedSection>

        <CollapsedSection label="Archived orders" count={archived.length} tone="muted" icon="archive">
          {archived.map((o, i) => (
            <OrderListRow key={o.id} order={o} index={i} onPress={() => openOrder(o.id)} />
          ))}
        </CollapsedSection>
      </ScrollView>

      {canEdit ? (
        <Pressable
          onPress={openNew}
          style={[
            styles.fab,
            {
              bottom: 24 + bottomInset,
              backgroundColor: theme.accent,
              boxShadow: theme.scheme === 'light' ? '0 12px 26px -12px rgba(20,122,87,0.95)' : undefined,
            },
          ]}
        >
          <Icon name="plus" size={18} color={theme.accentText} />
          <Text style={[styles.fabLabel, { color: theme.accentText }]}>New order</Text>
        </Pressable>
      ) : null}

      {detailMenu}
      {/* The form on its own sheet is for a new order; editing happens inside the order menu. */}
      <OrderSheet visible={sheetMode === 'new'} mode={sheetMode} draft={draft} onClose={closeSheet} onChange={patchDraft} onSave={handleSave} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flex1: { flex: 1 },
  content: { padding: 20, paddingTop: 12, paddingBottom: 110, gap: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sheetTitle: { fontFamily: fontFamily.semibold, fontSize: 18 },
  sheetSubtitle: { fontSize: 12.5, marginTop: 2 },
  sheetBody: { gap: 12 },
  // The two buttons float over the foot of the menu, so the last card keeps clear of them.
  clearOfButtons: { paddingBottom: 48 },
  floatingButton: { flex: 1, borderRadius: radii.md },
  panelHead: { gap: 8 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  backLabel: { fontFamily: fontFamily.medium, fontSize: 13 },
  sheetActions: { flexDirection: 'row', gap: 10 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    height: 52,
    paddingLeft: 17,
    paddingRight: 20,
    borderRadius: 17,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  fabLabel: { fontFamily: fontFamily.semibold, fontSize: 14.5 },
});
