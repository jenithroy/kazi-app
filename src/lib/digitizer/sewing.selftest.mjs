/** Self-test of how one shape is begun, tied, padded and left: node src/lib/digitizer/sewing.selftest.mjs */
import { asSatinLayers, fillUnderlayRuns, ownLayers } from "../embroidery/stitch/underlay.js";
import { crossings } from "../embroidery/stitch/types/sweep.js";
import { FILL_STITCHES, settingsFor } from "../embroidery/stitch/types/index.js";
import { CMD } from "../embroidery/pattern.js";
import { run } from "./engineCore.js";
import { breakApart, engineDesign, makeObject, newDesign, parseDesign, serializeDesign } from "./model.js";
import { recentre } from "./shapes.js";
import { cleanSew, withSew } from "./sewing.js";

let n = 0, failed = 0;
const check = (name, ok, got) => { n++; if (!ok) { failed++; console.log(`FAIL ${name}${got === undefined ? "" : `: ${got}`}`); } };
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const shape = (x, more = {}, w = 24, h = 24) => makeObject({ rings: [box(x, 0, w, h)], fill: { type: "tatami", color: "#1d6b4a", angle: 0, ...more } });
const sew = (objects, settings) => { const { flat } = run("generate", { design: engineDesign(newDesign({ objects, ...(settings ? { settings: { ...newDesign().settings, ...settings } } : {}) })) }).result, out = []; for (let i = 0; i < flat.length; i += 3) out.push([flat[i] / 10, flat[i + 1] / 10, flat[i + 2]]); return out; };
const count = (st, cmd) => st.filter((s) => s[2] === cmd).length, stitches = (st) => st.filter((s) => s[2] === CMD.STITCH);
const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

console.log("begin and end"); {
  for (const type of ["tatami", "patterned", "wide", "turning"]) {
    const o = shape(0, { type }), corners = [[-11, -11], [11, 11], [-11, 11]], [cx, cy] = [12, 12];
    for (const [a, b] of [[corners[0], corners[1]], [corners[1], corners[0]], [corners[2], corners[1]]]) {
      const st = stitches(sew([withSew(o, { start: a, end: b })])), d0 = far(st[0], [cx + a[0], cy + a[1]]), d1 = far(st[st.length - 1], [cx + b[0], cy + b[1]]);
      check(`${type}: begins near ${a}`, d0 < 5, d0.toFixed(1));
      if (type !== "turning") check(`${type}: ends near ${b}`, d1 < 5, d1.toFixed(1)); // (rows that turn end where the last of them lies: as near as they come)
    }
  }
  const line = { ...makeObject({ rings: [[[0, 0], [30, 0], [40, 10]]], fill: { type: "none" }, stroke: { type: "run", color: "#112233", len: 2.5 } }), open: true }, from = (p) => stitches(sew([withSew(line, { start: p })]))[0];
  check("a line begins at the end that is asked for", far(from([-20, -5]), [0, 0]) < 1 && far(from([20, 5]), [40, 10]) < 1);
}

console.log("ties and cuts"); {
  const near = [shape(0), shape(24.5)], apart = [shape(0), shape(60)], usual = sew(near);
  const cut = sew([withSew(near[0], { after: "cut" }), near[1]]);
  check("cut after a shape although the next is close", count(cut, CMD.TRIM) === count(usual, CMD.TRIM) + 1, `${count(usual, CMD.TRIM)} -> ${count(cut, CMD.TRIM)}`);
  check("far apart: cut as usual, and not when it is kept", count(sew(apart), CMD.TRIM) === 1 && count(sew([withSew(apart[0], { after: "keep" }), apart[1]]), CMD.TRIM) === 0);
  const firm = sew([withSew(shape(0), { tieIn: "firm", tieOff: "firm" })]), none = sew([withSew(shape(0), { tieIn: "none", tieOff: "none" })]), plain = sew([shape(0)]), at = (st) => stitches(st).length;
  check("firm ties: four stitches more; none: five fewer", at(firm) === at(plain) + 4 && at(none) === at(plain) - 5, `${at(none)} ${at(plain)} ${at(firm)}`);
  const two = sew([withSew(apart[0], { tieOff: "none" }), apart[1]]), all = sew(apart);
  check("only the shape that says so", at(two) === at(all) - 3, `${at(all)} -> ${at(two)}`);
  check("a design without any of it is sewn as before", JSON.stringify(sew([withSew(shape(0), {})])) === JSON.stringify(plain) && withSew(shape(0), { after: "auto" }).sew === undefined);
}

console.log("kept with the shape"); {
  const o = withSew(makeObject({ rings: [box(-30, -10, 20, 20), box(10, -10, 20, 20)], fill: { type: "tatami", color: "#111111" } }), { start: [5, 6], tieIn: "firm" });
  check("in a file", JSON.stringify(parseDesign(serializeDesign(newDesign({ objects: [o] }))).objects[0].sew) === JSON.stringify(o.sew));
  check("nonsense in a file is left out", cleanSew({ start: ["a", 1], tieIn: "x", after: 4 }) === undefined && cleanSew([]) === undefined && cleanSew(null) === undefined);
  check("its pieces keep the ties, not the place", breakApart(o).length === 2 && breakApart(o).every((p) => p.sew.tieIn === "firm" && !p.sew.start));
  const off = recentre({ ...o, rings: [box(-30, -10, 20, 20)] });
  check("a new middle: the place stays on the cloth", Math.abs(off.transform.x + off.sew.start[0] - 5) < 1e-9 && Math.abs(off.transform.y + off.sew.start[1] - 6) < 1e-9);
}

console.log("underlay layers"); {
  const isl = [box(0, 0, 30, 20)], runs = (layers) => fillUnderlayRuns(isl, { type: "own", layers, angle: 0, start: [0, 0] }), all = (r) => r.flat(), long = (r) => r.reduce((s, p) => s + p.reduce((q, a, i) => q + (i ? far(a, p[i - 1]) : 0), 0), 0);
  for (const kind of ["edge", "rows", "zigzag", "net"]) {
    const r = runs([{ kind, margin: 2 }]), inside = all(r).every(([x, y]) => x > 1.9 && x < 28.1 && y > 1.9 && y < 18.1);
    check(`${kind}: sewn, and stays as far from the edge as asked`, r.length && inside, `${r.length} runs`);
    if (kind !== "edge") check(`${kind}: half the distance is about twice the thread`, long(runs([{ kind, spacing: 1.5 }])) > 1.6 * long(runs([{ kind, spacing: 3 }])));
  }
  check("two layers: one after the other", long(runs([{ kind: "edge" }, { kind: "rows" }])) > long(runs([{ kind: "edge" }])) + long(runs([{ kind: "rows" }])) * 0.95);
  check("no more than two, only known ones, numbers in range", ownLayers([{ kind: "edge", len: 99 }, { kind: "x" }, null, { kind: "net", spacing: -4 }, { kind: "rows" }]).map((l) => l.kind).join() === "edge,net" && ownLayers([{ kind: "edge", len: 99 }])[0].len === 7);
  check("for a satin: rows go along the middle", asSatinLayers([{ kind: "rows" }, { kind: "net" }]).map((l) => l.kind).join() === "center,zigzag");
  const col = (satin, sewing) => sew([makeObject({ rings: [box(0, 0, 60, 5)], fill: { type: "satin", color: "#111111", satin } })], { sewing }).filter((s) => s[2] === CMD.STITCH).length;
  for (const sewing of [1, 2]) {
    const none = col({ underlay: "none" }, sewing), zig = col({ underlay: "own", layers: [{ kind: "zigzag", spacing: 1.2 }] }, sewing), both = col({ underlay: "own", layers: [{ kind: "edge" }, { kind: "zigzag", spacing: 1.2 }] }, sewing);
    check(`satin, rules ${sewing}: a zigzag under it, and an edge run too`, zig > none + 60 && both > zig + 30, `${none} ${zig} ${both}`);
  }
}

console.log("the finer settings of the stitches"); {
  const cross = crossings([[[5, -10], [5, 10]], [[0, 3], [20, 3]]]), at = cross([0, 0], [10, 0]);
  check("where a stitch crosses a line", at.length === 1 && Math.abs(at[0] - 0.5) < 1e-9 && cross([0, 5], [10, 1]).length === 2 && cross([6, -9], [6, 2]).length === 0);
  const wide = (params) => stitches(sew([shape(0, { type: "wide", params: { wide: params } })])).length;
  check("a pattern in a satin makes more holes, and none when it is off", wide({ press: true, art: "brick" }) > wide({}) * 1.15 && wide({ art: "brick" }) === wide({}), `${wide({})} ${wide({ press: true, art: "brick" })}`);
  const cross2 = FILL_STITCHES.find((t) => t.id === "cross");
  for (const style of ["cross", "half", "back", "upright", "star"]) { const st = sew([shape(0, { type: "cross", params: { cross: { style, cell: 3 } } })]); check(`${style}: sewn without a cut`, stitches(st).length > 40 && count(st, CMD.TRIM) <= (style === "star" ? 1 : 0) && settingsFor(cross2, { style }).style === style, `${stitches(st).length}, ${count(st, CMD.TRIM)} cuts`); }
}
console.log(failed ? `${failed} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(failed ? 1 : 0);
