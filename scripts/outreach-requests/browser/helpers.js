import { db, log } from "./stubs/supabase.js";

export const logs = (window.__logs = []);
for (const level of ["error", "warn"]) {
  const orig = console[level].bind(console);
  console[level] = (...args) => {
    logs.push(`${level}: ${args.map((a) => (typeof a === "string" ? a : a?.message ?? String(a))).join(" ").slice(0, 500)}`);
    orig(...args);
  };
}
window.addEventListener("error", (e) => logs.push("window.onerror: " + e.message));
window.addEventListener("unhandledrejection", (e) => logs.push("unhandledrejection: " + (e.reason?.message ?? e.reason)));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const norm = (t) => (t ?? "").replace(/\s+/g, " ").trim();
export const byText = (sel, text, r = document) => $$(sel, r).find((e) => norm(e.textContent) === text) ?? $$(sel, r).find((e) => norm(e.textContent).includes(text));
export async function waitFor(fn, label, timeout = 3000) {
  const t0 = performance.now();
  while (performance.now() - t0 < timeout) {
    try {
      const v = fn();
      if (v) return v;
    } catch {}
    await sleep(15);
  }
  throw new Error("timed out waiting for " + label);
}
export function setValue(el, v) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}
export const click = (el, what = "element") => {
  if (!el) throw new Error("nothing to click: " + what);
  el.click();
};
export const page = () => $(".bl-page");
export const text = () => norm(page()?.innerText ?? "");
export const dialog = () => $('[role="dialog"]');
export const toasts = () => $$(".bl-never").map((t) => norm(t.textContent));
export const results = [];
export async function step(name, fn) {
  const before = logs.length;
  let status = "ok",
    note = "";
  try {
    const r = await fn();
    if (typeof r === "string") note = r;
  } catch (e) {
    status = "FAIL";
    note = e.message;
  }
  results.push({ name, status, note, logs: logs.slice(before) });
}
export const expect = (cond, msg) => {
  if (!cond) throw new Error("expectation failed: " + msg);
};
export { db, log };
