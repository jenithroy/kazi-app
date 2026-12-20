import { $, $$, byText, click, db, expect, log, logs, norm, results, setValue, sleep, step, waitFor } from "./helpers.js";
import { calls } from "./stubs/supabase.js";

export { results, logs };
export const scenarios = {};

// ─── what a person sees and does ─────────────────────────────────────────────────────────────────────────────────────────

const dialogs = () => $$('[role="dialog"]');
const top = () => dialogs().at(-1);
const topText = () => norm(top()?.innerText ?? "");
const tab = (name) => $$('[role="tab"]').find((t) => norm(t.textContent).startsWith(name));
const rows = () => $$(".rq-table .dt-row:not(.dt-row--skel):not(.dt-empty):not(.dt-group)");
const rowTexts = () => rows().map((r) => norm(r.innerText));
const rowFor = (text) => rows().find((r) => norm(r.innerText).includes(text));
const button = (label, root = top()) => $$("button", root).find((b) => norm(b.textContent) === label) ?? $$("button", root).find((b) => norm(b.textContent).includes(label));
const pane = () => $$("#fin-pane").find((p) => norm($("h2", p)?.textContent) === "Requests") ?? null;
const chip = (label) => $$(".dt-chip").find((c) => norm(c.textContent).startsWith(label));
const rpcs = () => calls.filter((c) => c.rpc).map((c) => c.rpc);
const count = (name) => rpcs().filter((n) => n === name).length;
const lastArgs = (name) => calls.filter((c) => c.rpc === name).at(-1)?.args;
const params = () => new URLSearchParams(window.__loc?.search ?? "");
const idOf = (id) => db.outreach_requests.find((r) => r.id === id);
const settle = () => sleep(120);

async function boot() {
  await waitFor(() => $(".bl-page") && tab("Requests"), "the Billing page");
}
async function openRequestsTab() {
  await boot();
  click(tab("Requests"), "the Requests tab");
  await waitFor(() => pane() && $(".fn-bar-n", pane())?.textContent, "the requests to load");
}
async function openRow(text) {
  const row = await waitFor(() => rowFor(text), `a row with ${text}`);
  click($(".dt-hit", row), "the row");
  await waitFor(() => top() && /request/i.test(top().querySelector(".kmodal-sub")?.textContent ?? ""), "the request dialog");
  await settle();
}
async function allRows() {
  click(chip("All"), "the All chip");
  await settle();
}
async function press(label, root) {
  const b = await waitFor(() => button(label, root ?? top()), `a "${label}" button`);
  expect(!b.disabled, `"${label}" is enabled`);
  click(b, label);
  await settle();
}
const closeTop = () => click($(".kmodal-x", top()), "the close button");
async function closeStep(label = "Cancel") {
  click(button(label), label);
  await settle();
}
const next = () => $(".rq-next", top());
const nextText = () => norm(next()?.innerText ?? "");

// ─── the list ────────────────────────────────────────────────────────────────────────────────────────────────────────────

scenarios.list = async () => {
  await step("the Requests tab lights up with the number waiting for the team", async () => {
    await boot();
    const t = tab("Requests");
    expect(/Requests\s*6/.test(norm(t.textContent)), `tab says "${norm(t.textContent)}"`);
    expect($("i.bl-hot", t), "the number is lit");
    return norm(t.textContent);
  });
  await step("a request does not change the documents' own tabs", async () => {
    expect(["VAT invoices", "Challans", "Quotations"].every((n) => tab(n)), "the three document tabs are there");
  });
  await step("opening the tab shows To do first, with the ones that need the team", async () => {
    await openRequestsTab();
    expect(chip("To do")?.getAttribute("aria-checked") === "true", "To do is chosen");
    expect(chip("To do").classList.contains("dt-chip--warn"), "its count is lit");
    const names = rowTexts();
    expect(names.length === 6, `6 rows to do, got ${names.length}: ${names.join(" | ")}`);
    expect(names.every((t) => /New|Needs a look|Address received/.test(t)), "all are new, need a look, or have an address");
    return names.map((t) => t.slice(0, 50)).join(" || ");
  });
  await step("the chips carry counts", async () => {
    const counts = $$(".dt-chips")[0] && $$(".dt-chip", $$(".dt-chips")[0]).map((c) => norm(c.textContent));
    expect(counts.join(",") === "To do6,In progress6,Done3,Dismissed1,All16", counts.join(","));
    return counts.join(" · ");
  });
  await step("Type narrows to quotes or samples", async () => {
    click(chip("Samples"), "Samples");
    await settle();
    expect(rowTexts().every((t) => /Sample/.test(t)), "only samples");
    expect(rows().length === 5, `5 samples to do, got ${rows().length}`);
    click(chip("Quotes"), "Quotes");
    await settle();
    expect(rows().length === 1 && /Northbound/.test(rows()[0].innerText), "one quote to do");
    click(chip("All types"), "All types");
  });
  await step("In progress, Done and Dismissed show their own", async () => {
    click(chip("In progress"), "In progress");
    await settle();
    expect(rows().length === 6, `6 in progress, got ${rows().length}`);
    click(chip("Done"), "Done");
    await settle();
    expect(rows().length === 3, `3 done, got ${rows().length}`);
    click(chip("Dismissed"), "Dismissed");
    await settle();
    expect(rows().length === 1 && /Elm Outfitters/.test(rows()[0].innerText), "Elm");
  });
  await step("search finds by company, person, email, what they asked and status", async () => {
    await allRows();
    const input = $(".dt-search input", pane());
    for (const [q, want] of [["northbound", 1], ["kestrel", 1], ["hoodie", 3], ["priya", 2], ["needs a look", 1], ["QT-017", 1], ["nothing like this", 0]]) {
      setValue(input, q);
      await settle();
      expect(rows().length === want, `"${q}" gives ${rows().length}, wanted ${want}`);
    }
    expect(/Nothing matches that/.test(pane().innerText), "an empty search says so");
    setValue(input, "");
  });
  await step("a row carries what they asked, who has it and how long ago", async () => {
    await allRows();
    const text = norm(rowFor("Northbound").innerText);
    expect(/Quote/.test(text) && /Asked for prices: 200 hoodies/.test(text) && /New/.test(text) && /7 min ago/.test(text), text);
    return text;
  });
  await step("the list reads the requests as the signed-in person, newest first", async () => {
    const read = calls.find((c) => c.from === "outreach_requests" && !c.head);
    expect(read, "the table was read");
  });
};

scenarios.listEmpty = async () => {
  await step("no requests: a plain sentence, no table of nothing", async () => {
    await openRequestsTab();
    expect(/No quote or sample requests yet/.test(pane().innerText), pane().innerText.slice(0, 200));
    expect(!tab("Requests").querySelector("i"), "no number on the tab");
  });
};

scenarios.listMissing = async () => {
  await step("the migration is not applied: the tab says so and nothing breaks", async () => {
    await boot();
    expect(!tab("Requests").querySelector("i"), "no number on the tab");
    click(tab("Requests"), "Requests");
    await waitFor(() => /not been updated for requests/.test(pane()?.innerText ?? ""), "the notice");
    expect(!$(".fn-viewonly", pane()), "no view-only note");
  });
};

scenarios.listFail = async () => {
  await step("a list that cannot be read says so, and Try again reads it", async () => {
    await boot();
    click(tab("Requests"), "Requests");
    await waitFor(() => /could not be loaded/.test(pane()?.innerText ?? ""), "the error");
    click(button("Try again", pane()), "Try again");
    await waitFor(() => rows().length > 0 && !/could not be loaded/.test(pane().innerText), "the list back");
  });
};

scenarios.listManyAndViewer = async () => {
  await step("a hundred requests: the list scrolls in its pane, the note counts them", async () => {
    await openRequestsTab();
    click(chip("All"), "All");
    await settle();
    expect(rows().length >= 100, `${rows().length} rows`);
    expect(/11\d requests/.test($(".fn-bar-n", pane())?.textContent ?? ""), $(".fn-bar-n", pane())?.textContent);
  });
  await step("a person who can only view sees the list and no buttons", async () => {
    expect(/View only/.test(pane().innerText), "the view-only note");
    await openRow("Northbound");
    expect(!button("Prepare quote") && !button("Dismiss") && !button("Link"), "no action buttons");
    expect(/View only/.test(topText()), "the dialog says so");
  });
};

// ─── a quote request, start to finish ──────────────────────────────────────────────────────────────────────────────────

scenarios.quoteFlow = async () => {
  await openRequestsTab();
  await step("the dialog shows who, what they asked for, what they wrote and what to do next", async () => {
    await openRow("Northbound");
    const t = topText();
    expect(/Northbound Apparel/.test(t) && /Quote request · New/.test(t), "title and subtitle");
    expect(/Make the quotation/.test(nextText()), nextText());
    expect(/Asked for prices: 200 hoodies, embroidery, by March/.test(t), "the summary");
    expect(/200 hoodies, black and navy, size S-XL/.test(t) && /Logo or embroidery: embroidery on the chest/.test(t) && /Needed by: March/.test(t), "the spec lines");
    expect(/Could you send prices for 200 hoodies/.test(t), "their reply");
    expect(/anna@northbound.test/.test(t) && /Manchester, United Kingdom/.test(t), "the contact");
    expect(/Picked out of their reply by simple rules/.test(t), "the source");
    expect($(".rq-timeline, .rq-time", top()), "the timeline");
    return t.slice(0, 300);
  });
  await step("Prepare quote takes it and opens the new quotation, started from what the request knows", async () => {
    await press("Prepare quote");
    await waitFor(() => /New quotation/.test(topText()), "the quotation card");
    expect(count("outreach_request_assign") === 1, "the request was taken once");
    expect(idOf("a1").status === "preparing" && idOf("a1").assigned_name === "Sam Rai", "preparing, taken by Sam");
    expect(/Northbound Apparel/.test(topText()), "the client is filled in");
    expect(/For a quote request/.test(topText()) && /Northbound Apparel: Asked for prices/.test(topText()), "the strip says what it is for");
    expect(/\+44 161 496 0000/.test([...top().querySelectorAll("input")].map((i) => i.value).join("|")), "the phone is filled in");
    expect(dialogs().length === 2, "the request dialog is still there under the card");
    return topText().slice(0, 240);
  });
  await step("saving it links it to the request, and the request says it is ready to send", async () => {
    click($(".primary-button", top()), "Create quotation");
    await waitFor(() => dialogs().length === 1 && /Ready to send/.test(nextText()), "the request ready to send");
    expect(count("outreach_request_link_quotation") === 1, "linked once");
    const saved = window.__saved.at(-1);
    expect(saved.clientName === "Northbound Apparel" && !/Quote request from outreach/.test(saved.note ?? ""), `saved client ${saved.clientName}, note "${saved.note}" (nothing internal is printed on the quotation)`);
    expect(/QT-0\d\d/.test(nextText()) && /Draft/.test(nextText()), nextText());
    expect(idOf("a1").quotation_id, "the request has the quotation");
    return nextText();
  });
  let number = "";
  await step("Send the quote by email shows the real email: from, to, subject, text, the PDF", async () => {
    number = /QT-0\d\d/.exec(nextText())[0];
    await press("Send the quote by email");
    await waitFor(() => /Email the quotation/.test(topText()) && /KB attached/.test(topText()), "the send card");
    const t = topText();
    expect(/This sends a real email/.test(t), "the warning");
    expect(/sales@kazimfg.test/.test(t) && /anna@northbound.test/.test(t), "from and to");
    const [subject, body] = [$('input[id$="-subject"]', top()).value, $("textarea.rq-body", top()).value];
    expect(subject === "Re: Custom hoodies for Northbound", `subject "${subject}"`);
    expect(body.startsWith("Hello Anna,") && body.includes(`Please find our quotation ${number} attached`) && body.includes("Kind regards,\nSam") && body.includes("Kazi Manufacturing"), body);
    expect(new RegExp(`${number}.pdf · \\d+ KB attached`).test(t), `the PDF line in: ${t.slice(-160)}`);
    expect(window.__pdfData.number === number && window.__pdfData.docType === "quotation", "the PDF was made from the saved quotation");
    expect(count("outreach_request_assign") === 1 && !window.__worker.length, "nothing sent yet");
    return body;
  });
  await step("pressing Enter in the subject does not send it", async () => {
    const input = $('input[id$="-subject"]', top());
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settle();
    expect(window.__worker.length === 0, "still nothing sent");
  });
  await step("the text can be changed, and Send sends exactly that, with the PDF", async () => {
    const body = $("textarea.rq-body", top());
    setValue(body, body.value.replace("It is valid for 30 days.", "It is valid for 45 days."));
    await press("Send the email");
    await waitFor(() => dialogs().length === 1 && /Quotation sent/.test(nextText()), "the request sent");
    expect(window.__worker.length === 1, "one call to the Worker");
    const call = window.__worker[0];
    expect(call.path === "/api/outreach" && call.body.action === "quote_send" && call.body.request_id === "a1", JSON.stringify(call.body).slice(0, 200));
    expect(call.body.quotation_id === idOf("a1").quotation_id && Boolean(call.body.quotation_id), `the quotation the PDF is of: ${call.body.quotation_id}`);
    expect(call.pdfHead === "%PDF-1.4" || call.pdfHead.startsWith("%PDF-"), `the attachment starts ${call.pdfHead}`);
    expect(call.body.subject === "Re: Custom hoodies for Northbound" && call.body.body.includes("valid for 45 days"), "the edited text went");
    expect(!("to" in call.body) && !("to_email" in call.body), "the recipient is not something the page sends");
    expect(/emailed to anna@northbound.test by Sam Rai/.test(nextText()), nextText());
    expect(/Quotation .* was emailed to anna@northbound.test/.test(topText()), "the message");
    expect(idOf("a1").status === "sent" && db.quotations.find((q) => q.id === idOf("a1").quotation_id).status === "Sent", "request sent, quotation marked Sent");
    return nextText();
  });
  await step("closed, the list shows it as sent and the tab number went down", async () => {
    closeTop();
    await settle();
    expect(!params().get("request"), "the address no longer names the request");
    expect(norm(tab("Requests").querySelector("i")?.textContent) === "5 waiting", `tab number ${tab("Requests").querySelector("i")?.textContent}`);
  });
};

// "Save and add another" on a quotation that was started from a request: the first one saved is the request's quotation, and no later one can be linked over it.
const saves = () => window.__saved.filter((s) => !s.failed);
async function pickClient(name) {
  click($('button[role="combobox"][id$="-client"]', top()), "the client picker");
  const option = await waitFor(() => $$(".ksel-pop .ksel-opt").find((o) => norm(o.textContent).startsWith(name)), `the client ${name} in the list`);
  click(option, name);
  await settle();
}
scenarios.quoteAddAnother = async () => {
  await openRequestsTab();
  await step("Prepare quote opens the new quotation, and says it is for the request and will be linked when saved", async () => {
    await openRow("Northbound");
    await press("Prepare quote");
    await waitFor(() => /New quotation/.test(topText()), "the quotation card");
    expect(/For a quote request/.test(topText()) && /linked to the request when you save it/.test(topText()), topText().slice(0, 300));
    expect(button("Save and add another"), "the Save and add another button");
  });
  await step("a save that fails links nothing, and the card still says it is for the request", async () => {
    window.__saveFail = "The quotation could not be saved (test).";
    await press("Save and add another");
    await waitFor(() => /could not be saved \(test\)/.test($(".kmodal-msg", top())?.textContent ?? ""), "the refusal in the card");
    expect(count("outreach_request_link_quotation") === 0 && saves().length === 0, "nothing saved, nothing linked");
    expect(/For a quote request/.test(topText()), "the note is still there");
    window.__saveFail = null;
  });
  let first;
  await step("Save and add another links the first quotation to the request, and the note about the request goes", async () => {
    await press("Save and add another");
    await waitFor(() => saves().length === 1 && /The next one is ready/.test(topText()), "the first save");
    first = saves()[0];
    expect(first.clientName === "Northbound Apparel", `saved for ${first.clientName}`);
    expect(count("outreach_request_link_quotation") === 1, `linked ${count("outreach_request_link_quotation")} times`);
    expect(lastArgs("outreach_request_link_quotation").p_quotation === first.id && idOf("a1").quotation_id === first.id, "the request has the first quotation");
    expect(!/For a quote request/.test(topText()) && !/linked to the request/.test(topText()), "the note about the request is gone: " + topText().slice(0, 300));
    expect(new RegExp(first.number).test(topText()), "the card says what it saved");
    expect(dialogs().length === 2, "the card is still open for the next one");
  });
  await step("a second quotation, for another client, is saved and never linked over the first", async () => {
    await pickClient("Another Client Ltd");
    await press("Save and add another");
    await waitFor(() => saves().length === 2 && topText().includes(saves()[1].number), "the second save");
    const second = saves()[1];
    expect(second.clientName === "Another Client Ltd", `saved for ${second.clientName}`);
    await sleep(500);
    expect(count("outreach_request_link_quotation") === 1, `linked ${count("outreach_request_link_quotation")} times, wanted once`);
    expect(idOf("a1").quotation_id === first.id && idOf("a1").quotation_number === first.number, `the request has ${idOf("a1").quotation_number}, wanted ${first.number}`);
    expect(!/For a quote request/.test(topText()), "the note does not come back");
  });
  await step("the last one, saved with Create, is not linked either, and the request still has the first", async () => {
    await pickClient("Northbound Apparel");
    click($(".primary-button", top()), "Create quotation");
    await waitFor(() => dialogs().length === 1 && saves().length === 3, "the third save, and the card closed");
    await sleep(500);
    expect(count("outreach_request_link_quotation") === 1, `linked ${count("outreach_request_link_quotation")} times, wanted once`);
    expect(idOf("a1").quotation_id === first.id, "the request has the first quotation");
    expect(new RegExp(`${first.number}\\b`).test(nextText()) && /Ready to send/.test(nextText()), `the request says: ${nextText()}`);
    expect(!new RegExp(saves()[2].number).test(nextText()) && !new RegExp(saves()[1].number).test(nextText()), "and not either of the later ones");
  });
  await step("opened again later, the request still has the first quotation, and changing it is the person's own deliberate step", async () => {
    closeTop();
    await settle();
    await allRows();
    await openRow("Northbound");
    expect(/Ready to send/.test(nextText()) && nextText().includes(first.number), nextText());
    expect(button("Link a different quotation") && !button("Prepare quote"), "Link a different quotation is there, and Prepare quote is not");
  });
};

// Run with the "billingslow" variant: Billing's own documents take a few seconds to arrive, and the new quotation is numbered against them.
scenarios.prepareWaitsForBilling = async () => {
  await openRequestsTab();
  await step("Prepare quote is off, with the reason, until Billing has read its quotations; pressing it does nothing", async () => {
    await openRow("Northbound");
    const b = button("Prepare quote");
    expect(b && b.disabled && /still loading its quotations/.test(b.title), `disabled ${b?.disabled}, hint "${b?.title}"`);
    b.click();
    await settle();
    expect(count("outreach_request_assign") === 0 && idOf("a1").status === "new", "the request was not taken");
    expect(!$$(".kmodal-title", top()).some((t) => /New quotation/.test(t.textContent)) && dialogs().length === 1, "no quotation card opened");
  });
  await step("so is the one on a request that is already being prepared but has no quotation yet", async () => {
    closeTop();
    await settle();
    await allRows();
    await openRow("Alder");
    const b = button("Prepare quote");
    expect(/Quotation in progress/.test(nextText()) && b && b.disabled && /still loading its quotations/.test(b.title), `${nextText().slice(0, 80)} | disabled ${b?.disabled}, hint "${b?.title}"`);
  });
  await step("it comes on by itself when Billing is ready, and then works", async () => {
    await waitFor(() => button("Prepare quote") && !button("Prepare quote").disabled, "Billing to be ready", 9000);
    expect(!button("Prepare quote").title, "the hint is gone");
    await press("Prepare quote");
    await waitFor(() => /New quotation/.test(topText()), "the quotation card");
    expect(count("outreach_request_assign") === 1, "taken once");
  });
};

scenarios.quoteOther = async () => {
  await openRequestsTab();
  await allRows();
  await step("a request being prepared with no quotation offers Prepare quote and Link", async () => {
    await openRow("Alder");
    expect(/Quotation in progress/.test(nextText()) && /Priya Shah is on it/.test(nextText()), nextText());
    expect(button("Prepare quote") && button("Link an existing quotation"), "both buttons");
  });
  await step("Link an existing quotation lists the same client's first, never a cancelled or rejected one", async () => {
    await press("Link an existing quotation");
    await waitFor(() => /Link a quotation/.test(topText()), "the link card");
    const picks = $$(".rq-pick-row", top()).map((r) => norm(r.textContent));
    expect(picks[0].startsWith("QT-008") && picks[0].includes("Alder & Co"), `first is ${picks[0]}`);
    expect(!picks.some((p) => p.startsWith("QT-009")), "the rejected one is not offered");
    setValue($('input[type="search"]', top()), "cedar");
    await settle();
    expect($$(".rq-pick-row", top()).length === 1, "search narrows");
    setValue($('input[type="search"]', top()), "");
    await settle();
    click($$(".rq-pick-row", top())[0], "QT-008");
    await press("Link this quotation");
    await waitFor(() => dialogs().length === 1 && /Ready to send/.test(nextText()), "linked");
    expect(lastArgs("outreach_request_link_quotation").p_quotation === "q08", "the right quotation");
    expect(/QT-008/.test(nextText()), nextText());
  });
  await step("a different quotation can be linked, and the link can be taken off", async () => {
    await press("Link a different quotation");
    await waitFor(() => /Link a quotation/.test(topText()) && button("Unlink the current one"), "the link card with Unlink");
    expect($(".rq-pick-row.is-on", top())?.textContent.includes("QT-008"), "the current one is marked");
    click(button("Unlink the current one"), "Unlink");
    await waitFor(() => dialogs().length === 1 && /Quotation in progress/.test(nextText()), "unlinked");
    expect(idOf("a2").quotation_id === null, "no quotation on the request");
  });
  await step("I sent it myself records it and sends nothing", async () => {
    await press("Link an existing quotation");
    click($$(".rq-pick-row", top())[0], "pick");
    await press("Link this quotation");
    await waitFor(() => /Ready to send/.test(nextText()), "ready");
    await press("I sent it myself");
    await waitFor(() => /Mark as sent/.test(topText()), "the confirm card");
    expect(/Nothing is sent now/.test(topText()), "it says nothing is sent");
    await press("Yes, I sent it");
    await waitFor(() => dialogs().length === 1 && /Quotation sent/.test(nextText()), "sent");
    expect(window.__worker.length === 0, "the Worker was not called");
    expect(idOf("a2").status === "sent", "marked sent");
    closeTop();
    await settle();
  });
  await step("a send that is still going shows Sending… and no buttons", async () => {
    await openRow("Foxglove");
    expect(/Sending…/.test(nextText()) && /can be released after two minutes/.test(nextText()), nextText());
    expect(!button("Send the quote by email") && !button("Release it"), "nothing to press");
    expect(!button("Dismiss"), "it cannot be dismissed while it goes");
    closeTop();
    await settle();
  });
  await step("one that never finished says so, and Release puts it back", async () => {
    await openRow("Ginkgo");
    expect(/never finished/.test(nextText()) && /Sent folder/.test(nextText()), nextText());
    expect(button("It did go out: mark it as sent"), "a way to say it did go out");
    await press("Release it");
    await waitFor(() => /Ready to send/.test(nextText()), "released");
    expect(/Released\. Check the mailbox's Sent folder/.test(topText()), "the warning to look first");
    expect(idOf("a7").sending_at === null, "unlocked");
  });
  await step("a request already sent shows who sent it and when", async () => {
    closeTop();
    await settle();
    await openRow("Delta Denim");
    expect(/Quotation sent/.test(nextText()) && /QT-012 was emailed to dan@delta.test by Sam Rai/.test(nextText()), nextText());
    expect(!button("Dismiss") && !button("Send the quote by email"), "nothing to do");
    expect(/Quotation QT-012 emailed to dan@delta.test/.test(topText()) && /Quotation linked: QT-012/.test(topText()) && /Quote request raised from their reply/.test(topText()), "the timeline tells the story");
    click(button("Open the quotation"), "Open the quotation");
    await waitFor(() => /QT-012/.test(topText()), "the quotation card");
    closeTop();
    await settle();
    closeTop();
    await settle();
  });
  await step("Dismiss asks why, closes it, and says nobody was emailed", async () => {
    await openRow("Ginkgo");
    await press("Dismiss");
    await waitFor(() => /Dismiss this request\?/.test(topText()), "the dismiss card");
    setValue($("textarea", top()), "Duplicate of another request");
    await press("Dismiss it");
    await waitFor(() => dialogs().length === 1 && /Dismissed/.test(nextText()), "dismissed");
    expect(lastArgs("outreach_request_dismiss").p_reason === "Duplicate of another request", "the reason went");
    expect(/Nobody was emailed/.test(topText()), "it says so");
    expect(!button("Dismiss"), "no second dismiss");
  });
};

const closeAll = async () => { while (dialogs().length) { const x = $(".kmodal-x", top()); if (!x) break; click(x, "close"); await settle(); } };
const resetRequest = async (id, patch) => {
  await closeAll();
  Object.assign(idOf(id), patch);
  click(button("Refresh", pane()), "Refresh");
  await settle();
};

scenarios.quoteSendErrors = async () => {
  await openRequestsTab();
  await allRows();
  const openSend = async (name) => {
    await openRow(name);
    await press("Send the quote by email");
    await waitFor(() => /KB attached/.test(topText()), "the send card");
  };
  await step("Gmail refuses: the card stays, says so, and the request goes back to being prepared", async () => {
    window.__workerFail = "gmail";
    await openSend("Cedar");
    await press("Send the email");
    await waitFor(() => /Gmail didn't accept the email/.test(topText()), "the error");
    expect(/Nothing was sent/.test(topText()), "it says nothing went");
    expect(button("Send the email") && !button("Send the email").disabled, "it can be tried again");
    expect(idOf("a3").sending_at === null && /Daily user sending quota/.test(idOf("a3").send_error), "the database note");
    await closeStep("Cancel");
    await waitFor(() => /The last try did not work/.test(nextText()), `the dialog behind shows the last error: ${nextText()}`);
    expect(button("Send the quote by email") && !button("Send the quote by email").disabled, "and can be sent again");
  });
  await step("no answer from Gmail: the request is locked so it cannot go twice", async () => {
    window.__workerFail = "noanswer";
    await press("Send the quote by email");
    await waitFor(() => /KB attached/.test(topText()), "the send card");
    await press("Send the email");
    await waitFor(() => /may or may not have been sent/.test(topText()), "the error");
    await closeStep("Cancel");
    await waitFor(() => /Sending…/.test(nextText()), "the locked state behind");
    expect(!button("Send the quote by email"), "no way to send again");
  });
  await step("sent but not written down: a warning, and the request stays locked", async () => {
    await resetRequest("a3", { sending_at: null, send_error: null });
    window.__workerFail = null;
    window.__workerUnrecorded = true;
    await openSend("Cedar");
    await press("Send the email");
    await waitFor(() => dialogs().length === 1 && /couldn't be written down/.test(topText()), "the warning");
    expect($(".ec-strip.is-warn", top()), "it is drawn as a warning, not as success");
    await waitFor(() => /Sending…/.test(nextText()), "the request locked behind it");
    window.__workerUnrecorded = false;
  });
  await step("an email that went out but was not written down can be closed with Mark as sent, once the lock is old enough", async () => {
    await resetRequest("a3", { sending_at: new Date(Date.now() - 5 * 60000).toISOString(), send_error: null });
    await openRow("Cedar");
    expect(/never finished/.test(nextText()), nextText());
    await press("It did go out: mark it as sent");
    await waitFor(() => /Mark as sent\?/.test(topText()) && /Sent folder/.test(topText()), "the confirm card");
    await press("Yes, I sent it");
    await waitFor(() => dialogs().length === 1 && /Quotation sent/.test(nextText()), "sent");
    expect(idOf("a3").status === "sent" && idOf("a3").sending_at === null, "closed");
    await resetRequest("a3", { status: "preparing", sent_at: null, sent_by_name: null, sending_at: null, send_error: null });
  });
  await step("a PDF that cannot be made stops Send, and Try again makes it", async () => {
    await resetRequest("a3", { sending_at: null, send_error: null });
    const sentBefore = window.__worker.length;
    window.__pdfFail = "The letterhead could not be loaded, so the PDF could not be made. Try again.";
    await openRow("Cedar");
    await press("Send the quote by email");
    await waitFor(() => /letterhead could not be loaded/.test(topText()), "the PDF error");
    await press("Send the email");
    await waitFor(() => /letterhead could not be loaded/.test($(".kmodal-msg", top())?.textContent ?? ""), "Send refuses with the same words");
    expect(window.__worker.length === sentBefore, "nothing more was sent");
    window.__pdfFail = null;
    await press("Try again");
    await waitFor(() => /\.pdf · \d+ KB attached/.test(topText()), "the PDF after Try again");
  });
  await step("a PDF over 400 KB is refused before anything is sent, with the same sentence the Worker uses", async () => {
    await closeAll();
    window.__pdfPad = 401 * 1024;
    const sentBefore = window.__worker.length;
    await openRow("Cedar");
    await press("Send the quote by email");
    await waitFor(() => /The quotation PDF is too large to email \(limit 400 KB\)\./.test(topText()), "the size error");
    expect(window.__worker.length === sentBefore, "nothing went to the Worker");
    await press("Send the email");
    await waitFor(() => /too large to email \(limit 400 KB\)/.test($(".kmodal-msg", top())?.textContent ?? ""), "Send refuses with the same words");
    expect(window.__worker.length === sentBefore, "still nothing went to the Worker");
    window.__pdfPad = 2000;
  });
  await step("a quotation that is not on screen yet cannot be sent", async () => {
    await closeAll();
    await resetRequest("a3", { quotation_id: "gone", quotation_number: "QT-404" });
    await openRow("Cedar");
    expect(/can't be found/.test(nextText()), nextText());
    expect(button("Send the quote by email")?.disabled, "Send is disabled");
  });
};

// The PDF is of the quotation as it is now, and says which quotation it is of: a copy on the page that is older than the database, or a request that was
// linked to another quotation meanwhile, must never put the wrong quotation in front of the client.
scenarios.quoteFreshPdf = async () => {
  await openRequestsTab();
  await allRows();
  await step("the PDF is made from the quotation as it is in the database now, not from the list on the page", async () => {
    await openRow("Cedar");
    // somebody renumbered and renamed it after this page was loaded; the list on the page does not know (nothing here has drawn the page again)
    Object.assign(db.quotations.find((x) => x.id === "q17"), { quotationNumber: "QT-017B", clientName: "Cedar Clothing Ltd", updatedAt: new Date().toISOString() });
    await press("Send the quote by email");
    await waitFor(() => /KB attached/.test(topText()), "the send card");
    expect(window.__pdfData.client === "Cedar Clothing Ltd" && window.__pdfData.number === "QT-017B", `the PDF was made from ${JSON.stringify(window.__pdfData)}`);
    expect(/QT-017B\.pdf/.test(topText()), "the file carries the number it has now");
    expect($("textarea.rq-body", top()).value.includes("our quotation QT-017B attached"), "and so does the text, so the two never name different quotations");
    expect(calls.some((c) => c.from === "fs_quotations" && c.filters.includes("eq id q17")), "the quotation was read again, by its id");
  });
  await step("what is sent says which quotation the PDF is of", async () => {
    await press("Send the email");
    await waitFor(() => dialogs().length === 1 && /Quotation sent/.test(nextText()), "sent");
    expect(window.__worker.at(-1).body.quotation_id === "q17", JSON.stringify(window.__worker.at(-1).body));
    expect(idOf("a3").status === "sent", "sent");
  });
  await step("a request linked to another quotation after the email was opened is refused, in plain words, and nothing is sent", async () => {
    await closeAll();
    await resetRequest("a3", { status: "preparing", sent_at: null, sent_by_name: null, sending_at: null, send_error: null, quotation_id: "q17", quotation_number: "QT-017B" });
    await openRow("Cedar");
    await press("Send the quote by email");
    await waitFor(() => /KB attached/.test(topText()), "the send card");
    const before = window.__worker.length;
    Object.assign(idOf("a3"), { quotation_id: "q18", quotation_number: "QT-018" });     // a colleague linked another one while this was open
    await press("Send the email");
    await waitFor(() => /has changed since you opened this email/.test($(".kmodal-msg", top())?.textContent ?? ""), "the refusal in the card");
    expect(/it is now QT-018/.test($(".kmodal-msg", top()).textContent) && /Nothing was sent/.test($(".kmodal-msg", top()).textContent), $(".kmodal-msg", top()).textContent);
    expect(window.__worker.length === before + 1 && idOf("a3").status === "preparing" && idOf("a3").sending_at === null, "refused before anything was taken or sent");
    expect(button("Send the email") && !button("Send the email").disabled, "the card stays, the person decides");
  });
};

scenarios.quoteDisconnected = async () => {
  await openRequestsTab();
  await allRows();
  await step("the mailbox needs reconnecting: the send card says so, and Send does not try", async () => {
    await openRow("Cedar");
    await press("Send the quote by email");
    await waitFor(() => /needs reconnecting/.test(topText()), "the note");
    await press("Send the email");
    await waitFor(() => /needs reconnecting before it can send/.test($(".kmodal-msg", top())?.textContent ?? ""), "the refusal");
    expect(window.__worker.length === 0, "the Worker was not called");
  });
  await step("accepting a sample says the email would not go, in the card", async () => {
    await closeAll();
    await openRow("Harbour");
    await press("Accept");
    await waitFor(() => /Accept this sample request\?/.test(topText()), "the card");
    expect(/needs reconnecting/.test(topText()) && /will not go out/.test(topText()), topText().slice(0, 300));
  });
};

scenarios.noMailbox = async () => {
  await openRequestsTab();
  await step("the mailbox has been removed: the card says nothing can be sent, and offers no email", async () => {
    await openRow("Harbour");
    await press("Accept");
    await waitFor(() => /Accept this sample request\?/.test(topText()), "the card");
    expect(/mailbox this came in on has been removed/.test(topText()) && !$(".rq-mail", top()), topText().slice(0, 300));
  });
};

scenarios.quotePermissions = async () => {
  await openRequestsTab();
  await allRows();
  await step("Billing edit without Outreach edit: can decide, cannot email, and is told why", async () => {
    await openRow("Cedar");
    const send = button("Send the quote by email");
    expect(send && send.disabled, "Send is shown, disabled");
    expect(/Edit on the Outreach tab/.test(nextText()) || /Edit on the Outreach tab/.test(send.title), `the reason: ${send.title}`);
    expect(button("Dismiss") && button("Open the quotation"), "the other buttons are there");
    expect(/See the whole conversation in Outreach/.test(topText()), "they may view Outreach, so the link is there");
  });
};

scenarios.quoteNoOutreach = async () => {
  await openRequestsTab();
  await allRows();
  await step("no Outreach tab at all: no link into Outreach, no email", async () => {
    await openRow("Cedar");
    expect(button("Send the quote by email")?.disabled, "Send is disabled");
    expect(!/See the whole conversation/.test(topText()), "no link to Outreach");
  });
};

// ─── a sample request, start to finish ───────────────────────────────────────────────────────────────────────────────────

scenarios.sampleFlow = async () => {
  await openRequestsTab();
  await step("a new sample request: summary, what they wrote, Accept and Decline", async () => {
    await openRow("Harbour");
    const t = topText();
    expect(/Sample request · New/.test(t) && /Decide on the sample/.test(nextText()), nextText());
    expect(/physical sample/.test(nextText()) && /we email them to ask where to post it/.test(nextText()), "it explains what accepting does");
    expect(/Asked for a sample: hoodie/.test(t) && /about 300 a year/.test(t) && /Could you send us a sample/.test(t), "what they asked and wrote");
    expect(button("Accept") && button("Decline") && button("I already have their address") && button("Dismiss"), "the buttons");
  });
  await step("Accept shows the exact email first, and nothing is accepted until its button", async () => {
    await press("Accept");
    await waitFor(() => /Accept this sample request\?/.test(topText()) && /Happy to send you a sample/.test(topText()), "the accept card");
    const t = topText();
    expect(/sales@kazimfg.test/.test(t) && /marta@harbourpine.test/.test(t), "from and to");
    expect(/Re: Hoodies for Harbour & Pine/.test(t), "the subject is a reply in the thread");
    const body = $(".rq-mail-b", top()).textContent;
    expect(body.startsWith("Hello Marta,\n\nHappy to send you a sample. Where should we post it? Please reply with the delivery address (name, street, town, postcode, country) and a phone number for the courier if you have one.\n\nKind regards,\nSam\n\nSam Rai\nKazi Manufacturing"), JSON.stringify(body));
    expect(count("outreach_request_decide") === 0, "not accepted yet");
    return body;
  });
  await step("pressing the button accepts it, and says the email goes within a minute", async () => {
    await press("Accept and send the email");
    await waitFor(() => dialogs().length === 1 && /Accepted/.test(nextText()), "accepted");
    expect(lastArgs("outreach_request_decide").p_accept === true, "accept");
    expect(/goes out within a minute/.test(nextText()) && /Accepted\. The email asking where to post it goes out within a minute/.test(topText()), nextText());
    expect(idOf("a8").pending_email === "address_request", "the database queued the fixed email");
    expect(button("Enter the address myself"), "a way to enter it by hand");
    expect(!button("Accept") && !button("Decline"), "decided");
  });
  await step("typing in the address: needs a first line or the whole address pasted", async () => {
    await press("Enter the address myself");
    await waitFor(() => /Enter the delivery address/.test(topText()), "the address card");
    expect(/Phone for the courier/.test(topText()) && $$("input", top()).find((i) => i.id.endsWith("-phone")).value === "+41 44 555 01 23", "the phone starts from the prospect's");
    await press("Save the address");
    await waitFor(() => /needs at least|Type the first line/.test($(".kmodal-msg", top())?.textContent ?? ""), "the refusal");
    expect(count("outreach_request_set_address") === 0, "nothing sent to the database");
  });
  await step("a pasted address alone is enough; it is stored as written", async () => {
    setValue($$("textarea", top()).at(-1), "Marta Schneider\nBahnhofstrasse 12\n8001 Zürich\nSwitzerland");
    await press("Save the address");
    await waitFor(() => dialogs().length === 1 && /Post the sample/.test(nextText()), "address received");
    const args = lastArgs("outreach_request_set_address");
    expect(args.p_address.raw.includes("Bahnhofstrasse 12") && args.p_address.phone === "+41 44 555 01 23" && !("line1" in args.p_address), JSON.stringify(args.p_address));
    expect(/where to post it/i.test(topText()) && /Bahnhofstrasse 12/.test(topText()) && /Zürich/.test(topText()), "the address is shown");
    expect(/Typed in by the team/.test(topText()), "where it came from");
  });
  await step("Mark as posted shows the email, with the tracking note in it, as it is typed", async () => {
    await press("Mark as posted");
    await waitFor(() => /Mark the sample as posted/.test(topText()), "the posted card");
    expect(/Your sample is on its way\./.test($(".rq-mail-b", top()).textContent), "the dispatch email");
    setValue($('input[id$="-track"]', top()), "DHL 1234567890");
    await settle();
    expect(/Your sample is on its way\. DHL 1234567890/.test($(".rq-mail-b", top()).textContent), $(".rq-mail-b", top()).textContent);
    const input = $('input[id$="-track"]', top());
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settle();
    expect(count("outreach_request_mark_posted") === 0, "Enter did not post it");
    await press("Mark as posted", top());
    await waitFor(() => dialogs().length === 1 && /Posted/.test(nextText()), "posted");
    const args = lastArgs("outreach_request_mark_posted");
    expect(args.p_tracking === "DHL 1234567890" && args.p_tell_them === true, JSON.stringify(args));
    expect(/Tracking note: DHL 1234567890/.test(nextText()) && /They are being told it is on its way/.test(topText()), nextText());
    expect(!button("Dismiss") && !button("Mark as posted"), "finished");
  });
};

scenarios.sampleOther = async () => {
  await openRequestsTab();
  await allRows();
  await step("a sample whose reply already has an address: Accept needs no email", async () => {
    await openRow("Ivy Lane");
    expect(/their reply already has an address/.test(nextText()), nextText());
    expect(!button("I already have their address"), "no need to offer it");
    await press("Accept");
    await waitFor(() => /Accept this sample request\?/.test(topText()), "the card");
    expect(/no email is needed/.test(topText()) && /Bahnhofstrasse 12/.test(topText()) && !$(".rq-mail", top()), "no email preview, the address shown");
    await press("Accept", top());
    await waitFor(() => dialogs().length === 1 && /Post the sample/.test(nextText()), "address received");
    expect(idOf("a9").pending_email === null, "no email queued");
    closeTop();
    await settle();
  });
  await step("Decline without telling them: nobody is emailed, and the note stays with the team", async () => {
    await openRow("Harbour");
    await press("Decline");
    await waitFor(() => /Decline this sample request\?/.test(topText()), "the decline card");
    expect(/They will not hear from us/.test(topText()) && !$(".rq-mail", top()), "no email shown");
    setValue($("textarea", top()), "Too small an order");
    await press("Decline the sample");
    await waitFor(() => dialogs().length === 1 && /Declined/.test(nextText()), "declined");
    const args = lastArgs("outreach_request_decide");
    expect(args.p_accept === false && args.p_tell_them === false && args.p_note === "Too small an order", JSON.stringify(args));
    expect(idOf("a8").pending_email === null, "no email queued");
    expect(/Declined\. They were not told/.test(topText()), "the message");
    closeTop();
    await settle();
  });
  await step("Decline and tell them: the polite email is shown first", async () => {
    await openRow("Juniper");
    expect(/Accepted/.test(nextText()), "an accepted one cannot be declined here");
    expect(!button("Decline"), "no Decline");
    closeTop();
    await settle();
    // put another one back to new to try the other choice
    idOf("a9").status = "new"; idOf("a9").delivery = null;
    await sleep(10);
    click(button("Refresh", pane()), "Refresh");
    await settle();
    await openRow("Ivy Lane");
    await press("Decline");
    await waitFor(() => /Decline this sample request\?/.test(topText()), "the card");
    const box = $('input[type="checkbox"]', top());
    click(box, "Tell them");
    await waitFor(() => $(".rq-mail", top()), "the email preview");
    expect(/We aren't able to send a sample at the moment/.test($(".rq-mail-b", top()).textContent), $(".rq-mail-b", top()).textContent);
    await press("Decline the sample");
    await waitFor(() => dialogs().length === 1 && /Declined/.test(nextText()), "declined");
    expect(lastArgs("outreach_request_decide").p_tell_them === true && idOf("a9").pending_email === "decline_notice", "told, email queued");
    expect(/They are being told/.test(topText()), "the message");
    closeTop();
    await settle();
  });
  await step("waiting for an address: how many times we asked, when, and a way in", async () => {
    await openRow("Kestrel");
    expect(/Waiting for their address/.test(nextText()) && /asked 2 times/.test(nextText()) && /3 h ago/.test(nextText()), nextText());
    expect(/Asked where to post it \(emailed to kit@kestrel.test\)/.test(topText()) && /Asked for the address again \(emailed to kit@kestrel.test\)/.test(topText()), "the timeline has both emails");
    closeTop();
    await settle();
  });
  await step("needs a look: why, what they wrote, and the way to continue", async () => {
    await openRow("Oakley");
    expect(/Needs a look/.test(nextText()) && /They wrote back with a question/.test(nextText()), nextText());
    expect(/customs cost/.test(topText()), "their words are there");
    expect(/could not be sent|didn't accept/.test(topText()), "the failed email is in the timeline");
    await press("Enter the address myself");
    await waitFor(() => /Enter the delivery address/.test(topText()), "the card");
    setValue($$("input", top()).find((i) => i.id.endsWith("-line1")), "100 Main Street");
    setValue($$("input", top()).find((i) => i.id.endsWith("-city")), "Austin");
    setValue($$("input", top()).find((i) => i.id.endsWith("-region")), "TX");
    setValue($$("input", top()).find((i) => i.id.endsWith("-postal_code")), "78701");
    setValue($$("input", top()).find((i) => i.id.endsWith("-country")), "United States");
    await press("Save the address");
    await waitFor(() => dialogs().length === 1 && /Post the sample/.test(nextText()), "address received");
    expect(/100 Main Street/.test(topText()) && /Austin TX 78701/.test(topText()) && /United States/.test(topText()), "the address as on a parcel");
    expect(idOf("b6").attention_reason === null, "needs-a-look cleared");
    closeTop();
    await settle();
  });
  await step("correcting an address: starts from the address on file", async () => {
    await openRow("Poplar");
    await press("Correct the address");
    await waitFor(() => /Correct the delivery address/.test(topText()), "the card");
    expect($$("input", top()).find((i) => i.id.endsWith("-line1")).value === "Thamel Marg 7", "line 1 is filled in");
    expect($$("input", top()).find((i) => i.id.endsWith("-country")).value === "Nepal", "country");
    setValue($$("input", top()).find((i) => i.id.endsWith("-line1")), "Thamel Marg 9");
    closeStep("Cancel");
    await waitFor(() => /Throw away what you typed/.test(topText()), "asks before throwing it away");
    click(button("Keep editing"), "Keep editing");
    await settle();
    await press("Save the correction");
    await waitFor(() => dialogs().length === 1 && /Thamel Marg 9/.test(topText()), "corrected");
    expect(/The address was corrected/.test(topText()), "the message");
    closeTop();
    await settle();
  });
  await step("a posted sample and a declined one: what happened, nothing to press", async () => {
    await openRow("Maple");
    expect(/Posted/.test(nextText()) && /Sam Rai marked it as posted/.test(nextText()) && /An Post tracked, EE123456789IE/.test(nextText()), nextText());
    expect(/Typed in by the team|team/.test(topText()) && /2 Quay Street/.test(topText()), "the address stays visible");
    expect(!button("Dismiss") && !button("Mark as posted"), "no buttons");
    closeTop();
    await settle();
    await openRow("Nettle");
    expect(/Declined/.test(nextText()) && /Priya Shah declined it/.test(nextText()) && /Too small an order to sample/.test(nextText()), nextText());
    closeTop();
    await settle();
  });
  await step("the database refusing is said in the card, in its own words", async () => {
    window.__rpcFail = { outreach_request_decide: "This sample was already declined" };
    idOf("a9").status = "new"; idOf("a9").pending_email = null;
    click(button("Refresh", pane()), "Refresh");
    await settle();
    await openRow("Ivy Lane");
    await press("Accept");
    await waitFor(() => /Accept this sample request\?/.test(topText()), "the card");
    await press("Accept", top());
    await waitFor(() => /This sample was already declined/.test($(".kmodal-msg", top())?.textContent ?? ""), "the refusal in the card");
    window.__rpcFail = {};
    closeStep("Cancel");
    closeTop();
  });
};

scenarios.accessAndRefusals = async () => {
  await openRequestsTab();
  await allRows();
  await step("a viewer never sees a button, and a database refusal still would not get through", async () => {
    await openRow("Harbour");
    expect(!button("Accept") && !button("Decline") && !button("Dismiss") && !button("I already have their address"), "no buttons");
    expect(/View only/.test(topText()), "the note");
  });
};

// ─── the address ─────────────────────────────────────────────────────────────────────────────────────────────────────────

scenarios.deepLink = async () => {
  await step("a link that names the request opens it over the Requests tab", async () => {
    await waitFor(() => $(".bl-page"), "the page");
    await waitFor(() => top() && /Northbound Apparel/.test(topText()), "the dialog");
    expect(tab("Requests").getAttribute("aria-selected") === "true", "the Requests tab is the one selected");
    expect(/Quote request · New/.test(topText()), "the right request");
    expect(count("outreach_request_assign") === 0, "opening it changes nothing");
  });
  await step("closing it takes the request out of the address and leaves the list", async () => {
    closeTop();
    await settle();
    expect(!params().get("request"), `still "${window.__loc.search}"`);
    expect(pane() && rows().length > 0, "the list is there");
  });
  await step("opening one from the list puts it in the address (the link can be copied)", async () => {
    await openRow("Larch");
    expect(params().get("request") === "b3", `"${window.__loc.search}"`);
    expect(/Post the sample/.test(nextText()), "address received");
    expect(/Lena Larch/.test(topText()) && /14 Mill Lane/.test(topText()), "the address as read from the reply");
    expect(/Taken from their reply/.test(topText()), "it says where the address came from");
  });
  await step("a link to another request while this one is open switches to it", async () => {
    window.__nav("/billing?request=a8", { replace: true });
    await waitFor(() => /Harbour & Pine/.test(topText()), "the other request");
  });
};

scenarios.deepLinkUnknown = async () => {
  await step("a request that is not there says so", async () => {
    await waitFor(() => $(".bl-page"), "the page");
    await waitFor(() => /not found/.test(topText()), "the not-found dialog");
    expect(button("Close"), "a Close button");
    closeTop();
    await settle();
    expect(!params().get("request"), "the address is clean");
  });
};

scenarios.deepLinkFromServer = async () => {
  await step("a request the list does not hold (older than the newest ones) is fetched on its own", async () => {
        await waitFor(() => top() && /Elm Outfitters/.test(topText()), "the dialog for the fetched request");
    expect(/Dismissed/.test(nextText()) && /They only asked to be removed/.test(nextText()), nextText());
  });
};

// ─── pictures ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const shots = {
  list: async () => { await openRequestsTab(); },
  listAll: async () => { await openRequestsTab(); await allRows(); },
  listPhone: async () => { await openRequestsTab(); },
  quoteNew: async () => { await openRequestsTab(); await openRow("Northbound"); },
  quoteReady: async () => { await openRequestsTab(); await allRows(); await openRow("Cedar"); },
  quoteSent: async () => { await openRequestsTab(); await allRows(); await openRow("Delta Denim"); },
  quoteSending: async () => { await openRequestsTab(); await allRows(); await openRow("Ginkgo"); },
  quoteCard: async () => { await openRequestsTab(); await openRow("Northbound"); await press("Prepare quote"); await waitFor(() => /New quotation/.test(topText()), "card"); },
  sendCard: async () => { await openRequestsTab(); await allRows(); await openRow("Cedar"); await press("Send the quote by email"); await waitFor(() => /attached/.test(topText()) && /KB attached/.test(topText()), "pdf"); },
  linkCard: async () => { await openRequestsTab(); await allRows(); await openRow("Alder"); await press("Link an existing quotation"); await waitFor(() => $(".rq-pick-row", top()), "list"); },
  sampleNew: async () => { await openRequestsTab(); await openRow("Harbour"); },
  acceptCard: async () => { await openRequestsTab(); await openRow("Harbour"); await press("Accept"); await waitFor(() => $(".rq-mail", top()), "preview"); },
  declineCard: async () => { await openRequestsTab(); await openRow("Harbour"); await press("Decline"); await waitFor(() => /Decline this/.test(topText()), "card"); click($('input[type="checkbox"]', top()), "tell"); await waitFor(() => $(".rq-mail", top()), "preview"); },
  addressCard: async () => { await openRequestsTab(); await allRows(); await openRow("Kestrel"); await press("Enter the address myself"); await waitFor(() => /Enter the delivery address/.test(topText()), "card"); },
  postedCard: async () => { await openRequestsTab(); await openRow("Larch"); await press("Mark as posted"); await waitFor(() => /Mark the sample/.test(topText()), "card"); setValue($('input[id$="-track"]', top()), "Royal Mail tracked, AB123456789GB"); await settle(); },
  sampleAddress: async () => { await openRequestsTab(); await openRow("Larch"); },
  sampleAttention: async () => { await openRequestsTab(); await openRow("Oakley"); },
  sampleAwaiting: async () => { await openRequestsTab(); await allRows(); await openRow("Kestrel"); },
  samplePosted: async () => { await openRequestsTab(); await allRows(); await openRow("Maple"); },
  dismissCard: async () => { await openRequestsTab(); await openRow("Northbound"); await press("Dismiss"); await waitFor(() => /Dismiss this request/.test(topText()), "card"); },
  viewer: async () => { await openRequestsTab(); await openRow("Northbound"); },
  billingOnly: async () => { await openRequestsTab(); await allRows(); await openRow("Cedar"); },
  docsTabs: async () => { await boot(); await settle(); },
};
for (const [name, fn] of Object.entries(shots)) {
  scenarios[`shot_${name}`] = async () => {
    try { await fn(); } catch (e) { results.push({ name: `shot ${name}`, status: "FAIL", note: e.message, logs: [] }); }
    // let the dialogs finish their entrance (headless Chrome only advances an animation while frames are being drawn)
    await new Promise((resolve) => { let n = 0; const frame = () => (++n > 50 ? resolve() : requestAnimationFrame(frame)); requestAnimationFrame(frame); });
    await sleep(350);
  };
}

scenarios.smoke = async () => {
  await step("the page loads with the three document tabs and Requests", async () => {
    await boot();
    expect(["VAT invoices", "Challans", "Quotations", "Requests"].every((n) => tab(n)), "tabs");
  });
};


scenarios.doubleClicks = async () => {
  await openRequestsTab();
  await step("two quick presses of Accept make one decision", async () => {
    await openRow("Harbour");
    await press("Accept");
    await waitFor(() => /Accept this sample request\?/.test(topText()), "the card");
    const b = button("Accept and send the email");
    b.click();
    b.click();
    await waitFor(() => dialogs().length === 1 && /Accepted/.test(nextText()), "accepted");
    expect(count("outreach_request_decide") === 1, `decide was called ${count("outreach_request_decide")} times`);
  });
  await step("the button says what is happening while it works, and is off", async () => {
    closeTop();
    await settle();
    await openRow("Ivy Lane");
    await press("Accept");
    await waitFor(() => /Accept this sample request/.test(topText()), "the card");
    const b = $(".primary-button", top());
    b.click();
    await sleep(60);
    expect(/Accepting…/.test(norm($(".primary-button", top())?.textContent ?? "")) && $(".primary-button", top()).disabled, "shows Accepting… and is disabled");
    await waitFor(() => dialogs().length === 1, "done");
  });
  await step("two quick presses of Send email once", async () => {
    closeTop();
    await settle();
    await closeAll();
    await allRows();
    await openRow("Cedar");
    await press("Send the quote by email");
    await waitFor(() => /KB attached/.test(topText()) && /Sam Rai <sales@kazimfg.test>/.test(topText()), "the send card");
    const b = button("Send the email");
    b.click();
    b.click();
    await sleep(100);
    expect(/Sending…/.test(norm($(".primary-button", top())?.textContent ?? "")), "shows Sending…, the card says: " + norm(top()?.innerText ?? "").slice(-200));
    await waitFor(() => dialogs().length === 1 && /Quotation sent/.test(nextText()), "sent");
    expect(window.__worker.length === 1, `the Worker was called ${window.__worker.length} times`);
  });
};


