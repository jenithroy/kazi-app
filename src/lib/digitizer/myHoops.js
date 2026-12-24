/** The hoops a person has: a name and how much can be sewn in it (mm). They stand in the lists of hoops before the usual sizes. */
import { keptId, keptList } from "./kept.js";
import { HOOPS } from "./model.js";

const side = (v) => (Number.isFinite(v) && v >= 20 && v <= 1000 ? Math.round(v * 10) / 10 : 0);
const store = keptList("kazi.digitizer.hoops", (h) => (h && typeof h === "object" && side(h.w) && side(h.h) && typeof h.id === "string" ? { id: h.id.slice(0, 40), label: String(h.label || "").trim().slice(0, 40) || `${side(h.w)} × ${side(h.h)} mm`, w: side(h.w), h: side(h.h) } : null), 40);
export const myHoops = store.all, watchHoops = store.watch;
export const keepHoop = ({ label, w, h }) => { const hoop = { id: keptId("hoop"), label, w, h }; return store.put([...store.all().filter((q) => q.w !== w || q.h !== h), hoop]); };
export const forgetHoop = (id) => store.put(store.all().filter((h) => h.id !== id));
/** All hoops to choose from, the person's own first. */
export const allHoops = () => [...store.all().map((h) => ({ ...h, label: /\d\s*[×x]\s*\d/.test(h.label) ? h.label : `${h.label} · ${h.w} × ${h.h} mm` })), ...HOOPS];
/** The hoop of this size: also when it lies the other way round? No: a turned hoop is another field. */
export const hoopOf = (w, h) => allHoops().find((q) => q.w === w && q.h === h) || null;
