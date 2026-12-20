# Billing › Requests in a real browser

Drives the real Billing page (the Requests tab, the pop-up and its cards, the new-quotation card, the shared table and card components) in headless Chrome, with a stand-in for the database and the
Worker: `stubs/supabase.js` holds the requests tables and mirrors what migration 0088's functions do (same statuses, same refusals, same sentences); `stubs/workerApi.js` answers `quote_send` the way the
Worker does; `stubs/document.jsx` makes a tiny PDF instead of the real quotation PDF. Nothing touches a network or a real database.

    node scripts/outreach-requests/browser/go.cjs --build "list|/billing|admin" "quoteFlow|/billing|admin" ...      # runs scenarios, prints each step
    node scripts/outreach-requests/browser/shots.cjs "shot_quoteNew|quote-new|1280|900|admin||light"               # screenshots into out/

A scenario is `name|start path|profile|variants|theme`. Profiles: admin, billing (Billing edit, no Outreach edit), viewer, noOutreach. See the end of `scenario-defs.js` for the screenshots and the top for what each scenario checks.
Variants (the fourth part, comma separated) shape the data or the speed: `many`, `empty`, `missing`, `readfail`, `failonce`, `onlydone`, `nomailbox`, `disconnected`, `hidefromlist`, `slow` (every call is slow; use it for `doubleClicks` and `quoteAddAnother`) and `billingslow` (Billing's own documents arrive after four seconds; for `prepareWaitsForBilling`).
Set `CHROME` to the browser's path if it is not in the usual Windows place.
