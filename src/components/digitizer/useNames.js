/** Two things done with words in a window of their own: one file for every name of a list (names.js), and shapes kept as the letters of an alphabet (myLetters.js). */
import { useCallback, useMemo, useRef, useState } from "react";
import { designFor, fileNames, listFile } from "../../lib/digitizer/names";
import { breakApart, engineDesign, worldRings } from "../../lib/digitizer/model";
import { downloadBlob, fileSafe } from "../../lib/digitizer/image";
import { FORMAT_CHOICES } from "../../lib/digitizer/formatsInfo";
import { buildFile } from "../../lib/digitizer/exporter";
import { glyphsFrom, letterPieces, saveAlphabet } from "../../lib/digitizer/myLetters";
import { ringsOf } from "../../lib/digitizer/text";
import { summarize } from "../../lib/digitizer/stats";
import { zipFiles } from "../../lib/digitizer/zip";

export function useNames({ hist, engine, forFile, notify, createText }) {
  const [open, setOpen] = useState(null); // null | { what: "names", ids } | { what: "letters", pieces }
  const [state, setState] = useState(null); // while the files are made: { at, of, name }; after: { done: { file, count, notes } }
  const run = useRef(0);
  const close = useCallback(() => { run.current++; setOpen(null); setState(null); }, []);

  /** The chosen texts, in the order they are sewn: the first takes the first words of every line. */
  const openNames = useCallback((ids) => {
    const texts = hist.current.present.objects.filter((o) => ids.includes(o.id) && o.text && !o.locked).map((o) => o.id);
    if (!texts.length) { notify("Choose the words that change from name to name first."); return; }
    setState(null);
    setOpen({ what: "names", ids: texts });
  }, [hist, notify]);

  const makeNames = useCallback(async (rows, { format, most, stay, only }) => {
    const mine = ++run.current, design = hist.current.present, ids = open.ids, names = fileNames(rows), ext = FORMAT_CHOICES.find((f) => f.id === format)?.label.toLowerCase() || format;
    const files = [], lines = [], small = [], tiny = [], big = [], missing = new Set(), made = new Date();
    setState({ at: 0, of: rows.length, name: names[0] });
    try {
      for (let i = 0; i < rows.length; i++) {
        setState({ at: i, of: rows.length, name: names[i] });
        const one = await designFor(design, ids, rows[i], { lay: ringsOf, most, stay, only });
        if (run.current !== mine) return;
        const res = await engine.current.alone(engineDesign(one.design));
        if (run.current !== mine) return;
        const st = forFile(res), sum = summarize(st.flat, st.threads, { stops: st.stops });
        if (!sum.stitches) { lines.push({ file: "", words: rows[i].join(" "), width: 0, height: 0, stitches: 0, colours: 0, note: "nothing to sew: no file" }); continue; }
        const f = await buildFile(format, { ...one.design, name: names[i] }, st), w = sum.bounds[2] - sum.bounds[0], h = sum.bounds[3] - sum.bounds[1], over = w > design.hoop.w + 0.05 || h > design.hoop.h + 0.05;
        files.push({ name: f.filename, bytes: new Uint8Array(await f.blob.arrayBuffer()) });
        if (one.tiny) tiny.push(names[i]); else if (one.small < 0.995) small.push(names[i]);
        if (over) big.push(names[i]);
        one.missing.forEach((ch) => missing.add(ch));
        const note = [one.small < 0.995 && `letters at ${Math.round(one.small * 100)} %`, one.tiny && "too small to read", over && "bigger than the hoop", one.missing.length && `left out: ${one.missing.join(" ")}`].filter(Boolean).join("; ");
        lines.push({ file: f.filename, words: rows[i].join(" "), width: w.toFixed(1), height: h.toFixed(1), stitches: sum.stitches, colours: sum.colours ?? st.threads.length, note });
      }
      if (run.current !== mine) return;
      if (!files.length) { setState(null); notify("There was nothing to sew in any of them.", "error"); return; }
      const alone = files.length === 1 && rows.length === 1, file = alone ? files[0].name : `${fileSafe(design.name)} names ${ext}.zip`;
      downloadBlob(new Blob([alone ? files[0].bytes : zipFiles([...files, { name: "list.csv", bytes: listFile(lines) }], made)], { type: alone ? "application/octet-stream" : "application/zip" }), file);
      setState({ done: { file, count: files.length, small, tiny, big, missing: [...missing], empty: rows.length - files.length } });
    } catch (e) {
      if (run.current !== mine) return;
      setState(null);
      notify(`The files could not be made: ${e.message}`, "error");
    }
  }, [open, hist, engine, forFile, notify]);
  const stop = useCallback(() => { run.current++; setState(null); }, []);

  const openLetters = useCallback((ids) => {
    const shapes = hist.current.present.objects.filter((o) => ids.includes(o.id) && !o.open && !o.photo && !o.text).flatMap((o) => breakApart(o)).map((o) => ({ rings: worldRings(o) })), pieces = letterPieces(shapes);
    if (!pieces.length) { notify("Choose the filled shapes that are the letters first. Lines cannot be used."); return; }
    if (pieces.length > 200) { notify("That is more than 200 pieces. Choose only the shapes that are letters.", "error"); return; }
    setOpen({ what: "letters", pieces });
  }, [hist, notify]);
  /** Keep them: `named[i]` is the letter piece i is. `write`: put words in this lettering on the cloth, as high as the letters were. */
  const keepAsLetters = useCallback((named, { id, label, write }) => {
    const { glyphs, cap } = glyphsFrom(open.pieces, named), count = Object.keys(glyphs).length, saved = count && saveAlphabet({ id, label, glyphs });
    if (!saved) { notify("Type under the shapes which letters they are.", "error"); return false; }
    close();
    notify(saved.kept ? `${count} ${count === 1 ? "letter is" : "letters are"} in “${saved.alphabet.label}” now. It is in the font list of all words.` : `The browser would not keep “${saved.alphabet.label}”: it is there until the page is closed.`, saved.kept ? undefined : "error");
    if (write) createText(0, 0, { value: named.filter(Boolean).join("").slice(0, 24), font: saved.alphabet.id, size: Math.max(3, Math.min(200, Math.round(cap * 10) / 10)), bold: false });
    return true;
  }, [open, close, notify, createText]);

  return useMemo(() => ({ open, state, close, stop, openNames, makeNames, openLetters, keepAsLetters }), [open, state, close, stop, openNames, makeNames, openLetters, keepAsLetters]);
}
