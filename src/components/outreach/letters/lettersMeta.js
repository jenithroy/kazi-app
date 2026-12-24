// What the Letters screen knows about a letter that is not drawing: the status words, the groups they fall into, which actions each
// status allows, and the small helpers that turn a row's loose fields (any of them can be missing) into text.

/** Label and tone (for the shared status chip) of every status a letter can have. */
export const LETTER_STATUS = {
  new: { label: "To research", tone: "neutral" },
  failed: { label: "Research failed", tone: "red" },
  no_facts: { label: "Nothing checkable", tone: "neutral" },
  no_address: { label: "No address", tone: "neutral" },
  inactive: { label: "Company not active", tone: "neutral" },
  researched: { label: "To write", tone: "blue" },
  drafted: { label: "Email only", tone: "neutral" },
  written: { label: "To review", tone: "amber" },
  needs_edit: { label: "Needs an edit", tone: "red" },
  approved: { label: "Approved", tone: "green" },
  rejected: { label: "Rejected", tone: "neutral" },
  posted: { label: "Posted", tone: "green" },
};

/** One plain sentence for a status, shown when the Worker left no detail of its own. */
export const STATUS_HELP = {
  new: "Not researched yet. Research reads the business's own website.",
  failed: "The research didn't finish. Research it again.",
  no_facts: "Nothing on the website could be quoted word for word, so there is nothing to write about.",
  no_address: "No postal address could be found, so there is nowhere to send it.",
  inactive: "The company doesn't seem to be trading any more.",
  researched: "Researched. Write the letter next.",
  drafted: "It has an email draft and no printed letter. Write one here if you want to post it too.",
  written: "Read the letter and the facts beside it, then approve or reject it.",
  needs_edit: "The letter breaks a house rule. Edit it, then approve it.",
  approved: "Approved. Download the print pack, post it, then mark it as posted.",
  rejected: "Rejected. It can still be approved again, or rewritten.",
  posted: "Posted.",
};

/** The summary chips above the list. `statuses` are the letter statuses each one stands for. */
export const GROUPS = [
  { id: "to_research", label: "To research", statuses: ["new", "failed"], empty: "No letters are waiting for research." },
  { id: "to_write", label: "To write", statuses: ["researched"], empty: "No letters are waiting to be written." },
  { id: "email_only", label: "Email only", statuses: ["drafted"], empty: "No brands have an email without a printed letter." },
  { id: "to_review", label: "To review", statuses: ["written", "needs_edit"], empty: "No letters are waiting for review." },
  { id: "ready", label: "Ready to post", statuses: ["approved"], empty: "No letters are approved yet." },
  { id: "posted", label: "Posted", statuses: ["posted"], empty: "No letters have been marked as posted yet." },
  { id: "stopped", label: "Stopped", statuses: ["no_facts", "no_address", "inactive", "rejected"], empty: "No letters have stopped." },
];

export const GROUP_OF = Object.fromEntries(GROUPS.flatMap((group) => group.statuses.map((status) => [status, group.id])));

// What a letter in each status may do. The database is the real judge (approving, for instance, refuses a letter with problems);
// these only decide which buttons the page offers.
export const RESEARCHABLE = ["new", "failed", "no_facts", "no_address"];
export const WRITABLE = ["researched", "drafted", "written", "needs_edit", "rejected"];
export const TEXT_EDITABLE = ["written", "needs_edit", "rejected", "approved"];
export const REJECTABLE = ["written", "needs_edit", "approved"];
/** The letters "Research and write" picks up by itself: the ones nobody has started or finished. */
export const WAITING = ["new", "researched"];
/** What a ticked letter must be in for "Research and write" to take it (a failed one is retried when someone ticks it). */
export const BULK_RUNNABLE = ["new", "failed", "researched", "drafted"];

export const plural = (count, one, many = `${one}s`) => `${count.toLocaleString("en-GB")} ${count === 1 ? one : many}`;

export const companyOf = (letter) => letter.prospect?.company?.trim() || letter.slug || "Unnamed letter";

const collator = new Intl.Collator("en-GB", { sensitivity: "base", numeric: true });
/** For Array.sort: letters in the order of their companies' names, numbers inside a name counted as numbers. */
export const byCompany = (a, b) => collator.compare(companyOf(a), companyOf(b));

/** Who the letter is addressed to; "The Founder" when no name was found. */
export function recipientName(letter) {
  const person = letter.recipient;
  const first = typeof person?.firstName === "string" ? person.firstName.trim() : "";
  if (!first) return "The Founder";
  return `${first} ${typeof person.lastName === "string" ? person.lastName.trim() : ""}`.trim();
}

// The country is left off for a letter posted inside the UK, as an address is written there ("GB" is how the research stores it).
const HOME_COUNTRY = /^(uk|u\.k\.|gb|great britain|united kingdom|england|scotland|wales|northern ireland)$/i;
const clean = (value) => (typeof value === "string" ? value.trim() : "");

/** The lines of a postal address, in the order they are written. */
export function addressLines(address) {
  if (!address || typeof address !== "object") return [];
  const country = clean(address.country);
  return [clean(address.address1), clean(address.address2), clean(address.city), clean(address.postalCode), HOME_COUNTRY.test(country) ? "" : country].filter(Boolean);
}

/** A page's address as the sender sees it: no scheme, no "www.", no trailing slash. */
export function hostPath(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  } catch {
    return String(url ?? "");
  }
}

/** The address if it is a web address a link may point at, otherwise null. A fact's source comes from a crawled page, so it is checked. */
export function safeHttpUrl(url) {
  if (typeof url !== "string") return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** A prospect's website as a full address ("northbound.co.uk" has no scheme). */
export const websiteUrl = (website) => {
  const text = typeof website === "string" ? website.trim() : "";
  if (!text) return null;
  return safeHttpUrl(/^https?:\/\//i.test(text) ? text : `https://${text}`);
};

/**
 * The address for the envelope page the print pack can add after each letter, in the shape the drawing code takes:
 * { name, line1, line2, city, postalCode, country }. It prints those as lines, so the company goes on the line after the name and the
 * street (both lines of it) on the next.
 */
export function envelopeFor(letter) {
  const address = letter.address && typeof letter.address === "object" ? letter.address : {};
  const company = clean(letter.prospect?.company);
  const street = [clean(address.address1), clean(address.address2)].filter(Boolean);
  return {
    name: recipientName(letter),
    line1: company || street[0] || "",
    line2: company ? street.join(", ") : street[1] || "",
    city: clean(address.city),
    postalCode: clean(address.postalCode),
    country: clean(address.country),
  };
}

const NUMBER_WORDS = { calls: "model calls", emails: "email drafts" };

// Why the automatic pass did nothing, in the words the Worker uses, said plainly.
const SKIPPED = {
  "nothing to do": "no letters are waiting",
  "daily limit": "the daily limit has been reached",
  busy: "another run is still going",
  "auto_write is off": "automatic writing is off",
  "backing off after an error": "it hit an error a few minutes ago and is waiting before it tries again",
  "not enough outgoing requests left in this run": "that run had used up its outgoing requests (it will try again shortly)",
};

/**
 * A short sentence for the Worker's summary of a pass ({ researched: 1, written: 1, failed: 0, skipped: 0, calls: 3 }, or
 * { skipped: "daily limit" } when it did nothing). It reads whatever is there, so a new key still shows: numbers become "1 researched",
 * a zero is left out, a sentence is kept, anything else is ignored.
 */
export function describeSummary(summary) {
  if (summary == null || summary === "") return "";
  if (typeof summary === "string") return summary;
  if (typeof summary !== "object") return String(summary);
  if (typeof summary.skipped === "string") return `did nothing, because ${SKIPPED[summary.skipped] ?? summary.skipped}`;
  const parts = [];
  for (const [key, value] of Object.entries(summary)) {
    const label = NUMBER_WORDS[key] ?? key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
    if (typeof value === "number") {
      if (value > 0) parts.push(`${value.toLocaleString("en-GB")} ${label}`);
    } else if (typeof value === "string" && value.trim()) {
      parts.push(key === "error" ? `stopped: ${value.trim()}` : ["message", "note", "reason", "detail"].includes(key) ? value.trim() : `${label}: ${value.trim()}`);
    } else if (value === true) {
      parts.push(label);
    } else if (Array.isArray(value) && value.length) {
      parts.push(`${value.length.toLocaleString("en-GB")} ${label}`);
    }
  }
  return parts.length ? parts.join(", ") : "nothing to do";
}

/** The toast after the Worker did something to one letter, from what the letter became. */
export function outcomeMessage(action, letter) {
  const status = letter?.status;
  if (action === "research") {
    if (status === "researched") return "Researched. It is ready to write.";
    if (status === "no_facts") return "Nothing on the website could be checked, so it has stopped.";
    if (status === "no_address") return "No postal address was found, so it has stopped.";
    if (status === "inactive") return "The company doesn't seem to be active, so it has stopped.";
    if (status === "failed") return letter?.status_detail || "The research failed.";
    return "Researched.";
  }
  if (action === "write") {
    if (status === "needs_edit") return "Written, but it breaks a house rule. Edit it before approving.";
    if (status === "written") return "Written. Read it before approving.";
    return "Written.";
  }
  return "Saved.";
}
