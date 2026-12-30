// The Cold calls page's rules: node --test scripts/cold-calls.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { countByStatus, inView, searchRows, splitPhones, telHref, toRow } from "../src/lib/coldCalls.js";

const call = (outcome, created_at, extra = {}) => ({ id: created_at, outcome, created_at, note: null, callback_on: null, ...extra });
const brand = (extra = {}) => ({ id: "1", company: "Northside", website: "https://www.northside.co/", email: "a@northside.co", phone: "+1 416-303-0661", city: "Toronto", country: "CA", calls: [], ...extra });

test("a cell with several numbers becomes one button each", () => {
  assert.deepEqual(splitPhones("7634120841; 7634120840"), ["7634120841", "7634120840"]);
  assert.deepEqual(splitPhones("(317) 768-0217 / +44 20 7946 0000, (317) 768-0217"), ["(317) 768-0217", "+44 20 7946 0000"]);
  assert.deepEqual(splitPhones("'+61 2 9000 0000"), ["+61 2 9000 0000"]);
  assert.deepEqual(splitPhones("call us"), []);
});

test("a brand nobody has phoned is Not called", () => {
  const row = toRow(brand());
  assert.equal(row.status, "new");
  assert.equal(row.calledAt, null);
  assert.equal(row.place, "Toronto, CA");
  assert.deepEqual(row.history, []);
});

test("the latest call gives the status, whatever order they arrive in", () => {
  const row = toRow(brand({ calls: [call("no_answer", "2026-12-01T05:00:00Z", { note: "rang out" }), call("call_back", "2026-12-03T05:00:00Z", { callback_on: "2026-12-05", note: "ask for Sam" })] }));
  assert.equal(row.status, "call_back");
  assert.equal(row.note, "ask for Sam");
  assert.equal(row.callbackOn, "2026-12-05");
  assert.equal(row.calledAt, "2026-12-03T05:00:00Z");
  assert.deepEqual(row.history.map((c) => c.outcome), ["call_back", "no_answer"]);
});

test("the last note stays in sight after a call with none", () => {
  const row = toRow(brand({ calls: [call("contacted", "2026-12-01T05:00:00Z", { note: "buys 200 a season" }), call("no_answer", "2026-12-02T05:00:00Z")] }));
  assert.equal(row.note, "buys 200 a season");
  assert.equal(row.callbackOn, null);
});

test("a brand without a name is known by its website", () => {
  assert.equal(toRow(brand({ company: "" })).name, "northside.co");
  assert.equal(toRow(brand({ company: null, website: null })).name, "a@northside.co");
});

test("search finds a name, an address or a number typed any way", () => {
  const rows = [toRow(brand()), toRow(brand({ id: "2", company: "Other", website: "https://other.co", email: "b@other.co", phone: "020 7946 0000" }))];
  assert.deepEqual(searchRows(rows, "north").map((r) => r.id), ["1"]);
  assert.deepEqual(searchRows(rows, "4163030661").map((r) => r.id), ["1"]);
  assert.deepEqual(searchRows(rows, "B@OTHER").map((r) => r.id), ["2"]);
  assert.equal(searchRows(rows, "").length, 2);
});

test("each status is counted and shown on its own tab", () => {
  const rows = [toRow(brand()), toRow(brand({ id: "2", calls: [call("interested", "2026-12-01T05:00:00Z")] }))];
  const counts = countByStatus(rows);
  assert.equal(counts.all, 2);
  assert.equal(counts.new, 1);
  assert.equal(counts.interested, 1);
  assert.equal(counts.no_answer, 0);
  assert.equal(inView(rows[1], "interested"), true);
  assert.equal(inView(rows[1], "new"), false);
  assert.equal(inView(rows[1], "all"), true);
});

test("the call link keeps a number as written unless it has its country code", () => {
  assert.equal(telHref("+44 (0)20 7946 0000"), "tel:+442079460000");
  assert.equal(telHref("(317) 768-0217"), "tel:3177680217");
});
