/**
 * Checks for the photo styles (index.js). Run with `node src/lib/embroidery/stitch/photo/selftest.mjs`. The pictures are drawn in code. Every style in the list is
 * sewn by the real engine and must hold to the same rules: the stitches stay in the shape and can be sewn, the thread is where the picture is dark (or has the
 * picture's colour), nothing is sewn on what was left out, the picture turns and mirrors with its shape, and the same picture gives the same stitches.
 */
import { generate } from "../engine.js";
import { checkStitches } from "../checks.js";
import { threadPicture } from "../threadPicture.js";
import { CMD } from "../../pattern.js";
import { flatten } from "../../../digitizer/flat.js";
import { coloursFor, letsClothShow, LOOK, packPicture, photoLooks, photoSettings, PHOTO_STYLES, wholePhoto } from "./index.js";
import { Picture, toSight, toLight } from "./picture.js";
import { shortWay } from "./oneline.js";

let failed = 0, passed = 0;
const check = (name, cond, extra = "") => { if (cond) passed++; else { failed++; console.log("FAIL", name, extra); } };
const picture = (w, h, at) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...at(x / (w - 1), y / (h - 1)), 255].slice(0, 4), (y * w + x) * 4); return packPicture({ width: w, height: h, data }); };
const sheet = (w, h, k = 0) => [[-w / 2, -h / 2 + k], [w / 2, -h / 2 + k], [w / 2, h / 2 + k], [-w / 2, h / 2 + k]];
const objectOf = (photo, more = {}) => ({ id: "p", name: "Photo", visible: true, rings: [sheet(60, 40)], transform: { x: 0, y: 0, sx: 1, sy: 1, rot: 0 }, fill: { type: "none" }, stroke: { type: "none" }, ...more, photo });
const sew = (photo, more, settings) => {
  const g = generate({ objects: [objectOf(photo, more)], settings }), st = [];
  let last = null, c = 0;
  for (const [x, y, cmd] of g.pattern.stitches) { if (cmd === CMD.COLOR_CHANGE) c++; if (cmd !== CMD.STITCH) { last = null; continue; } if (last) st.push([last[0], last[1], x / 10, y / 10, c]); last = [x / 10, y / 10]; }
  return { g, st, colours: c + 1 };
};
/** Millimetres of thread whose middle lies in a box. */
const thread = (st, x0, y0, x1, y1) => st.reduce((n, s) => { const x = (s[0] + s[2]) / 2, y = (s[1] + s[3]) / 2; return n + (x >= x0 && x < x1 && y >= y0 && y < y1 ? Math.hypot(s[2] - s[0], s[3] - s[1]) : 0); }, 0);

const shade = picture(120, 80, (x) => [255 - 255 * x, 255 - 255 * x, 255 - 255 * x]); // white on the left, black on the right
const scene = picture(120, 80, (x, y) => (y < 0.5 ? [80 + 90 * x, 150 + 50 * x, 215] : x < 0.5 ? [40, 110 - 40 * y, 50] : [200, 60 + 60 * x, 50]));
const params = (style, own) => ({ params: { [style]: own } });

for (const style of PHOTO_STYLES) {
  const name = style.id, one = !style.colours, colours = one ? undefined : coloursFor(scene, 6);
  const r = sew({ ...(one ? shade : scene), style: name, colours });
  const c = checkStitches(flatten(r.g.pattern.stitches));
  check(`${name}: is sewn`, r.st.length > 800, r.st.length);
  check(`${name}: stays in the shape`, r.st.every((s) => Math.abs(s[2]) < 30.9 && Math.abs(s[3]) < 20.9), JSON.stringify(r.st.find((s) => Math.abs(s[2]) >= 30.9 || Math.abs(s[3]) >= 20.9)));
  check(`${name}: every stitch can be made`, c.tooLong === 0 && c.tooShort < r.st.length * 0.01, `${c.tooShort} too short, ${c.tooLong} too long`);
  check(`${name}: holes do not heap up`, c.piledCount <= 2, c.piledCount);
  check(`${name}: no more cuts than the picture is worth`, r.g.pattern.stitches.filter((s) => s[2] === CMD.TRIM).length < 60, r.g.pattern.stitches.filter((s) => s[2] === CMD.TRIM).length);
  check(`${name}: each thread is put in once`, r.colours <= (one ? 1 : 6), r.colours);
  check(`${name}: the same picture, the same stitches`, JSON.stringify(sew({ ...(one ? shade : scene), style: name, colours }).g.pattern.stitches) === JSON.stringify(r.g.pattern.stitches));
  if (one) {
    const [light, middle, dark] = [[-30, -10], [-10, 10], [10, 30]].map(([a, b]) => thread(r.st, a, -20, b, 20));
    check(`${name}: more thread where it is darker`, dark > middle * 1.15 && middle > light * 1.3, [light, middle, dark].map(Math.round).join());
    const inv = sew({ ...shade, style: name, ...params(name, { invert: true }) });
    check(`${name}: inverted, more thread where it is lighter`, thread(inv.st, -30, -20, -10, 20) > thread(inv.st, 10, -20, 30, 20) * 1.5);
    const less = sew({ ...shade, style: name, ...params(name, { leave: 60, pale: "nothing" }) });
    check(`${name}: light parts are left out when asked`, thread(less.st, -30, -20, -12, 20) < 30, thread(less.st, -30, -20, -12, 20));
    check(`${name}: heavier has more thread than lighter`, sew({ ...shade, style: name, ...params(name, { weight: 70 }) }).st.length > sew({ ...shade, style: name, ...params(name, { weight: -70 }) }).st.length * 1.1);
  } else {
    // seen from a step away the thread has the picture's colours
    const pic = threadPicture(r.g.pattern, { pxPerMm: 4, marginMm: 0, box: [-30, -20, 30, 20] }), P = new Picture(scene, [sheet(60, 40)], null, { sharp: 0 });
    let far = 0, n = 0, bare = 0, px = 0;
    for (let y = 1; y < 8; y++) for (let x = 1; x < 12; x++) {
      const sum = [0, 0, 0], a = [0, 0, 0], b = [0, 0, 0], want = [0, 0, 0];
      let k = 0;
      for (let v = -8; v < 8; v++) for (let u = -8; u < 8; u++) { const o = ((y * 20 + v) * pic.width + x * 20 + u) * 4; px++; if (pic.data[o + 3] < 128) { bare++; continue; } const l = toLight(`#${[0, 1, 2].map((i) => pic.data[o + i].toString(16).padStart(2, "0")).join("")}`); for (let i = 0; i < 3; i++) sum[i] += l[i]; k++; }
      if (!k) continue;
      P.mean(-30 + x * 5, -20 + y * 5, 4, want, 0);
      toSight(sum[0] / k, sum[1] / k, sum[2] / k, a, 0); toSight(...want, b, 0);
      far += Math.hypot((a[0] - b[0]) * 0.5, a[1] - b[1], a[2] - b[2]); n++;
    }
    check(`${name}: has the picture's colours`, far / n < 0.055, (far / n).toFixed(3));
    if (name === "threads") check("threads: the cloth is covered", bare / px < 0.03, (bare / px).toFixed(3));
    const own = coloursFor(scene, 4, ["#1111aa", "#aa1111", "#11aa11", "#eeeeee", "#999999"]);
    check(`${name}: out of the threads a person has`, own.length === 4 && own.every((h) => ["#1111aa", "#aa1111", "#11aa11", "#eeeeee", "#999999"].includes(h)), own.join());
  }
  // what was left out (the right half here) has no stitch
  const cut = packPicture({ width: 60, height: 40, data: new Uint8ClampedArray(60 * 40 * 4).map((_, i) => (i % 4 === 3 ? ((i >> 2) % 60 < 30 ? 255 : 0) : 60)) });
  const half = sew({ ...cut, style: name, colours: one ? undefined : ["#3c3c3c", "#777777"] });
  check(`${name}: nothing is sewn on what was cut away`, half.st.length > 200 && thread(half.st, 1.5, -20, 31, 20) < 8, thread(half.st, 1.5, -20, 31, 20));
  check(`${name}: unless it is asked for`, thread(sew({ ...cut, look: { whole: true }, style: name, colours: one ? undefined : ["#3c3c3c", "#777777"] }).st, 1.5, -20, 31, 20) > 200);
  // turned a quarter the dark end is at the bottom; mirrored it is on the left
  const grey = one ? undefined : ["#101010", "#808080", "#f0f0f0"], dark = (st, ...b) => (one ? thread(st, ...b) : thread(st.filter((s) => s[4] === darkAt), ...b));
  let darkAt = 0;
  const at = (t) => { const q = sew({ ...shade, style: name, colours: grey }, { transform: { x: 0, y: 0, sx: 1, sy: 1, rot: 0, ...t } }); darkAt = q.g.pattern.threads.findIndex((h) => h.r === 16); return q.st; };
  const turned = at({ rot: 90 }), low = dark(turned, -20, 5, 20, 30), high = dark(turned, -20, -30, 20, -5);
  check(`${name}: the picture turns with its shape`, low > high * 1.4, `${Math.round(low)} ${Math.round(high)}`);
  const mirrored = at({ sx: -1 }), l = dark(mirrored, -30, -20, -5, 20), rr = dark(mirrored, 5, -20, 30, 20);
  check(`${name}: and mirrors with it`, l > rr * 1.4, `${Math.round(l)} ${Math.round(rr)}`);
  // another outline: only what is inside it is sewn
  const disc = sew({ ...scene, style: name, colours }, { rings: [Array.from({ length: 60 }, (_, i) => [18 * Math.cos((i / 60) * 2 * Math.PI), 18 * Math.sin((i / 60) * 2 * Math.PI)])] });
  check(`${name}: in a round outline`, disc.st.length > 200 && disc.st.every((s) => Math.hypot(s[2], s[3]) < 19.6), Math.max(...disc.st.map((s) => Math.hypot(s[2], s[3]))));
  // settings out of range, of the wrong kind or missing do no harm
  for (const own of [{}, null, Object.fromEntries(style.params.map((p) => [p.key, p.kind === "number" ? NaN : 3])), Object.fromEntries(style.params.map((p) => [p.key, p.kind === "number" ? p.min : p.kind === "choice" ? p.options[p.options.length - 1].value : true])), Object.fromEntries(style.params.map((p) => [p.key, p.kind === "number" ? p.max : p.value]))]) {
    const q = sew({ ...scene, style: name, colours, params: { [name]: own } });
    check(`${name}: settings ${JSON.stringify(own)}`, q.st.every((s) => Number.isFinite(s[2])) && q.st.every((s) => Math.hypot(s[2] - s[0], s[3] - s[1]) < 7.6), q.st.length);
  }
}
for (const [what, photo] of [["nothing in it", { w: 10, h: 10 }], ["too short", { ...shade, w: 400 }], ["no size", { ...shade, h: 0 }]]) {
  const g = generate({ objects: [objectOf(photo)] });
  check(`a damaged picture (${what}) is left out and told about`, !wholePhoto(photo) && g.warnings.some((w) => w.kind === "photo") && g.pattern.stitches.filter((s) => s[2] === CMD.STITCH).length === 0);
}
{
  const cuts = (clean) => sew({ ...scene, style: "threads", colours: coloursFor(scene, 6), ...params("threads", { clean }) }).g.pattern.stitches.filter((s) => s[2] === CMD.TRIM).length;
  check("cleaner has more cuts than quicker", cuts(100) > cuts(0), `${cuts(100)} ${cuts(0)}`);
}
check("one flat colour is one thread", coloursFor(picture(20, 20, () => [90, 20, 20]), 8).length === 1);
check("a very small picture is sewn", sew({ ...picture(2, 2, (x) => [255 * x, 0, 0]), style: "threads" }).st.length > 100);
const rainbow = picture(90, 60, (x, y) => [0, 2, 4].map((k) => 255 * (0.15 + 0.8 * y) * (0.5 + 0.5 * Math.cos(x * 6 - k))));
for (const n of [2, 3, 7, 12, 15]) check(`as many threads as asked for: ${n}`, coloursFor(rainbow, n).length === n, coloursFor(rainbow, n).length);
check("never more than asked for, and none that look the same", [2, 5, 7, 15].every((n) => { const c = coloursFor(scene, n); return c.length <= n && new Set(c).size === c.length; }));
check("a small spot of its own colour gets a thread", coloursFor(picture(100, 100, (x, y) => (x > 0.45 && x < 0.55 && y > 0.45 && y < 0.55 ? [20, 160, 60] : [120 + 80 * x, 110 + 80 * x, 100 + 80 * y])), 6).some((h) => { const [r, g] = toLight(h); return g > r * 2.2; }));
{
  const s = sew({ ...shade, style: "threads", colours: ["#101010", "#808080", "#ffffff"], ...params("threads", { cloth: true }) }, {}, { cloth: "#ffffff" });
  check("the cloth shows where it has the picture's colour", letsClothShow({ ...shade, style: "threads", ...params("threads", { cloth: true }) }) && thread(s.st, -30, -20, -26, 20) < 0.5 * thread(sew({ ...shade, style: "threads", colours: ["#101010", "#808080", "#ffffff"] }).st, -30, -20, -26, 20));
}
{
  // a red disc on a plain backdrop, with a faint darker speck in the backdrop, on cloth that is a shade lighter than the backdrop
  const pic = picture(120, 80, (x, y) => (Math.hypot((x - 0.5) * 1.5, y - 0.5) < 0.25 ? [190, 40, 45] : Math.hypot((x - 0.1) * 1.5, y - 0.5) < 0.012 ? [70, 110, 116] : [116, 156, 160]));
  const on = (cloth, more) => sew({ ...pic, style: "threads", colours: ["#be282d", "#466e74", "#749ca0"], ...params("threads", { cloth, underlay: false }) }, {}, more).st, open = on(true, { cloth: "#7aa3a6" }), full = on(false, {});
  check("cloth a shade off the backdrop still shows, and a faint speck in it is not sewn", thread(full, -30, -20, -16, 20) > 200 && thread(open, -30, -20, -16, 20) === 0 && thread(open, -6, -6, 6, 6) > 100, [thread(full, -30, -20, -16, 20), thread(open, -30, -20, -16, 20), thread(open, -6, -6, 6, 6)].map(Math.round).join());
}
check("light, contrast and colour strength change the picture", (() => { const m = (look) => { const o = [0, 0, 0]; new Picture(scene, [sheet(60, 40)], null, look).mean(-20, -10, 3, o, 0); return o; }; const a = m({}), b = m({ light: 40 }), g = m({ colour: 0 }); return b[0] > a[0] && Math.abs(g[0] - g[2]) < 0.02 && a[2] - a[0] > 0.1; })());
{
  let seed = 3;
  const n = 1200, x = Float64Array.from({ length: n }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 40), y = Float64Array.from({ length: n }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 40), way = shortWay(x, y, n, [0, 0, 40, 40]);
  let d = 0;
  for (let i = 1; i < n; i++) d += Math.hypot(x[way[i]] - x[way[i - 1]], y[way[i]] - y[way[i - 1]]);
  check("the way through all dots visits each once", new Set(way).size === n);
  check("and is short", d < 0.7124 * Math.sqrt(n * 1600) * 1.12, (d / (0.7124 * Math.sqrt(n * 1600))).toFixed(3)); // (0.7124: what the shortest way through many random dots comes to)
}
const looks = photoLooks({ ...scene, colours: coloursFor(scene, 6) });
check("a small picture of every style", looks.length === PHOTO_STYLES.length && looks.every((l) => l.data.some((v, i) => i % 4 === 3 && v > 200)));
check("no setting of the picture has the name of a style's own", PHOTO_STYLES.every((s) => s.params.every((p) => !LOOK.params.some((q) => q.key === p.key))));
check("settings a person did not touch have their usual value", photoSettings({ ...shade, style: "lines" }).s.gap === PHOTO_STYLES.find((s) => s.id === "lines").params.find((p) => p.key === "gap").value);

console.log(failed ? `${failed} FAILED, ${passed} passed` : `all ${passed} checks passed`);
process.exit(failed ? 1 : 0);
