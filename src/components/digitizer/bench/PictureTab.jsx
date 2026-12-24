/**
 * The Picture tab: is it a logo or a photo (with the result of both to look at), its colours, its size and crop, the threads there are. The finer choices are folded away. The result
 * stays on the canvas all the time; the picture itself is only on top while it is being placed or cropped.
 */
import { useEffect, useState } from "react";
import { Group } from "../Controls";
import ThreadsGroup from "../Threads";
import { ColourRows, ColoursFound, ConvertAgain, ConvertNotes, ConvertToggles, KindRow, OwnOutlines, PictureLight, PicturePlace, pictureFacts, usePictureLooks } from "../PicturePanel";
import { Look } from "../PhotoPanel";
import { pictureAsPhoto } from "../usePhoto";
import { PHOTO_STYLES } from "../../../lib/embroidery/stitch/photo/index.js";
import { buildPreview } from "../../../lib/digitizer/exporter";
import { isTuned } from "../../../lib/digitizer/tune";
import { CropIcon } from "./benchIcons";
import { meantNow } from "./meant";
import { Fold } from "./parts";

const lately = new Map(); // the design sewn as shapes, small, by the picture it was made from: it stays to look at while the picture is sewn as a photo

/** The design as it is sewn now, small, while it is made of shapes. */
function useShapesLook(api, pic, asPhoto) {
  const [, redraw] = useState(0), { sewn, stale, design, converting } = api;
  useEffect(() => {
    if (!pic || asPhoto || !sewn || stale || converting || !design.objects.some((o) => o.source === "image")) return undefined;
    let on = true;
    const t = setTimeout(async () => {
      try {
        const wide = Math.max(20, api.summary?.widthMm || 100, api.summary?.heightMm || 0);
        const p = await buildPreview(design, sewn, { fabricColor: design.fabricColor, pxPerMm: Math.min(4, 260 / wide), marginMm: 1 });
        if (!on) return;
        lately.delete(pic); lately.set(pic, p.canvas);
        if (lately.size > 4) lately.delete(lately.keys().next().value);
        redraw((n) => n + 1);
      } catch { /* the name of the choice is enough */ }
    }, 250);
    return () => { on = false; clearTimeout(t); };
  }, [pic, asPhoto, sewn, stale, converting]); // eslint-disable-line react-hooks/exhaustive-deps
  return pic ? lately.get(pic) : null;
}

/** One way to sew the picture, with how it comes out. (Not inside PictureTab: React would take it off the page and put a new one back at every move of the picture, and its look would flicker.) */
function Way({ on, off, title, text, pic, cloth, pick }) {
  return (
    <button type="button" className={`dz-pick dzb-way${on ? " is-on" : ""}`} aria-pressed={on} disabled={off} onClick={() => { if (!on) pick(); }}>
      <Look pic={pic} cloth={cloth} />
      <b>{title}</b><small>{text}</small>
    </button>
  );
}

export default function PictureTab({ api, pickFile, tryExample, onPlace }) {
  const { design, hasImage, converting } = api;
  const f = pictureFacts(api), asPhoto = pictureAsPhoto(design), looks = usePictureLooks(api), shapes = useShapesLook(api, f && f.ref.pic, !!asPhoto);
  if (!f) {
    return (
      <>
        <div className="dz-first">
          <h3>Start with a picture</h3>
          <p>Drop it anywhere on the page, paste it with Ctrl+V, or choose a file.</p>
          <div className="dz-actions">
            <button type="button" className="kb-btn kb-btn--primary" onClick={pickFile}>Choose a picture</button>
            <button type="button" className="kb-btn kb-btn--ghost" onClick={tryExample}>Try the Kazi logo</button>
          </div>
        </div>
        <ThreadsGroup api={api} />
      </>
    );
  }
  const style = asPhoto ? asPhoto.photo.style : PHOTO_STYLES[0].id, off = !hasImage || converting;
  const { who } = meantNow(api), open = who.length === 1 && who[0].photo, where = api.bench.narrow ? "under Stitch" : "on the right";
  return (
    <>
      <Group title="Logo or photo?" data-tour="ways">
        <div className="dzb-ways" role="group" aria-label="Logo or photo">
          <Way on={!asPhoto} off={off} cloth={design.fabricColor} title="Logo or drawing" text="Clean shapes in flat colours" pic={shapes} pick={() => api.runConvert({})} />
          <Way on={!!asPhoto} off={off} cloth={design.fabricColor} title="Photo" text="Thread follows light and dark" pic={looks && looks.get(style)} pick={() => api.sewAsPhoto(style)} />
        </div>
        {asPhoto && <p className="dz-hint">{open ? `Its four styles and its threads are ${where}.` : `Press the photo on the canvas: its styles and threads are ${where}.`}</p>}
      </Group>

      {!asPhoto && (
        <Group title="Colours and detail">
          <OwnOutlines api={api} />
          <ColourRows api={api} />
          {api.palette.length > 0 && <ColoursFound api={api} />}
          <ConvertNotes api={api} f={f} />
        </Group>
      )}

      <Group title="Size">
        <PicturePlace api={api} pickFile={pickFile} f={f} />
        <button type="button" className="kb-btn kb-btn--ghost" disabled={!hasImage} onClick={onPlace} title="Drag the picture or its corners on the canvas"><CropIcon size={15} />Move it by hand</button>
      </Group>

      <ThreadsGroup api={api} />

      {!asPhoto && <Fold api={api} id="light" title="Light and contrast" note={isTuned(api.settings) ? "Changed" : null}><PictureLight api={api} /></Fold>}

      {!asPhoto && (
        <Fold api={api} id="convert" title="More choices">
          <KindRow api={api} />
          <ConvertToggles api={api} f={f} />
          <ConvertAgain api={api} />
        </Fold>
      )}
    </>
  );
}
