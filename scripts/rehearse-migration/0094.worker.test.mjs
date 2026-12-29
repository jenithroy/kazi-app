// What the Worker does with requests once 0094 is applied, over real HTTP: the real Worker code -> a pretend Supabase -> the real SQL.
// Unpaid requests and e-mail addresses become leads; an order paid on a website stays an order.
//   node 0094.worker.test.mjs      (or: npm run test:0094:worker)
import { randomUUID } from "node:crypto";
import { startDevServer } from "./website-orders-dev.mjs";

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${detail}` : ""); }
};

const dev = await startDevServer({ quiet: true, leads: true, env: { LOGO_INSTAGRAM_DIRECT: "off" } });
const API = `${dev.base}/api/website-orders`;
const SITE = "https://kazimanufacturing.com";
let ip = 0;
// origin: null is a shop's own server (the Blanks Worker), which sends no Origin
const post = async (url, body, { origin = SITE, headers = {} } = {}) => {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}), "x-test-ip": `198.51.100.${++ip}`, ...headers }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const orders = async () => (await (await fetch(`${dev.base}/__dev/orders`)).json()).web;
const leads = async () => (await (await fetch(`${dev.base}/__dev/leads`)).json());
const leadBy = async (ref) => (await leads()).find((l) => l.ref === ref);
const png = () => { const b = new Uint8Array(400); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 44, 0, 0, 0, 120, 8, 6]); return Buffer.from(b).toString("base64"); };

const request = (page, over = {}) => ({
  v: 1, key: randomUUID(), kind: "quote", contact: { name: "Bo Tamang", email: `bo${++ip}@brand.example` },
  items: [{ garment: "knitwear", label: "Knitwear", qty: 250 }], message: "Please quote.", source: { page }, ...over,
});

try {
  const health = await (await fetch(`${API}/health`, { headers: { Origin: SITE } })).json();
  ok("health says the leads door is there", health.ok === true && health.leads === true, JSON.stringify(health));

  const quote = request("/");
  const q = await post(API, quote);
  ok("a quote request is taken", q.status === 200 && q.body.ok && /^WEB-/.test(q.body.ref), JSON.stringify(q.body));
  ok("it is a lead, not an order", Boolean(await leadBy(q.body.ref)) && (await orders()).length === 0);
  const resent = await post(API, quote);
  ok("a resend answers with the same number", resent.body.duplicate === true && resent.body.ref === q.body.ref, JSON.stringify(resent.body));

  const priced = await post(API, request("/pricing/"));
  ok("the pricing form is marked pricing", (await leadBy(priced.body.ref))?.source === "pricing");

  const embroidery = await post(API, request("/blanks-by-pinkk/embroidery", {
    contact: { name: "Cy", email: "cy@example.test", company: "Blanks By Pinkk" }, service: "Embroidery (Blanks By Pinkk)",
    files: [{ kind: "artwork", name: "art.png", data: png() }],
  }), { origin: null });
  const el = await leadBy(embroidery.body.ref);
  ok("a Blanks embroidery request is a Blanks lead", el?.site === "blanks" && el?.source === "embroidery" && !el?.company, JSON.stringify(el && { site: el.site, source: el.source, company: el.company }));
  ok("its artwork is kept", el?.web?.files?.length === 1);

  const paid = await post(API, request("/blanks-by-pinkk", { service: "Blanks By Pinkk shop order, already paid" }), { origin: null });
  ok("an order paid in the Blanks shop is an order", paid.body.ok && (await orders()).some((o) => o.orderId === paid.body.ref) && !(await leadBy(paid.body.ref)), JSON.stringify(paid.body));
  ok("and it waits for Sales", (await orders()).find((o) => o.orderId === paid.body.ref)?.releasedAt === null);
  const flagged = await post(API, request("/blanks-by-pinkk", { paid: true }), { origin: null });
  ok("so is one that says paid", (await orders()).some((o) => o.orderId === flagged.body.ref));

  const popup = { v: 1, key: randomUUID(), lead: true, source: "popup", contact: { email: "pop@example.test" }, message: "Popup.", page: "/collections/", hp: "" };
  const p = await post(`${API}/lead`, popup);
  const pl = p.body && (await leadBy(p.body.ref));
  ok("a popup e-mail is a lead with no order fields", p.status === 200 && pl?.source === "popup" && pl?.site === "kazi" && pl?.quantity === null, JSON.stringify(p.body));
  ok("a resend of it adds nothing", (await post(`${API}/lead`, popup)).body.duplicate === true);
  const shop = await post(`${API}/lead`, { ...popup, key: randomUUID(), contact: { email: "shop@example.test" }, page: "/blanks-by-pinkk" }, { origin: null });
  ok("the Blanks popup is a Blanks lead", (await leadBy(shop.body.ref))?.site === "blanks");

  const merch = await post(`${API}/lead`, { v: 1, key: randomUUID(), source: "merch", contact: { email: "m@example.test", name: "Mo" }, summary: "Hoodies, caps", quantity: 120, page: "/merch/" });
  const ml = await leadBy(merch.body.ref);
  ok("the merch form keeps what they want", ml?.summary === "Hoodies, caps" && ml?.quantity === 120 && ml?.name === "Mo", JSON.stringify(ml));

  for (const [what, over, status] of [["no e-mail", { contact: {} }, 400], ["a filled honeypot", { hp: "x" }, 400], ["an unknown source", { source: "quote" }, 400]]) {
    const r = await post(`${API}/lead`, { ...popup, key: randomUUID(), ...over });
    ok(`${what} is refused`, r.status === status, `${r.status}`);
  }
  ok("another website is refused", (await post(`${API}/lead`, { ...popup, key: randomUUID() }, { origin: "https://evil.example" })).status === 403);

  // the Blanks shop's Worker reaches the dashboard from one Cloudflare address whoever its visitor is, and names the visitor
  const statuses = async (n, headers) => {
    const got = [];
    for (let i = 0; i < n; i++) got.push((await post(`${API}/lead`, { ...popup, key: randomUUID(), contact: { email: `v${++ip}@example.test` }, page: "/blanks-by-pinkk" }, { origin: null, headers: headers(i) })).status);
    return got;
  };
  const shopWorker = (visitor, zone = "blanksbypinkk.com") => ({ "x-test-ip": "2a06:98c0:3600::103", "cf-worker": zone, "x-visitor-ip": visitor });
  ok("twelve visitors of the shop are twelve addresses", (await statuses(12, (i) => shopWorker(`192.0.2.${i}`))).every((s) => s === 200));
  const one = await statuses(11, () => shopWorker("192.0.2.200"));
  ok("one visitor of the shop still has the hourly limit", one.slice(0, 10).every((s) => s === 200) && one[10] === 429, one.join());
  const other = await statuses(11, (i) => shopWorker(`192.0.2.${100 + i}`, "other.example"));
  ok("another Worker cannot name visitors", other[10] === 429, other.join());
  const browser = await statuses(11, (i) => ({ "x-test-ip": "203.0.113.9", "cf-worker": "blanksbypinkk.com", "x-visitor-ip": `192.0.2.${50 + i}` }));
  ok("nor can a browser that sends the same headers", browser[10] === 429, browser.join());
} finally {
  await dev.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
