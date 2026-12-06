import type { SectionId } from '@/auth/permissions';
import type { NotificationRecord, NotifType } from '@/data/notifications/types';

const SECTION_LABEL: Record<SectionId, string> = {
  dashboard: 'Dashboard',
  tasks: 'Tasks',
  inventory: 'Inventory',
  library: 'Product library',
  finance: 'Finance',
  sales: 'Sales',
  'order-management': 'Orders',
  customers: 'Customers',
  billing: 'Billing',
  purchases: 'Purchases',
  production: 'Production',
  accounting: 'Accounting',
  'budget-requirements': 'Budget & Requirements',
  'employees-hr': 'Employees & HR',
  attendance: 'Attendance',
  marketing: 'Marketing',
  messenger: 'Chat',
  'admin-panel': 'Admin Panel',
  changelog: 'Changelog',
  'bug-report': 'Bug Report',
  usage: 'Usage & Activity',
};

export type StatusFilter = 'all' | 'unread' | 'read';
export type TypeFilter = 'all' | NotifType;
export type WhenFilter = 'any' | 'today' | 'week' | 'month';

/** Every way the notifications list can be narrowed. They combine: a row must pass all of them. */
export interface NotifFilters {
  status: StatusFilter;
  type: TypeFilter;
  /** A `SectionId`, or 'all'. The section is the category a notification belongs to (Orders, Finance, Attendance…). */
  category: string;
  when: WhenFilter;
  /** Who did it (`actorName`), or 'all'. */
  from: string;
  query: string;
}

export const NO_FILTERS: NotifFilters = { status: 'all', type: 'all', category: 'all', when: 'any', from: 'all', query: '' };

export const STATUS_OPTIONS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'read', label: 'Read' },
];

export const TYPE_OPTIONS: { id: TypeFilter; label: string }[] = [
  { id: 'all', label: 'Any' },
  { id: 'action', label: 'Needs you' },
  { id: 'mention', label: 'Mentions' },
  { id: 'info', label: 'Updates' },
];

export const WHEN_OPTIONS: { id: WhenFilter; label: string }[] = [
  { id: 'any', label: 'Any time' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'Last 7 days' },
  { id: 'month', label: 'Last 30 days' },
];

export function categoryLabel(section: string): string {
  return (SECTION_LABEL as Record<string, string>)[section] ?? section;
}

/** How many filters are on (the search text counts as one). */
export function activeFilterCount(f: NotifFilters): number {
  return (
    (f.status !== 'all' ? 1 : 0) +
    (f.type !== 'all' ? 1 : 0) +
    (f.category !== 'all' ? 1 : 0) +
    (f.when !== 'any' ? 1 : 0) +
    (f.from !== 'all' ? 1 : 0) +
    (f.query.trim() ? 1 : 0)
  );
}

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function applyFilters(records: NotificationRecord[], f: NotifFilters): NotificationRecord[] {
  const day = 86_400_000;
  const since =
    f.when === 'today' ? startOfToday() : f.when === 'week' ? startOfToday() - 6 * day : f.when === 'month' ? startOfToday() - 29 * day : 0;
  const q = f.query.trim().toLowerCase();
  return records.filter((r) => {
    if (f.status === 'unread' && r.read) return false;
    if (f.status === 'read' && !r.read) return false;
    if (f.type !== 'all' && r.type !== f.type) return false;
    if (f.category !== 'all' && r.section !== f.category) return false;
    if (f.from !== 'all' && r.actorName !== f.from) return false;
    if (since && new Date(r.createdAtISO).getTime() < since) return false;
    if (q) {
      const hay = `${r.title} ${r.body} ${r.targetRef ?? ''} ${r.actorName} ${categoryLabel(r.section)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
