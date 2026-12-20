// What the rules make of a reply, as the analysis the database keeps on it (outreach_messages.analysis, OUTREACH.md has the shape):
//
//   { summary, intent, wants, specs: { items: [{ name, quantity }], logo_or_embroidery, deadline, budget }, is_address, address, needs_human }
//
// The AI pass built later writes the same shape, with more in it (colours, sizes, a structured address), and replaces this one. Everything
// here is conservative: a quantity only when a number sits right before a garment word, an address only when it carries a postcode (or a
// street and a country), a deadline only as "by March". What the rules cannot tell they say so (needs_human), and a person looks.
//
// Plain JavaScript, no imports but classify.js, so the dashboard and the Worker can both load it.
import { classifyIntent, stripQuoted } from "./classify.js";

// ─── specs ───────────────────────────────────────────────────────────────────────────────

const ITEM_WORDS = "pieces?|pcs|units?|items?|garments?|hoodies|hoodie|t-?shirts?|tees?|polos?|polo shirts?|jackets?|caps?|hats?|beanies|sweatshirts?|jumpers?|sweaters?|trousers|pants|shorts|bags|tote bags?|totes?|uniforms?|shirts?|sets|leggings|joggers|vests|aprons|scrubs|pairs|socks";
const QUANTITY = new RegExp("(?<![\\d£$€.,])\\b(\\d{1,3}(?:,\\d{3})+|\\d{2,6})(?:\\s*\\+)?\\s*(?:x\\s*)?(" + ITEM_WORDS + ")\\b", "gi");
const MONTH = "(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)";
const DEADLINE = new RegExp(
  "\\b(?:by|before|for|in time for) (?:the )?(?:(?:end|start|beginning|middle) of |mid[- ]?)?(" + MONTH + "(?:\\s+\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?(?: of)? " + MONTH + "(?:\\s+\\d{4})?|christmas|easter|summer|autumn|winter|spring|next (?:week|month))\\b",
  "i",
);
const BUDGET = /\bbudget\b[^.!?\n]{0,40}?((?:£|\$|€|usd|gbp|eur|npr|inr|rs\.?)\s?\d[\d,]*(?:\.\d+)?\s?k?)\b/i;

/** What can be matched safely: "200 hoodies", embroidery or a logo or printing, "by March", "budget £5,000". */
export function extractSpecs(text) {
  const t = String(text ?? "").replace(/\s+/g, " ");
  const specs = { items: [] };
  for (const match of t.matchAll(QUANTITY)) {
    const quantity = Number(match[1].replace(/,/g, ""));
    if (quantity < 10 || quantity > 1_000_000) continue;
    const name = match[2].toLowerCase();
    if (!specs.items.some((item) => item.name === name && item.quantity === quantity)) specs.items.push({ name, quantity });
    if (specs.items.length >= 5) break;
  }
  const marks = [];
  if (/\bembroider\w*/i.test(t)) marks.push("embroidery");
  if (/\b(?:screen[- ]?print\w*|print(?:ed|ing)?|dtf|heat transfer)\b/i.test(t)) marks.push("printing");
  if (!marks.length && /\blogos?\b/i.test(t)) marks.push("logo");
  if (marks.length) specs.logo_or_embroidery = marks.join(", ");
  const deadline = DEADLINE.exec(t);
  if (deadline) specs.deadline = deadline[0].replace(/^\s+|\s+$/g, "").slice(0, 40);
  const budget = BUDGET.exec(t);
  if (budget) specs.budget = budget[1].replace(/\s+/g, "").slice(0, 30);
  return specs;
}

// ─── addresses ───────────────────────────────────────────────────────────────────────────

// A postcode, in the shapes the countries we send to use. Strong ones have letters in them and are hard to hit by accident; weak ones are only
// digits (10115 Berlin, 560001) and so are only believed with a street, a unit, or a named country around them. The first that matches wins.
const STRONG_POSTCODES = [
  /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i, // UK: M4 5BA, SW1A 1AA, EC1A 1BB
  /\b[AC-FHKNPRTV-Y]\d{2}\s?[0-9AC-FHKNPRTV-Y]{4}\b/i, // Ireland: D02 X285
  /\b[ABCEGHJ-NPRSTVXY]\d[A-Z]\s?\d[A-Z]\d\b/i, // Canada: M5V 2T6
  /\b\d{4}\s?[A-Z]{2}\b/, // Netherlands: 1015 CJ
  /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/, // US: NY 10001, CA 94105-1234
  /\b(?:NSW|VIC|QLD|SA|WA|TAS|ACT|NT)\s+\d{4}\b/, // Australia
];
const WEAK_POSTCODES = [
  /(?<![\d+(][\s.-]?)\b\d{4,5}\s+\p{Lu}\p{Ll}[\p{L}'.-]+/u, // 10115 Berlin, 75001 Paris (not the end of a phone number: 0161 496 0000 On)
  /(?<![\d+(][\s.-]?)\b\d{6}\b(?![\s.-]?\d)/, // India, Singapore, China: 560001
];
const POSTCODES = [...STRONG_POSTCODES, ...WEAK_POSTCODES];
const STREET_FIRST = /\b\d{1,5}[a-z]?(?:[-/]\d{1,4})?,?\s+(?:[\p{L}'.-]+\s+){0,3}(?:street|st\.?|road|rd\.?|avenue|ave\.?|lane|ln\.?|drive|dr\.?|close|way|court|ct\.?|place|pl\.?|square|sq\.?|boulevard|blvd\.?|terrace|crescent|gardens|park|row|mews|hill|grove|walk|highway|hwy|rue|via|calle|avenida|strasse|straße|platz|weg|allee|gasse|laan|straat|plein|marg|path|chowk)\b/iu;
const STREET_LAST = /\b[\p{L}'.-]*(?:strasse|straße|straat|gracht|laan|platz|weg|allee|gasse)\s+\d{1,5}[a-z]?\b/iu;
const UNIT = /\b(?:unit|flat|apt|apartment|suite|ste|office|room|floor|building|bldg|block|house no\.?|plot|po box|p\.o\. box|pmb|ward(?: no\.?)?|tole|sector)\s*#?\s*[\w-]+\b/i;
const COUNTRY = new RegExp(
  "\\b(?:" +
    [
      "united kingdom", "u\\.k\\.", "uk", "england", "scotland", "wales", "northern ireland", "ireland", "usa", "u\\.s\\.a\\.?", "united states(?: of america)?", "canada", "australia", "new zealand",
      "germany", "deutschland", "france", "spain", "españa", "italy", "italia", "netherlands", "holland", "belgium", "switzerland", "austria", "sweden", "norway", "denmark", "finland", "poland",
      "portugal", "greece", "turkey", "nepal", "india", "pakistan", "bangladesh", "sri lanka", "china", "japan", "south korea", "korea", "singapore", "malaysia", "thailand", "vietnam", "indonesia",
      "philippines", "uae", "u\\.a\\.e\\.?", "united arab emirates", "saudi arabia", "qatar", "kuwait", "bahrain", "oman", "israel", "south africa", "nigeria", "kenya", "ghana", "egypt", "morocco",
      "brazil", "mexico", "argentina", "chile", "colombia", "peru", "estonia", "latvia", "lithuania", "czech republic", "czechia", "hungary", "romania", "bulgaria", "croatia", "iceland", "luxembourg",
    ].join("|") +
    ")\\b",
  "i",
);
// a city and then its code, as Nepal, Thailand, Mexico and others write it: Kathmandu 44600 (only trusted when a country is named too)
const CITY_THEN_CODE = /\b\p{Lu}[\p{L}'.-]+\s+\d{4,6}\b/u;
const PHONE = /(?:\+|\b00)\s?\d[\d\s().-]{7,17}\d|\b0\d[\d\s().-]{8,13}\d/;

const words = (text) => String(text).trim().split(/\s+/).filter(Boolean);
const digitsIn = (text) => (String(text).match(/\d/g) ?? []).length;

/**
 * Whether the text carries a delivery address and, if so, what can be told of it. `address.raw` is always the address as written; the other
 * fields (name, line1, line2, city, postal_code, country, phone) are only filled in when the layout makes them clear.
 */
export function findAddress(text) {
  const clean = stripQuoted(String(text ?? "")).replace(/\r/g, "");
  if (!clean.trim() || clean.length > 1500) return { is_address: false, address: null };
  const flat = clean.replace(/\s+/g, " ");

  let postcode = null;
  let strongCode = false;
  for (const pattern of POSTCODES) {
    const found = pattern.exec(flat);
    if (found) {
      postcode = found;
      strongCode = STRONG_POSTCODES.includes(pattern);
      break;
    }
  }
  const street = STREET_FIRST.exec(flat) ?? STREET_LAST.exec(flat);
  const unit = UNIT.exec(flat);
  const country = COUNTRY.exec(flat);
  const segments = clean.split(/[\n,;]+/).map((part) => part.trim()).filter(Boolean);
  const cityCode = CITY_THEN_CODE.exec(flat);
  const looksLikeAddress =
    (strongCode && (street || unit || segments.length >= 3)) ||
    (postcode && !strongCode && (street || unit || (country && segments.length >= 3))) ||
    (cityCode && country && segments.length >= 3) ||
    (street && country) ||
    (unit && country && segments.length >= 3);
  if (!looksLikeAddress) return { is_address: false, address: null };

  // the address as written: its lines when there are lines, otherwise the stretch from the first street or unit cue to the postcode or country
  const lines = clean.split("\n").map((line) => line.trim()).filter(Boolean);
  const cue = (line) => POSTCODES.some((p) => p.test(line)) || STREET_FIRST.test(line) || STREET_LAST.test(line) || UNIT.test(line) || COUNTRY.test(line);
  let block = [];
  if (lines.length >= 2) {
    const first = lines.findIndex(cue);
    const last = lines.length - 1 - [...lines].reverse().findIndex(cue);
    let from = first;
    // a line of just a name right above the first cue belongs to the address
    if (from > 0 && digitsIn(lines[from - 1]) === 0 && words(lines[from - 1]).length <= 4 && !/[:.!?]$/.test(lines[from - 1]) && !/^(?:hi|hello|dear|thanks|thank|cheers|regards|kind|best)\b/i.test(lines[from - 1])) from -= 1;
    block = lines.slice(from, Math.min(last + 1, from + 8));
    // a phone line or an email line in the middle is not part of the address
    block = block.filter((line) => !/^\s*(?:tel|phone|mobile|mob|call|email|e-mail)\b/i.test(line));
  }
  let raw;
  if (block.length >= 2) {
    raw = block.join("\n");
  } else {
    const starts = [street?.index, unit?.index].filter((index) => index !== undefined);
    const start = starts.length ? Math.min(...starts) : Math.max(0, (postcode?.index ?? 0) - 60);
    const ends = [postcode ? postcode.index + postcode[0].length : 0, country ? country.index + country[0].length : 0];
    const end = Math.max(...ends);
    raw = flat.slice(Math.min(start, end), Math.max(end, start)).replace(/^[\s,;:]+|[\s,;:.]+$/g, "");
    if (raw.length < 8) raw = flat.slice(0, 300);
  }
  raw = raw.slice(0, 400);

  const address = { raw };
  if (postcode) {
    const us = /^([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/.exec(postcode[0].trim());
    if (us) {
      address.postal_code = us[2];
      address.region = us[1];
    } else {
      const euro = /^(\d{4,5})\s+(\p{Lu}\p{Ll}[\p{L}'.-]*)$/u.exec(postcode[0].trim());
      if (euro) {
        address.postal_code = euro[1];
        address.city = euro[2];
      } else address.postal_code = postcode[0].trim().toUpperCase().slice(0, 20);
    }
  } else if (cityCode) address.postal_code = cityCode[0].replace(/^\S+\s+/, "");
  if (country) address.country = /^(?:uk|u\.k\.|usa|u\.s\.a\.?|uae|u\.a\.e\.?)$/i.test(country[0]) ? country[0].toUpperCase() : country[0].replace(/(^|\s)(\p{L})/gu, (m, space, c) => space + c.toUpperCase());
  const phone = PHONE.exec(flat);
  if (phone) {
    const number = phone[0].trim();
    const count = digitsIn(number);
    if (count >= 9 && count <= 15 && (!postcode || !number.includes(postcode[0]))) address.phone = number.slice(0, 40);
  }
  if (block.length >= 2) {
    const [head, ...rest] = block;
    const isCue = (line) => digitsIn(line) > 0 || UNIT.test(line) || STREET_FIRST.test(line);
    let index = 0;
    if (!isCue(head) && !COUNTRY.test(head) && words(head).length <= 5) {
      address.name = head.slice(0, 120);
      index = 1;
    }
    const body = block.slice(index);
    if (body.length) address.line1 = body[0].replace(/[,;]+$/, "").slice(0, 200);
    const city = body.slice(1).find((line) => digitsIn(line) === 0 && !COUNTRY.test(line) && words(line).length <= 3);
    if (city) address.city = city.replace(/[,;]+$/, "").slice(0, 100);
    const second = body[1];
    if (second && second !== city && !POSTCODES.some((p) => p.test(second)) && !COUNTRY.test(second)) address.line2 = second.replace(/[,;]+$/, "").slice(0, 200);
    void rest;
  }
  return { is_address: true, address };
}

// ─── the whole analysis ─────────────────────────────────────────────────────────────────

/** A short plain reply with nothing in it to read: "Thanks!", "Yes please", "Will do". */
export const isPlainReply = (text) => {
  const t = String(text ?? "").trim();
  return t.length > 0 && words(t).length <= 14 && digitsIn(t) === 0 && !t.includes("?");
};

const capital = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

function summaryOf({ intent, wants, signal }, specs, isAddress) {
  if (isAddress) return "Sent a delivery address";
  if (intent === "not_interested") return capital(signal ?? "said no");
  if (intent === "question") return capital(signal ?? "asked a question");
  if (intent !== "interested") return signal === "interest put off" ? "Interested, but not yet" : null;
  const asked = wants.map((want) => (want === "quote" ? "prices" : "a sample")).join(" and ");
  const base = wants.length ? `Asked for ${asked}` : capital(signal ?? "showed interest");
  const details = [
    ...specs.items.slice(0, 2).map((item) => `${item.quantity.toLocaleString("en-GB")} ${item.name}`),
    specs.logo_or_embroidery,
    specs.deadline,
    specs.budget && `budget ${specs.budget}`,
  ].filter(Boolean);
  return (details.length ? `${base}: ${details.join(", ")}` : base).slice(0, 200);
}

/**
 * @param {string} text  the reply's text (its own words: quoted history is cut here too)
 * @param {{ optOut?: boolean }} [options]
 * @returns {{ intent: string, wants: string[], analysis: object }}
 */
export function analyseReply(text, { optOut = false } = {}) {
  const clean = stripQuoted(String(text ?? ""));
  const verdict = classifyIntent(clean, { optOut });
  const specs = extractSpecs(clean);
  const { is_address, address } = findAddress(clean);
  const question = verdict.intent === "question" || clean.includes("?");
  // a person has to read it when it says no, asks something, or says something the rules cannot place; a plain "thanks" needs nobody
  const needs_human = is_address ? false : verdict.intent === "not_interested" || question ? true : !isPlainReply(clean);
  const analysis = {
    summary: summaryOf(verdict, specs, is_address),
    intent: verdict.intent,
    wants: verdict.wants,
    specs,
    is_address,
    address: is_address ? address : null,
    needs_human,
  };
  return { intent: verdict.intent, wants: verdict.wants, analysis };
}
