/**
 * The frame every Marketing › Outreach screen sits in: the page title, the sub-navigation (Overview, Prospects, Follow ups, Letters, Mail, Do not contact), a short message when the person may look but not
 * change, and the small toasts the screens use to say what they did. It also gives the screens one `useOutreach()` instead of each one
 * working out permissions and time for itself.
 *
 * Permission (migration 0084): the Marketing section AND the Outreach tab. `canEdit` is what outreach_can_edit() will say in the database;
 * `isAdmin` is what outreach_is_admin() will (Edit, and a director or system admin): removing someone from the do-not-contact list and
 * changing a mailbox somebody else connected. The database decides; these only decide what the page offers.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { marketingTabAllowed, marketingTabCanEdit } from "../../utils/permissions";
import { supabase } from "../../supabase";
import { BentoPage } from "../bento/Bento";
import { cn } from "../ui";
import { Notice } from "./ui";
import "./outreach.css";

export const OUTREACH_BASE = "/marketing/outreach";
export const outreachPath = (sub = "") => (sub ? `${OUTREACH_BASE}/${sub}` : OUTREACH_BASE);

const OutreachContext = createContext(null);

export function useOutreach() {
  const value = useContext(OutreachContext);
  if (!value) throw new Error("useOutreach must be used inside OutreachShell");
  return value;
}

const SECTIONS = [
  { to: "", label: "Overview", match: (path) => path === "" },
  { to: "prospects", label: "Prospects", match: (path) => path.startsWith("prospect") },
  { to: "follow-ups", label: "Follow ups", match: (path) => path.startsWith("follow-up") || path.startsWith("sequence") },
  { to: "letters", label: "Letters", match: (path) => path.startsWith("letters") },
  // Mail holds what were the Replies and Mailboxes tabs; those two addresses (and the Google sign-in's way back) still land here.
  { to: "mail", label: "Mail", match: (path) => path.startsWith("mail") || path.startsWith("replies") || path.startsWith("mailboxes") || path.startsWith("connect") },
  { to: "do-not-contact", label: "Do not contact", match: (path) => path.startsWith("do-not-contact") },
];

function OutreachNav({ toHandle }) {
  const { pathname } = useLocation();
  const sub = pathname.replace(OUTREACH_BASE, "").replace(/^\/+|\/+$/g, "");

  // A plain Link, not NavLink: NavLink marks only the exact address, and the editor, a prospect and the importer are pages inside a tab.
  return (
    <nav className="otr-nav" aria-label="Outreach">
      {SECTIONS.map((section) => (
        <Link key={section.to} to={outreachPath(section.to)} aria-current={section.match(sub) ? "page" : undefined}>
          {section.label}
          {section.label === "Mail" && toHandle > 0 && (
            <span className="otr-nav-count">
              {toHandle}
              <span className="sr-only"> to handle</span>
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}

export default function OutreachShell({ children }) {
  const { profile } = useAuth();
  const allowed = marketingTabAllowed(profile, "outreach");
  const canEdit = marketingTabCanEdit(profile, "outreach");
  const isAdmin = canEdit && profile?.tier >= 4;

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // The replies still to handle, for the Mail tab. Read again on every navigation and whenever a screen says it dealt with one.
  const { pathname } = useLocation();
  const [toHandle, setToHandle] = useState(0);
  const refreshReplyCount = useCallback(() => {
    supabase
      .from("outreach_messages")
      .select("id", { count: "exact", head: true })
      .eq("kind", "reply")
      .is("handled_at", null)
      .then(({ count }) => setToHandle(count ?? 0), () => {});
  }, []);
  useEffect(() => {
    refreshReplyCount();
  }, [pathname, refreshReplyCount]);

  const [toasts, setToasts] = useState([]);
  const counter = useRef(0);
  const notify = useCallback((message, tone = "success") => {
    const id = ++counter.current;
    setToasts((current) => [...current, { id, message, tone }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), tone === "error" ? 9000 : 5000);
  }, []);

  const value = useMemo(
    () => ({ profile, personId: profile?.personId ?? null, canEdit, isAdmin, now, notify, refreshReplyCount }),
    [profile, canEdit, isAdmin, now, notify, refreshReplyCount],
  );

  if (!allowed) return <Navigate to="/marketing" replace />;

  return (
    <OutreachContext.Provider value={value}>
      <BentoPage className="otr-page">
        <header className="kb-head">
          <div className="kb-head-l">
            <h1>Outreach</h1>
            <p className="kb-head-sub">Personal emails to brands, sent from your own Google Workspace mailboxes</p>
          </div>
        </header>
        <OutreachNav toHandle={toHandle} />
        {!canEdit && (
          <Notice tone="info">You can look at Outreach but not change it. Ask an admin for Edit on the Outreach tab.</Notice>
        )}
        {children}
        <div className="otr-toasts" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className={cn("otr-toast", `is-${toast.tone}`)} role={toast.tone === "error" ? "alert" : "status"}>
              {toast.message}
            </div>
          ))}
        </div>
      </BentoPage>
    </OutreachContext.Provider>
  );
}
