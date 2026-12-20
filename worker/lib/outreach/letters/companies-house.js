// The public Companies House register: a company's registered office, and its director when it has exactly one active one.
// Officers' correspondence addresses are never used: they can be home addresses.
//
// This reads the public find-and-update.company-information.service.gov.uk pages (no API key). It is only used when the
// prospect's custom fields have a company_number. Best effort: any failure is "nothing found", never an error for the letter.
import { countedFetch, requestsLeft } from "../util.js";
import { readText } from "./research.js";
import { cleanText } from "./rules.js";

const BASE = "https://find-and-update.company-information.service.gov.uk/company";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36";
const MAX_BYTES = 600 * 1024;
const TIMEOUT_MS = 15_000;
const MIN_REQUESTS_LEFT = 30;

async function page(url, deadline) {
  if (requestsLeft() < MIN_REQUESTS_LEFT) return null;
  const ms = Math.min(TIMEOUT_MS, typeof deadline === "number" ? deadline - Date.now() : TIMEOUT_MS);
  if (ms < 1000) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ms);
  try {
    const res = await countedFetch(url, { headers: { "User-Agent": UA }, signal: abort.signal });
    if (!res.ok) {
      res.body?.cancel?.()?.catch?.(() => {});
      return null;
    }
    return await readText(res, MAX_BYTES, res.headers.get("content-type") ?? "");
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const clean = (s) => cleanText(s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim());

/** "Unit 4 Hurricane 52, Estuary Business Park, Liverpool, United Kingdom, L24 8RF" -> address parts. */
export function parseOffice(line) {
  const parts = line.split(",").map((p) => p.trim()).filter((p) => p && !/^(united kingdom|england|scotland|wales|northern ireland|uk)$/i.test(p));
  if (parts.length < 3) return null;
  const postalCode = parts.pop();
  const city = parts.pop();
  return { address1: parts.slice(0, 2).join(", "), address2: parts.slice(2).join(", "), city, postalCode };
}

export function parseDirectors(html) {
  const directors = [];
  for (const block of html.split(/<div class="appointment-\d+">/).slice(1)) {
    const name = block.match(/id="officer-name-\d+">\s*<a[^>]*>([^<]+)<\/a>/)?.[1];
    const status = block.match(/officer-status-tag-\d+[^>]*>([^<]+)</)?.[1]?.trim();
    const role = clean(block.match(/id="officer-role-\d+"[^>]*>([\s\S]*?)<\/dd>/)?.[1] ?? "");
    if (!name || status !== "Active" || !/director/i.test(role)) continue;
    const [surname, given = ""] = name.split(",").map((s) => s.trim());
    const titleCase = (s) => s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
    directors.push({ firstName: titleCase(given.split(/\s+/)[0] || ""), lastName: titleCase(surname), role: "Director" });
  }
  return directors;
}

/**
 * { active: true | false | null, office: { address1, address2, city, postalCode } | null,
 *   soleDirector: { firstName, lastName, role } | null, url } for a company number, or null when the number isn't one, the register
 * can't be read or this run has no outgoing requests to spare. active is null when the page showed no status.
 */
export async function lookupCompany(number, { deadline } = {}) {
  if (!/^[A-Z0-9]{8}$/i.test(String(number ?? ""))) return null;
  const [overview, officers] = await Promise.all([page(`${BASE}/${number}`, deadline), page(`${BASE}/${number}/officers`, deadline)]);
  if (!overview) return null;
  const office = overview.match(/id="reg-address-value"[^>]*>([\s\S]*?)<\/dd>/)?.[1] ?? overview.match(/id="roa-address"[^>]*>([\s\S]*?)<\/span>/)?.[1];
  const status = clean(overview.match(/id="company-status"[^>]*>([\s\S]*?)<\/dd>/)?.[1] ?? "");
  const directors = officers ? parseDirectors(officers) : [];
  return {
    // null when the page showed no status at all (its layout changed): unknown is not the same as dissolved.
    active: status ? /^active$/i.test(status) : null,
    office: office ? parseOffice(clean(office)) : null,
    soleDirector: directors.length === 1 ? directors[0] : null,
    url: `${BASE}/${number}`,
  };
}
