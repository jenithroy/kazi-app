/**
 * The form the follow up editor works on, and the plain functions around it: the starting values for a new follow up, turning a saved one into
 * form values, what is handed to the database on a save, the check made before saving, and a snapshot to tell whether anything has changed.
 *
 * No React in this file. A follow up (a "sequence" in the database) is its settings (name, mailbox, sending days and hours, time zone, two
 * switches) plus a list of emails. Each follow-up email has the range of days it waits after the one before it (wait_days to wait_days_max, and
 * the day inside the range is picked once for each prospect by the database), a subject (empty on a follow-up that replies in the same thread)
 * and the message. The subject and message are templates: {{first_name|there}} and the like are filled in per prospect
 * (worker/lib/outreach/template.js).
 */
import { TEMPLATE_FIELDS } from "../../../worker/lib/outreach/template.js";
import { checkWait, timeToMinutes } from "../../../worker/lib/outreach/schedule.js";

const FALLBACK_ZONES = ["Europe/London", "Asia/Kathmandu", "America/New_York", "America/Los_Angeles", "Europe/Paris", "Australia/Sydney", "UTC"];
export const TIME_ZONES = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : FALLBACK_ZONES;

/** The made-up prospect the preview starts with: every template field has a sample value, and `icebreaker` shows an imported column. */
export const SAMPLE = {
  id: "sample",
  email: "anna@example.com",
  fields: { icebreaker: "Loved the heavyweight hoodies in your latest drop." },
  ...Object.fromEntries(TEMPLATE_FIELDS.filter((field) => !field.key.startsWith("sender_")).map((field) => [field.key, field.sample])),
};

/** What "Add a follow-up" starts a new follow-up email with. */
export const NEW_FOLLOW_UP_WAIT = { wait_days: 7, wait_days_max: 10 };

// A new follow up: the first email and two follow-up emails (3 to 5 days after the first, then 5 to 8 days after that). Plain, short, no pressure, no links.
const STARTER_STEPS = [
  {
    wait_days: 0,
    wait_days_max: 0,
    subject: "Production for {{company}}",
    body:
      "Hi {{first_name|there}},\n\n" +
      "{{icebreaker|I came across your brand and liked what you're making.}}\n\n" +
      "I'm {{sender_first_name}} from Kazi Manufacturing. We cut, sew and print clothing in Kathmandu for independent brands — from 50 pieces per style, with photos from the floor at every stage.\n\n" +
      "Would it help if I sent our price list and a few examples of recent work?\n\n" +
      "If this isn't relevant, just let me know and I won't follow up.",
  },
  {
    wait_days: 3,
    wait_days_max: 5,
    subject: "",
    body:
      "Hi {{first_name|there}},\n\n" +
      "Just checking my last email didn't get buried. If seeing the quality first would help, I'm happy to send a sample garment, no strings attached.\n\n" +
      "And if now isn't the right time, no problem at all.",
  },
  {
    wait_days: 5,
    wait_days_max: 8,
    subject: "",
    body:
      "Hi {{first_name|there}},\n\n" +
      "I'll stop here so I don't clutter your inbox. If making clothing in Nepal ever comes up for {{company|your brand}}, just reply to this email and I'll pick it up from there.\n\n" +
      "All the best.",
  },
];

let keyCounter = 0;

/** Each email in the form carries a `key` that stays the same when emails are moved, so its card and its fields keep their place. */
export const withKey = (step) => ({ ...step, key: step.id ?? `new-${++keyCounter}` });

export const emptyForm = () => ({
  name: "",
  mailbox_id: "",
  timezone: "Europe/London",
  send_days: [1, 2, 3, 4, 5],
  send_from: "09:00",
  send_until: "17:00",
  stop_on_domain_reply: true,
  unsubscribe_link: false,
  steps: STARTER_STEPS.map(withKey),
});

export const toForm = (sequence) => ({
  name: sequence.name,
  mailbox_id: sequence.mailbox_id ?? "",
  timezone: sequence.timezone,
  send_days: [...sequence.send_days].map(Number).sort(),
  send_from: sequence.send_from.slice(0, 5),
  send_until: sequence.send_until.slice(0, 5),
  stop_on_domain_reply: sequence.stop_on_domain_reply,
  unsubscribe_link: sequence.unsubscribe_link,
  // `position` is where the email was when loaded; emails already sent stay there.
  steps: sequence.steps.map((step) =>
    withKey({
      id: step.id,
      position: step.position,
      wait_days: step.position === 1 ? 0 : step.wait_days,
      // No second number in the database means exactly the first; the form always shows both.
      wait_days_max: step.position === 1 ? 0 : step.wait_days_max ?? step.wait_days,
      subject: step.subject ?? "",
      body: step.body,
    }),
  ),
});

/** What the page compares with to know whether there is anything to save. The step `key` is left out: it only exists in the browser. */
export const snapshot = (form) =>
  JSON.stringify({
    ...form,
    steps: form.steps.map(({ id, wait_days, wait_days_max, subject, body }) => ({ id: id ?? null, wait_days: Number(wait_days), wait_days_max: Number(wait_days_max), subject, body })),
  });

/** The sequence's own settings, as the database takes them (the emails go separately). */
export const settingsFrom = (form) => ({
  name: form.name.trim(),
  mailbox_id: form.mailbox_id || "",
  timezone: form.timezone,
  send_days: form.send_days,
  send_from: form.send_from,
  send_until: form.send_until,
  stop_on_domain_reply: form.stop_on_domain_reply,
  unsubscribe_link: form.unsubscribe_link,
});

/** What is wrong with one follow-up email's wait, as { field: "min" | "max", message }, or null. The first email has no wait. */
export function waitProblem(step, index) {
  if (index === 0) return null;
  const result = checkWait(step.wait_days, step.wait_days_max);
  return result.ok ? null : { field: result.field, message: result.message };
}

/** The first thing wrong with the form, in words, or null when it can be saved. */
export function validate(form) {
  if (!form.name.trim()) return "Give the follow up a name.";
  if (!form.send_days.length) return "Choose at least one sending day.";
  if (timeToMinutes(form.send_until) <= timeToMinutes(form.send_from)) return "The sending hours must end after they start.";
  if (!form.steps.length) return "Add at least one email.";
  if (!form.steps[0].subject.trim()) return "The first email needs a subject.";
  const empty = form.steps.findIndex((step) => !step.body.trim());
  if (empty !== -1) return `Email ${empty + 1} is empty.`;
  const badWait = form.steps.findIndex((step, index) => waitProblem(step, index));
  if (badWait !== -1) {
    const { message } = waitProblem(form.steps[badWait], badWait);
    return `Email ${badWait + 1}: ${message.charAt(0).toLowerCase()}${message.slice(1)}`;
  }
  return null;
}
