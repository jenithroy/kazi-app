/**
 * The letters of a text: where they come from (a font of the computer, thread letters, an alphabet of the person's own), and the "Move letters" tool, which moves, turns and sizes single ones.
 * What is changed by hand is kept on the text (text.letters, see lettering.js), so the words can still be changed.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { joinsLetters, layLetters, layText, ownGlyphs, seenLetters } from "../../lib/digitizer/lettering";
import { lettersKey, linesOf } from "../../lib/digitizer/text";
import { tidy } from "../../lib/digitizer/words";
import { centreRings, makeObject, objectMatrix } from "../../lib/digitizer/model";
import { bboxOf, invertMatrix } from "../../lib/embroidery/geometry/poly.js";

const NONE = { dx: 0, dy: 0, turn: 0, size: 100 };

export function useLetters({ hist, kept, commit, live, begin, end, force, notify, selection, setSelection, tool, setTool, retext, flush }) {
  const [chosen, setChosen] = useState([]), waiting = useRef(null);
  const obj = tool === "letters" && selection.length === 1 ? hist.current.present.objects.find((o) => o.id === selection[0]) || null : null, text = obj && obj.text && !obj.locked ? obj.text : null;
  const at = text && kept.current.get(lettersKey(text));

  // The letters one by one: those of a font have to be drawn first.
  useEffect(() => {
    if (!text || at) return;
    const key = lettersKey(text);
    if (waiting.current === key) return;
    waiting.current = key;
    linesOf(text, hist.current.present.alphabets).then(({ lines }) => { kept.current.set(key, lines); waiting.current = null; force(); }, (e) => { waiting.current = null; notify(`The letters could not be drawn: ${e.message}`, "error"); setTool("select"); });
  }, [text, at, hist, kept, force, notify, setTool]);
  useEffect(() => { if (tool === "letters" && !text) setTool("select"); }, [tool, text, setTool]);
  useEffect(() => { setChosen([]); }, [obj && obj.id, tool, text && text.value]); // eslint-disable-line react-hooks/exhaustive-deps

  const letters = useMemo(() => {
    if (!at || !text) return null;
    const names = seenLetters(text);
    return layLetters(at, text).map((l) => ({ ...l, name: names[l.n] || "", box: bboxOf(l.rings), change: (text.letters && text.letters[l.n]) || null }));
  }, [at, text]);

  /** The text with other changes on some letters: `how(change, n)` gives the new one. */
  const altered = useCallback((o, ns, how) => {
    const all = { ...(o.text.letters || {}) };
    for (const n of ns) { const c = tidy(how({ ...NONE, ...all[n] }, n)); if (c) all[n] = c; else delete all[n]; }
    const next = { ...o.text, letters: Object.keys(all).length ? all : undefined }, lines = kept.current.get(lettersKey(next));
    if (!lines) return o;
    const laid = layText(lines, next);
    return { ...o, text: next, rings: laid.fixed ? laid.rings : centreRings(laid.rings).rings };
  }, [kept]);
  const put = useCallback((ns, how, as = commit) => {
    const id = obj && obj.id;
    if (id && ns.length) as((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id && o.text ? altered(o, ns, how) : o)) }), "coalesce");
  }, [obj, commit, altered]);

  const choose = useCallback((ns, more) => setChosen((now) => (more ? [...now.filter((n) => !ns.includes(n)), ...ns.filter((n) => !now.includes(n))] : ns)), []);
  const change = useCallback((patch) => { flush(); put(chosen, (c) => ({ ...c, ...patch })); }, [put, chosen, flush]);
  const nudge = useCallback((dx, dy) => put(chosen, (c) => ({ ...c, dx: c.dx + dx, dy: c.dy + dy })), [put, chosen]);
  const reset = useCallback((all) => { flush(); put(all ? Object.keys((obj && obj.text && obj.text.letters) || {}).map(Number) : chosen, () => NONE); }, [put, chosen, obj, flush]);
  const next = useCallback((by) => { if (letters && letters.length) setChosen((now) => { const i = letters.findIndex((l) => l.n === now[now.length - 1]); return [letters[(i + by + letters.length) % letters.length].n]; }); }, [letters]);

  /* A drag on the canvas: the letters as they were when it began, and what the pointer does to them. */
  const drag = useRef(null);
  const hooks = useMemo(() => ({
    choose,
    start: () => { if (!obj) return false; begin(); drag.current = { id: obj.id, was: obj }; return true; },
    live: (ns, how) => { const g = drag.current; if (g) live((d) => ({ ...d, objects: d.objects.map((o) => (o.id === g.id ? altered(g.was, ns, how) : o)) })); },
    done: () => { if (drag.current) { drag.current = null; end(); } },
    other: (id) => { setSelection([id]); },
  }), [choose, obj, begin, live, end, altered, setSelection]);

  const open = useCallback((id) => { if (id) setSelection([id]); setTool("letters"); }, [setSelection, setTool]);

  /** Every letter a shape of its own, with the letter as its name (its dots and accents with it). */
  const split = useCallback(async (o) => {
    const key = lettersKey(o.text), lines = kept.current.get(key) || (await linesOf(o.text, hist.current.present.alphabets)).lines, names = seenLetters(o.text), m = objectMatrix(o);
    const out = layLetters(lines, o.text).filter((l) => l.rings.length).map((l) => ({ ...makeObject({ ...o, name: names[l.n] || o.name, kind: "shape", text: undefined, transform: undefined, rings: l.rings.map((r) => r.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]])) }), ...(o.open ? { open: true } : {}) }));
    return out.length > 1 ? out : null;
  }, [kept, hist]);

  const tools = useMemo(() => ({ open, choose, change, nudge, reset, next, split }), [open, choose, change, nudge, reset, next, split]);
  const view = useMemo(() => (letters && obj ? { id: obj.id, list: letters, chosen, matrix: objectMatrix(obj), inverse: invertMatrix(objectMatrix(obj)), joined: joinsLetters(obj.text) } : null), [letters, obj, chosen]);
  return { view, tools, hooks, retext, own: text && ownGlyphs(text.font) };
}
