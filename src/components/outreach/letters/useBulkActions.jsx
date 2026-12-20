// What the buttons of the Letters screen do to several letters at once: approve or reject the ticked ones, mark them posted (or take
// that back), download the print pack, and start the one-at-a-time research and write run. Each asks first when it changes something that
// is awkward to undo, says how it went in a toast, and shows a refusal in the page instead of losing it.
import { useCallback, useEffect, useRef, useState } from "react";
import { markLettersPosted, reviewLetters } from "../../../lib/outreach/lettersApi";
import { PACK_SIZE, downloadPrintPack } from "./drawing";
import { byCompany, companyOf, plural } from "./lettersMeta";

const IDLE = { busy: null, error: null, note: null };

/** "2 letters were changed since you opened the page and were left as they are." (the database moved only some of the ticked ones) */
function changedSince(count) {
  const one = count === 1;
  return `${plural(count, "letter")} ${one ? "was" : "were"} changed since you opened the page and ${one ? "was" : "were"} left as ${one ? "it is" : "they are"}.`;
}

/**
 * `targets`: the ticked letters each action applies to (see LettersBoard). `run`: the one-at-a-time runner (useLetterRun). `readFresh(ids)`:
 * reads those letters and the settings from the database again. Resolves to the state of the bar ({ busy, error, note }) and one function per
 * action.
 */
export default function useBulkActions({ settings, aiToday, selectedLetters, targets, includeAddress, senderMissing, ask, notify, refreshLetters, readFresh, clearSelection, run }) {
  const [bulk, setBulk] = useState(IDLE);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reset = useCallback(() => setBulk(IDLE), []);
  const fail = useCallback((message) => alive.current && setBulk({ ...IDLE, error: message }), []);
  const dismissError = useCallback(() => setBulk((current) => ({ ...current, error: null })), []);

  // One bulk action at a time: the bar's buttons are off while `busy`, and a refusal stays in the page until it is dismissed.
  async function runBulk(name, task) {
    setBulk({ busy: name, error: null, note: null });
    try {
      await task();
    } catch (error) {
      if (alive.current) setBulk((current) => ({ ...current, error: error.message }));
    } finally {
      if (alive.current) setBulk((current) => ({ ...current, busy: null, note: null }));
    }
  }

  async function startRun(list) {
    if (!list.length) return;
    if (senderMissing) {
      fail("Add the sender's name and company in Settings before letters can be written.");
      return;
    }
    if (list.length >= 3) {
      const yes = await ask({
        title: `Research and write ${plural(list.length, "letter")}?`,
        body: (
          <>
            <p>
              It goes one letter at a time and uses about 3 model calls for each (up to 6 if one needs rewriting), roughly {(list.length * 3).toLocaleString("en-GB")} in all.{" "}
              Today&rsquo;s count is {(aiToday.calls ?? 0).toLocaleString("en-GB")} of {(settings.daily_ai_limit ?? 0).toLocaleString("en-GB")}. That limit only stops the automatic run.
            </p>
            <p>You can stop it at any time. A letter being worked on when you stop is finished first.</p>
          </>
        ),
        confirmLabel: "Start",
      });
      if (!yes) return;
    }
    reset();
    run.start([...list].sort(byCompany).map((letter) => ({ id: letter.id, status: letter.status, company: companyOf(letter) })));
  }

  async function review(approve) {
    const list = approve ? targets.approve : targets.reject;
    const left = selectedLetters.length - list.length;
    const yes = await ask({
      title: `${approve ? "Approve" : "Reject"} ${plural(list.length, "letter")}?`,
      body: (
        <>
          <p>{approve ? "Only approve letters you have read next to the facts they rest on." : "Rejected letters stay in the list. They can be approved again later."}</p>
          {left > 0 && (
            <p>
              {left} of the {selectedLetters.length} ticked letters can&rsquo;t be{" "}
              {approve ? "approved yet, because they are not written or still have problems" : "rejected, because they are not written yet or are already rejected or posted"}.{" "}
              {left === 1 ? "That one" : "Those"} will be left as {left === 1 ? "it is" : "they are"}.
            </p>
          )}
        </>
      ),
      confirmLabel: approve ? "Approve" : "Reject",
      danger: !approve,
    });
    if (!yes) return;
    await runBulk(approve ? "approve" : "reject", async () => {
      const ids = list.map((letter) => letter.id);
      const count = await reviewLetters(ids, approve);
      await refreshLetters(ids);
      clearSelection();
      const done = count > 0 ? `${approve ? "Approved" : "Rejected"} ${plural(count, "letter")}.` : `No letters were ${approve ? "approved" : "rejected"}.`;
      notify(count < ids.length ? `${done} ${changedSince(ids.length - count)}` : done);
    });
  }

  async function post(posted) {
    const list = posted ? targets.post : targets.undo;
    const yes = await ask({
      title: posted ? `Mark ${plural(list.length, "letter")} as posted?` : `Take ${plural(list.length, "letter")} back to approved?`,
      body: <p>{posted ? "Do this once the letters are in the post. You can take a letter back if you marked it by mistake." : "They go back to Ready to post, so they can be printed again."}</p>,
      confirmLabel: posted ? "Mark as posted" : "Take back",
    });
    if (!yes) return;
    await runBulk(posted ? "post" : "unpost", async () => {
      const ids = list.map((letter) => letter.id);
      const count = await markLettersPosted(ids, posted);
      await refreshLetters(ids);
      clearSelection();
      const done = count > 0 ? (posted ? `Marked ${plural(count, "letter")} as posted.` : `Took ${plural(count, "letter")} back to approved.`) : posted ? "No letters were marked as posted." : "No letters were taken back.";
      notify(count < ids.length ? `${done} ${changedSince(ids.length - count)}` : done);
    });
  }

  async function print() {
    const list = targets.print;
    if (list.length > PACK_SIZE) {
      const files = Math.ceil(list.length / PACK_SIZE);
      const yes = await ask({
        title: "Make several files?",
        body: (
          <p>
            {plural(list.length, "letter")} is a lot to draw at print quality at once. It will be made as {files} PDF files of up to {PACK_SIZE} letters each. Your browser may ask to
            allow several downloads.
          </p>
        ),
        confirmLabel: "Make them",
      });
      if (!yes) return;
    }
    await runBulk("print", async () => {
      setBulk((current) => ({ ...current, note: "Checking the letters…" }));
      // What is drawn is what the database holds now (and its settings): someone may have changed or un-approved a letter, or the scan
      // address, since the page was opened.
      const { letters: fresh, settings: latest } = await readFresh(list.map((letter) => letter.id));
      const byId = new Map(fresh.map((row) => [row.id, row]));
      const ready = list.map((letter) => byId.get(letter.id)).filter((row) => row && row.status === "approved" && row.body);
      const left = list.length - ready.length;
      const leftOut = `${plural(left, "letter")} ${left === 1 ? "was" : "were"} changed or un-approved since you opened the page and ${left === 1 ? "was" : "were"} left out.`;
      if (!ready.length) throw new Error(`${leftOut} Nothing was downloaded.`);
      const files = await downloadPrintPack(ready, latest, {
        includeAddressPage: includeAddress,
        onProgress: (done, total) => alive.current && setBulk((state) => ({ ...state, note: total > 1 ? `Making file ${done} of ${total}…` : "Drawing the letters…" })),
      });
      if (left > 0) {
        notify(`${files > 1 ? `Made ${files} PDF files` : "The print pack is ready"} for ${plural(ready.length, "letter")}. ${leftOut}`, "error");
        return;
      }
      notify(
        files > 1
          ? `Made ${files} PDF files. Print them, post the letters, then mark them as posted here.`
          : "The print pack is ready. Print it, post the letters, then mark them as posted here.",
      );
    });
  }

  return { bulk, reset, fail, dismissError, startRun, approve: () => review(true), reject: () => review(false), post: () => post(true), unpost: () => post(false), print };
}
