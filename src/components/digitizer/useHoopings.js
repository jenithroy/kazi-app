/**
 * A design sewn in several places of a smaller hoop (lib/digitizer/hoopings.js), as the page sees it: which hoop is asked for (`settings.split` of the design), the parts as they are sewn,
 * made again when the design has changed, and which of them is on the stage.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { engineDesign } from "../../lib/digitizer/model";
import { summarize } from "../../lib/digitizer/stats";
import { evenly, movedHoop } from "../../lib/digitizer/hoopings";

export function useHoopings({ engine, design, stitches, stale, soon, commit }) {
  const { w, h, xs, ys } = design.settings?.split || {};
  const [moving, setMoving] = useState(false); // the hoops can be dragged on the cloth
  const [made, setMade] = useState(null); // { hoop, cut, crosses, places, for: design }
  const [error, setError] = useState(null);
  const [shown, setShown] = useState(0); // 0: the whole design; 1, 2 ...: that part
  const asked = w > 0 && h > 0 && design.objects.some((o) => o.visible) && !stitches?.imported;
  const current = !!made && made.for === design && made.hoop.w === w && made.hoop.h === h;

  // The design itself is sewn first: most of what the parts need is then at hand. Away from the player (`soon` is false) they wait until the person has stopped changing things.
  useEffect(() => {
    if (!asked || current || stale || !stitches) return undefined;
    let off = false;
    const t = setTimeout(() => {
      engine.current.parts(engineDesign(design), { w, h, xs, ys }).then((res) => {
        if (off) return;
        setMade({ ...res, for: design, places: res.places.map((p) => ({ ...p, summary: summarize(p.flat, p.threads, { stops: p.stops }) })) });
        setError(null);
      }, (e) => { if (!off && !e.stale) setError(e.message || "The parts could not be worked out."); });
    }, soon ? 0 : 1200);
    return () => { off = true; clearTimeout(t); };
  }, [engine, design, stitches, stale, asked, current, w, h, xs, ys, soon]);

  const parts = asked ? made : null, many = !!parts && parts.places.length > 1, one = many && shown ? parts.places[shown - 1] : null;
  const part = useMemo(() => (one ? { flat: one.flat, threads: one.threads, stops: one.stops, for: parts.for } : null), [one, parts]);
  /** Ask for the parts for a hoop of this size, or for none. */
  const settingsFor = useCallback((hoop) => ({ ...design.settings, split: hoop ? { w: hoop.w, h: hoop.h } : undefined }), [design]);
  /** The hoops by hand. (Where they are now is what the parts were last made for.) */
  const at = parts && parts.box ? parts : null, put = useCallback((patch) => commit((d) => (d.settings?.split ? { ...d, settings: { ...d.settings, split: { ...d.settings.split, ...patch } } } : d)), [commit]);
  const byHand = useMemo(() => ({
    moving: moving && many, own: !!(xs || ys), across: at ? at.xs.length : 0, down: at ? at.ys.length : 0, setMoving,
    /** Where all hoops stand while the one in column i, row j is pulled to (x, y). */
    pulled: (i, j, x, y) => ({ xs: movedHoop(at.xs, i, x, at.box[0], at.box[2], at.hoop.w), ys: movedHoop(at.ys, j, y, at.box[1], at.box[3], at.hoop.h) }),
    drop: (to) => put({ xs: to.xs, ys: to.ys }),
    count: (key, n) => { if (at) put(key === "xs" ? { xs: evenly(n, at.box[0], at.box[2], at.hoop.w), ys: at.ys } : { xs: at.xs, ys: evenly(n, at.box[1], at.box[3], at.hoop.h) }); },
    auto: () => put({ xs: undefined, ys: undefined }),
    turn: () => put({ w: h, h: w, xs: undefined, ys: undefined }),
  }), [moving, many, xs, ys, at, put, w, h]);
  useEffect(() => { if (!asked) setMoving(false); }, [asked]);
  return { parts, partsReady: !asked || current, partsError: asked && !current ? error : null, inParts: many, shownPart: one ? shown : 0, setShownPart: setShown, part, partSettings: settingsFor, byHand };
}
