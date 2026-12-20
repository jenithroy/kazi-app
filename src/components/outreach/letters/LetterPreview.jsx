// The letter as it will be printed: drawn in the browser, page by page, in the handwriting style, ink and paper from the settings. The
// pickers here are for trying others and don't change the settings. From here the letter can be saved as a PNG (page 1) or a PDF.
import { useEffect, useId, useMemo, useState } from "react";
import { letterForRender, letterQrUrl, qrModeOf } from "../../../lib/outreach/lettersApi";
import { Button, Field, Notice, Spinner, inputClass } from "../ui";
import { Dialog } from "../parts";
import { CanvasPage } from "./bits";
import { loadHandwriting, makePrintPdf, saveBlob } from "./drawing";
import { companyOf } from "./lettersMeta";

const pick = (list, wanted, fallback) => (list?.some((item) => item.key === wanted) ? wanted : fallback);

export default function LetterPreview({ letter, settings, readFresh, onClose }) {
  const id = useId();
  const [hw, setHw] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [style, setStyle] = useState(settings.hand_style);
  const [ink, setInk] = useState(settings.ink || "blue");
  const [page, setPage] = useState(settings.page_size || "a5");
  const [pages, setPages] = useState(null);
  const [drawError, setDrawError] = useState(null);
  const [includeAddress, setIncludeAddress] = useState(false);
  const [saving, setSaving] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const company = companyOf(letter);
  // With a QR code of its own on each letter, the database counts a scan only once the letter is approved, so one that is not there yet would
  // not be counted. With one QR code on every letter nothing is counted, and there is nothing to say.
  const scansNotCountedYet = qrModeOf(settings) === "per_letter" && letter.status !== "approved" && letter.status !== "posted";
  const qrUrl = letterQrUrl(letter, settings);

  useEffect(() => {
    let active = true;
    loadHandwriting().then(
      (module) => {
        if (!active) return;
        setHw(module);
        // A saved setting the drawing code no longer has falls back to its default rather than drawing nothing.
        setStyle((current) => pick(module.HAND_STYLES, current, module.DEFAULT_HAND_STYLE));
        setInk((current) => pick(module.INKS, current, module.INKS?.[0]?.key ?? "blue"));
        setPage((current) => pick(module.PAGE_SIZES, current, module.PAGE_SIZES?.[0]?.key ?? "a5"));
      },
      (error) => active && setLoadError(error.message),
    );
    return () => {
      active = false;
    };
  }, []);

  // The date at the top is the day a posted letter was posted, otherwise today.
  const postedAt = letter.status === "posted" ? letter.posted_at : null;
  const drawable = useMemo(
    () => letterForRender(letter, settings),
    // Only what the drawing uses: a change to the status or the email draft must not redraw the pages.
    [letter.body, letter.seed, letter.slug, qrUrl, postedAt],
  );

  useEffect(() => {
    if (!hw || !drawable.body) return undefined;
    let active = true;
    setPages(null);
    setDrawError(null);
    hw.renderLetterPages(drawable, { style, ink, page, dpi: 110 }).then(
      (canvases) => active && setPages(Array.isArray(canvases) ? canvases : [canvases]),
      (error) => active && setDrawError(error?.message || "an unknown problem"),
    );
    return () => {
      active = false;
    };
  }, [hw, drawable, style, ink, page]);

  async function download(kind) {
    setSaving(kind);
    setSaveError(null);
    try {
      // A download is for printing, so it is checked against the database first: if the letter's text or the address its QR code holds changed
      // after this preview was opened, the pages on screen are brought up to date and nothing is saved from the old ones.
      const { letters: rows, settings: current } = await readFresh([letter.id]);
      const fresh = rows[0];
      if (!fresh || fresh.body !== letter.body || fresh.seed !== letter.seed || letterQrUrl(fresh, current) !== qrUrl) {
        setSaveError("The letter changed after you opened this preview, so it wasn't downloaded. The pages now show it as it is. Download again if that looks right.");
        return;
      }
      if (kind === "png") {
        saveBlob(await hw.renderLetterPng(drawable, { style, ink, page, dpi: 300 }), `letter-${letter.slug}.png`);
      } else {
        saveBlob(await makePrintPdf([letter], settings, { style, ink, page, includeAddressPage: includeAddress }), `letter-${letter.slug}.pdf`);
      }
    } catch (error) {
      setSaveError(`The download didn't work: ${error?.message || "an unknown problem"}`);
    } finally {
      setSaving(null);
    }
  }

  const ready = Boolean(hw && pages && !drawError);

  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title={`Handwriting preview: ${company}`}
      description="Drawn in your browser from the letter's text. Trying another style here doesn't change the settings."
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="outline" onClick={() => download("png")} busy={saving === "png"} disabled={!ready || Boolean(saving)}>
            Download PNG
          </Button>
          <Button variant="primary" onClick={() => download("pdf")} busy={saving === "pdf"} disabled={!ready || Boolean(saving)}>
            Download PDF
          </Button>
        </>
      }
    >
      {!letter.body && <Notice tone="info">This letter hasn&rsquo;t been written yet, so there is nothing to draw.</Notice>}
      {letter.body && scansNotCountedYet && (
        <Notice tone="info" className="otr-mb">
          {"Scans of this QR code aren't counted until the letter is approved."}
        </Notice>
      )}
      {loadError && <Notice tone="error">{loadError}</Notice>}
      {saveError && (
        <Notice tone="error" className="otr-mb">
          {saveError}
        </Notice>
      )}

      {hw && letter.body && (
        <div className="otr-let-picks">
          <Field id={`${id}-style`} label="Handwriting">
            <select id={`${id}-style`} className={inputClass} value={style ?? ""} onChange={(event) => setStyle(event.target.value)}>
              {hw.HAND_STYLES.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          <Field id={`${id}-ink`} label="Ink">
            <select id={`${id}-ink`} className={inputClass} value={ink} onChange={(event) => setInk(event.target.value)}>
              {hw.INKS.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          <Field id={`${id}-page`} label="Paper">
            <select id={`${id}-page`} className={inputClass} value={page} onChange={(event) => setPage(event.target.value)}>
              {hw.PAGE_SIZES.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}

      {letter.body && !loadError && (
        <label className="otr-check otr-let-envelope">
          <input type="checkbox" checked={includeAddress} onChange={(event) => setIncludeAddress(event.target.checked)} />
          <span>
            Include an envelope address page in the PDF
            <small>One extra page after the letter, with the name and address to copy onto the envelope.</small>
          </span>
        </label>
      )}

      {letter.body && !loadError && !drawError && !pages && <Spinner label={hw ? "Drawing the letter" : "Loading the handwriting"} />}
      {drawError && (
        <Notice tone="error">
          The letter couldn&rsquo;t be drawn: {drawError}. The text is still safe. Try another style, or close this and try again.
        </Notice>
      )}

      {pages && !drawError && (
        <>
          {pages.length > 1 && (
            <p className="otr-let-faint otr-mb-sm">
              This letter runs to {pages.length} pages. The PNG is page 1; the PDF has every page.
            </p>
          )}
          <div className="otr-let-pages">
            {pages.map((canvas, index) => (
              <figure key={index} className="otr-let-sheet">
                <CanvasPage canvas={canvas} label={`Letter to ${company}, page ${index + 1} of ${pages.length}, drawn in handwriting`} />
                <figcaption>
                  Page {index + 1} of {pages.length}
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
    </Dialog>
  );
}
