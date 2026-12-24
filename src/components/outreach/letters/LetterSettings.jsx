// The settings dialog: who the letters are from, which models write them, where the QR code leads, how the handwriting looks and whether
// letters are written automatically. Everyone with the tab can read it; only admins can change it (the database enforces that, and the
// fields are read-only for everyone else). What is typed is checked here first, in plain words, before the database sees it.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { DEFAULT_QR_URL, letterQrUrl, runLettersNow, saveLetterSettings } from "../../../lib/outreach/lettersApi";
import { Button, Field, Notice, Spinner, inputClass, relativeTime } from "../ui";
import { Dialog } from "../parts";
import { CanvasPage } from "./bits";
import { loadHandwriting } from "./drawing";
import { describeSummary } from "./lettersMeta";
import { changedSettings, sampleLetter, toForm, validateSettings } from "./settingsForm";

export default function LetterSettings({ settings, aiToday, state, now, canChange, ask, onClose, onSaved, onRan, notify }) {
  const id = useId();
  const formId = `${id}-form`;
  const [form, setForm] = useState(() => toForm(settings));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [hw, setHw] = useState(null);
  const [hwError, setHwError] = useState(null);
  const [sample, setSample] = useState({ canvas: null, error: null });
  const [running, setRunning] = useState(false);
  const [ran, setRan] = useState(null);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(settings));
  const asking = useRef(false);

  // Escape, the backdrop, the X and Cancel all come here: changes that were typed and not saved are not thrown away without asking.
  async function requestClose() {
    if (dirty && canChange && !saving) {
      if (asking.current) return;
      asking.current = true;
      const yes = await ask({
        title: "Throw away your changes?",
        body: <p>The settings you changed haven&rsquo;t been saved.</p>,
        confirmLabel: "Throw away",
        danger: true,
      });
      asking.current = false;
      if (!yes) return;
    }
    onClose();
  }

  useEffect(() => {
    let active = true;
    loadHandwriting().then(
      (module) => active && setHw(module),
      (error) => active && setHwError(error.message),
    );
    return () => {
      active = false;
    };
  }, []);

  // The live sample: a short made-up letter in the style, ink and paper as they stand in the form, redrawn a moment after the last change.
  const sampleBody = useMemo(() => sampleLetter(form.sender_name), [form.sender_name]);
  // The QR code on the sample is the one the form's choice would put on a letter: the one address, or a made-up letter's code on the scan
  // address. An address that isn't valid yet (it is being typed) falls back to the saved one.
  const sampleQr = useMemo(() => {
    if (form.qr_mode === "per_letter") {
      const base = /^https:\/\/[^/\s?#]+$/.test(form.scan_base_url.trim()) ? form.scan_base_url.trim() : settings.scan_base_url;
      return letterQrUrl({ code: "sample" }, { qr_mode: "per_letter", scan_base_url: base });
    }
    const typed = form.qr_url.trim();
    return /^https:\/\/\S+$/.test(typed) && typed.length <= 400 ? typed : settings.qr_url || DEFAULT_QR_URL;
  }, [form.qr_mode, form.qr_url, form.scan_base_url, settings.qr_url, settings.scan_base_url]);
  useEffect(() => {
    if (!hw) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      hw.renderLetterCanvas({ body: sampleBody, seed: 7, qrUrl: sampleQr, slug: "sample" }, { style: form.hand_style, ink: form.ink, page: form.page_size, dpi: 72 }).then(
        (canvas) => active && setSample({ canvas, error: null }),
        (error) => active && setSample({ canvas: null, error: error?.message || "an unknown problem" }),
      );
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [hw, sampleBody, form.hand_style, form.ink, form.page_size, sampleQr]);

  const chooseQrMode = (mode) => {
    set("qr_mode", mode);
    // The other choice's fields are not on the screen, so a mistake found in them is not shown any more.
    setErrors((current) => ({ ...current, qr_url: undefined, campaign: undefined, landing_url: undefined, scan_base_url: undefined }));
  };

  async function submit(event) {
    event.preventDefault();
    if (!canChange) return;
    setFormError(null);
    const { errors: found, patch } = validateSettings(form);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      setFormError("Some settings need a change. They are marked below.");
      document.getElementById(`${id}-${first}`)?.focus();
      return;
    }
    const changed = changedSettings(patch, settings);
    if (!Object.keys(changed).length) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      const row = await saveLetterSettings(changed);
      notify("Settings saved.");
      onSaved(row);
    } catch (saveError) {
      setFormError(saveError.message);
      setSaving(false);
    }
  }

  async function runNow() {
    setRunning(true);
    setRan(null);
    try {
      const answer = await runLettersNow();
      setRan({ tone: "success", text: `Ran the pass: ${describeSummary(answer.summary) || "nothing to do"}.` });
      onRan();
    } catch (runError) {
      setRan({ tone: "error", text: runError.message });
    } finally {
      setRunning(false);
    }
  }

  const text = (key, label, extra = {}) => (
    <Field id={`${id}-${key}`} label={label} hint={extra.hint} error={errors[key]}>
      <input
        id={`${id}-${key}`}
        className={inputClass}
        value={form[key]}
        onChange={(event) => set(key, event.target.value)}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={errors[key] ? `${id}-${key}-error` : extra.hint ? `${id}-${key}-hint` : undefined}
        autoComplete="off"
        {...extra.input}
      />
    </Field>
  );

  const pickFrom = (key, label, options) => (
    <Field id={`${id}-${key}`} label={label}>
      <select id={`${id}-${key}`} className={inputClass} value={form[key]} onChange={(event) => set(key, event.target.value)}>
        {!options.some((item) => item.key === form[key]) && <option value={form[key]}>{form[key]}</option>}
        {options.map((item) => (
          <option key={item.key} value={item.key}>
            {item.label}
          </option>
        ))}
      </select>
    </Field>
  );

  const limit = settings.daily_ai_limit ?? 0;
  const usedUp = limit > 0 && aiToday.calls >= limit;

  return (
    <Dialog
      open
      wide
      onClose={requestClose}
      title="Letter settings"
      description={canChange ? "Changes apply to every letter researched or written from now on." : "You can read these. Only admins can change them."}
      actions={
        <>
          <Button variant="ghost" onClick={requestClose}>
            {canChange ? "Cancel" : "Close"}
          </Button>
          {canChange && (
            <Button variant="primary" type="submit" form={formId} busy={saving} disabled={!dirty}>
              Save settings
            </Button>
          )}
        </>
      }
    >
      {formError && (
        <Notice tone="error" className="otr-mb">
          {formError}
        </Notice>
      )}

      <form id={formId} noValidate onSubmit={submit} className="otr-let-form">
        <fieldset className="otr-let-fs" disabled={!canChange || saving}>
          <legend>Who the letters are from</legend>
          <div className="otr-grid2">
            {text("sender_name", "Sender's name", { hint: "Letters are signed with the first name. Needed before any letter can be written." })}
            {text("sender_company", "Sender's company", { hint: "Needed before any letter can be written." })}
          </div>
        </fieldset>

        <fieldset className="otr-let-fs" disabled={!canChange || saving}>
          <legend>Writing</legend>
          <div className="otr-grid2">
            {text("model", "Model", { hint: "An OpenRouter model id. A free one ends in :free." })}
            {text("fallback_models", "Fallback models", { hint: "Up to four, separated by commas. Each is tried in turn when the one before is busy, down or gives an answer that can't be used." })}
          </div>
          <label className="otr-check otr-let-gap">
            <input type="checkbox" checked={form.write_emails} onChange={(event) => set("write_emails", event.target.checked)} />
            <span>
              Write an email draft too
              <small>Each letter also gets a short email from the same facts, ready to use in a follow up. It costs one more model call.</small>
            </span>
          </label>
        </fieldset>

        <fieldset className="otr-let-fs" disabled={!canChange || saving}>
          <legend>The QR code</legend>
          <div className="otr-let-modes">
            <label className="otr-check">
              <input type="radio" name={`${id}-qr_mode`} value="single" checked={form.qr_mode === "single"} onChange={() => chooseQrMode("single")} />
              <span>
                One QR code on every letter
                <small>The same code goes on every letter, straight to your landing page.</small>
              </span>
            </label>
            <label className="otr-check">
              <input type="radio" name={`${id}-qr_mode`} value="per_letter" checked={form.qr_mode === "per_letter"} onChange={() => chooseQrMode("per_letter")} />
              <span>
                A different QR code on each letter
                <small>Each letter has its own code, so scans are counted for each letter.</small>
              </span>
            </label>
          </div>
          {form.qr_mode === "single" ? (
            <div className="otr-let-gap">
              {text("qr_url", "QR code address", {
                hint: "The same on every letter. Add ?utm_source=letter so your website can tell the visits came from a letter. Scans aren't counted here. Changing it changes the QR code on every letter you draw from then on. Letters already posted keep the old address in their codes, so keep the old address working. A shorter address makes a simpler code that scans more easily.",
                input: { className: `${inputClass} otr-input--mono`, inputMode: "url", spellCheck: false },
              })}
            </div>
          ) : (
            <div className="otr-grid2 otr-let-gap">
              {text("campaign", "Campaign", { hint: "Lower case letters, numbers and dashes. It fills {campaign} in the landing page address." })}
              {text("scan_base_url", "Scan address", { hint: "The QR code holds this address, then /l/ and the letter's own code. It counts the scan and forwards to the landing page. No path, no slash at the end. Changing it changes the QR code on every letter you draw from then on. Letters already posted keep the old address in their codes, so keep the old address working." })}
              <div className="otr-span2">
                {text("landing_url", "Landing page address", { hint: "Where a scan ends up. Must start with https:// and contain {slug}; {campaign} is optional.", input: { className: `${inputClass} otr-input--mono` } })}
              </div>
            </div>
          )}
        </fieldset>

        <fieldset className="otr-let-fs" disabled={!canChange || saving}>
          <legend>Handwriting</legend>
          {hwError && <Notice tone="error" className="otr-mb">{hwError}</Notice>}
          {!hw && !hwError && <Spinner label="Loading the handwriting styles" />}
          {hw && (
            <div className="otr-grid3">
              {pickFrom("hand_style", "Style", hw.HAND_STYLES)}
              {pickFrom("ink", "Ink", hw.INKS)}
              {pickFrom("page_size", "Paper", hw.PAGE_SIZES)}
            </div>
          )}
          {hw && (
            <div className="otr-let-sample" aria-live="polite">
              {sample.error ? (
                <Notice tone="error">The sample couldn&rsquo;t be drawn: {sample.error}</Notice>
              ) : sample.canvas ? (
                <CanvasPage canvas={sample.canvas} label="A sample letter in this handwriting" className="otr-let-sample-page" />
              ) : (
                <Spinner label="Drawing a sample" />
              )}
            </div>
          )}
        </fieldset>

        <fieldset className="otr-let-fs" disabled={!canChange || saving}>
          <legend>Writing by itself</legend>
          <label className="otr-check">
            <input type="checkbox" checked={form.auto_write} onChange={(event) => set("auto_write", event.target.checked)} aria-invalid={errors.auto_write ? true : undefined} id={`${id}-auto_write`} />
            <span>
              Write letters automatically
              <small>Every few minutes the oldest waiting letter is researched and written, until the daily limit is reached. A person still has to approve each one.</small>
            </span>
          </label>
          {errors.auto_write && (
            <p role="alert" className="otr-error">
              {errors.auto_write}
            </p>
          )}
          <div className="otr-let-limit">
            {text("daily_ai_limit", "Most model calls a day", {
              hint: "The free OpenRouter models allow 50 calls a day and 20 a minute. After you buy $10 of credit the day's allowance is 1,000. Paid models have no daily cap. A letter needs about 3 calls, up to 6 if it has to be rewritten.",
              input: { type: "number", min: 1, max: 20000, inputMode: "numeric" },
            })}
          </div>
        </fieldset>
      </form>

      <div className="otr-let-auto">
        <p className="otr-let-line">
          AI calls today: <strong className="otr-num">{aiToday.calls.toLocaleString("en-GB")}</strong> of{" "}
          <span className="otr-num">{limit.toLocaleString("en-GB")}</span>.{usedUp && " The limit is used up until midnight UTC. It only stops the automatic run."}
        </p>
        {settings.auto_write && (
          <p className="otr-let-line">
            {state?.last_run_at ? (
              <>
                The automatic run last ran {relativeTime(state.last_run_at, now)}
                {describeSummary(state.last_run_summary) ? `: ${describeSummary(state.last_run_summary)}.` : "."}
              </>
            ) : (
              "The automatic run hasn't run yet."
            )}
          </p>
        )}
        {state?.last_error && <p className="otr-let-line otr-let-bad">Last error: {state.last_error}</p>}
        {canChange && (
          <div className="otr-let-run-now">
            <Button variant="outline" onClick={runNow} busy={running} disabled={dirty || saving}>
              Run the automatic pass now
            </Button>
            <span className="otr-let-faint">{dirty ? "Save your changes first. " : ""}Runs one pass now, which researches and writes the oldest waiting letter, instead of waiting for the next automatic run.</span>
          </div>
        )}
        {ran && (
          <Notice tone={ran.tone} className="otr-mt-sm">
            {ran.text}
          </Notice>
        )}
      </div>
    </Dialog>
  );
}
