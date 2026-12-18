/**
 * Marketing › Outreach, at /marketing/outreach: personal email sequences to brands, sent from connected Google Workspace mailboxes.
 *
 * This file is only the routes. The frame (title, sub-navigation, permissions, messages) is components/outreach/OutreachShell.jsx; each screen
 * is its own component beside it; reads and writes are lib/outreach/api.js; the server side (Google, sending, the minute-by-minute run, the
 * unsubscribe link) is worker/lib/outreach/. Tables and access rules: migration 0084. What it is and how to set it up: OUTREACH.md.
 *
 * Permission: the Marketing section AND the Outreach tab (Admin Panel > Inside the Marketing page), like Meta Ads.
 */
import { Navigate, Route, Routes } from "react-router-dom";
import OutreachShell, { outreachPath } from "../components/outreach/OutreachShell";
import OutreachOverview from "../components/outreach/OutreachOverview";
import ProspectsList from "../components/outreach/ProspectsList";
import ProspectImport from "../components/outreach/ProspectImport";
import ProspectDetail from "../components/outreach/ProspectDetail";
import SequencesList from "../components/outreach/SequencesList";
import SequenceEditor from "../components/outreach/SequenceEditor";
import RepliesInbox from "../components/outreach/RepliesInbox";
import MailboxesManager from "../components/outreach/MailboxesManager";
import ConnectCallback from "../components/outreach/ConnectCallback";
import SuppressionList from "../components/outreach/SuppressionList";

export default function Outreach() {
  return (
    <OutreachShell>
      <Routes>
        <Route index element={<OutreachOverview />} />
        <Route path="prospects" element={<ProspectsList />} />
        <Route path="prospects/import" element={<ProspectImport />} />
        <Route path="prospect" element={<ProspectDetail />} />
        <Route path="sequences" element={<SequencesList />} />
        <Route path="sequence" element={<SequenceEditor />} />
        <Route path="replies" element={<RepliesInbox />} />
        <Route path="mailboxes" element={<MailboxesManager />} />
        <Route path="connect" element={<ConnectCallback />} />
        <Route path="do-not-contact" element={<SuppressionList />} />
        <Route path="*" element={<Navigate to={outreachPath()} replace />} />
      </Routes>
    </OutreachShell>
  );
}
