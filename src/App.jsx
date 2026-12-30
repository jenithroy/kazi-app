import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Login from "./pages/Login";
// Every other page is fetched when it is first needed (and ahead of time, quietly): see lib/lazyPages.js.
import {
  Dashboard, Attendance, Production, Inventory, Digitizer, Finance, FiscalYearTransactions, Purchases, Tasks, Budget, Billing,
  Employees, AdminPanel, Usage, ConversationRecord, Roles, Leaderboard, Customers, Messenger, Sales, Marketing, MetaAds, RedditLeads, ColdCalls, Outreach, Leads, BugReport, Changelog,
} from "./lib/lazyPages";
import ProtectedRoute from "./components/ProtectedRoute";
import RequireSection from "./components/RequireSection";
import SysPage from "./components/system/SysPage";
import LandingRedirect from "./components/LandingRedirect";
import { isRecoveryPending } from "./lib/recoveryLink";

/**
 * Every route names the section it belongs to.
 *
 * Signing in used to be the only check, so the address bar was an open door —
 * any account could load /finance, /employees or /admin. The section here is
 * matched against the same position matrix the database enforces, so the page
 * a person can reach and the data they can read now agree.
 *
 * Bug Report, Changelog and Roles are deliberately ungated: everyone may file
 * a bug, read release notes, and read what their own job asks them to log.
 */
function App() {
  const location = useLocation();

  // A reset link lands wherever the Supabase project's redirect list sends it,
  // which is not always /login — an address that is not on that list falls back
  // to the project's Site URL, i.e. the app's front door. Wherever they come
  // ashore, the one thing left to do is choose a new password, so send them to
  // the screen that asks for it rather than into a dashboard they cannot yet
  // sign back into.
  //
  // Carry the hash and query through the redirect: supabase-js reads the
  // `#access_token=…&type=recovery` fragment off window.location on its own
  // async schedule, and a bare <Navigate to="/login"> would strip it before
  // then, leaving the new-password form with no session to write against.
  if (isRecoveryPending() && location.pathname !== "/login") {
    return (
      <Navigate
        to={{ pathname: "/login", search: location.search, hash: location.hash }}
        replace
      />
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard"   element={<RequireSection section="dashboard"><Dashboard /></RequireSection>} />
        <Route path="/tasks"       element={<RequireSection section="tasks"><Tasks /></RequireSection>} />
        <Route path="/attendance"  element={<RequireSection section="attendance"><Attendance /></RequireSection>} />
        <Route path="/production"  element={<RequireSection section="production"><Production /></RequireSection>} />
        {/* Inventory and Product Library are one merged screen, so either opens it. */}
        <Route path="/inventory"   element={<RequireSection anyOf={["inventory", "library"]}><Inventory /></RequireSection>} />
        {/* Materials & fabric is a tab of Inventory now; the old address still lands there. */}
        <Route path="/materials"   element={<Navigate to="/inventory" replace />} />
        {/* The Digitizer keeps nothing in the database, so anyone signed in may open it. */}
        <Route path="/digitizer"   element={<Digitizer />} />
        <Route path="/leads"       element={<RequireSection section="leads"><Leads /></RequireSection>} />
        <Route path="/sales"       element={<RequireSection section="sales"><Sales /></RequireSection>} />
        <Route path="/finance"     element={<RequireSection section="finance"><Finance /></RequireSection>} />
        <Route path="/finance/:fy" element={<RequireSection section="finance"><FiscalYearTransactions /></RequireSection>} />
        <Route path="/purchases"   element={<RequireSection section="purchases"><Purchases /></RequireSection>} />
        <Route path="/billing"     element={<RequireSection section="billing"><Billing /></RequireSection>} />
        {/* /content renders Budget — named for the page it shows, not its path. */}
        <Route path="/content"     element={<RequireSection section="budget"><Budget /></RequireSection>} />
        <Route path="/employees"   element={<RequireSection section="employees"><Employees /></RequireSection>} />
        <Route path="/customers"   element={<RequireSection section="customers"><Customers /></RequireSection>} />
        <Route path="/marketing"   element={<RequireSection section="marketing"><Marketing /></RequireSection>} />
        <Route path="/marketing/meta-ads" element={<RequireSection section="marketing"><MetaAds /></RequireSection>} />
        {/* Reddit Leads is its own tab on top of Marketing (migration 0095); the page sends anyone without it back to /marketing. */}
        <Route path="/marketing/reddit-leads" element={<RequireSection section="marketing"><RedditLeads /></RequireSection>} />
        {/* Cold calls has a switch of its own (migration 0096): the person who phones needs none of Marketing or Outreach. */}
        <Route path="/marketing/cold-calls" element={<RequireSection section="cold_calls"><ColdCalls /></RequireSection>} />
        {/* Outreach is its own tab on top of Marketing (migration 0084); the page sends anyone without it back to /marketing. Its sub-pages are the page's own routes. */}
        <Route path="/marketing/outreach/*" element={<RequireSection section="marketing"><Outreach /></RequireSection>} />
        {/* The Contact Finder was removed; its old addresses go to Outreach. Its server routes and what it saved are still there. */}
        <Route path="/marketing/contact-finder" element={<Navigate to="/marketing/outreach" replace />} />
        <Route path="/marketing/email-finder" element={<Navigate to="/marketing/outreach" replace />} />
        <Route path="/messenger"   element={<RequireSection section="messenger"><Messenger /></RequireSection>} />
        <Route path="/admin"       element={<RequireSection section="admin"><SysPage><AdminPanel /></SysPage></RequireSection>} />
        <Route path="/usage"       element={<RequireSection section="usage_analytics"><SysPage><Usage /></SysPage></RequireSection>} />
        {/* Every work chat and call kept as text (migrations 0068/0069). Read only; the top tier has it until the Admin Panel gives it to another position. */}
        <Route path="/conversations" element={<RequireSection section="comms_record"><SysPage><ConversationRecord /></SysPage></RequireSection>} />

        {/* Open to everyone who is signed in. Roles is where a person reads
            what their own position is expected to log — gating it behind a
            section would hide the instructions from exactly the people who
            need them. It shows only the duties their permissions already
            allow, so it discloses nothing the sidebar doesn't. */}
        <Route path="/roles"       element={<Roles />} />
        {/* The Leaderboard has its own permission (migration 0095): the database ranks the hours and returns only what the board shows. */}
        <Route path="/leaderboard" element={<RequireSection section="leaderboard"><Leaderboard /></RequireSection>} />
        <Route path="/bug-report"  element={<SysPage><BugReport /></SysPage>} />
        <Route path="/changelog"   element={<SysPage><Changelog /></SysPage>} />

        <Route path="/directors"   element={<Navigate to="/roles" replace />} />
        <Route path="/orders"      element={<Navigate to="/production" replace />} />
        <Route path="/library"     element={<Navigate to="/inventory" replace />} />
        <Route path="/accounting"  element={<Navigate to="/finance" replace />} />

        {/* An unknown path goes to a page this person can actually open, rather
            than always /dashboard — which not every position can see. */}
        <Route path="*" element={<LandingRedirect />} />
      </Route>

      {/* Unknown path while signed out: the guard sends it to /login and
          remembers where they were headed. */}
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default App;
