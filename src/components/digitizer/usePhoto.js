/**
 * A picture sewn as a photograph (lib/embroidery/stitch/photo): making the shape that carries it, choosing its threads, and changing how it is sewn. A part of
 * useDigitizer.js, which hands over the design's history, the engine and the picture on the table.
 */
import { useCallback, useEffect, useRef } from "react";
import { Areas } from "../../lib/digitizer/areas";
import { extractImage } from "../../lib/digitizer/image";
import { snapOf } from "../../lib/digitizer/convert";
import { makeObject } from "../../lib/digitizer/model";
import { packPicture, photoStyle } from "../../lib/embroidery/stitch/photo/index.js";
import { hexToRgb } from "../../lib/embroidery/thread/chart";

/** The longest side of the copy of the picture a design keeps (px): about a pixel for every stitch of a design as wide as a big hoop. */
const PHOTO_SIDE = 440;

/** The photograph made from the picture on the table, if there is one. */
export const pictureAsPhoto = (design) => design.objects.find((o) => o.photo && o.source === "image") || null;
const sameCrop = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const isDark = (hex) => { const c = hexToRgb(hex); return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b < 95; };

export function usePhoto({ hist, engine, refImage, lastTrace, paletteRef, settingsRef, traceInfo, crop, design, commit, coalesced, notify, show, placeShapes, unstamp }) {
  /** The picture as it is cropped now, as a design keeps it, with what the reader took for background marked as bare. Null when there is no picture. */
  const photoFromPicture = useCallback(async () => {
    const ref = hist.current.present.reference, img = refImage.current, lt = lastTrace.current;
    if (!ref || !img) return null;
    const { image, scale } = extractImage(img.canvas, ref.crop, PHOTO_SIDE);
    const off = new Set(paletteRef.current.filter((p) => p.background || (p.skipped && !p.sameAsCloth)).map((p) => p.index));
    let clear = false;
    for (let i = 3; i < image.data.length && !clear; i += 4) clear = image.data[i] < 128;
    if (lt && lt.holder === img && off.size) {
      const out = await engine.current.areas(lt.token).catch(() => null);
      if (out && !out.gone) {
        // everything that is not background, drawn over the copy: what stays empty is bare
        const areas = new Areas(out.list, out.near), c = document.createElement("canvas"), ctx = c.getContext("2d", { willReadFrequently: true });
        c.width = image.width; c.height = image.height;
        const k = scale / lt.scale;
        ctx.setTransform(k, 0, 0, k, (lt.crop.x - ref.crop.x) * scale, (lt.crop.y - ref.crop.y) * scale);
        areas.list.forEach((a, i) => { if (!off.has(a.color)) ctx.fill(areas.path(i), "evenodd"); });
        const mask = ctx.getImageData(0, 0, c.width, c.height).data;
        for (let i = 3; i < mask.length; i += 4) if (mask[i] < 128) image.data[i] = 0;
      }
    }
    const photo = packPicture(image);
    // a landscape is sewn to its edges; a person, a logo or a picture that was cut out already is not
    const whole = !clear && !(traceInfo && (traceInfo.person > 0 || traceInfo.kind !== "photo"));
    return { ...photo, look: photo.bare ? { whole } : {}, from: { x: ref.crop.x, y: ref.crop.y, w: ref.crop.w, h: ref.crop.h } };
  }, [hist, engine, refImage, lastTrace, paletteRef, traceInfo]);

  const threadsFor = useCallback((photo, n, use) => engine.current.photoColours(photo, n, snapOf(settingsRef.current), use), [engine, settingsRef]);

  /** Sew the picture as a photograph in this style: it takes the place of the shapes made from the picture. What was set before for a photograph of it stays. */
  const working = useRef(0);
  const sewAsPhoto = useCallback(async (styleId) => {
    const mine = ++working.current, style = photoStyle(styleId);
    try {
      const fresh = await photoFromPicture();
      if (!fresh || mine !== working.current) return;
      const old = pictureAsPhoto(hist.current.present), was = old && old.photo;
      const photo = { ...fresh, style: styleId, look: { ...fresh.look, ...(was && was.look) }, params: { ...(was && was.params) }, ink: (was && was.ink) || "#222222", ...(was && was.hand ? { hand: true, colours: was.colours, n: was.n } : { n: (was && was.n) || (style.colours ? style.colours.value : 8) }) };
      if (!photo.bare) delete photo.look.whole;
      if (!was && isDark(hist.current.present.fabricColor)) { photo.ink = "#ffffff"; photo.params = { oneline: { invert: true }, lines: { invert: true } }; }
      if (!photo.hand) photo.colours = await threadsFor(photo, photo.n, "sew");
      if (mine !== working.current) return;
      let id = null;
      commit((d) => {
        let ref = d.reference, objects = d.objects;
        if (!ref) return d;
        // sewn to its edges the picture must fit the hoop with them
        const w = ref.crop.w * ref.mmPerPx, h = ref.crop.h * ref.mmPerPx, k = photo.bare && !photo.look.whole ? 1 : Math.min(1, (d.hoop.w * 0.96) / w, (d.hoop.h * 0.96) / h);
        if (k < 1) { const next = { ...ref, mmPerPx: ref.mmPerPx * k, x: (-w * k) / 2, y: (-h * k) / 2 }; objects = placeShapes(objects, ref, next); ref = next; }
        const W = ref.crop.w * ref.mmPerPx, H = ref.crop.h * ref.mmPerPx, at = Math.max(0, objects.findIndex((o) => o.source === "image"));
        const o = { ...makeObject({ name: "Photo", kind: "photo", rings: [[[ref.x, ref.y], [ref.x + W, ref.y], [ref.x + W, ref.y + H], [ref.x, ref.y + H]]], fill: { type: "none", color: (photo.colours && photo.colours[0]) || photo.ink }, stroke: { type: "none" }, source: "image" }), photo };
        if (old) o.id = old.id;
        id = o.id;
        const rest = objects.filter((x) => x.source !== "image");
        rest.splice(Math.min(at, rest.length), 0, o);
        return unstamp({ ...d, reference: ref, objects: rest });
      });
      if (id) show([id]);
    } catch (e) {
      if (!e.stale) notify(e.message || "The picture could not be sewn as a photo.", "error");
    }
  }, [photoFromPicture, threadsFor, hist, commit, notify, show, placeShapes, unstamp]);

  /** Change something of a photograph; `look` and `params` are added to what is set. */
  const patchPhoto = useCallback((id, patch, how = "coalesce") => {
    const put = (o) => {
      if (o.id !== id || !o.photo) return o;
      const p = o.photo, params = { ...p.params };
      for (const [k, v] of Object.entries(patch.params || {})) params[k] = { ...params[k], ...v };
      return { ...o, photo: { ...p, ...patch, look: { ...p.look, ...patch.look }, params } };
    };
    (how === "coalesce" ? coalesced : commit)((d) => ({ ...d, objects: d.objects.map(put) }));
  }, [coalesced, commit]);

  /** Choose the threads of a photograph afresh: `n` of them. */
  const setPhotoColours = useCallback(async (id, n) => {
    patchPhoto(id, { n, hand: undefined });
    const o = hist.current.present.objects.find((x) => x.id === id);
    if (!o || !o.photo) return;
    try {
      const colours = await threadsFor(o.photo, n, id), now = hist.current.present.objects.find((x) => x.id === id);
      if (now && now.photo && now.photo.n === n && !now.photo.hand) patchPhoto(id, { colours });
    } catch (e) { if (!e.stale) notify(e.message, "error"); }
  }, [patchPhoto, threadsFor, hist, notify]);

  /** Change one thread of a photograph by hand: from then on its threads stay as they are when the picture is made lighter or darker. */
  const setPhotoColour = useCallback((id, i, hex) => {
    const o = hist.current.present.objects.find((x) => x.id === id);
    if (o && o.photo) patchPhoto(id, { hand: true, colours: o.photo.colours.map((c, k) => (k === i ? hex : c)) });
  }, [hist, patchPhoto]);

  // Another light or contrast asks for other threads, once the slider has rested a moment.
  const lookTimer = useRef(0);
  useEffect(() => () => clearTimeout(lookTimer.current), []);
  const setPhotoLook = useCallback((id, look) => {
    patchPhoto(id, { look });
    clearTimeout(lookTimer.current);
    lookTimer.current = setTimeout(() => {
      const o = hist.current.present.objects.find((x) => x.id === id);
      if (o && o.photo && !o.photo.hand) setPhotoColours(id, o.photo.n || 8);
    }, 260);
  }, [patchPhoto, setPhotoColours, hist]);

  // The picture was cropped: the photograph made from it follows.
  useEffect(() => {
    if (crop) return;
    const o = pictureAsPhoto(design);
    if (o && design.reference && refImage.current && !sameCrop(o.photo.from, design.reference.crop)) sewAsPhoto(o.photo.style);
  }, [crop, design.reference && design.reference.crop]); // eslint-disable-line react-hooks/exhaustive-deps

  /** As big as the hoop allows. True when there was a photograph to do it for. */
  const fitPhoto = useCallback(() => {
    if (!pictureAsPhoto(hist.current.present)) return false;
    commit((d) => {
      const ref = d.reference;
      if (!ref) return d;
      const w = ref.crop.w * ref.mmPerPx, h = ref.crop.h * ref.mmPerPx, k = Math.min((d.hoop.w * 0.96) / w, (d.hoop.h * 0.96) / h);
      const next = { ...ref, mmPerPx: ref.mmPerPx * k, x: (-w * k) / 2, y: (-h * k) / 2 };
      return { ...d, reference: next, objects: placeShapes(d.objects, ref, next) };
    });
    return true;
  }, [hist, commit, placeShapes]);

  const photoLooks = useCallback((photo) => engine.current.photoLooks(photo), [engine]);
  return { photoFromPicture, threadsFor, sewAsPhoto, patchPhoto, setPhotoColours, setPhotoColour, setPhotoLook, photoLooks, fitPhoto };
}
