/**
 * Marketing › Outreach, at /marketing/outreach: personal email follow ups to brands, sent from connected Google Workspace mailboxes.
 *
 * This file is only the routes. The frame (title, sub-navigation, permissions, messages) is components/outreach/OutreachShell.jsx; each screen
 * is its own component beside it; reads and writes are lib/outreach/api.js; the server side (Google, sending, the minute-by-minute run, the
 * unsubscribe link) is worker/lib/outreach/. Tables and access rules: migrations 0084, 0086 (letters) and 0087. What it is and how to set it up: OUTREACH.md.
 *
 * Addresses: follow-ups and follow-up?id= (the list, and one), letters (the handwritten letters to review and post), mail (the Gmail-style screen; its mailbox settings open from ?mailboxes=open), connect (where
 * Google sends a person back: registered with Google, so it must not move). The older sequences, sequence, replies and mailboxes still work and move on.
 *
 * Permission: the Marketing section AND the Outreach tab (Admin Panel > Inside the Marketing page), like Meta Ads.
 */
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import OutreachShell, { outreachPath } from "../components/outreach/OutreachShell";
import OutreachOverview from "../components/outreach/OutreachOverview";
import ProspectsList from "../components/outreach/ProspectsList";
import ProspectImport from "../components/outreach/ProspectImport";
import ProspectDetail from "../components/outreach/ProspectDetail";
import SequencesList from "../components/outreach/SequencesList";
import SequenceEditor from "../components/outreach/SequenceEditor";
import LettersBoard from "../components/outreach/LettersBoard";
import MailScreen from "../components/outreach/MailScreen";
import ConnectCallback from "../components/outreach/ConnectCallback";
import SuppressionList from "../components/outreach/SuppressionList";

/** An old address sent to its new one, keeping the rest of it (?id=…) as it was. */
function Moved({ to }) {
  const { search } = useLocation();
  return <Navigate to={`${outreachPath(to)}${search}`} replace />;
}

export default function Outreach() {
  return (
    <OutreachShell>
      <Routes>
        <Route index element={<OutreachOverview />} />
        <Route path="prospects" element={<ProspectsList />} />
        <Route path="prospects/import" element={<ProspectImport />} />
        <Route path="prospect" element={<ProspectDetail />} />
        <Route path="follow-ups" element={<SequencesList />} />
        <Route path="follow-up" element={<SequenceEditor />} />
        <Route path="sequences" element={<Moved to="follow-ups" />} />
        <Route path="sequence" element={<Moved to="follow-up" />} />
        <Route path="letters" element={<LettersBoard />} />
        <Route path="mail" element={<MailScreen />} />
        <Route path="replies" element={<Navigate to={`${outreachPath("mail")}?folder=replied`} replace />} />
        <Route path="mailboxes" element={<Navigate to={`${outreachPath("mail")}?mailboxes=open`} replace />} />
        <Route path="connect" element={<ConnectCallback />} />
        <Route path="do-not-contact" element={<SuppressionList />} />
        <Route path="*" element={<Navigate to={outreachPath()} replace />} />
      </Routes>
    </OutreachShell>
  );
}
