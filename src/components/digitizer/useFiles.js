/**
 * Other files put into the design that is open: a drawing (SVG) with its own exact outlines, a design saved from this page, or a machine file, whose stitches stay as they are and can be moved
 * one by one. What is added is one group in the middle of the hoop, and one step to undo.
 */
import { useCallback, useMemo, useRef } from "react";
import { svgObjects } from "../../lib/digitizer/svgShapes";
import { stitchShapes } from "../../lib/digitizer/draw";
import { boxOfObjects, moveObject, newId, parseDesign } from "../../lib/digitizer/model";
import { fileSafe } from "../../lib/digitizer/image";

export const ADD_TYPES = ".svg,image/svg+xml,.json,application/json,.dst,.pes,.pec,.exp,.jef,.vp3,.xxx,.u01";
const TOO_BIG = 12e6; // bytes: a drawing or a design is a few hundred thousand

/** What of a drawing could not be made into shapes, in words; "" when all of it was. */
export function leftOut({ text, pictures, other, many }) {
  const list = [text && `${text} ${text === 1 ? "piece" : "pieces"} of text (turn it into paths in the program it was drawn with)`, pictures && `${pictures} ${pictures === 1 ? "picture" : "pictures"} inside it`, other && `${other} ${other === 1 ? "part" : "parts"} without an outline`].filter(Boolean);
  return `${list.length ? ` Left out: ${list.join(", ")}.` : ""}${many ? " It has thousands of shapes: only the first 4000 were taken." : ""}`;
}

export function useFiles({ hist, loadFormats, flatten, put, addDesign, commit, notify, refImage, unstamp, show, setSelection, setMode }) {
  const picker = useRef(null);

  const addFile = useCallback(async (file) => {
    try {
      if (!file) return;
      if (file.size > TOO_BIG) throw new Error("That file is too big to be a drawing or a design.");
      const name = fileSafe(file.name.replace(/\.[^.]+$/, ""), "Drawing"), said = "They move as one; Ctrl+Shift+G takes them apart.", together = (objects) => { const g = objects.length > 1 ? newId() : undefined; return g ? objects.map((o) => ({ ...o, group: g })) : objects; };
      if (/\.json$/i.test(file.name) || file.type === "application/json") { const text = await file.text(); parseDesign(text); addDesign(text); return; }
      if (/\.svg$/i.test(file.name) || file.type === "image/svg+xml") {
        const made = svgObjects(await file.text(), { hoop: hist.current.present.hoop, name });
        if (!made.objects.length) throw new Error(`There are no outlines in that drawing.${leftOut(made.left)}`);
        put(together(made.objects));
        notify(`Added ${made.objects.length} shape${made.objects.length === 1 ? "" : "s"} from the drawing.${made.objects.length > 1 ? ` ${said}` : ""}${made.ground ? " Its plain background was left out." : ""}${leftOut(made.left)}`);
        return;
      }
      const { readPattern, formatForFilename } = await loadFormats(), id = formatForFilename(file.name);
      if (!id) throw new Error("Add a drawing (SVG), a design saved from this page, or a machine file such as DST or PES.");
      const pattern = readPattern(id, new Uint8Array(await file.arrayBuffer())), list = stitchShapes(flatten(pattern.stitches), pattern.threads, name);
      if (!list.length) throw new Error("There are no stitches in that file.");
      const b = boxOfObjects(list), at = list.map((o) => moveObject(o, -(b[0] + b[2]) / 2, -(b[1] + b[3]) / 2));
      put(together(at));
      notify(`Added the stitches of ${file.name}, exactly as they are.${pattern.colorsFromFile === false ? " The file has no thread colours: choose them." : ""} Turn and move it, but making it bigger or smaller changes how close the stitches lie.`);
    } catch (e) { notify(e.message || "That file could not be added.", "error"); }
  }, [hist, loadFormats, flatten, put, addDesign, notify]);

  /** Ask for a file and add it. */
  const pickToAdd = useCallback(() => {
    const el = picker.current || (picker.current = document.createElement("input"));
    el.type = "file"; el.accept = ADD_TYPES; el.value = "";
    el.onchange = () => addFile(el.files && el.files[0]);
    el.click();
  }, [addFile]);

  /** The picture on the table is itself a drawing: its shapes are made from its own outlines, not read from the picture of it. */
  const useOutlines = useCallback(() => {
    const img = refImage.current, ref = hist.current.present.reference;
    if (!img || !img.svg || !ref) return;
    try {
      const made = svgObjects(img.svg, { name: fileSafe(img.name, "Drawing"), at: { x: ref.x - ref.crop.x * ref.mmPerPx, y: ref.y - ref.crop.y * ref.mmPerPx, w: ref.srcW * ref.mmPerPx } });
      if (!made.objects.length) throw new Error(`There are no outlines in that drawing.${leftOut(made.left)}`);
      commit((d) => unstamp({ ...d, objects: [...d.objects.filter((o) => o.source !== "image"), ...made.objects.map((o) => ({ ...o, source: "hand" }))] }));
      show([]); setSelection([]); setMode("design");
      notify(`${made.objects.length} shapes with the drawing's own outlines.${leftOut(made.left)} Convert again brings back the shapes read from the picture.`);
    } catch (e) { notify(e.message || "That drawing could not be used.", "error"); }
  }, [hist, refImage, commit, unstamp, show, setSelection, setMode, notify]);

  return useMemo(() => ({ addFile, pickToAdd, useOutlines }), [addFile, pickToAdd, useOutlines]);
}
