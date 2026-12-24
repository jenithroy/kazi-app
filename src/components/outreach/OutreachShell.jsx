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
import { BentoPage } from "../bento/Bento";
import { Icons, cn } from "../ui";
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

/** The screens that are only needed now and then have a way back to the page they were opened from. */
function BackToBoard() {
  const { pathname } = useLocation();
  if (pathname.replace(OUTREACH_BASE, "").replace(/^\/+|\/+$/g, "") === "") return null;
  return (
    <Link to={outreachPath()} className="otr-link otr-back">
      <Icons.ChevronLeft size={14} aria-hidden="true" /> Outreach
    </Link>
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

  const [toasts, setToasts] = useState([]);
  const counter = useRef(0);
  const notify = useCallback((message, tone = "success") => {
    const id = ++counter.current;
    setToasts((current) => [...current, { id, message, tone }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), tone === "error" ? 9000 : 5000);
  }, []);

  const value = useMemo(
    () => ({ profile, personId: profile?.personId ?? null, canEdit, isAdmin, now, notify }),
    [profile, canEdit, isAdmin, now, notify],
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
        <BackToBoard />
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
