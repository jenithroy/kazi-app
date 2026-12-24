/**
 * How a picture is sewn as a photograph: `PhotoStyles` is the row of buttons that show the picture itself, sewn small in every style; the panel (for the selected
 * photograph) adds what can be set for the style in use, its threads, and the picture's light and contrast.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ColorField, Group, Row, Slider } from "./Controls";
import StitchSettings from "./StitchSettings";
import { LOOK, PHOTO_STYLES, photoSettings } from "../../lib/embroidery/stitch/photo/index.js";

/** A small picture (a canvas or raw pixels) in a card. It is drawn before the card is painted, so there is no moment without a picture in it. */
export function Look({ pic, cloth }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !pic) return;
    c.width = pic.width; c.height = pic.height;
    const g = c.getContext("2d");
    if (pic.data) g.putImageData(new ImageData(pic.data, pic.width, pic.height), 0, 0); else g.drawImage(pic, 0, 0);
  }, [pic]);
  return pic ? <canvas ref={ref} className="dz-look" style={{ background: cloth }} aria-hidden="true" /> : <span className="dz-look dz-look--none" aria-hidden="true" />;
}

export function PhotoStyles({ looks, cloth, value, onPick, disabled }) {
  return (
    <div className="dz-looks" role="group" aria-label="Sew it as">
      {PHOTO_STYLES.map((s) => (
        <button key={s.id} type="button" className={`dz-pick${s.id === value ? " is-on" : ""}`} aria-pressed={s.id === value} disabled={disabled} title={s.hint} onClick={() => onPick(s.id)}>
          <Look pic={looks && looks.get(s.id)} cloth={cloth} />
          <span>{s.label}</span>
        </button>
      ))}
    </div>
  );
}

const lately = new Map(); // the small pictures made last, by the picture they were made from

/**
 * The small pictures for a photograph (`make` gives it, or null), made again a moment after `key` changes. `like`: the picture's own data, to begin with what was made for it before.
 * `whose`: the picture they are of. With no `key` (it is being read again just now) those that are there stay; they go when there is no picture, or another one.
 */
export function useLooks(api, make, key, like = null, whose = "") {
  const [made, setMade] = useState(() => ({ whose, looks: (like && lately.get(like)) || null })), looks = whose != null && made.whose === whose ? made.looks : null;
  useEffect(() => {
    if (!key) return undefined;
    let on = true;
    const t = setTimeout(async () => {
      try {
        await api.whenQuiet(); // (the design's own stitches first)
        if (!on) return;
        const photo = await make();
        if (!on || !photo) return;
        const list = await api.photoLooks(photo);
        if (!on) return;
        const all = new Map(list.map((s) => [s.id, s]));
        lately.delete(photo.rgb);
        lately.set(photo.rgb, all);
        if (lately.size > 3) lately.delete(lately.keys().next().value);
        setMade({ whose, looks: all });
      } catch { /* a newer picture came first, or it cannot be shown: the names are enough */ }
    }, looks ? 450 : 60);
    return () => { on = false; clearTimeout(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return looks;
}

const looksKey = (p) => `${p.rgb.length}.${p.rgb.slice(2000, 2060)}.${(p.colours || []).join("")}.${JSON.stringify(p.look)}.${p.ink}.${JSON.stringify([p.params && p.params.oneline && p.params.oneline.invert, p.params && p.params.lines && p.params.lines.invert])}`;

export default function PhotoPanel({ api, obj, colours }) {
  const { photo } = obj, { style, colours: threads, ink } = photoSettings(photo);
  const looks = useLooks(api, () => photo, looksKey(photo), photo.rgb);
  const n = photo.n || threads.length || (style.colours ? style.colours.value : 8);
  const pick = (id) => {
    api.patchPhoto(obj.id, { style: id }, "commit");
    if (PHOTO_STYLES.find((x) => x.id === id).colours && !threads.length) api.setPhotoColours(obj.id, n);
  };
  const look = { ...LOOK, params: LOOK.params.filter((p) => (p.key !== "whole" || photo.bare) && (p.key !== "colour" || style.colours)) };
  return (
    <>
      <Group title="Sewn as">
        <PhotoStyles looks={looks} cloth={api.design.fabricColor} value={style.id} onPick={pick} />
        <StitchSettings type={style} own={photo.params && photo.params[style.id]} colours={colours} onChange={(patch) => api.patchPhoto(obj.id, { params: { [style.id]: patch } })} />
      </Group>
      <Group title={style.colours ? "Threads" : "Thread"}>
        {style.colours ? (
          <>
            <Row label="Colours" stack>
              <Slider label="Number of thread colours" value={n} min={style.colours.min} max={style.colours.max} step={1} onChange={(v) => api.setPhotoColours(obj.id, v)} format={(v) => `${v}`} />
            </Row>
            <div className="dz-inks">
              {threads.map((c, i) => <ColorField key={i} value={c} label={`Thread ${i + 1}`} used={colours.used} mine={colours.mine} onChange={(hex) => api.setPhotoColour(obj.id, i, hex)} />)}
            </div>
            {!photo.hand && threads.length > 1 && threads.length < n && <p className="dz-note-inline">The picture has no more colours that look different.</p>}
            {photo.hand && <div className="dz-actions"><button type="button" className="kb-btn kb-btn--ghost" onClick={() => api.setPhotoColours(obj.id, n)}>Choose the colours again</button></div>}
          </>
        ) : (
          <Row label="Colour" stack><ColorField value={ink} label="Thread colour" used={colours.used} mine={colours.mine} onChange={(c) => api.patchPhoto(obj.id, { ink: c })} /></Row>
        )}
      </Group>
      <Group title="The picture">
        <StitchSettings type={look} own={photo.look} colours={colours} onChange={(patch) => api.setPhotoLook(obj.id, patch)} />
      </Group>
    </>
  );
}
