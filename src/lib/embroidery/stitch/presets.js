/**
 * What a fabric asks of the stitching, and of the person at the machine. The numbers are defaults (an object can override any of them) and the usual starting points for that kind of
 * cloth, not laws: knits shrink and sink stitches so they get more underlay and more pull compensation, pile buries stitches so it gets heavier underlay, caps are stiff and curved so the
 * stitches are shorter, and leather tears along its needle holes so it gets few.
 *
 * `spacing` is counted as the trade counts it: the distance (mm) between two stitches that go the same way. The thread goes there and back, so a row (or a satin stitch) lies every half of
 * it: 0.40 is a row every 0.2 mm, which is what production files have, and what covers the cloth with a 40 weight thread.
 *
 * `before` is what the first five fabrics gave until December 2026, when `spacing` was the distance from one row to the very next. A design saved then is still sewn by it (see `sewing` in
 * engine.js), so these numbers must never change.
 *
 * `backing`, `topping`, `needle` and `note` are advice to print and show. Nothing is worked out from them.
 */
export const FABRICS = {
  woven: {
    label: "Woven (shirts, twill, cotton)",
    fill: { spacing: 0.4, stitchLen: 4, pullComp: 0.2, underlay: "auto" },
    satin: { spacing: 0.4, pullComp: 0.25, underlay: "auto" },
    backing: "Tear-away, one layer (cut-away for a dense design)", topping: "", needle: "75/11 sharp",
    before: { fill: { spacing: 0.4, stitchLen: 3.5, pullComp: 0.2, underlay: "auto" }, satin: { spacing: 0.3, pullComp: 0.25, underlay: "auto" } },
  },
  thin: {
    label: "Thin woven (silk, satin, lining)",
    fill: { spacing: 0.44, stitchLen: 3.6, pullComp: 0.2, underlay: "edge" },
    satin: { spacing: 0.42, pullComp: 0.22, underlay: "auto" },
    backing: "Light cut-away, or a fusible tear-away", topping: "", needle: "65/9 or 70/10 sharp", note: "Heavy fills pucker thin cloth: keep them small or open them up.",
  },
  heavy: {
    label: "Heavy woven (denim, canvas, workwear)",
    fill: { spacing: 0.4, stitchLen: 4.2, pullComp: 0.18, underlay: "auto" },
    satin: { spacing: 0.4, pullComp: 0.22, underlay: "auto" },
    backing: "Tear-away, one layer", topping: "", needle: "80/12 sharp, 90/14 for the heaviest",
  },
  knit: {
    label: "Knit (T-shirts, jersey)",
    fill: { spacing: 0.42, stitchLen: 3.6, pullComp: 0.35, underlay: "edge+tatami" },
    satin: { spacing: 0.4, pullComp: 0.4, underlay: "auto" },
    backing: "Cut-away, one layer", topping: "", needle: "75/11 ballpoint", note: "Do not stretch the shirt in the hoop.",
    before: { fill: { spacing: 0.42, stitchLen: 3.2, pullComp: 0.35, underlay: "edge+tatami" }, satin: { spacing: 0.32, pullComp: 0.4, underlay: "auto" } },
  },
  pique: {
    label: "Piqué (polo shirts)",
    fill: { spacing: 0.4, stitchLen: 3.6, pullComp: 0.35, underlay: "edge+tatami" },
    satin: { spacing: 0.4, pullComp: 0.38, underlay: "auto" },
    backing: "Cut-away, one layer", topping: "Water-soluble film, for small letters", needle: "75/11 ballpoint",
  },
  stretch: {
    label: "Stretch sportswear (spandex, performance)",
    fill: { spacing: 0.44, stitchLen: 3.4, pullComp: 0.4, underlay: "edge+tatami" },
    satin: { spacing: 0.42, pullComp: 0.42, underlay: "auto" },
    backing: "Light cut-away mesh, one or two layers", topping: "", needle: "70/10 or 75/11 ballpoint", note: "Large dense fills pull this cloth out of shape.",
  },
  knitwear: {
    label: "Knitwear (sweaters, beanies)",
    fill: { spacing: 0.38, stitchLen: 4, pullComp: 0.4, underlay: "edge+tatami" },
    satin: { spacing: 0.38, pullComp: 0.45, underlay: "auto" },
    backing: "Cut-away, one layer", topping: "Water-soluble film", needle: "75/11 ballpoint", note: "Thin strokes sink between the stitches of the wool: 1.5 mm and wider holds.",
  },
  fleece: {
    label: "Fleece (hoodies, sweatshirts)",
    fill: { spacing: 0.4, stitchLen: 4, pullComp: 0.35, underlay: "edge+tatami" },
    satin: { spacing: 0.38, pullComp: 0.4, underlay: "auto" },
    backing: "Cut-away, one layer", topping: "Water-soluble film", needle: "75/11 ballpoint, 90/14 for the heaviest",
  },
  towel: {
    label: "Towel (terry and other pile)",
    fill: { spacing: 0.4, stitchLen: 4, pullComp: 0.4, underlay: "edge+tatami" },
    satin: { spacing: 0.36, pullComp: 0.4, underlay: "auto" },
    backing: "Tear-away or wash-away, one layer", topping: "Water-soluble film", needle: "75/11 ballpoint",
    before: { fill: { spacing: 0.45, stitchLen: 3.8, pullComp: 0.4, underlay: "edge+tatami" }, satin: { spacing: 0.36, pullComp: 0.4, underlay: "auto" } },
  },
  velvet: {
    label: "Velvet and corduroy",
    fill: { spacing: 0.4, stitchLen: 4, pullComp: 0.3, underlay: "edge+tatami" },
    satin: { spacing: 0.38, pullComp: 0.35, underlay: "auto" },
    backing: "Cut-away, one layer", topping: "Water-soluble film", needle: "75/11 sharp", note: "The hoop leaves a mark: hoop the backing alone and fix the cloth on top of it.",
  },
  cap: {
    label: "Cap (structured, curved)",
    fill: { spacing: 0.38, stitchLen: 3.4, pullComp: 0.2, underlay: "edge+tatami" },
    satin: { spacing: 0.38, pullComp: 0.25, underlay: "auto" },
    backing: "Stiff tear-away; cut-away for a soft cap", topping: "", needle: "80/12 sharp", note: "Sew from the middle outwards and from the bottom up, so the cap does not ripple.",
    before: { fill: { spacing: 0.38, stitchLen: 2.8, pullComp: 0.2, underlay: "edge+tatami" }, satin: { spacing: 0.3, pullComp: 0.25, underlay: "auto" } },
  },
  nylon: {
    label: "Nylon (jackets, bags)",
    fill: { spacing: 0.46, stitchLen: 3.6, pullComp: 0.2, underlay: "edge" },
    satin: { spacing: 0.44, pullComp: 0.25, underlay: "auto" },
    backing: "Light cut-away", topping: "", needle: "70/10 or 75/11 sharp", note: "The cloth is slippery and puckers: a firm hoop and a light design.",
  },
  leather: {
    label: "Leather and vinyl (few holes)",
    fill: { spacing: 0.5, stitchLen: 4.2, pullComp: 0.1, underlay: "none" },
    satin: { spacing: 0.48, pullComp: 0.1, underlay: "none" },
    backing: "Cut-away, one layer", topping: "", needle: "80/12 sharp, 90/14 for thick leather", note: "Every hole stays: no small letters, and no sewing over the same line twice.",
    before: { fill: { spacing: 0.5, stitchLen: 3.8, pullComp: 0.1, underlay: "none" }, satin: { spacing: 0.4, pullComp: 0.1, underlay: "none" } },
  },
  patch: {
    label: "Patch (twill, felt)",
    fill: { spacing: 0.4, stitchLen: 4.2, pullComp: 0.15, underlay: "auto" },
    satin: { spacing: 0.38, pullComp: 0.2, underlay: "auto" },
    backing: "Stiff tear-away, two layers", topping: "", needle: "75/11 sharp",
  },
  lace: {
    label: "No cloth (lace on soluble film)",
    fill: { spacing: 0.4, stitchLen: 3, pullComp: 0.1, underlay: "edge+tatami" },
    satin: { spacing: 0.4, pullComp: 0.15, underlay: "center+edge" },
    backing: "Heavy water-soluble film, two layers", topping: "", needle: "75/11 sharp", note: "The film washes away: every part of the design must be sewn onto another part.",
  },
};

export const DEFAULT_FABRIC = "woven";

/**
 * The stitching a fabric asks for by the rules a design is sewn by: { fill, satin }. (For a fabric that came later than the old rules, its own numbers put the way those rules count: a fill
 * the same, a satin three quarters.)
 */
export function fabricValues(id, sewing = 2) {
  const f = FABRICS[id] || FABRICS[DEFAULT_FABRIC];
  if (sewing >= 2) return f;
  return f.before || { fill: f.fill, satin: { ...f.satin, spacing: Math.round(f.satin.spacing * 75) / 100 } };
}

/** What to put under and over the cloth and which needle to use, as lines: [["Backing", "..."], ...]. */
export function fabricAdvice(id) {
  const f = FABRICS[id];
  return f ? [["Backing", f.backing], ["On top", f.topping], ["Needle", f.needle], ["Mind", f.note]].filter(([, text]) => text) : [];
}

/** The thread's own width, used only for drawing and for the coverage check (mm). */
export const THREAD_MM = 0.38;
