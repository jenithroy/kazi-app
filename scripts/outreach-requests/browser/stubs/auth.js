// Who is signed in. Profiles: admin (Billing edit + Outreach edit), billing (Billing edit only: may decide, may not email), viewer (Billing view only),
// noOutreach (Billing edit, no Outreach tab at all).
const base = { personId: "me", id: "me", name: "Sam Rai", email: "sam@kazimfg.com.np", tier: 2, aliases: {}, marketingTabs: {} };
const profiles = {
  admin: () => ({ ...base, tier: 4, permissions: { billing: { canView: true, canEdit: true }, customers: { canView: true, canEdit: true }, marketing: { canView: true, canEdit: true } }, marketingTabs: { outreach: { canView: true, canEdit: true } } }),
  billing: () => ({ ...base, permissions: { billing: { canView: true, canEdit: true }, customers: { canView: true, canEdit: false }, marketing: { canView: true, canEdit: true } }, marketingTabs: { outreach: { canView: true, canEdit: false } } }),
  viewer: () => ({ ...base, permissions: { billing: { canView: true, canEdit: false }, customers: { canView: true, canEdit: false } }, marketingTabs: {} }),
  noOutreach: () => ({ ...base, permissions: { billing: { canView: true, canEdit: true }, customers: { canView: true, canEdit: false } }, marketingTabs: {} }),
};
const cache = {};
export function useAuth() {
  const who = window.__who || "admin";
  cache[who] ??= { profile: profiles[who](), user: {}, authenticated: true, loading: false };
  return cache[who];
}
export default {};
