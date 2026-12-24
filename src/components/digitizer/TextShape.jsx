/** The shape of a text in the panel: a picture for every form the words can take, and the settings of the one that is on. */
import { useMemo } from "react";
import { Row } from "./Controls";
import StitchSettings from "./StitchSettings";
import { TEXT_SHAPES, layText, textShape } from "../../lib/digitizer/lettering";
import { bboxOf } from "../../lib/embroidery/geometry/poly.js";

/** Five plain letters of 10 mm, to show what a form does to words. */
const bars = (list) => list.map((r) => r.map(([x, y]) => [x, -y]));
const LETTERS = [
  { adv: 9, rings: bars([[[0.5, 0], [3, 0], [3, 10], [0.5, 10]], [[5.5, 0], [8, 0], [8, 10], [5.5, 10]], [[3, 4], [5.5, 4], [5.5, 6], [3, 6]]]) },
  { adv: 7.5, rings: bars([[[0.5, 0], [7, 0], [7, 2], [3, 2], [3, 4], [6, 4], [6, 6], [3, 6], [3, 8], [7, 8], [7, 10], [0.5, 10]]]) },
  { adv: 7.5, rings: bars([[[0.5, 0], [7, 0], [7, 2], [3, 2], [3, 10], [0.5, 10]]]) },
  { adv: 7.5, rings: bars([[[0.5, 0], [7, 0], [7, 2], [3, 2], [3, 10], [0.5, 10]]]) },
  { adv: 9, rings: bars([[[0.5, 0], [8, 0], [8, 10], [0.5, 10]], [[3, 2.2], [3, 7.8], [5.5, 7.8], [5.5, 2.2]]]) },
];
const THREE = [LETTERS[1], LETTERS[0], LETTERS[4]];
const SHOW = { arc: { bend: 150 }, circle: { diameter: 21 }, wave: { height: 9 }, slope: { amount: 45 }, down: { step: 112 } };
const curve = Array.from({ length: 24 }, (_, i) => [i * 2 - 23, -5 * Math.sin(i / 4.2)]);

function thumbnail(shape) {
  const list = shape.set ? THREE : shape.id === "down" ? LETTERS.slice(0, 3) : LETTERS;
  const { rings } = layText([{ parts: list }], { size: 10, align: "center", spacing: 0, lineHeight: 1.15, shape: shape.id, shapes: { [shape.id]: { amount: 70, ...SHOW[shape.id] } }, line: curve });
  const [x0, y0, x1, y1] = bboxOf(rings), k = Math.min(46 / (x1 - x0), 28 / (y1 - y0));
  return rings.map((r) => `M${r.map((p) => `${(26 + (p[0] - (x0 + x1) / 2) * k).toFixed(1)} ${(16 + (p[1] - (y0 + y1) / 2) * k).toFixed(1)}`).join("L")}Z`).join("");
}
let pictures = null;

export default function TextShape({ api, one }) {
  const t = one.text, now = textShape(t.shape), hoop = api.design.hoop;
  const icons = useMemo(() => pictures || (pictures = TEXT_SHAPES.map((s) => ({ id: s.id, label: s.label, d: thumbnail(s) }))), []);
  const choose = (id) => {
    const patch = { shape: id };
    if (id === "circle" && !(t.shapes && t.shapes.circle)) patch.shapes = { ...t.shapes, circle: { diameter: Math.round(Math.min(hoop.w, hoop.h) * 0.6) } };
    if (id === "line" && !t.line) { const w = Math.max(20, Math.min(hoop.w * 0.8, t.size * 0.75 * Math.max(3, String(t.value).split("\n")[0].length))); patch.line = Array.from({ length: 41 }, (_, i) => [(i / 40 - 0.5) * w, -w * 0.06 * Math.sin((i / 40) * 2 * Math.PI)]); }
    api.editText(one.id, patch);
  };
  return (
    <>
      <Row label="Shape of the words" stack>
        <div className="dz-textshapes" role="radiogroup" aria-label="Shape of the words">
          {icons.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={now.id === s.id} aria-label={s.label} title={s.label} className={now.id === s.id ? "is-on" : ""} onClick={() => choose(s.id)}>
              <svg viewBox="0 0 52 32" width="52" height="32" aria-hidden="true"><path d={s.d} fill="currentColor" fillRule="evenodd" /></svg>
            </button>
          ))}
        </div>
      </Row>
      <StitchSettings type={now} own={t.shapes && t.shapes[now.id]} colours={{ used: [], mine: [] }} onChange={(patch) => api.editText(one.id, { shapes: { ...t.shapes, [now.id]: { ...(t.shapes && t.shapes[now.id]), ...patch } } })} />
      {now.id === "line" && <button type="button" className="kb-btn kb-btn--ghost" onClick={() => { api.setTool("points"); api.pointActions.setAdding("curve"); }}>Draw the line</button>}
    </>
  );
}
