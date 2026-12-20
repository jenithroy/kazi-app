import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from '@/auth/auth-context';

import { isKindShown, useKindsOff } from './preferences';
import { markOneRead, markRead, readNotifications, subscribeNotifications } from './supabase';
import { currentCurrency } from '@/lib/currency-store';
import { useMoneySignature } from '@/lib/money';

import type { NotificationRecord } from './types';

/** The stored text for the currency this phone shows; the NPR text when a row has no other version. */
function inCurrency(r: NotificationRecord, currency: 'NPR' | 'GBP'): NotificationRecord {
  const v = r.variants?.[currency];
  return v ? { ...r, title: v.title, body: v.body } : r;
}

interface NotificationsValue {
  records: NotificationRecord[];
  loading: boolean;
  error: boolean;
  unreadCount: number;
  markAllRead: () => void;
  markReadById: (id: string) => void;
  /**
   * Reads the list again, once, without touching the live listener: for when something changed that the feed may be slow to say (an action on
   * a request), and in the mock, where there is no feed.
   */
  refresh: () => void;
}

const NotificationsContext = createContext<NotificationsValue | null>(null);

/** The last thing the listener said, plus the account it said it about. */
interface Snapshot {
  email: string;
  records: NotificationRecord[];
  loading: boolean;
  error: boolean;
}

const EMPTY: Snapshot = { email: '', records: [], loading: false, error: false };

/**
 * Holds the single `mobile_notifications` snapshot for the signed-in user, so
 * the bell badge and the Notifications screen share one listener. Mounted once,
 * inside `AuthProvider`.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const email = profile?.email ?? '';

  // The snapshot carries the email it belongs to, so a sign-in or sign-out is
  // handled by ignoring the stale snapshot during render rather than by
  // clearing state from the effect.
  const [snapshot, setSnapshot] = useState<Snapshot>(EMPTY);
  const fresh = snapshot.email === email;

  // What the person switched off in Settings is hidden here, so the list and the bell's count agree.
  const kindsOff = useKindsOff();
  const all = fresh ? snapshot.records : EMPTY.records;
  const records = useMemo(() => all.filter((r) => isKindShown(r, kindsOff)), [all, kindsOff]);
  const loading = fresh ? snapshot.loading : Boolean(email);
  const error = fresh ? snapshot.error : false;

  useEffect(() => {
    if (!email) return;
    const unsub = subscribeNotifications(
      email,
      (recs) => setSnapshot({ email, records: recs, loading: false, error: false }),
      () => setSnapshot({ email, records: [], loading: false, error: true }),
    );
    return unsub;
  }, [email]);

  const unreadCount = useMemo(() => records.reduce((n, r) => (r.read ? n : n + 1), 0), [records]);

  const markAllRead = useCallback(() => {
    setSnapshot((prev) => {
      const ids = prev.records.filter((r) => !r.read).map((r) => r.id);
      if (!ids.length) return prev;
      void markRead(ids);
      return { ...prev, records: prev.records.map((r) => (r.read ? r : { ...r, read: true })) };
    });
  }, []);

  const refresh = useCallback(() => {
    if (!email) return;
    readNotifications(email)
      .then((recs) => setSnapshot({ email, records: recs, loading: false, error: false }))
      // The live feed carries on; a refresh that fails changes nothing.
      .catch(() => {});
  }, [email]);

  const markReadById = useCallback((id: string) => {
    setSnapshot((prev) => ({ ...prev, records: prev.records.map((r) => (r.id === id ? { ...r, read: true } : r)) }));
    void markOneRead(id);
  }, []);

  // Each row shows the text for the currency picked in Settings. Re-read when the currency changes.
  // The signature hook re-renders this provider when the currency changes; `currency` then follows it.
  useMoneySignature();
  const currency = currentCurrency();
  const shown = useMemo(() => records.map((r) => inCurrency(r, currency)), [records, currency]);

  const value = useMemo<NotificationsValue>(
    () => ({ records: shown, loading, error, unreadCount, markAllRead, markReadById, refresh }),
    [shown, loading, error, unreadCount, markAllRead, markReadById, refresh],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error('useNotifications must be used within a NotificationsProvider');
  return ctx;
}

export function useUnreadCount(): number {
  return useNotifications().unreadCount;
}
