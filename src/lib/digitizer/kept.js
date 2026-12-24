/** A short list a person keeps on this computer (their hoops, their thread charts): read once, written at every change, and the same in every window of the page. */
export function keptList(key, whole, most) {
  let list = null;
  const watching = new Set();
  const all = () => {
    if (list) return list;
    try { const v = JSON.parse(localStorage.getItem(key) || "[]"); list = (Array.isArray(v) ? v : []).map(whole).filter(Boolean).slice(0, most); } catch { list = []; }
    return list;
  };
  /** Returns whether the browser kept it (it may be full, or not allowed to). */
  const put = (next) => {
    list = next.map(whole).filter(Boolean).slice(0, most);
    let ok = true;
    try { localStorage.setItem(key, JSON.stringify(list)); } catch { ok = false; }
    for (const fn of watching) fn();
    return ok;
  };
  const watch = (fn) => {
    const other = (e) => { if (e.key === key) { list = null; fn(); } };
    watching.add(fn);
    if (typeof window !== "undefined") window.addEventListener("storage", other);
    return () => { watching.delete(fn); if (typeof window !== "undefined") window.removeEventListener("storage", other); };
  };
  return { all, put, watch };
}
export const keptId = (sort) => `${sort}:${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`;
