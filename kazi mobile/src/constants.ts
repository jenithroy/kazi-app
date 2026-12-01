import type { ComponentProps } from 'react';
import type { Feather } from '@expo/vector-icons';

import type { SectionId } from '@/auth/permissions';

type FeatherIconName = ComponentProps<typeof Feather>['name'];

/**
 * The areas More is divided into — the same six groups as the web ERP's menu
 * (`NAV_GROUPS` in its `constants/nav.js`), so a page is found in the same
 * place on a phone as on a desktop. Order is the order they appear in.
 */
export type MoreGroupId = 'workspace' | 'operations' | 'finance' | 'people' | 'marketing' | 'system';

export const MORE_GROUPS: { id: MoreGroupId; label: string }[] = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'operations', label: 'Operations' },
  { id: 'finance', label: 'Finance' },
  { id: 'people', label: 'People' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'system', label: 'System' },
];

export interface ModuleEntry {
  id: string;
  label: string;
  route: string;
  icon: FeatherIconName;
  /** One-line description shown under the name on the More hub. */
  blurb: string;
  /** Which area of More this sits under. */
  group: MoreGroupId;
  /**
   * Who sees it. Left out, it follows `canView(id)`. `'everyone'` is a page that shows nobody's data and is open to anyone
   * signed in; a list is "any of these sections" (the website's `anyOf(...)`).
   */
  access?: 'everyone' | 'leads' | SectionId[];
}

/** The website shows the Embroidery Digitizer to whoever can open Production, Inventory or the library. */
export const DIGITIZER_ACCESS: SectionId[] = ['order-management', 'production', 'inventory', 'library'];

/** Does this person see this entry? */
export function canAccess(
  entry: ModuleEntry,
  canView: (section: SectionId) => boolean,
  canLeads: () => boolean = () => false,
): boolean {
  if (entry.access === 'everyone') return true;
  if (entry.access === 'leads') return canLeads();
  if (entry.access) return entry.access.some(canView);
  return canView(entry.id as SectionId);
}

// Every module that is not a permanent tab for everyone. Leads chat is here:
// it is an inbox rather than a tab, so it sits in More.
//
// Purchases and Accounting are absent for the same reason Chat is: both live
// *inside* Finance. Purchases is one of its tabs (`finance_tabs.purchases` in
// Postgres, rendered by the shared `PurchasesPane`), and Accounting is the same
// hub in `variant="accounting"` — Finance minus five tabs. Their `/purchases`
// and `/accounting` routes stay alive so notification deep links still resolve;
// they just don't earn a row of their own. Billing does: it is document
// work (invoices, challans, quotations, payments), a separate `sections` row in
// Postgres, and nobody's Finance tab.
//
// Tasks is listed here although the dashboard also offers it as a quick link:
// most bottom bars don't carry it, and More is the index of everything a person
// can open, so it has to be findable here too.
//
// Six of these modules are also somebody's bottom-bar tab, and their `route`
// points at the `/module/...` copy rather than the tab path on purpose: opening
// a module from More or a quick link is a push with a back chevron for
// everyone, instead of silently jumping to the tab for whoever happens to live
// in it. The tab paths (`/production`, `/inventory`, …) stay exactly as they
// were, so the bar and every stored deep link are untouched.
export const MORE_MODULES: ModuleEntry[] = [
  { id: 'tasks', label: 'Tasks', route: '/module/tasks', icon: 'check-square', blurb: 'Team task board', group: 'workspace' },
  { id: 'attendance', label: 'Attendance', route: '/attendance', icon: 'clock', blurb: 'Clock-in and daily shift records', group: 'workspace' },
  // A preview of the board that is coming: it shows nobody's data, so like the website's page it is open to everyone.
  { id: 'leaderboard', label: 'Leaderboard', route: '/leaderboard', icon: 'award', blurb: 'Hours worked this month', group: 'workspace', access: 'everyone' },
  { id: 'order-management', label: 'Production', route: '/module/production', icon: 'tool', blurb: 'Pipeline from order to dispatch', group: 'operations' },
  { id: 'inventory', label: 'Inventory & library', route: '/module/inventory', icon: 'package', blurb: 'Stock, fabrics and tech packs', group: 'operations' },
  // Runs entirely on the phone and keeps nothing in the database, so it follows the pages it serves.
  { id: 'digitizer', label: 'Embroidery digitizer', route: '/digitizer', icon: 'pen-tool', blurb: 'A logo or text into a stitch file', group: 'operations', access: DIGITIZER_ACCESS },
  { id: 'sales', label: 'Sales', route: '/sales', icon: 'trending-up', blurb: 'Pipeline overview', group: 'finance' },
  { id: 'finance', label: 'Finance', route: '/module/finance', icon: 'dollar-sign', blurb: 'Expenses, purchases, ledger, P&L', group: 'finance' },
  { id: 'billing', label: 'Billing', route: '/module/billing', icon: 'file-text', blurb: 'Invoices, challans, payments', group: 'finance' },
  { id: 'budget-requirements', label: 'Budget & requirements', route: '/budget-requirements', icon: 'briefcase', blurb: 'Requests for director sign-off', group: 'finance' },
  { id: 'employees-hr', label: 'Employees & HR', route: '/employees-hr', icon: 'clipboard', blurb: 'Staff registry, pay and roles', group: 'people' },
  { id: 'customers', label: 'Customers', route: '/customers', icon: 'users', blurb: 'Accounts and contacts', group: 'people' },
  { id: 'marketing', label: 'Marketing', route: '/module/marketing', icon: 'send', blurb: 'Campaigns and leads', group: 'marketing' },
  // The customer conversations from Instagram and Reddit, with the auto replies. The Leads permission is checked on the page itself.
  { id: 'leads-chat', label: 'Leads chat', route: '/leads-chat', icon: 'message-circle', blurb: 'Enquiries and auto replies', group: 'marketing', access: 'leads' },
  // The website's Marketing > Reddit Leads: no section of its own, so it follows Marketing.
  { id: 'reddit-leads', label: 'Reddit leads', route: '/reddit-leads', icon: 'search', blurb: 'People asking for a manufacturer', group: 'marketing', access: ['marketing'] },
  { id: 'admin-panel', label: 'Admin panel', route: '/admin-panel', icon: 'shield', blurb: 'Access and roles', group: 'system' },
  { id: 'usage', label: 'Usage & activity', route: '/usage', icon: 'activity', blurb: 'Who is using the ERP', group: 'system' },
  // Not a `sections` row in Postgres, so there is nothing for `canView` to ask. The website's page is ungated too: a page telling
  // people what to log is no use if only directors can open it.
  { id: 'roles', label: 'Roles & Duties', route: '/roles', icon: 'award', blurb: 'Who does what, and what it logs', group: 'system', access: 'everyone' },
  { id: 'changelog', label: 'Changelog', route: '/changelog', icon: 'list', blurb: "What's new", group: 'system' },
  { id: 'bug-report', label: 'Bug report', route: '/bug-report', icon: 'alert-triangle', blurb: 'Log an issue you hit', group: 'system' },
];

export const MODULES_BY_ID: Record<string, ModuleEntry> = Object.fromEntries(
  MORE_MODULES.map((m) => [m.id, m]),
);
