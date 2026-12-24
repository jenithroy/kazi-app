/** The colours of the whole design, as the page works with them: its versions, changes to all colours at once, the thread chart in use, and the files and the picture of every version (lib/digitizer/ways.js). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addWay, chooseWay, matched, removeWay, renameWay, replaced, swappedRound, threadsIn, tonedDesign, waysNow } from "../../lib/digitizer/ways";
import { chartNow, keepChart, nameOf, readChart, threadsNow } from "../../lib/digitizer/threadCharts";
import { buildFile, buildPreview } from "../../lib/digitizer/exporter";
import { downloadBlob, fileSafe } from "../../lib/digitizer/image";
import { fileNames } from "../../lib/digitizer/names";
import { engineDesign } from "../../lib/digitizer/model";
import { summarize } from "../../lib/digitizer/stats";
import { zipFiles } from "../../lib/digitizer/zip";

const ZERO = { hue: 0, strong: 0, light: 0 }, WIDE = 720; // px: how big one version is on the picture of all of them

export function useWays({ hist, engine, design, commit, coalesced, flush, forFile, notify, selectionRef }) {
  const [tone, setToneNow] = useState(ZERO), [busy, setBusy] = useState(null); // busy: { at, of, what } while files or the picture are made
  const from = useRef(null), run = useRef(0); // from: { was (the design before the sliders were touched), ids, by, now (what they made of it) }

  // The sliders go on from where they began until the design is changed some other way; then they stand at nothing again.
  useEffect(() => { if (from.current && from.current.now !== design) { from.current = null; setToneNow(ZERO); } }, [design]);
  const setTone = useCallback((patch) => {
    const cur = hist.current.present, ids = selectionRef.current.length ? selectionRef.current.slice() : null, start = from.current && from.current.now === cur ? from.current : { was: cur, ids, by: ZERO }, by = { ...start.by, ...patch };
    coalesced(() => (by.hue || by.strong || by.light ? tonedDesign(start.was, start.ids, by) : start.was));
    from.current = { ...start, by, now: hist.current.present };
    setToneNow(by);
  }, [hist, coalesced, selectionRef]);
  // Dragging through the colours is one change: every step of it is made from the design as it was before.
  const one = useRef(null);
  const replace = useCallback((was, hex) => {
    const cur = hist.current.present, start = one.current && one.current.now === cur && one.current.to === was ? one.current : { from: cur, was };
    coalesced(() => replaced(start.from, start.was, hex));
    one.current = { ...start, to: hex.toLowerCase(), now: hist.current.present };
  }, [hist, coalesced]);
  const swap = useCallback(() => {
    flush();
    const ids = selectionRef.current.length ? selectionRef.current.slice() : null;
    if (threadsIn(hist.current.present, ids).length < 2) { notify("There is only one thread, so there is nothing to swap."); return; }
    commit((d) => swappedRound(d, ids));
  }, [hist, flush, commit, notify, selectionRef]);
  const match = useCallback(() => {
    flush();
    const chart = chartNow(), before = hist.current.present, next = matched(before, threadsNow());
    if (threadsIn(next).join() === threadsIn(before).join()) { notify("All threads are in the chart already."); return; }
    commit(() => next);
    notify(`Every thread is now the nearest one in ${chart ? `“${chart.label}”` : "the list of plain colours"}.`);
  }, [hist, flush, commit, notify]);
  const addChart = useCallback(async (file) => {
    if (file.size > 3e6) { notify("That file is too big for a list of threads.", "error"); return; }
    const threads = readChart(await file.text());
    if (threads.length < 2) { notify("There are no colours in that file. Each line needs a number or a name and a colour, like: 1147, Red, #c8102e", "error"); return; }
    const label = file.name.replace(/\.[^.]+$/, ""), kept = keepChart(label, threads);
    notify(kept ? `${threads.length} threads are in “${label}” now. Pick them wherever a thread is chosen.` : `“${label}” is there until the page is closed: the browser would not keep it.`, kept ? undefined : "error");
  }, [notify]);

  const add = useCallback(() => { flush(); commit((d) => addWay(d)); }, [flush, commit]);
  const choose = useCallback((id) => { flush(); commit((d) => chooseWay(d, id)); }, [flush, commit]);
  const remove = useCallback((id) => { flush(); commit((d) => removeWay(d, id)); }, [flush, commit]);
  const rename = useCallback((id, name) => coalesced((d) => renameWay(d, id, name)), [coalesced]);

  /** Every version sewn, one after the other: `each(design, stitches, version, i)`. Gives false when it was stopped. */
  const through = useCallback(async (what, each) => {
    flush();
    const mine = ++run.current, d = hist.current.present, { list, now } = waysNow(d);
    for (const [i, w] of list.entries()) {
      setBusy({ at: i, of: list.length, what });
      const one = w.id === now ? d : chooseWay(d, w.id), res = await engine.current.alone(engineDesign(one));
      if (run.current !== mine) return false;
      await each(one, forFile(res), w, i);
      if (run.current !== mine) return false;
    }
    return true;
  }, [hist, engine, forFile, flush]);
  const guarded = useCallback(async (what, job) => { try { await job(); } catch (e) { if (!e.stale) notify(`${what} could not be made: ${e.message}`, "error"); } finally { setBusy(null); } }, [notify]);

  /** One picture with all versions beside each other, with their names and threads: to show someone who is to choose. */
  const picture = useCallback(() => guarded("The picture", async () => {
    const tiles = [], big = Math.max(20, ...hist.current.present.objects.map((o) => Math.max(...o.rings.flat().map((p) => Math.abs(p[0]) * 2 * Math.abs(o.transform.sx) || 1), 1)));
    if (!(await through("picture", async (d, st, w) => { const p = await buildPreview(d, st, { fabricColor: d.fabricColor, pxPerMm: Math.max(2, Math.min(9, WIDE / big)) }); tiles.push({ pic: p.canvas, name: w.name, cloth: d.fabricColor, threads: threadsIn(d) }); }))) return;
    const cols = Math.ceil(Math.sqrt(tiles.length)), rows = Math.ceil(tiles.length / cols), w = Math.min(WIDE, Math.max(...tiles.map((t) => t.pic.width))), k = Math.min(...tiles.map((t) => w / t.pic.width)), h = Math.max(...tiles.map((t) => t.pic.height * k)), room = 28, foot = 62;
    const all = document.createElement("canvas"), ctx = all.getContext("2d");
    all.width = cols * (w + room) + room; all.height = rows * (h + foot + room) + room;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, all.width, all.height);
    tiles.forEach((t, i) => {
      const x = room + (i % cols) * (w + room), y = room + Math.floor(i / cols) * (h + foot + room), pw = t.pic.width * k, ph = t.pic.height * k;
      ctx.fillStyle = t.cloth; ctx.fillRect(x, y, w, h);
      ctx.drawImage(t.pic, x + (w - pw) / 2, y + (h - ph) / 2, pw, ph);
      ctx.strokeStyle = "#c9ccd0"; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.fillStyle = "#14161a"; ctx.font = "600 20px system-ui, sans-serif"; ctx.textBaseline = "top"; ctx.fillText(t.name, x, y + h + 9, w);
      t.threads.slice(0, 24).forEach((c, j) => { ctx.fillStyle = c; ctx.fillRect(x + j * 24, y + h + 38, 20, 16); ctx.strokeStyle = "#8c9096"; ctx.strokeRect(x + j * 24 + 0.5, y + h + 38.5, 19, 15); });
    });
    const blob = await new Promise((r) => all.toBlob(r, "image/png")), name = `${fileSafe(hist.current.present.name)} versions.png`;
    if (!blob) throw new Error("the browser gave no picture");
    downloadBlob(blob, name);
    notify(`Saved ${name}.`);
  }), [guarded, through, hist, notify]);

  /** A machine file for each version, in one zip, with a list of the threads each of them needs. */
  const files = useCallback((format) => guarded("The files", async () => {
    const list = [], lines = [["File", "Version", "Stitches", "Threads, in the order they are sewn"]], names = fileNames(waysNow(hist.current.present).list.map((w) => [hist.current.present.name, w.name]));
    if (!(await through("files", async (d, st, w, i) => {
      const f = await buildFile(format, { ...d, name: names[i] }, st), sum = summarize(st.flat, st.threads, { stops: st.stops }), hex = (t) => `#${[t.r, t.g, t.b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
      list.push({ name: f.filename, bytes: new Uint8Array(await f.blob.arrayBuffer()) });
      lines.push([f.filename, w.name, sum.stitches, sum.blocks.filter((b) => b.thread).map((b) => `${nameOf(hex(b.thread))} ${hex(b.thread)}`).join(" | ")]);
    }))) return;
    const csv = `\ufeff${lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n")}\r\n`, name = `${fileSafe(hist.current.present.name)} versions ${format}.zip`;
    downloadBlob(new Blob([zipFiles([...list, { name: "threads.csv", bytes: new TextEncoder().encode(csv) }])], { type: "application/zip" }), name);
    notify(`Saved ${name}: ${list.length} files.`);
  }), [guarded, through, hist, notify]);
  const stop = useCallback(() => { run.current++; setBusy(null); }, []);

  return useMemo(() => ({ tone, setTone, replace, swap, match, addChart, add, choose, remove, rename, picture, files, busy, stop }), [tone, setTone, replace, swap, match, addChart, add, choose, remove, rename, picture, files, busy, stop]);
}
