import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { useToast } from '@/components/toast/toast-provider';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { planActions, type RequestAction } from '@/data/requests/actions';
import { initialAddress } from '@/data/requests/address';
import { plainError } from '@/data/requests/errors';
import { useRequest, useRequestAction, useRequestPersonName } from '@/data/requests/hooks';
import { acceptConfirmBody, kindBadge, whoWeEmail } from '@/data/requests/labels';
import type { AddressPayload, OutreachRequest, RequestActionCall } from '@/data/requests/types';
import * as haptics from '@/lib/haptics';

import { AddressForm } from './address-form';
import { PostedForm } from './posted-form';
import { RequestDetail } from './request-detail';
import { CloseButton, NoticeBanner, SwitchRow, type Notice } from './request-parts';
import { closeRequest, useOpenRequestId } from './request-sheet-store';
import { RequestSkeleton } from './request-skeleton';

/** What is on show: the request itself, or one of the two forms that slide over it. */
type Panel = 'detail' | 'address' | 'posted';

/** The three questions that ask before they act. */
type ConfirmKind = 'accept' | 'decline' | 'dismiss';

/** A tap on a notification before anyone is signed in waits this long for the person to sign in, then is forgotten. */
const PENDING_MS = 15 * 60_000;

/** How long a "done" message stays up. A failure stays until the next try. */
const NOTICE_MS = 6000;

/**
 * The request sheet: the popup a quote or sample request notification opens. Mounted once at the root (like the person sheet) and
 * opened from anywhere by `openRequest(id)`: a row in the Notifications list, or a tap on the push notification itself.
 *
 * It shows the request (who, what they said and want, where to post, how far along it is) and, for someone who may edit Billing,
 * the buttons for what can be done next. The rules for which buttons come from `planActions` alone; every action shows a spinner
 * on its button, locks the others, and answers in a message pinned above the content (a toast hides behind a sheet) and in a toast.
 * The request on screen is replaced by the row the database answers with.
 */
export function RequestSheet() {
  const { show: showToast } = useToast();
  const { session, profile, can } = useAuth();
  const openId = useOpenRequestId();

  // Signed out, or an account that has been switched off: nothing to show (a tap that came before sign-in waits for it).
  const signedIn = !!session && profile?.status !== 'Inactive';
  const id = signedIn ? openId : null;

  useEffect(() => {
    if (!openId || signedIn) return;
    const timer = setTimeout(closeRequest, PENDING_MS);
    return () => clearTimeout(timer);
  }, [openId, signedIn]);

  const query = useRequest(id);
  const request = query.data ?? null;
  const nameOf = useRequestPersonName(id !== null);
  const { mutateAsync } = useRequestAction();
  // The same Billing edit grant the database checks inside every request function (src/auth/permissions.ts, sectionCanEdit).
  const canEdit = can('billing');
  const plan = request ? planActions(request.kind, request.status, canEdit) : null;

  const [panel, setPanel] = useState<Panel>('detail');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<RequestAction | null>(null);
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [tellThem, setTellThem] = useState(false);
  const working = useRef(false);
  const scrollRef = useRef<ScrollView | null>(null);

  // A different request (or none): start from its details with nothing said about the last one.
  const [shownId, setShownId] = useState(id);
  if (id !== shownId) {
    setShownId(id);
    setPanel('detail');
    setNotice(null);
    setConfirm(null);
    setConfirmOpen(false);
  }

  // A good message fades; a failure stays until the next try.
  useEffect(() => {
    if (!notice || notice.tone !== 'ok') return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // A form only shows while the request is still in the state that asks for it (a colleague may have moved it on).
  const formStillAllowed =
    !!plan && ((panel === 'address' && plan.actions.includes('enter_address')) || (panel === 'posted' && plan.actions.includes('mark_posted')));
  const shownPanel: Panel = formStillAllowed ? panel : 'detail';

  /** Says how something went: pinned above the content, and as a toast for when the sheet is closed. */
  const say = (next: Notice) => {
    setNotice(next);
    showToast({ message: next.text, tone: next.tone === 'ok' ? 'ok' : 'bad', durationMs: next.tone === 'ok' ? 4000 : 6000 });
  };

  const openPanel = (next: Panel) => {
    setPanel(next);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  /** Runs one action: one at a time (a second tap while it runs does nothing), then says how it went. */
  const run = async (which: RequestAction, call: RequestActionCall, done: string | ((row: OutreachRequest) => string), after?: () => void) => {
    if (working.current) return;
    working.current = true;
    setBusy(which);
    setNotice(null);
    try {
      const row = await mutateAsync(call);
      haptics.committed();
      say({ tone: 'ok', text: typeof done === 'function' ? done(row) : done });
      after?.();
    } catch (err) {
      haptics.refused();
      say({ tone: 'bad', text: plainError(err) });
    } finally {
      working.current = false;
      setBusy(null);
    }
  };

  const who = request ? whoWeEmail(request) : 'them';

  const onAction = (action: RequestAction) => {
    if (!request || working.current) return;
    switch (action) {
      case 'assign':
        void run('assign', { type: 'assign', id: request.id }, 'You have taken this quote. Make and email it from the web dashboard.');
        return;
      case 'accept':
        setConfirm('accept');
        setConfirmOpen(true);
        return;
      case 'decline':
        setTellThem(false);
        setConfirm('decline');
        setConfirmOpen(true);
        return;
      case 'dismiss':
        setConfirm('dismiss');
        setConfirmOpen(true);
        return;
      case 'enter_address':
        openPanel('address');
        return;
      case 'mark_posted':
        openPanel('posted');
        return;
    }
  };

  const onConfirm = () => {
    setConfirmOpen(false);
    if (!request || !confirm) return;
    if (confirm === 'accept') {
      // Accepting is what emails them the address request (the text the person has just read); the database ignores the flag here and queues
      // that email itself, unless their first reply already gave an address, in which case it answers "address received" and sends nothing.
      void run('accept', { type: 'decide', id: request.id, accept: true, tellThem: true }, (row) =>
        row.status === 'address_received'
          ? 'Accepted. Their address was already in their reply, so it is ready to post.'
          : `Accepted. ${who} will be asked where to post it.`,
      );
    } else if (confirm === 'decline') {
      void run('decline', { type: 'decide', id: request.id, accept: false, tellThem }, tellThem ? 'Declined, and they have been told.' : 'Declined.');
    } else {
      void run('dismiss', { type: 'dismiss', id: request.id }, 'Dismissed.');
    }
  };

  const saveAddress = (address: AddressPayload) => {
    if (!request) return;
    void run('enter_address', { type: 'set_address', id: request.id, address }, 'Address saved. The sample is ready to post.', () => openPanel('detail'));
  };

  const markPosted = (value: { tracking: string; tellThem: boolean }) => {
    if (!request) return;
    void run(
      'mark_posted',
      { type: 'mark_posted', id: request.id, tracking: value.tracking, tellThem: value.tellThem },
      value.tellThem ? `Marked as posted, and ${who} has been told.` : 'Marked as posted.',
      () => openPanel('detail'),
    );
  };

  const goBack = () => openPanel('detail');

  // ---- what to show
  let content: ReactNode;
  if (request && plan) {
    if (shownPanel === 'address') {
      content = (
        <AddressForm
          key={`address-${request.id}`}
          initial={initialAddress(request.delivery, { name: request.contactName, phone: request.contactPhone })}
          submitLabel={request.status === 'needs_attention' ? 'Use this address' : 'Save address'}
          busy={busy === 'enter_address'}
          reply={request.replyExcerpt}
          onSubmit={saveAddress}
          onBack={goBack}
          onClose={closeRequest}
        />
      );
    } else if (shownPanel === 'posted') {
      content = (
        <PostedForm key={`posted-${request.id}`} who={who} busy={busy === 'mark_posted'} onSubmit={markPosted} onBack={goBack} onClose={closeRequest} />
      );
    } else {
      content = (
        <RequestDetail request={request} plan={plan} busy={busy} nameOf={nameOf} onAction={onAction} onNotice={say} onClose={closeRequest} />
      );
    }
  } else {
    // Loading, failed, or not there: each with the close button, since there is no request header to carry it.
    content = (
      <View style={styles.fallback}>
        <View style={styles.closeRow}>
          <CloseButton onPress={closeRequest} />
        </View>
        {query.data === undefined && query.isError ? (
          <ErrorState
            error={query.error}
            title="Couldn't load this request"
            onRetry={() => void query.refetch()}
            retrying={query.isRefetching}
          />
        ) : query.data === null ? (
          <EmptyState icon="eye-off" title="Not available" message="This request isn't available to you or was removed." />
        ) : (
          <RequestSkeleton />
        )}
      </View>
    );
  }

  const confirmText =
    confirm === 'accept'
      ? {
          title: 'Accept this sample request?',
          // Normally they are emailed to ask where to post it; if their reply already gave an address (even one the reader could not split into
          // fields: `delivery` keeps what they wrote) there is nothing to ask.
          body: acceptConfirmBody(request ?? { contactName: '', company: '', delivery: null }),
          label: 'Confirm',
          tone: 'primary' as const,
        }
      : confirm === 'decline'
        ? { title: 'Decline this sample request?', body: `${who} will not be sent a sample.`, label: 'Decline', tone: 'danger' as const }
        : { title: 'Dismiss this request?', body: 'It is closed and nobody is emailed. Use this for a request that is not real.', label: 'Dismiss', tone: 'danger' as const };

  const title = request ? `${kindBadge(request.kind).label}: ${request.company || request.contactName || 'unknown sender'}` : 'Request';

  return (
    <>
      <BottomSheet
        visible={id !== null}
        onClose={closeRequest}
        title={title}
        maxHeight={720}
        scrollRef={scrollRef}
        pinned={notice ? <NoticeBanner notice={notice} /> : undefined}
        onBackPress={() => {
          if (shownPanel === 'detail') return false;
          openPanel('detail');
          return true;
        }}
      >
        {content}
      </BottomSheet>

      {confirm ? (
        <ConfirmSheet
          visible={confirmOpen}
          title={confirmText.title}
          body={confirmText.body}
          confirmLabel={confirmText.label}
          tone={confirmText.tone}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={onConfirm}
        >
          {confirm === 'decline' ? (
            <View style={styles.tell}>
              <SwitchRow
                label="Also tell them"
                hint="Emails a short, polite note to say no."
                value={tellThem}
                onToggle={() => setTellThem((v) => !v)}
              />
            </View>
          ) : null}
        </ConfirmSheet>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  tell: { marginTop: 6, alignSelf: 'stretch' },
  fallback: { gap: 14 },
  closeRow: { alignItems: 'flex-end' },
});
