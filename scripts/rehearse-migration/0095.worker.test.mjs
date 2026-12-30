// Who may press "Check now" on Reddit Leads (the Worker's side of migration 0095). Supabase is faked; nothing leaves this computer.
//   node 0095.worker.test.mjs      (or: npm run test:0095:worker)
import { handleRedditSync } from "../../worker/lib/redditLeads.js";

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${detail}` : ""); }
};

// Answers the two permission questions, and counts anything else the Worker asks for: that only happens once a check has started.
async function press({ marketing, tab }) {
  let started = 0;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/rest/v1/my_permissions?")) return Response.json([marketing]);
    if (u.includes("/rest/v1/my_marketing_tabs?") && u.includes("tab_id=eq.reddit_leads")) return Response.json(tab ? [tab] : []);
    started++;
    return Response.json([]);
  };
  const request = new Request("https://app.test/api/reddit-leads/sync", { method: "POST", headers: { Authorization: "Bearer someone" } });
  const env = { SUPABASE_URL: "https://db.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service" };
  try {
    const res = await handleRedditSync(request, env);
    return { status: res.status, started };
  } catch {
    return { status: 0, started };
  }
}

const EDIT = { can_view: true, can_edit: true }, VIEW = { can_view: true, can_edit: false }, NONE = { can_view: false, can_edit: false };

const refused = [
  ["Marketing edit, Reddit off", { marketing: EDIT, tab: NONE }],
  ["Marketing edit, Reddit view only", { marketing: EDIT, tab: VIEW }],
  ["Marketing edit, no row for Reddit at all", { marketing: EDIT, tab: null }],
  ["Reddit edit, Marketing view only", { marketing: VIEW, tab: EDIT }],
];
for (const [what, who] of refused) {
  const r = await press(who);
  ok(`${what}: refused, nothing started`, r.status === 403 && r.started === 0, JSON.stringify(r));
}
const allowed = await press({ marketing: EDIT, tab: EDIT });
ok("edit on both: the check starts", allowed.status !== 403 && allowed.started > 0, JSON.stringify(allowed));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
