/** Self-test of copying, giving on the stitching, groups and adding a design: node src/lib/digitizer/handle.selftest.mjs */
import { bringIn, group, isGroup, lookOf, readCopy, shapesOf, takeCopy, ungroup, units, withGroups, withLook } from "./handle.js";
import { boxOfObjects, cloneObjects, engineDesign, makeObject, newDesign, parseDesign, serializeDesign } from "./model.js";

let n = 0, failed = 0;
const check = (name, ok, got) => { n++; if (!ok) { failed++; console.log(`FAIL ${name}${got === undefined ? "" : `: ${got}`}`); } };
const box = (x, y, w = 10, h = 10) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], shape = (x, more = {}) => makeObject({ name: `S${x}`, rings: [box(x, 0)], ...more });
const line = (x) => ({ ...makeObject({ name: "Line", rings: [[[x, 20], [x + 20, 20]]], fill: { type: "none" }, stroke: { type: "bean", color: "#aa1122", len: 3 } }), open: true });

console.log("copy and paste"); {
  const own = { id: "my-1", label: "Mine", w: 8, h: 8, shift: 0, lines: [[[0, 0], [8, 8]]] }, a = shape(0, { fill: { type: "patterned", color: "#112233", params: { patterned: { art: "my-1" } } } }), b = shape(20), c = line(0);
  const d = newDesign({ objects: [a, b, c], art: { "my-1": own, "my-2": { ...own, id: "my-2" } } }), clip = takeCopy(d, [c.id, a.id]);
  check("in the order they are sewn, with only the patterns they use", clip.objects.map((o) => o.name).join() === "S0,Line" && Object.keys(clip.art).join() === "my-1");
  check("nothing chosen, nothing copied", takeCopy(d, []) === null && takeCopy(d, ["x"]) === null);
  const back = readCopy(JSON.stringify(clip));
  check("through the clipboard and back", back && back.objects.length === 2 && back.objects[1].open && back.art["my-1"].lines.length === 1);
  check("other text is not a copy", readCopy("hello") === null && readCopy("{}") === null && readCopy('{"v":1,"objects":[]}') === null && readCopy("null") === null);
  const put = shapesOf(back, 5, 5);
  check("new shapes with the same names, moved", put[0].name === "S0" && put[0].id !== a.id && put[0].transform.x === a.transform.x + 5 && put[1].open);
}

console.log("the stitching of one given to others"); {
  const a = shape(0, { fill: { type: "wide", color: "#123456", angle: 30, params: { wide: { press: true } }, carve: [{ art: "heart", x: 0, y: 0, size: 5, turn: 0 }] }, stroke: { type: "satin", color: "#654321", width: 3 } }), b = shape(30, { fill: { type: "auto", color: "#ffffff", carve: [{ art: "star", x: 1, y: 1, size: 5, turn: 0 }] } }), look = lookOf({ ...a, sew: { tieIn: "firm", start: [1, 1] } }), got = withLook(b, look);
  check("thread, stitch, settings and outline", got.fill.type === "wide" && got.fill.color === "#123456" && got.fill.params.wide.press && got.stroke.type === "satin" && got.stroke.width === 3 && got.sew.tieIn === "firm");
  check("its form, place and pressed-in drawing stay", got.rings === b.rings && got.transform === b.transform && got.fill.carve[0].art === "star" && !got.sew.start);
  check("a line takes the line", withLook(line(0), look).stroke.type === "satin" && withLook(line(0), look).fill.type === "none");
  check("or, when the shape has none, its thread", withLook(line(0), lookOf(shape(0, { fill: { type: "auto", color: "#00ff00" }, stroke: { type: "none" } }))).stroke.color === "#00ff00");
  check("a line gives a shape its outline only", withLook(b, lookOf(line(0))).fill === b.fill && withLook(b, lookOf(line(0))).stroke.type === "bean");
  check("a photograph is left alone", withLook({ ...b, photo: {} }, look).fill === b.fill);
}

console.log("groups"); {
  const list = [shape(0), shape(20), shape(40), shape(60)], ids = list.map((o) => o.id), g = group(list, [ids[0], ids[2]]);
  check("one is chosen, all are", withGroups(g, [ids[0]]).sort().join() === [ids[0], ids[2]].sort().join() && withGroups(g, [ids[1]]).join() === ids[1]);
  check("it is known as a group", isGroup(g, [ids[0], ids[2]]) && !isGroup(g, [ids[0], ids[1]]) && !isGroup(g, [ids[0]]));
  check("things that move on their own", units(g).length === 3 && units(list).length === 4);
  check("taking one of two out ends the group", ungroup(g, [ids[0]]).every((o) => !o.group));
  check("a new group takes from the old", group(g, [ids[1], ids[2]]).filter((o) => o.group).length === 2);
  const copy = cloneObjects(g); check("a copy of a group is a group of its own", copy[0].group && copy[0].group === copy[2].group && copy[0].group !== g[0].group);
  check("a copy of one of it is on its own", cloneObjects([g[0]])[0].group === undefined);
  check("kept in a file", parseDesign(serializeDesign(newDesign({ objects: g }))).objects[2].group === g[2].group && parseDesign(serializeDesign(newDesign({ objects: [{ ...list[0], group: 7 }] }))).objects[0].group === undefined);
  check("the engine is not told", JSON.stringify(engineDesign(newDesign({ objects: g }))) === JSON.stringify(engineDesign(newDesign({ objects: list }))));
  const locked = g.map((o) => (o.id === ids[2] ? { ...o, locked: true } : o)); check("a locked one is not taken along", withGroups(locked, [ids[0]]).join() === ids[0]);
}

console.log("another design put in"); {
  const d = newDesign({ hoop: { w: 100, h: 100 }, objects: [shape(0)] }), small = bringIn(d, newDesign({ objects: [shape(0), shape(20)] })), far = bringIn(d, newDesign({ objects: [shape(300), shape(330)] }));
  check("as it lies when it fits, and as one group", small.objects[0].transform.x === 5 && small.objects[0].group === small.objects[1].group && !!small.objects[0].group && small.objects[0].name === "S0");
  const b = boxOfObjects(far.objects); check("into the middle when it would hang out", Math.abs(b[0] + b[2]) < 1e-6 && Math.abs(b[1] + b[3]) < 1e-6 && Math.abs(b[2] - b[0] - 40) < 1e-6);
  check("one shape is no group, and none is none", !bringIn(d, newDesign({ objects: [shape(0)] })).objects[0].group && bringIn(d, newDesign({})).objects.length === 0);
}
console.log(failed ? `${failed} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(failed ? 1 : 0);
