// The settings form's text: the settings row as the form holds it, the checks the database makes (so a mistake is caught here in plain
// words, not by a database error), and the sample text the live handwriting sample is drawn from.
import { DEFAULT_QR_URL, qrModeOf } from "../../../lib/outreach/lettersApi";

const MODEL = /^[A-Za-z0-9._~/:-]{3,100}$/;
const MODEL_PART = /^[A-Za-z0-9._~/:-]+$/;
const CAMPAIGN = /^[a-z0-9-]{1,40}$/;
const SCAN_BASE = /^https:\/\/[^/\s?#]+$/;
const PLACEHOLDERS = ["slug", "campaign"];

export const toForm = (settings) => ({
  sender_name: settings.sender_name ?? "",
  sender_company: settings.sender_company ?? "",
  model: settings.model ?? "",
  fallback_models: (settings.fallback_models ?? []).join(", "),
  write_emails: Boolean(settings.write_emails),
  campaign: settings.campaign ?? "",
  landing_url: settings.landing_url ?? "",
  scan_base_url: settings.scan_base_url ?? "",
  // A row from before database change 0089 has neither: it is one QR code on every letter, at the default address.
  qr_mode: qrModeOf(settings),
  qr_url: settings.qr_url || DEFAULT_QR_URL,
  hand_style: settings.hand_style ?? "",
  ink: settings.ink ?? "blue",
  page_size: settings.page_size ?? "a5",
  auto_write: Boolean(settings.auto_write),
  daily_ai_limit: String(settings.daily_ai_limit ?? 40),
});

/** "a, b  c" -> ["a", "b", "c"]: commas or spaces or new lines between models. */
export const splitModels = (text) => String(text ?? "").split(/[\s,]+/).filter(Boolean);

/**
 * Checks the form the way the database will. Returns { errors, patch }: `errors` maps a field to what is wrong with it (empty when
 * all is well) and `patch` holds the values to save, tidied (trimmed, split, turned into numbers).
 */
export function validateSettings(form) {
  const errors = {};
  const patch = {};

  patch.sender_name = form.sender_name.trim();
  if (patch.sender_name.length > 80) errors.sender_name = "Use 80 characters at most.";
  patch.sender_company = form.sender_company.trim();
  if (patch.sender_company.length > 80) errors.sender_company = "Use 80 characters at most.";

  patch.model = form.model.trim();
  if (!MODEL.test(patch.model)) errors.model = "Use a model id from OpenRouter, for example google/gemma-4-31b-it:free. Letters, numbers and . _ ~ / : - only.";

  patch.fallback_models = splitModels(form.fallback_models);
  if (patch.fallback_models.length > 4) errors.fallback_models = "Use four at most.";
  else if (patch.fallback_models.some((model) => !MODEL_PART.test(model))) errors.fallback_models = "Each one is a model id: letters, numbers and . _ ~ / : - only. Separate them with commas.";

  // Only the fields of the QR code choice that is made are checked and saved: the other choice's fields are not on the screen.
  patch.qr_mode = form.qr_mode === "per_letter" ? "per_letter" : "single";
  if (patch.qr_mode === "single") {
    patch.qr_url = form.qr_url.trim();
    if (!patch.qr_url.startsWith("https://")) errors.qr_url = "It must start with https://.";
    else if (/\s/.test(patch.qr_url)) errors.qr_url = "It can't contain spaces.";
    else if (patch.qr_url.length > 400) errors.qr_url = "Use 400 characters at most.";
    else if (patch.qr_url === "https://") errors.qr_url = "Add the address of the page after https://.";
  } else {
    patch.campaign = form.campaign.trim();
    if (!CAMPAIGN.test(patch.campaign)) errors.campaign = "Lower case letters, numbers and dashes only, up to 40 characters.";

    patch.landing_url = form.landing_url.trim();
    const unknown = [...patch.landing_url.matchAll(/\{([^}]*)\}/g)].map((match) => match[1]).find((name) => !PLACEHOLDERS.includes(name));
    if (!patch.landing_url.startsWith("https://")) errors.landing_url = "It must start with https://.";
    else if (/\s/.test(patch.landing_url)) errors.landing_url = "It can't contain spaces.";
    else if (patch.landing_url.length > 400) errors.landing_url = "Use 400 characters at most.";
    else if (!patch.landing_url.includes("{slug}")) errors.landing_url = "It must contain {slug}, which becomes a different code for each letter.";
    else if (unknown !== undefined) errors.landing_url = `Only {slug} and {campaign} can be used. Remove {${unknown}}.`;

    patch.scan_base_url = form.scan_base_url.trim();
    if (!SCAN_BASE.test(patch.scan_base_url)) errors.scan_base_url = "It must start with https:// and have no path and no slash at the end, for example https://kazimfg.com.np.";
  }

  patch.hand_style = form.hand_style;
  patch.ink = form.ink;
  patch.page_size = form.page_size;
  patch.write_emails = form.write_emails;
  patch.auto_write = form.auto_write;

  const limit = Number(form.daily_ai_limit);
  patch.daily_ai_limit = limit;
  if (!form.daily_ai_limit.trim() || !Number.isInteger(limit) || limit < 1 || limit > 20000) errors.daily_ai_limit = "Use a whole number from 1 to 20,000.";

  if (form.auto_write && (!patch.sender_name || !patch.sender_company)) {
    errors.auto_write = "Add the sender's name and company before turning on automatic writing.";
  }

  return { errors, patch };
}

/** The values in `patch` that differ from the saved row (so saving sends only what changed). */
export function changedSettings(patch, settings) {
  // What the page shows for the two QR settings of a row that has none counts as saved, so saving something else doesn't send them.
  const saved = { ...settings, qr_mode: qrModeOf(settings), qr_url: settings.qr_url || DEFAULT_QR_URL };
  const same = (a, b) => (Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((value, i) => value === b[i]) : a === b);
  return Object.fromEntries(Object.entries(patch).filter(([key, value]) => !same(value, saved[key])));
}

/** A short made-up letter for the live sample, signed with the first name the settings have (or "Sam"). */
export function sampleLetter(senderName) {
  const first = senderName.trim().split(/\s+/)[0] || "Sam";
  return [
    "Dear Alex,",
    "",
    "This is how your letters will look. Each one is drawn a little differently, so it reads like it was written by hand and not printed.",
    "",
    "Best wishes,",
    first,
  ].join("\n");
}
