import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from "react-router-dom";
import Billing from "../../../src/pages/Billing.jsx";
import { RegionProvider } from "../../../src/context/RegionContext.jsx";
import { CurrencyProvider } from "../../../src/context/CurrencyContext.jsx";
import "../../../src/styles.css";
import "../../../src/components/glass.css";
import "../../../src/components/modal-glass.css";
import { db, log } from "./stubs/supabase.js";
import { scenarios, results, logs } from "./scenarios.js";

// The app asks through its own glass dialog (useAsk). window.__answer says what to do with each question: "yes" (default), "no", or "hold".
setInterval(() => {
  const dialog = document.querySelector(".kmodal .fn-confirm");
  if (!dialog) return;
  const panel = dialog.closest(".kmodal");
  if (panel.dataset.seen) return;
  panel.dataset.seen = "1";
  (window.__confirms ??= []).push((panel.querySelector(".kmodal-title, h2, h3")?.textContent || "") + " | " + dialog.textContent);
  const answer = window.__answer ?? "yes";
  if (answer === "yes") panel.querySelector(".primary-button")?.click();
  else if (answer === "no") panel.querySelector(".ghost-button")?.click();
}, 120);

// Nothing leaves the page: opened tabs and downloads are noted instead.
window.__opened = [];
window.open = (url, target) => { window.__opened.push({ url, target }); return null; };
const nativeClick = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function click() {
  if (this.target === "_blank" || this.download) (window.__opened ??= []).push({ href: this.href, download: this.download });
  else nativeClick.call(this);
};

const [scenario, startPath, profile, , theme] = decodeURIComponent(location.hash.slice(1) || "smoke|/billing|admin").split("|");
window.__who = (profile || "admin").split(",")[0];
if (theme === "dark") document.documentElement.dataset.theme = "dark";
window.__db = db;

class Boundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error("BOUNDARY: " + (error?.stack || error?.message || error)); }
  render() { return this.state.error ? <pre id="boundary">{String(this.state.error?.stack || this.state.error)}</pre> : this.props.children; }
}

function Probe() {
  window.__nav = useNavigate();
  window.__loc = useLocation();
  return null;
}

createRoot(document.getElementById("root")).render(
  <MemoryRouter initialEntries={[startPath]}>
    <Probe />
    <Boundary>
      <RegionProvider>
        <CurrencyProvider>
          <div className="kapp">
            <main className="kmain">
              <div className="kscroll">
                <Routes>
                  <Route path="/billing" element={<Billing />} />
                  <Route path="/finance" element={<div id="finance-page">FINANCE PAGE</div>} />
                  <Route path="/marketing/outreach/*" element={<div id="outreach-page">OUTREACH PAGE {String(window.__loc?.search ?? "")}</div>} />
                  <Route path="*" element={<div id="nowhere">NOWHERE {String(startPath)}</div>} />
                </Routes>
              </div>
            </main>
          </div>
        </CurrencyProvider>
      </RegionProvider>
    </Boundary>
  </MemoryRouter>,
);

(async () => {
  await new Promise((r) => setTimeout(r, 150));
  try {
    await scenarios[scenario]();
  } catch (e) {
    results.push({ name: "SCENARIO CRASH", status: "FAIL", note: e.message, logs: [] });
  }
  const pre = document.createElement("pre");
  pre.id = "report";
  if (scenario.startsWith("shot")) pre.hidden = true;
  pre.textContent = JSON.stringify({ scenario, startPath, results, logsTail: logs.slice(-30), writes: log.slice(-12).map((w) => ({ rpc: w.rpc, args: w.args })), confirms: window.__confirms ?? [], downloads: window.__opened ?? [], worker: window.__worker ?? [], saved: window.__saved ?? [] }, null, 1);
  document.body.appendChild(pre);
  if (window.parent !== window) window.parent.postMessage({ report: pre.textContent }, "*");
})();
